import { PERMISSOES_LEITURA, rotuloPerfil, temPermissao, type PermissaoAcao, type PermissaoPlataforma } from "@/lib/permissoes";
import { MENSAGEM_EMPRESA_BLOQUEADA, MENSAGEM_SOMENTE_LEITURA } from "@/lib/plataforma";
import { contexto } from "@/lib/session";

/** todo action de escrita resolve o tenant pela sessão — nunca pelo cliente */
export async function tenant() {
  const c = await contexto();
  if (!c) throw new Error("Sessão expirada ou usuário inativo. Entre novamente.");
  // Empresa bloqueada por falta de pagamento: nenhuma escrita passa (uma aba antiga do PDV não segue vendendo).
  if (c.bloqueada) throw new Error(MENSAGEM_EMPRESA_BLOQUEADA);
  // Somente leitura: ações sem permissão declarada são tratadas como escrita e recusadas.
  if (c.somenteLeitura) throw new Error(MENSAGEM_SOMENTE_LEITURA);
  return c;
}

/**
 * Valida no backend se o usuário autenticado possui a permissão exigida pela ação.
 * Em modo somente leitura só passam as ações de `PERMISSOES_LEITURA` (consultar e exportar).
 */
export async function exigirPermissao(acao: PermissaoAcao) {
  const c = await contexto();
  if (!c) throw new Error("Sessão expirada ou usuário inativo. Entre novamente.");
  if (c.bloqueada) throw new Error(MENSAGEM_EMPRESA_BLOQUEADA);
  if (c.somenteLeitura && !PERMISSOES_LEITURA.includes(acao)) throw new Error(MENSAGEM_SOMENTE_LEITURA);
  if (!temPermissao(c.usuario.papel, acao)) {
    throw new Error(`Acesso negado: o perfil ${rotuloPerfil(c.usuario.papel)} não possui permissão para esta ação (${acao}).`);
  }
  return c;
}

/**
 * Área técnica da plataforma: exige perfil interno `desenvolvedor` (+ lista `NKWAY_DEV_EMAILS`, se definida).
 * Usa `contexto()` direto — a equipe da plataforma não é afetada por bloqueio de empresa.
 * A mensagem de negação é genérica de propósito (não revela que a área existe).
 */
export async function exigirPlataforma(acao: PermissaoPlataforma) {
  const c = await contexto();
  if (!c) throw new Error("Sessão expirada ou usuário inativo. Entre novamente.");
  if (!c.plataforma || !temPermissao(c.usuario.papel, acao)) throw new Error("Acesso negado.");
  return c;
}

/**
 * Leitura tolerante de campos vindos do cliente.
 * Server action pode receber `undefined` quando o corpo chega fora do formato esperado —
 * `input.email.trim()` viraria TypeError 500 sem stack útil no navegador.
 */
export const texto = (v: unknown): string => String(v ?? "").trim();

/** número tolerante: aceita "1.234,56", 1234 e null → 0 */
export function numero(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = Number(String(v ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/** booleano tolerante */
export const logico = (v: unknown): boolean => v === true || v === "true" || v === 1;

/** parâmetro string tolerante: ações como `trocarSenha(nova: string)` podem receber null */
export const cadeia = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Garante que o corpo da ação seja um objeto (mesmo quando o cliente envia `null`).
 * `const input = corpo(bruto)` na primeira linha da ação resolve o 500 silencioso.
 */
export function corpo<T extends object>(bruto: unknown): T {
  return bruto && typeof bruto === "object" ? (bruto as T) : ({} as T);
}

export function comoErro(e: unknown): { ok: false; erro: string } {
  const msg = e instanceof Error ? e.message : String(e);
  return { ok: false, erro: msg.slice(0, 300) };
}
