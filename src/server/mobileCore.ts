/**
 * NKWAY — Núcleo server-side da API mobile (Etapa 1: fundação somente leitura).
 *
 * Regra de ouro: o app NUNCA conecta no PostgreSQL. Ele fala com estas rotas no mesmo
 * Next/Vercel, que reutilizam os núcleos existentes (Drizzle, `confereSenha`, bloqueio da
 * plataforma, matriz de permissões, auditoria). O tenant vem SEMPRE do token assinado,
 * nunca da URL. Nada de schema novo, RLS ou segredo no cliente.
 *
 * Etapa 1 entrega: login por token, sessão/permissões e sync do catálogo (produtos com
 * delta por `atualizado_em`, clientes completos e config do PDV sanitizada). Escritas
 * (vendas/caixa) ficam para as etapas seguintes, reaproveitando os mesmos núcleos.
 */
import { and, asc, desc, eq, getTableColumns, gte } from "drizzle-orm";
import { db } from "@/db";
import { assinaturas, clientes, empresas, pdvConfigs, produtoApresentacoes, produtos, usuarios } from "@/db/schema";
import { confereSenha, hashSenha, senhaPrecisaRegravar } from "@/lib/session";
import { ENV_DEV_EMAILS, bloqueioVigente, lerBloqueio, temAcessoPlataforma } from "@/lib/plataforma";
import { normalizarPerfil, permissoesDoPerfil, rotuloPerfil, type PermissaoAcao } from "@/lib/permissoes";
import { PDV_IMPRESSAO_PADRAO, sanitizarConfigPdvImpressao, type PdvImpressaoConfig } from "@/lib/pdvImpressao";
import { bearerDeAuthorization, lerTokenMobile } from "@/lib/sessao";
import { registrarAuditoria } from "@/server/auditoria";
import { nivelAcesso, type AcessoMobile } from "@/lib/acesso";

type Empresa = typeof empresas.$inferSelect;
type Usuario = typeof usuarios.$inferSelect;

export type ContextoMobile = {
  empresa: Empresa;
  usuario: Usuario;
  empresaId: string;
  plataforma: boolean;
  bloqueada: boolean;
  somenteLeitura: boolean;
  permissoes: PermissaoAcao[];
  acesso: AcessoMobile;
};

/** DTO seguro do usuário: NUNCA expõe `senhaHash`. */
export function dtoUsuario(u: Usuario) {
  return {
    id: u.id,
    nome: u.nome,
    email: u.email,
    papel: u.papel,
    perfil: normalizarPerfil(u.papel),
    perfilRotulo: rotuloPerfil(u.papel),
    permissoes: permissoesDoPerfil(u.papel),
  };
}

/** DTO seguro da empresa: NUNCA expõe o JSONB `fiscal` (CSC, certificado, bloqueio). */
export function dtoEmpresa(e: Empresa) {
  return {
    id: e.id,
    nome: e.nome,
    nomeFantasia: e.nomeFantasia,
    cnpj: e.cnpj,
    uf: e.uf,
    municipio: e.municipio,
    plano: e.plano,
    regime: e.regime,
    porte: e.porte,
  };
}

/** Resolve o tenant a partir do bearer. Espelha as decisões de `contexto()` (ativo + bloqueio). */
export async function contextoMobile(request: Request): Promise<ContextoMobile | null> {
  const token = bearerDeAuthorization(request.headers.get("authorization"));
  const sessao = lerTokenMobile(token);
  if (!sessao) return null;
  const [empresa] = await db.select().from(empresas).where(eq(empresas.id, sessao.empresaId)).limit(1);
  if (!empresa) return null;
  const [usuario] = await db
    .select()
    .from(usuarios)
    .where(and(eq(usuarios.id, sessao.usuarioId), eq(usuarios.empresaId, sessao.empresaId)))
    .limit(1);
  if (!usuario || usuario.ativo === false) return null;
  const plataforma = temAcessoPlataforma(usuario, process.env[ENV_DEV_EMAILS]);
  const vigente = bloqueioVigente(lerBloqueio(empresa.fiscal), new Date());
  const cadastroMobile = Boolean((empresa.fiscal as Record<string, unknown> | null)?.mobileCadastro);
  const [assinatura] = cadastroMobile ? await db.select({ status: assinaturas.status }).from(assinaturas).where(eq(assinaturas.empresaId, empresa.id)).orderBy(desc(assinaturas.createdAt)).limit(1) : [];
  const acesso = nivelAcesso({ trialUntil: empresa.trialUntil, cadastroMobile, assinaturaStatus: assinatura?.status });
  return {
    empresa,
    usuario,
    empresaId: empresa.id,
    plataforma,
    bloqueada: (acesso.bloqueada || (vigente.ativo && vigente.modo === "total")) && !plataforma,
    somenteLeitura: (acesso.somenteLeitura || (vigente.ativo && vigente.modo === "leitura")) && !plataforma,
    acesso,
    permissoes: permissoesDoPerfil(usuario.papel),
  };
}

export type ResultadoLogin = { ok: true; usuario: Usuario } | { ok: false; erro: string };

/** Mesma validação do `entrar` web (e-mail normalizado, `confereSenha`, ativo), sem criar cookie. */
export async function autenticarMobile(bruto: unknown): Promise<ResultadoLogin> {
  const input = (bruto ?? {}) as { email?: unknown; senha?: unknown };
  const email = String(input.email ?? "").trim().toLowerCase();
  const senha = String(input.senha ?? "");
  if (!email || !senha) return { ok: false, erro: "Informe e-mail e senha." };
  const [usuario] = await db.select().from(usuarios).where(eq(usuarios.email, email)).limit(1);
  if (!usuario || !confereSenha(senha, usuario.senhaHash)) return { ok: false, erro: "E-mail ou senha não conferem." };
  if (usuario.ativo === false) return { ok: false, erro: "Este usuário está desativado. Solicite a reativação ao administrador da empresa." };
  // Mesmo cuidado do login web: senha gravada com um segredo antigo é regravada com o atual.
  if (senhaPrecisaRegravar(senha, usuario.senhaHash)) {
    try {
      await db.update(usuarios).set({ senhaHash: hashSenha(senha) }).where(eq(usuarios.id, usuario.id));
    } catch {
      /* mantém o hash anterior */
    }
  }
  return { ok: true, usuario };
}

/** Auditoria do login mobile (origem app). Nunca derruba o login se a trilha falhar. */
export async function registrarLoginMobile(usuario: Usuario): Promise<void> {
  await registrarAuditoria({
    empresaId: usuario.empresaId,
    usuario,
    acao: "auth.login_mobile",
    entidade: "usuario",
    registroId: usuario.id,
    resumo: `Login no app mobile por ${usuario.nome} (${usuario.email})`,
  }).catch(() => undefined);
}

/** Item de catálogo para o app: só o necessário para vender. SEM custo, margem, lucro ou alíquotas. */
export type MobileProduto = {
  id: string;
  nome: string;
  sku: string;
  gtin: string;
  categoria: string;
  marca: string;
  unidade: string;
  preco: number;
  estoque: number;
  estoqueMin: number;
  pesavel: boolean;
  ativo: boolean;
  cardapio: boolean;
  imagemVersao: string | null;
  validade: string;
  localizacao: string;
  atualizadoEm: string;
};

export type MobileCliente = {
  id: string;
  nome: string;
  documento: string;
  email: string;
  telefone: string;
  cidade: string;
  uf: string;
  limiteCredito: number;
  condicaoPadrao: string;
};

export type SyncMobile = {
  produtos: MobileProduto[];
  removidos: string[];
  cardapioIds: string[];
  clientes: MobileCliente[];
  config: PdvImpressaoConfig;
  servidorEm: string;
  cursor: string;
  full: boolean;
};

const N = (v: unknown, dec = 2) => {
  const f = 10 ** dec;
  return Math.round((Number(v ?? 0) + Number.EPSILON) * f) / f;
};
const isoDia = (d: Date | string | null | undefined) => (d ? (typeof d === "string" ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10)) : "");

async function configPdv(empresaId: string): Promise<PdvImpressaoConfig> {
  try {
    const [linha] = await db.select({ dados: pdvConfigs.dados }).from(pdvConfigs).where(eq(pdvConfigs.empresaId, empresaId)).limit(1);
    return linha ? sanitizarConfigPdvImpressao(linha.dados) : { ...PDV_IMPRESSAO_PADRAO };
  } catch {
    return { ...PDV_IMPRESSAO_PADRAO };
  }
}

/**
 * Sync do catálogo por empresa.
 * - produtos: delta inclusivo por `atualizado_em` ou completo; desativados do delta saem do cache.
 * - cardápio: lista integral de IDs ativos marcados, inclusive em delta (cobre exclusão física).
 * - clientes: sempre completos (`nk_cliente` ainda não tem coluna de atualização — limitação
 *   declarada; uma coluna aditiva poderá entrar em etapa futura, sem tocar no legado).
 * - config: sanitizada, sem segredos.
 * O `cursor` devolvido é o maior `atualizado_em` visto (hora do banco), para o próximo delta.
 */
export async function syncMobile(empresaId: string, opts: { cursor?: string | null; full?: boolean } = {}): Promise<SyncMobile> {
  const cursorData = opts.cursor && !Number.isNaN(Date.parse(opts.cursor)) ? new Date(opts.cursor) : null;
  const usarDelta = opts.full !== true && cursorData !== null;
  const full = !usarDelta;

  const linhasProdutos = await db
    .select({ ...getTableColumns(produtos), cardapio: produtoApresentacoes.cardapio, imagemVersao: produtoApresentacoes.imagemVersao })
    .from(produtos)
    .leftJoin(produtoApresentacoes, eq(produtoApresentacoes.produtoId, produtos.id))
    .where(and(eq(produtos.empresaId, empresaId), usarDelta && cursorData ? gte(produtos.atualizadoEm, cursorData) : eq(produtos.ativo, true)))
    .orderBy(asc(produtos.nome));

  const produtosDto = linhasProdutos.filter((p) => p.ativo).map<MobileProduto>((p) => ({
    id: p.id,
    nome: p.nome,
    sku: p.sku,
    gtin: p.gtin,
    categoria: p.categoria,
    marca: p.marca,
    unidade: p.unidade,
    preco: N(p.preco, 4),
    estoque: N(p.estoque, 3),
    estoqueMin: N(p.estoqueMin, 3),
    pesavel: p.pesavel,
    ativo: p.ativo,
    cardapio: p.cardapio === true,
    imagemVersao: p.imagemVersao,
    validade: isoDia(p.validade),
    localizacao: p.localizacao,
    atualizadoEm: p.atualizadoEm ? new Date(p.atualizadoEm).toISOString() : "",
  }));
  const removidos = linhasProdutos.filter((p) => !p.ativo).map((p) => p.id);
  const cardapioIds = full ? produtosDto.filter((p) => p.cardapio).map((p) => p.id)
    : (await db.select({ id: produtos.id }).from(produtoApresentacoes)
      .innerJoin(produtos, eq(produtos.id, produtoApresentacoes.produtoId))
      .where(and(eq(produtos.empresaId, empresaId), eq(produtos.ativo, true), eq(produtoApresentacoes.cardapio, true)))).map(({ id }) => id);

  const linhasClientes = await db.select().from(clientes).where(eq(clientes.empresaId, empresaId)).orderBy(asc(clientes.nome));
  const clientesDto = linhasClientes.map<MobileCliente>((c) => ({
    id: c.id,
    nome: c.nome,
    documento: c.documento,
    email: c.email ?? "",
    telefone: c.telefone ?? "",
    cidade: c.cidade ?? "",
    uf: c.uf ?? "",
    limiteCredito: N(c.limiteCredito, 2),
    condicaoPadrao: c.condicaoPadrao,
  }));

  const servidorEm = new Date().toISOString();
  const maior = linhasProdutos.reduce((acc, p) => {
    const data = p.atualizadoEm?.toISOString() ?? "";
    return data > acc ? data : acc;
  }, "");
  const cursor = maior || (opts.cursor ?? servidorEm);

  return { produtos: produtosDto, removidos, cardapioIds, clientes: clientesDto, config: await configPdv(empresaId), servidorEm, cursor, full };
}
