/**
 * NKWAY — Área técnica da plataforma (`/plataforma`): regras puras.
 *
 * Módulo sem Next, sem banco e sem I/O, compartilhado entre servidor, interface e testes.
 * Cobre: bloqueio por falta de pagamento (gravado em `nk_empresa.fiscal.bloqueio`, JSONB já existente —
 * sem migração), acesso do perfil interno `desenvolvedor`, financeiro (MRR, vencido em risco, pendente),
 * assinaturas em atraso e modo demonstração.
 *
 * Esta área é invisível ao contratante: nada daqui é exposto às telas da empresa, e o texto interno do
 * motivo do bloqueio nunca é mostrado na tela de bloqueio do cliente.
 */
import { planoById } from "@/lib/dominio";
import { temPermissao, type PermissaoPlataforma } from "@/lib/permissoes";

/* ------------------------------------------------------------------ constantes */

export const MOTIVO_BLOQUEIO_MIN = 10;
export const MOTIVO_BLOQUEIO_MAX = 400;
export const MAX_HISTORICO_BLOQUEIO = 20;
/** Variável opcional (Vercel): e-mails que podem entrar na área técnica, separados por vírgula. */
export const ENV_DEV_EMAILS = "NKWAY_DEV_EMAILS";
export const MENSAGEM_EMPRESA_BLOQUEADA =
  "Acesso suspenso por pendência financeira. Regularize o pagamento da assinatura ou fale com o suporte.";

const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const numeroSeguro = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

/* ------------------------------------------------------------------ acesso */

/** Interpreta `NKWAY_DEV_EMAILS`: separadores vírgula/ponto e vírgula/espaço, minúsculas, sem duplicados. */
export function listaEmailsDev(valor: string | null | undefined): string[] {
  const itens = String(valor ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(itens)];
}

/**
 * Sem lista (variável ausente/vazia) → sem restrição de e-mail (vale só o perfil).
 * Com lista → só os e-mails listados. Lista com conteúdo sem nenhum e-mail válido não libera ninguém.
 */
export function emailPermitidoPlataforma(email: string | null | undefined, lista: string | null | undefined): boolean {
  if (!String(lista ?? "").trim()) return true;
  const alvo = String(email ?? "").trim().toLowerCase();
  if (!alvo) return false;
  return listaEmailsDev(lista).includes(alvo);
}

/** Perfil `desenvolvedor` + e-mail permitido (quando a lista existe) + permissão `plataforma.*`. */
export function temAcessoPlataforma(
  usuario: { papel?: string | null; email?: string | null } | null | undefined,
  lista?: string | null,
  acao: PermissaoPlataforma = "plataforma.ver",
): boolean {
  if (!usuario) return false;
  return temPermissao(usuario.papel, acao) && emailPermitidoPlataforma(usuario.email, lista);
}

/* ------------------------------------------------------------------ bloqueio */

export type EventoBloqueio = {
  acao: "bloqueou" | "desbloqueou";
  motivo: string;
  em: string;
  porNome: string;
  porUsuarioId: string;
};

export type BloqueioEmpresa = {
  ativo: boolean;
  /** motivo INTERNO do bloqueio vigente (não é exibido ao cliente) */
  motivo: string;
  desde: string | null;
  porNome: string;
  porUsuarioId: string;
  desbloqueadoEm: string | null;
  historico: EventoBloqueio[];
};

export const BLOQUEIO_VAZIO: BloqueioEmpresa = {
  ativo: false,
  motivo: "",
  desde: null,
  porNome: "",
  porUsuarioId: "",
  desbloqueadoEm: null,
  historico: [],
};

const texto = (v: unknown, max = 400) => String(v ?? "").slice(0, max);
const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Lê `fiscal.bloqueio` com tolerância total: qualquer lixo vira "não bloqueada". `ativo` exige `true` estrito. */
export function lerBloqueio(fiscal: unknown): BloqueioEmpresa {
  const bruto = objeto(objeto(fiscal)?.bloqueio);
  if (!bruto) return { ...BLOQUEIO_VAZIO, historico: [] };
  const historico = (Array.isArray(bruto.historico) ? bruto.historico : [])
    .map((e): EventoBloqueio | null => {
      const o = objeto(e);
      if (!o) return null;
      const acao = o.acao === "desbloqueou" ? "desbloqueou" : o.acao === "bloqueou" ? "bloqueou" : null;
      if (!acao) return null;
      return { acao, motivo: texto(o.motivo), em: texto(o.em, 40), porNome: texto(o.porNome, 120), porUsuarioId: texto(o.porUsuarioId, 60) };
    })
    .filter((e): e is EventoBloqueio => e !== null)
    .slice(0, MAX_HISTORICO_BLOQUEIO);
  return {
    ativo: bruto.ativo === true,
    motivo: texto(bruto.motivo),
    desde: bruto.desde ? texto(bruto.desde, 40) : null,
    porNome: texto(bruto.porNome, 120),
    porUsuarioId: texto(bruto.porUsuarioId, 60),
    desbloqueadoEm: bruto.desbloqueadoEm ? texto(bruto.desbloqueadoEm, 40) : null,
    historico,
  };
}

export function empresaBloqueada(fiscal: unknown): boolean {
  return lerBloqueio(fiscal).ativo;
}

export type ResultadoMotivo = { ok: true; motivo: string } | { ok: false; erro: string };

/** Motivo obrigatório (≥ 10 caracteres úteis, ≤ 400). Remove caracteres de controle e espaços repetidos. */
export function validarMotivoBloqueio(bruto: unknown): ResultadoMotivo {
  const limpo = String(bruto ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (limpo.length < MOTIVO_BLOQUEIO_MIN) {
    return { ok: false, erro: `Informe o motivo com pelo menos ${MOTIVO_BLOQUEIO_MIN} caracteres.` };
  }
  if (limpo.length > MOTIVO_BLOQUEIO_MAX) {
    return { ok: false, erro: `O motivo deve ter no máximo ${MOTIVO_BLOQUEIO_MAX} caracteres.` };
  }
  return { ok: true, motivo: limpo };
}

export type MudancaBloqueio = {
  motivo: string;
  porNome: string;
  porUsuarioId: string;
  agora: Date;
};

/** Novo estado de bloqueio. Não valida transição (use `podeBloquear`/`podeDesbloquear`). Nada é apagado: o histórico cresce. */
export function montarBloqueio(atual: BloqueioEmpresa, acao: "bloquear" | "desbloquear", m: MudancaBloqueio): BloqueioEmpresa {
  const em = m.agora.toISOString();
  const evento: EventoBloqueio = {
    acao: acao === "bloquear" ? "bloqueou" : "desbloqueou",
    motivo: m.motivo,
    em,
    porNome: texto(m.porNome, 120),
    porUsuarioId: texto(m.porUsuarioId, 60),
  };
  const historico = [evento, ...atual.historico].slice(0, MAX_HISTORICO_BLOQUEIO);
  if (acao === "bloquear") {
    return { ativo: true, motivo: m.motivo, desde: em, porNome: evento.porNome, porUsuarioId: evento.porUsuarioId, desbloqueadoEm: null, historico };
  }
  return { ...atual, ativo: false, desbloqueadoEm: em, historico };
}

export const podeBloquear = (atual: BloqueioEmpresa) => !atual.ativo;
export const podeDesbloquear = (atual: BloqueioEmpresa) => atual.ativo;

/* ------------------------------------------------------------------ financeiro */

export type AssinaturaFin = {
  id: string;
  empresaId: string;
  status: string;
  ciclo: string;
  valorCiclo: number;
  planoId: string;
  proximoVencimento: string;
};

export type FaturaFin = {
  id: string;
  empresaId: string;
  assinaturaId: string;
  numero: number;
  competencia: string;
  valor: number;
  status: string;
  vencimento: string;
};

/** Data civil de hoje (AAAA-MM-DD) no fuso do negócio (Rondônia). */
export function hojeISO(agora: Date = new Date(), fuso = "America/Porto_Velho"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

const MS_DIA = 86_400_000;
function diaUtc(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Dias corridos de atraso: 0 no dia do vencimento ou antes; 1 no dia seguinte. Data inválida → 0. */
export function diasDeAtraso(vencimento: string, hoje: string): number {
  const v = diaUtc(vencimento);
  const h = diaUtc(hoje);
  if (!Number.isFinite(v) || !Number.isFinite(h)) return 0;
  return Math.max(0, Math.round((h - v) / MS_DIA));
}

/** Em aberto E já vencida: marcada `vencida` ou `pendente` com vencimento anterior a hoje. Paga/cancelada/estornada nunca. */
export function faturaEmAtraso(f: Pick<FaturaFin, "status" | "vencimento">, hoje: string): boolean {
  if (f.status === "vencida") return true;
  return f.status === "pendente" && diasDeAtraso(f.vencimento, hoje) > 0;
}

/** Em aberto e ainda dentro do prazo. */
export function faturaAVencer(f: Pick<FaturaFin, "status" | "vencimento">, hoje: string): boolean {
  return f.status === "pendente" && diasDeAtraso(f.vencimento, hoje) === 0;
}

/** Valor mensal equivalente do ciclo (anual ÷ 12). */
export function valorMensal(valorCiclo: number, ciclo: string): number {
  const v = Math.max(0, numeroSeguro(valorCiclo));
  return r2(ciclo === "anual" ? v / 12 : v);
}

export type ResumoFinanceiro = {
  /** receita recorrente mensal: só assinaturas `ativa` */
  mrr: number;
  arr: number;
  assinaturasAtivas: number;
  /** valor de faturas em aberto já vencidas (receita em risco) */
  valorVencido: number;
  faturasVencidas: number;
  /** valor de faturas em aberto ainda no prazo */
  valorPendente: number;
  faturasPendentes: number;
  empresasEmAtraso: number;
};

export function calcularFinanceiro(assinaturas: AssinaturaFin[], faturas: FaturaFin[], hoje: string): ResumoFinanceiro {
  const ativas = assinaturas.filter((a) => a.status === "ativa");
  const mrr = r2(ativas.reduce((s, a) => s + valorMensal(a.valorCiclo, a.ciclo), 0));
  let valorVencido = 0;
  let faturasVencidas = 0;
  let valorPendente = 0;
  let faturasPendentes = 0;
  const empresas = new Set<string>();
  for (const f of faturas) {
    const valor = Math.max(0, numeroSeguro(f.valor));
    if (faturaEmAtraso(f, hoje)) {
      valorVencido += valor;
      faturasVencidas += 1;
      empresas.add(f.empresaId);
    } else if (faturaAVencer(f, hoje)) {
      valorPendente += valor;
      faturasPendentes += 1;
    }
  }
  return {
    mrr,
    arr: r2(mrr * 12),
    assinaturasAtivas: ativas.length,
    valorVencido: r2(valorVencido),
    faturasVencidas,
    valorPendente: r2(valorPendente),
    faturasPendentes,
    empresasEmAtraso: empresas.size,
  };
}

export type AtrasoAssinatura = {
  empresaId: string;
  assinaturaId: string;
  /** vencimento mais antigo em aberto */
  vencimento: string;
  diasAtraso: number;
  valorEmAberto: number;
  faturas: number;
};

/** Uma linha por assinatura com fatura(s) vencida(s): vencimento mais antigo, dias de atraso e valor em aberto. */
export function listarAtrasos(faturas: FaturaFin[], hoje: string): AtrasoAssinatura[] {
  const grupos = new Map<string, AtrasoAssinatura>();
  for (const f of faturas) {
    if (!faturaEmAtraso(f, hoje)) continue;
    const chave = `${f.empresaId}|${f.assinaturaId}`;
    const atual = grupos.get(chave);
    const valor = Math.max(0, numeroSeguro(f.valor));
    if (!atual) {
      grupos.set(chave, { empresaId: f.empresaId, assinaturaId: f.assinaturaId, vencimento: f.vencimento, diasAtraso: diasDeAtraso(f.vencimento, hoje), valorEmAberto: valor, faturas: 1 });
    } else {
      atual.valorEmAberto += valor;
      atual.faturas += 1;
      if (diaUtc(f.vencimento) < diaUtc(atual.vencimento)) atual.vencimento = f.vencimento;
      atual.diasAtraso = diasDeAtraso(atual.vencimento, hoje);
    }
  }
  return [...grupos.values()]
    .map((a) => ({ ...a, valorEmAberto: r2(a.valorEmAberto) }))
    .sort((a, b) => b.diasAtraso - a.diasAtraso || b.valorEmAberto - a.valorEmAberto);
}

/* ------------------------------------------------------------------ modo demonstração */

export type EmpresaPlano = { id: string; plano: string; trialUntil?: string | null };

export type EmpresaDemonstracao = {
  empresaId: string;
  planoId: string;
  planoNome: string;
  preco: number;
  trialUntil: string | null;
  /** status da assinatura mais recente (ou "nenhuma") */
  assinaturaStatus: string;
};

/** Plano PAGO (preço > 0) sem nenhuma assinatura `ativa`: a empresa está usando o sistema em modo demonstração. */
export function classificarDemonstracao(
  empresas: EmpresaPlano[],
  assinaturas: Pick<AssinaturaFin, "empresaId" | "status">[],
): EmpresaDemonstracao[] {
  const comAtiva = new Set(assinaturas.filter((a) => a.status === "ativa").map((a) => a.empresaId));
  const ultimoStatus = new Map<string, string>();
  for (const a of assinaturas) if (!ultimoStatus.has(a.empresaId)) ultimoStatus.set(a.empresaId, a.status);
  const saida: EmpresaDemonstracao[] = [];
  for (const e of empresas) {
    const cfg = planoById(e.plano);
    if (!(cfg.preco > 0)) continue;
    if (comAtiva.has(e.id)) continue;
    saida.push({
      empresaId: e.id,
      planoId: cfg.id,
      planoNome: cfg.nome,
      preco: cfg.preco,
      trialUntil: e.trialUntil ?? null,
      assinaturaStatus: ultimoStatus.get(e.id) ?? "nenhuma",
    });
  }
  return saida;
}

export type SituacaoEmpresa = "bloqueada" | "em_atraso" | "demonstracao" | "ativa" | "gratuita";

/** Situação comercial para a lista de empresas (a mais grave vence). */
export function situacaoEmpresa(p: { bloqueada: boolean; emAtraso: boolean; demonstracao: boolean; temAssinaturaAtiva: boolean }): SituacaoEmpresa {
  if (p.bloqueada) return "bloqueada";
  if (p.emAtraso) return "em_atraso";
  if (p.demonstracao) return "demonstracao";
  if (p.temAssinaturaAtiva) return "ativa";
  return "gratuita";
}
