import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { empresas, usuarios } from "@/db/schema";
import {
  IDADE_COOKIE_SESSAO_SEGUNDOS,
  NOME_COOKIE_SESSAO,
  atributosCookieSessao,
  atributosExpiracaoCookieSessao,
  requisicaoEhHttps,
} from "@/lib/sessaoCookie";
import { ENV_DEV_EMAILS, bloqueioVigente, lerBloqueio, temAcessoPlataforma } from "@/lib/plataforma";
import { conferirScrypt } from "@/lib/cripto";

const COOKIE = NOME_COOKIE_SESSAO;
const MAX_AGE = IDADE_COOKIE_SESSAO_SEGUNDOS;

function segredo(): string {
  return process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";
}

const b64u = (buf: Buffer) => buf.toString("base64url");

function assinar(payload: string): string {
  return b64u(createHmac("sha256", segredo()).update(payload).digest());
}

export type Sessao = { empresaId: string; usuarioId: string };

export async function criarSessao(sessao: Sessao) {
  const payload = b64u(Buffer.from(JSON.stringify({ ...sessao, iat: Date.now() })));
  const token = `${payload}.${assinar(payload)}`;
  const ehHttps = requisicaoEhHttps(await headers());
  const jar = await cookies();
  jar.set(COOKIE, token, { ...atributosCookieSessao(ehHttps), maxAge: MAX_AGE });
}

export async function lerSessao(): Promise<Sessao | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const [payload, assinatura] = token.split(".");
  if (!payload || !assinatura) return null;
  const esperado = assinar(payload);
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const dados = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Sessao & { iat: number };
    if (Date.now() - dados.iat > MAX_AGE * 1000) return null;
    return { empresaId: dados.empresaId, usuarioId: dados.usuarioId };
  } catch {
    return null;
  }
}

/**
 * Encerra a sessão expirando o MESMO cookie com o MESMO escopo da criação
 * (Secure/SameSite/Partitioned em HTTPS). Sem isso o navegador mantém o cookie particionado.
 */
export async function encerrarSessao() {
  const ehHttps = requisicaoEhHttps(await headers());
  const jar = await cookies();
  jar.set(COOKIE, "", atributosExpiracaoCookieSessao(ehHttps));
}

/** Contexto do tenant: empresa + usuário logado. `null` quando não autenticado. */
export async function contexto() {
  const sessao = await lerSessao();
  if (!sessao) return null;
  const [empresa] = await db
    .select()
    .from(empresas)
    .where(eq(empresas.id, sessao.empresaId))
    .limit(1);
  if (!empresa) return null;
  const [usuario] = await db
    .select()
    .from(usuarios)
    .where(and(eq(usuarios.id, sessao.usuarioId), eq(usuarios.empresaId, sessao.empresaId)))
    .limit(1);
  if (!usuario || usuario.ativo === false) return null;
  // Área técnica: perfil interno + (se NKWAY_DEV_EMAILS existir) e-mail na lista. Decidido só no servidor.
  const plataforma = temAcessoPlataforma(usuario, process.env[ENV_DEV_EMAILS]);
  const bloqueio = lerBloqueio(empresa.fiscal);
  // Bloqueio em vigor agora (manual ou agendado que já chegou). A equipe da plataforma nunca fica trancada para fora.
  //  · bloqueada      = total: painel e PDV fechados
  //  · somenteLeitura = painel só para consultar e exportar; PDV fechado e escritas recusadas
  const vigente = bloqueioVigente(bloqueio, new Date());
  const bloqueada = vigente.ativo && vigente.modo === "total" && !plataforma;
  const somenteLeitura = vigente.ativo && vigente.modo === "leitura" && !plataforma;
  return { empresa, usuario, empresaId: empresa.id, plataforma, bloqueio, bloqueada, somenteLeitura };
}

export function novaSenhaAleatoria(bytes = 6) {
  return randomBytes(bytes).toString("base64url");
}

/**
 * Senhas e o segredo do servidor.
 *
 * O hash de senha é um HMAC-SHA256 com sal próprio de cada senha e o segredo do servidor como chave
 * (formato `v1.<sal>.<hash>`). Como o segredo entra na conta, criar ou trocar `AUTH_SECRET` invalidaria
 * todas as senhas de uma vez. Para isso não acontecer, a CONFERÊNCIA aceita, nesta ordem:
 *   1. o segredo atual (`AUTH_SECRET`, ou o padrão de desenvolvimento quando ele não existe);
 *   2. segredos anteriores listados em `AUTH_SECRET_ANTERIOR` (separados por vírgula) — só para rodízio;
 *   3. o padrão de desenvolvimento, com o qual as senhas foram gravadas enquanto `AUTH_SECRET` não existia.
 * A GRAVAÇÃO usa sempre o segredo atual. No login, uma senha conferida por um segredo antigo é regravada
 * com o atual (ver `senhaPrecisaRegravar`).
 *
 * Atenção: depois que `AUTH_SECRET` existir, ele não pode ser apagado nem trocado sem listar o valor
 * antigo em `AUTH_SECRET_ANTERIOR` — senão as senhas gravadas com ele deixam de conferir.
 */
const SEGREDO_LEGADO_SENHAS = "nkway-segredo-local-dev-troque-em-producao";

function segredosParaConferirSenha(): string[] {
  const anteriores = (process.env.AUTH_SECRET_ANTERIOR || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set([segredo(), ...anteriores, SEGREDO_LEGADO_SENHAS]));
}

function hmacSenha(senha: string, salt: string, chave: string): string {
  return createHmac("sha256", `${salt}:${chave}`).update(senha).digest("hex");
}

function mesmoHash(calculado: string, armazenado: string): boolean {
  const a = Buffer.from(calculado);
  const b = Buffer.from(armazenado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Grava a senha com o segredo ATUAL do servidor (formato `v1.<sal>.<hash>`). */
export function hashSenha(senha: string): string {
  const salt = randomBytes(16).toString("hex");
  return `v1.${salt}.${hmacSenha(senha, salt, segredo())}`;
}

/** Confere a senha com o segredo atual e, se preciso, com os anteriores (ver comentário acima). */
export function confereSenha(senha: string, armazenada: string): boolean {
  if (armazenada.startsWith("scrypt$")) return conferirScrypt(senha, armazenada);
  const [, salt, hash] = (armazenada || "").split(".");
  if (!salt || !hash) return false;
  let confere = false;
  for (const chave of segredosParaConferirSenha()) {
    if (mesmoHash(hmacSenha(senha, salt, chave), hash)) confere = true;
  }
  return confere;
}

/**
 * `true` quando a senha confere, mas foi gravada com um segredo que não é o atual.
 * Quem chama deve regravar com `hashSenha(senha)`. Nunca devolve `true` para senha errada.
 */
export function senhaPrecisaRegravar(senha: string, armazenada: string): boolean {
  if (armazenada.startsWith("scrypt$")) return false;
  const [, salt, hash] = (armazenada || "").split(".");
  if (!salt || !hash) return false;
  if (mesmoHash(hmacSenha(senha, salt, segredo()), hash)) return false;
  return confereSenha(senha, armazenada);
}
