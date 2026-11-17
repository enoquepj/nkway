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
import { dataBR, moeda, planoById } from "@/lib/dominio";
import { temPermissao, type PermissaoPlataforma } from "@/lib/permissoes";

/* ------------------------------------------------------------------ constantes */

export const MOTIVO_BLOQUEIO_MIN = 10;
export const MOTIVO_BLOQUEIO_MAX = 400;
export const MAX_HISTORICO_BLOQUEIO = 20;
/** Variável opcional (Vercel): e-mails que podem entrar na área técnica, separados por vírgula. */
export const ENV_DEV_EMAILS = "NKWAY_DEV_EMAILS";
export const MENSAGEM_EMPRESA_BLOQUEADA =
  "Acesso suspenso por pendência financeira. Regularize o pagamento da assinatura ou fale com o suporte.";
export const MENSAGEM_SOMENTE_LEITURA =
  "Conta em modo somente leitura por pendência financeira: você pode consultar e exportar seus dados, mas vendas e alterações estão suspensas até a regularização.";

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

/** total = painel e PDV fechados · leitura = painel só para consultar e exportar, PDV fechado */
export type ModoBloqueio = "total" | "leitura";
export const AGENDAMENTO_MAX_DIAS = 90;

export type AgendamentoBloqueio = { modo: ModoBloqueio; em: string; motivo: string; porNome: string; porUsuarioId: string; criadoEm: string };

export type EventoBloqueio = {
  acao: "bloqueou" | "desbloqueou" | "agendou" | "cancelou_agendamento";
  modo?: ModoBloqueio;
  motivo: string;
  em: string;
  porNome: string;
  porUsuarioId: string;
};

export type BloqueioEmpresa = {
  ativo: boolean;
  /** modo do bloqueio manual vigente (dados antigos, sem o campo, são "total") */
  modo: ModoBloqueio;
  /** bloqueio programado: passa a valer sozinho no início do dia `em` (sem rotina agendada) */
  agendado: AgendamentoBloqueio | null;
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
  modo: "total",
  agendado: null,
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
      const acao = (["bloqueou", "desbloqueou", "agendou", "cancelou_agendamento"] as const).find((a) => a === o.acao) ?? null;
      if (!acao) return null;
      return { acao, modo: o.modo === "leitura" ? "leitura" : o.modo === "total" ? "total" : undefined, motivo: texto(o.motivo), em: texto(o.em, 40), porNome: texto(o.porNome, 120), porUsuarioId: texto(o.porUsuarioId, 60) };
    })
    .filter((e): e is EventoBloqueio => e !== null)
    .slice(0, MAX_HISTORICO_BLOQUEIO);
  const ag = objeto(bruto.agendado);
  const agEm = ag ? parseDataFlex(ag.em) : null;
  const agendado: AgendamentoBloqueio | null =
    ag && agEm
      ? { modo: ag.modo === "leitura" ? "leitura" : "total", em: agEm, motivo: texto(ag.motivo), porNome: texto(ag.porNome, 120), porUsuarioId: texto(ag.porUsuarioId, 60), criadoEm: texto(ag.criadoEm, 40) }
      : null;
  return {
    ativo: bruto.ativo === true,
    modo: bruto.modo === "leitura" ? "leitura" : "total",
    agendado,
    motivo: texto(bruto.motivo),
    desde: bruto.desde ? texto(bruto.desde, 40) : null,
    porNome: texto(bruto.porNome, 120),
    porUsuarioId: texto(bruto.porUsuarioId, 60),
    desbloqueadoEm: bruto.desbloqueadoEm ? texto(bruto.desbloqueadoEm, 40) : null,
    historico,
  };
}

/** Bloqueio em vigor AGORA: manual ativo ou agendado cuja data já chegou (o mais restritivo vence). */
export function bloqueioVigente(b: BloqueioEmpresa, agora: Date = new Date()): { ativo: boolean; modo: ModoBloqueio; origem: "manual" | "agendado" | null } {
  const chegou = Boolean(b.agendado && hojeISO(agora) >= b.agendado.em);
  if (b.ativo) {
    if (chegou && b.agendado?.modo === "total" && b.modo === "leitura") return { ativo: true, modo: "total", origem: "agendado" };
    return { ativo: true, modo: b.modo, origem: "manual" };
  }
  if (chegou && b.agendado) return { ativo: true, modo: b.agendado.modo, origem: "agendado" };
  return { ativo: false, modo: "total", origem: null };
}

export function empresaBloqueada(fiscal: unknown, agora: Date = new Date()): boolean {
  return bloqueioVigente(lerBloqueio(fiscal), agora).ativo;
}

/** Agendamento: de amanhã até 90 dias à frente. */
export function validarAgendamento(em: unknown, hoje: string): { ok: true; em: string } | { ok: false; erro: string } {
  const data = parseDataFlex(em);
  const d = diasAte(data, hoje);
  if (!data || d === null) return { ok: false, erro: "Informe a data em que o bloqueio deve começar." };
  if (d < 1) return { ok: false, erro: "O agendamento deve ser a partir de amanhã (para bloquear hoje, bloqueie direto)." };
  if (d > AGENDAMENTO_MAX_DIAS) return { ok: false, erro: `O agendamento pode ir no máximo ${AGENDAMENTO_MAX_DIAS} dias à frente.` };
  return { ok: true, em: data };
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
  modo?: ModoBloqueio;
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
  const modo: ModoBloqueio = m.modo === "leitura" ? "leitura" : "total";
  if (acao === "bloquear") evento.modo = modo;
  const historico = [evento, ...atual.historico].slice(0, MAX_HISTORICO_BLOQUEIO);
  if (acao === "bloquear") {
    // bloquear agora cancela qualquer agendamento pendente (o bloqueio manual já vale)
    return { ativo: true, modo, agendado: null, motivo: m.motivo, desde: em, porNome: evento.porNome, porUsuarioId: evento.porUsuarioId, desbloqueadoEm: null, historico };
  }
  return { ...atual, ativo: false, agendado: null, desbloqueadoEm: em, historico };
}

/** Bloquear: livre se não há bloqueio; se está em leitura, só para ESCALAR para total. */
export const podeBloquear = (atual: BloqueioEmpresa, modo: ModoBloqueio = "total") => !atual.ativo || (atual.modo === "leitura" && modo === "total");
export const podeDesbloquear = (atual: BloqueioEmpresa, agora: Date = new Date()) => bloqueioVigente(atual, agora).ativo;

/** Programa (ou cancela) um bloqueio futuro. Não liga o bloqueio agora; o histórico registra quem e por quê. */
export function montarAgendamento(
  atual: BloqueioEmpresa,
  acao: "agendar" | "cancelar",
  m: { motivo: string; porNome: string; porUsuarioId: string; agora: Date; modo?: ModoBloqueio; em?: string },
): BloqueioEmpresa {
  const instante = m.agora.toISOString();
  const modo: ModoBloqueio = m.modo === "leitura" ? "leitura" : "total";
  const evento: EventoBloqueio = {
    acao: acao === "agendar" ? "agendou" : "cancelou_agendamento",
    ...(acao === "agendar" ? { modo } : {}),
    motivo: acao === "agendar" ? `${m.motivo} (a partir de ${m.em})` : m.motivo,
    em: instante,
    porNome: texto(m.porNome, 120),
    porUsuarioId: texto(m.porUsuarioId, 60),
  };
  const historico = [evento, ...atual.historico].slice(0, MAX_HISTORICO_BLOQUEIO);
  if (acao === "cancelar") return { ...atual, agendado: null, historico };
  return { ...atual, agendado: { modo, em: m.em ?? "", motivo: m.motivo, porNome: evento.porNome, porUsuarioId: evento.porUsuarioId, criadoEm: instante }, historico };
}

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
  /** empresas que não devem ser apontadas (ex.: cortesia vigente) */
  ignorar?: ReadonlySet<string>,
): EmpresaDemonstracao[] {
  const comAtiva = new Set(assinaturas.filter((a) => a.status === "ativa").map((a) => a.empresaId));
  const ultimoStatus = new Map<string, string>();
  for (const a of assinaturas) if (!ultimoStatus.has(a.empresaId)) ultimoStatus.set(a.empresaId, a.status);
  const saida: EmpresaDemonstracao[] = [];
  for (const e of empresas) {
    const cfg = planoById(e.plano);
    if (!(cfg.preco > 0)) continue;
    if (comAtiva.has(e.id)) continue;
    if (ignorar?.has(e.id)) continue;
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

export type SituacaoEmpresa = "bloqueada" | "em_atraso" | "cortesia" | "demonstracao" | "ativa" | "gratuita";

/** Situação comercial para a lista de empresas (a mais grave vence). */
export function situacaoEmpresa(p: { bloqueada: boolean; emAtraso: boolean; demonstracao: boolean; temAssinaturaAtiva: boolean; cortesia?: boolean }): SituacaoEmpresa {
  if (p.bloqueada) return "bloqueada";
  if (p.emAtraso) return "em_atraso";
  if (p.cortesia) return "cortesia";
  if (p.demonstracao) return "demonstracao";
  if (p.temAssinaturaAtiva) return "ativa";
  return "gratuita";
}

/* =====================================================================
 * ETAPA A — gestão: fila de ação, aging, filtros, cobrança em 1 clique,
 * séries e CSV seguro. Tudo puro (sem banco): o servidor só alimenta.
 * ===================================================================== */

/** Data civil flexível → AAAA-MM-DD. Aceita ISO (com ou sem hora) e DD/MM/AAAA. Lixo → null. */
export function parseDataFlex(valor: unknown): string | null {
  const s = String(valor ?? "").trim();
  if (!s) return null;
  const ok = (a: string, m: string, d: string) => {
    const mes = Number(m);
    const dia = Number(d);
    return mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31 ? `${a}-${m}-${d}` : null;
  };
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return ok(m[1], m[2], m[3]);
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return ok(m[3], m[2], m[1]);
  return null;
}

/** Dias de `hoje` até a data (negativo = já passou). Inválida → null. */
export function diasAte(data: string | null | undefined, hoje: string): number | null {
  if (!data) return null;
  const a = diaUtc(data);
  const b = diaUtc(hoje);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((a - b) / MS_DIA);
}

/** Dias corridos desde um instante ISO até `agora` (≥ 0). Inválido → null. */
export function diasDesde(instante: string | null | undefined, agora: Date): number | null {
  if (!instante) return null;
  const t = new Date(instante).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((agora.getTime() - t) / MS_DIA));
}

/* ---------- aging da inadimplência ---------- */

export const FAIXAS_ATRASO: { id: string; rotulo: string; de: number; ate: number }[] = [
  { id: "1-7", rotulo: "1 a 7 dias", de: 1, ate: 7 },
  { id: "8-15", rotulo: "8 a 15 dias", de: 8, ate: 15 },
  { id: "16-30", rotulo: "16 a 30 dias", de: 16, ate: 30 },
  { id: "31+", rotulo: "Mais de 30 dias", de: 31, ate: Number.POSITIVE_INFINITY },
];

export type FaixaAging = { id: string; rotulo: string; valor: number; faturas: number; empresas: number };

/** Receita em risco por faixa de atraso. Fatura marcada `vencida` com data futura conta como 1 dia. */
export function calcularAging(faturas: FaturaFin[], hoje: string): FaixaAging[] {
  const acum = FAIXAS_ATRASO.map((f) => ({ ...f, valor: 0, faturas: 0, empresas: new Set<string>() }));
  for (const f of faturas) {
    if (!faturaEmAtraso(f, hoje)) continue;
    const dias = Math.max(1, diasDeAtraso(f.vencimento, hoje));
    const faixa = acum.find((a) => dias >= a.de && dias <= a.ate);
    if (!faixa) continue;
    faixa.valor += Math.max(0, numeroSeguro(f.valor));
    faixa.faturas += 1;
    faixa.empresas.add(f.empresaId);
  }
  return acum.map((a) => ({ id: a.id, rotulo: a.rotulo, valor: r2(a.valor), faturas: a.faturas, empresas: a.empresas.size }));
}

/* ---------- cobrança em 1 clique (WhatsApp / e-mail) ---------- */

/** Telefone brasileiro → só dígitos com DDI 55 (12 ou 13 dígitos). Fora do padrão → null. */
export function normalizarTelefoneBR(valor: unknown): string | null {
  let d = String(valor ?? "").replace(/\D+/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) return d;
  d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return null;
}

export function linkWhatsapp(telefone: unknown, texto: string): string | null {
  const n = normalizarTelefoneBR(telefone);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(String(texto ?? "").slice(0, 1500))}`;
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function emailValido(valor: unknown): boolean {
  return EMAIL_RE.test(String(valor ?? "").trim());
}

export function linkEmail(email: unknown, assunto: string, corpo: string): string | null {
  const e = String(email ?? "").trim();
  if (!EMAIL_RE.test(e)) return null;
  return `mailto:${e}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(String(corpo ?? "").slice(0, 1500))}`;
}

export type FaturaMensagem = { numero: number; competencia: string; valor: number; vencimento: string; diasAtraso: number; checkoutUrl?: string };

/** Mensagem de cobrança pronta (tom cordial). Só inclui link `https`. Nunca inclui dados do certificado, senha ou motivo interno. */
export function mensagemCobranca(p: { empresa: string; faturas: FaturaMensagem[] }): string {
  const linhas = p.faturas.map((f) => {
    const situacao = f.diasAtraso > 0 ? `vencida há ${f.diasAtraso} dia${f.diasAtraso === 1 ? "" : "s"} (venc. ${dataBR(f.vencimento)})` : `vence em ${dataBR(f.vencimento)}`;
    return `• Fatura ${f.numero}${f.competencia ? ` (${f.competencia})` : ""}: ${moeda(f.valor)} — ${situacao}`;
  });
  const links = p.faturas.map((f) => f.checkoutUrl).filter((u): u is string => Boolean(u && /^https:\/\//i.test(u)));
  const partes = [
    `Olá, ${p.empresa}! Aqui é da equipe NKWAY.`,
    p.faturas.length === 1 ? "Identificamos uma fatura em aberto:" : `Identificamos ${p.faturas.length} faturas em aberto:`,
    ...linhas,
  ];
  if (links.length) partes.push(`Para regularizar: ${links[0]}`);
  partes.push("Se já pagou, desconsidere esta mensagem e nos envie o comprovante. Qualquer dúvida, é só responder por aqui.");
  return partes.join("\n");
}

/* ---------- fila "Para agir hoje" ---------- */

export type TipoFila =
  | "atraso"
  | "promessa"
  | "promessa_vencida"
  | "vence_hoje"
  | "teste_acabando"
  | "teste_encerrado"
  | "certificado"
  | "bloqueada_longa"
  | "sem_atividade"
  | "nunca_usou"
  | "contrato";

export type Gravidade = "alta" | "media" | "baixa";

export type EntradaFila = {
  id: string;
  nome: string;
  propria: boolean;
  bloqueada: boolean;
  bloqueadaDesde: string | null;
  diasAtraso: number;
  valorEmAberto: number;
  /** promessa de pagamento vigente (Etapa B); null quando não há */
  promessaAte: string | null;
  trialAte: string | null;
  planoPago: boolean;
  temAssinaturaAtiva: boolean;
  cortesiaAte?: string | null;
  proximaFatura: { vencimento: string; valor: number } | null;
  certificadoValidade: string | null;
  ultimaAtividade: string | null;
  criadaEm: string | null;
  /** instante do último contato registrado na linha do tempo (Etapa B) */
  ultimoContato?: string | null;
  /** situação do contrato vigente (Etapa C); nulo = quem consulta não tem permissão para ver contratos */
  contratoSituacao?: "nenhum" | "ok" | "sem_assinatura" | "vencido" | null;
  contratoDias?: number | null;
};

export type ItemFila = { chave: string; empresaId: string; empresaNome: string; tipo: TipoFila; gravidade: Gravidade; titulo: string; detalhe: string; peso: number };

const ORDEM_GRAVIDADE: Record<Gravidade, number> = { alta: 0, media: 1, baixa: 2 };

/** Monta a fila de trabalho do dia. A empresa-sede nunca entra. Promessa de pagamento vigente rebaixa o atraso. */
export function montarFila(entradas: EntradaFila[], hoje: string, agora: Date): ItemFila[] {
  const itens: ItemFila[] = [];
  const add = (e: EntradaFila, tipo: TipoFila, gravidade: Gravidade, titulo: string, detalhe: string, peso: number) =>
    itens.push({ chave: `${e.id}:${tipo}`, empresaId: e.id, empresaNome: e.nome, tipo, gravidade, titulo, detalhe, peso });

  for (const e of entradas) {
    if (e.propria) continue;
    const emCortesia = Boolean(e.cortesiaAte && diasAte(e.cortesiaAte, hoje) !== null && (diasAte(e.cortesiaAte, hoje) as number) >= 0);

    if (e.diasAtraso > 0) {
      const dPromessa = diasAte(e.promessaAte, hoje);
      if (e.promessaAte && dPromessa !== null && dPromessa >= 0) {
        add(e, "promessa", "baixa", "Promessa de pagamento", `Prometeu pagar até ${dataBR(e.promessaAte)} · ${moeda(e.valorEmAberto)} em aberto`, e.valorEmAberto);
      } else if (e.promessaAte && dPromessa !== null && dPromessa < 0) {
        add(e, "promessa_vencida", "alta", "Promessa de pagamento vencida", `Prometeu até ${dataBR(e.promessaAte)} e segue ${e.diasAtraso} d em atraso · ${moeda(e.valorEmAberto)}`, 1000 + e.valorEmAberto);
      } else {
        const g: Gravidade = e.diasAtraso >= 15 ? "alta" : e.diasAtraso >= 7 ? "media" : "baixa";
        const dContato = diasDesde(e.ultimoContato, agora);
        const contato = dContato === null ? " · sem contato registrado" : ` · último contato há ${dContato} d`;
        add(e, "atraso", g, `Atraso de ${e.diasAtraso} dia${e.diasAtraso === 1 ? "" : "s"}`, `${moeda(e.valorEmAberto)} em aberto${e.bloqueada ? " · já bloqueada" : ""}${contato}`, e.diasAtraso * 10 + e.valorEmAberto / 100);
      }
    } else if (e.proximaFatura && diasAte(e.proximaFatura.vencimento, hoje) === 0) {
      add(e, "vence_hoje", "media", "Fatura vence hoje", `${moeda(e.proximaFatura.valor)} vencem hoje`, e.proximaFatura.valor);
    }

    if (e.planoPago && !e.temAssinaturaAtiva && !emCortesia && !e.bloqueada) {
      const d = diasAte(e.trialAte, hoje);
      if (d !== null && d >= 0 && d <= 3) add(e, "teste_acabando", d <= 1 ? "alta" : "media", `Teste acaba ${d === 0 ? "hoje" : `em ${d} dia${d === 1 ? "" : "s"}`}`, "Plano pago sem assinatura ativa", 100 - d);
      else if (d !== null && d < 0) add(e, "teste_encerrado", "media", `Teste encerrado há ${Math.abs(d)} dia${Math.abs(d) === 1 ? "" : "s"}`, "Segue usando sem assinatura ativa", Math.abs(d));
    }

    const dCert = diasAte(parseDataFlex(e.certificadoValidade), hoje);
    if (dCert !== null && dCert <= 15) {
      add(e, "certificado", dCert <= 7 ? "alta" : "media", dCert < 0 ? `Certificado A1 vencido há ${Math.abs(dCert)} d` : `Certificado A1 vence em ${dCert} d`, "Sem certificado válido não há emissão fiscal nem DF-e", 50 - dCert);
    }

    if (e.bloqueada) {
      const dBloq = diasDesde(e.bloqueadaDesde, agora);
      if (dBloq !== null && dBloq >= 30) add(e, "bloqueada_longa", "media", `Bloqueada há ${dBloq} dias`, "Decidir: reativar, negociar ou encerrar", dBloq);
    }

    if (e.temAssinaturaAtiva && e.contratoSituacao && !e.bloqueada) {
      const dc = e.contratoDias ?? null;
      if (e.contratoSituacao === "nenhum") add(e, "contrato", "baixa", "Sem contrato anexado", "Assinante ativo sem contrato assinado arquivado", 5);
      else if (e.contratoSituacao === "sem_assinatura") add(e, "contrato", "media", "Contrato sem assinatura digital", "O arquivo anexado não tem assinatura detectada", 20);
      else if (e.contratoSituacao === "vencido") add(e, "contrato", "alta", `Contrato vencido${dc !== null ? ` há ${Math.abs(dc)} d` : ""}`, "Renovar o contrato ou arquivá-lo", 60);
      else if (dc !== null && dc <= 30) add(e, "contrato", "media", `Contrato vence em ${dc} d`, "Combinar a renovação", 40 - dc);
    }

    if (e.temAssinaturaAtiva) {
      const dAtiv = diasDesde(e.ultimaAtividade, agora);
      const dCriada = diasDesde(e.criadaEm, agora);
      if (dAtiv !== null && dAtiv >= 30) add(e, "sem_atividade", "media", `Sem atividade há ${dAtiv} dias`, "Assinante pagando e sem usar: risco de cancelamento", dAtiv);
      else if (!e.ultimaAtividade && dCriada !== null && dCriada >= 7) add(e, "nunca_usou", "baixa", "Nunca usou o sistema", `Cadastrada há ${dCriada} dias`, dCriada);
    }
  }
  return itens.sort((a, b) => ORDEM_GRAVIDADE[a.gravidade] - ORDEM_GRAVIDADE[b.gravidade] || b.peso - a.peso || a.empresaNome.localeCompare(b.empresaNome));
}

/* ---------- busca e filtros ---------- */

export type FiltrosEmpresas = {
  busca: string;
  situacoes: string[];
  planos: string[];
  ufs: string[];
  /** 'ativas7' (atividade nos últimos 7 d) · 'inativas30' (sem atividade há 30+ d) · 'nunca' (nunca usou) */
  uso: string[];
  certificadoVencendo: boolean;
  ambiente: "" | "1" | "2";
  etiquetas: string[];
  /** situação do contrato: nenhum · ok · sem_assinatura · vencido */
  contratos: string[];
};

export const FILTROS_VAZIOS: FiltrosEmpresas = { busca: "", situacoes: [], planos: [], ufs: [], uso: [], certificadoVencendo: false, ambiente: "", etiquetas: [], contratos: [] };

export type LinhaFiltro = {
  nome: string;
  cnpj: string;
  email: string;
  telefone: string;
  situacao: string;
  planoId: string;
  uf: string;
  ultimaAtividade: string | null;
  certificadoDias: number | null;
  ambiente: string | null;
  etiquetas?: string[];
  contrato?: string | null;
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function filtrarEmpresas<T extends LinhaFiltro>(linhas: T[], f: FiltrosEmpresas, agora: Date): T[] {
  const termo = semAcento(f.busca.trim());
  const digitos = f.busca.replace(/\D+/g, "");
  return linhas.filter((l) => {
    if (termo) {
      const texto = semAcento(`${l.nome} ${l.email}`);
      const casaTexto = texto.includes(termo);
      const casaDigitos = digitos.length >= 3 && (l.cnpj.replace(/\D+/g, "").includes(digitos) || l.telefone.replace(/\D+/g, "").includes(digitos));
      if (!casaTexto && !casaDigitos) return false;
    }
    if (f.situacoes.length && !f.situacoes.includes(l.situacao)) return false;
    if (f.planos.length && !f.planos.includes(l.planoId)) return false;
    if (f.ufs.length && !f.ufs.includes(l.uf)) return false;
    if (f.uso.length) {
      const d = diasDesde(l.ultimaAtividade, agora);
      const casa = f.uso.some((u) => (u === "ativas7" ? d !== null && d <= 7 : u === "inativas30" ? d !== null && d >= 30 : u === "nunca" ? d === null : false));
      if (!casa) return false;
    }
    if (f.certificadoVencendo && !(l.certificadoDias !== null && l.certificadoDias <= 15)) return false;
    if (f.ambiente && l.ambiente !== f.ambiente) return false;
    if (f.etiquetas.length && !f.etiquetas.some((t) => (l.etiquetas ?? []).includes(t))) return false;
    if (f.contratos.length && !f.contratos.includes(l.contrato ?? "")) return false;
    return true;
  });
}

/* ---------- séries para os gráficos ---------- */

function mesesAte(hoje: string, qtd: number): string[] {
  const [a, m] = hoje.split("-").map(Number);
  const saida: string[] = [];
  for (let i = qtd - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(a, m - 1 - i, 1));
    saida.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return saida;
}

/** Receita RECEBIDA por mês (faturas pagas) — não é MRR histórico. */
export function receitaPorMes(pagas: { valor: number; pagoEm: string }[], hoje: string, meses = 12): { mes: string; valor: number; qtd: number }[] {
  const base = mesesAte(hoje, meses).map((mes) => ({ mes, valor: 0, qtd: 0 }));
  for (const p of pagas) {
    const mes = String(p.pagoEm ?? "").slice(0, 7);
    const alvo = base.find((b) => b.mes === mes);
    if (alvo) {
      alvo.valor += Math.max(0, numeroSeguro(p.valor));
      alvo.qtd += 1;
    }
  }
  return base.map((b) => ({ ...b, valor: r2(b.valor) }));
}

export function novasPorMes(criadas: (string | null)[], hoje: string, meses = 12): { mes: string; qtd: number }[] {
  const base = mesesAte(hoje, meses).map((mes) => ({ mes, qtd: 0 }));
  for (const c of criadas) {
    const alvo = base.find((b) => b.mes === String(c ?? "").slice(0, 7));
    if (alvo) alvo.qtd += 1;
  }
  return base;
}

export function distribuicaoPorPlano(empresas: { planoId: string; planoNome: string }[]): { planoId: string; planoNome: string; qtd: number }[] {
  const mapa = new Map<string, { planoId: string; planoNome: string; qtd: number }>();
  for (const e of empresas) {
    const atual = mapa.get(e.planoId) ?? { planoId: e.planoId, planoNome: e.planoNome, qtd: 0 };
    atual.qtd += 1;
    mapa.set(e.planoId, atual);
  }
  return [...mapa.values()].sort((a, b) => b.qtd - a.qtd);
}

/* ---------- CSV seguro ---------- */

/** Célula de CSV: aspas duplicadas e neutralização de fórmulas (=, +, -, @) para planilhas. */
export function celulaCsv(valor: string | number | null | undefined): string {
  let s = valor === null || valor === undefined ? "" : typeof valor === "number" ? String(valor).replace(".", ",") : String(valor);
  if (typeof valor === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** CSV com BOM e separador `;` (Excel pt-BR). */
export function montarCsv(colunas: string[], linhas: (string | number | null | undefined)[][]): string {
  const corpo = [colunas.map(celulaCsv).join(";"), ...linhas.map((l) => l.map(celulaCsv).join(";"))];
  return `\uFEFF${corpo.join("\r\n")}`;
}

/* =====================================================================
 * ETAPA B — linha do tempo, promessa de pagamento, prorrogar teste,
 * cortesia, etiquetas e responsável. Validação pura (o servidor grava).
 * ===================================================================== */

export const CANAIS_CONTATO = ["whatsapp", "email", "telefone", "presencial", "outro"] as const;
export const RESULTADOS_CONTATO = ["atendeu", "nao_atendeu", "prometeu_pagar", "recusou", "sem_retorno"] as const;
export type TipoEventoUsuario = "nota" | "contato" | "promessa";
export const TEXTO_EVENTO_MIN = 3;
export const TEXTO_EVENTO_MAX = 1000;
export const PROMESSA_MAX_DIAS = 60;
export const TESTE_MAX_PRORROGACAO_DIAS = 30;
export const TESTE_MAX_TOTAL_DIAS = 90;
export const CORTESIA_MAX_DIAS = 365;
export const ETIQUETAS_MAX = 8;

const limparTexto = (v: unknown, max: number) =>
  String(v ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export type EventoValido = { tipo: TipoEventoUsuario; texto: string; canal: string; resultado: string; promessaAte: string | null };

/** Nota, contato ou promessa de pagamento. Promessa exige data entre hoje e hoje + 60 dias. */
export function validarEvento(bruto: unknown, hoje: string): { ok: true; evento: EventoValido } | { ok: false; erro: string } {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const tipo = String(o.tipo ?? "");
  if (tipo !== "nota" && tipo !== "contato" && tipo !== "promessa") return { ok: false, erro: "Escolha o tipo: nota, contato ou promessa de pagamento." };
  const texto = limparTexto(o.texto, TEXTO_EVENTO_MAX + 1);
  if (texto.length < TEXTO_EVENTO_MIN) return { ok: false, erro: `Escreva pelo menos ${TEXTO_EVENTO_MIN} caracteres.` };
  if (texto.length > TEXTO_EVENTO_MAX) return { ok: false, erro: `O texto deve ter no máximo ${TEXTO_EVENTO_MAX} caracteres.` };
  if (tipo === "nota") return { ok: true, evento: { tipo, texto, canal: "", resultado: "", promessaAte: null } };
  if (tipo === "contato") {
    const canal = String(o.canal ?? "");
    if (!(CANAIS_CONTATO as readonly string[]).includes(canal)) return { ok: false, erro: "Informe o canal do contato (WhatsApp, e-mail, telefone, presencial ou outro)." };
    const resultado = String(o.resultado ?? "");
    if (resultado && !(RESULTADOS_CONTATO as readonly string[]).includes(resultado)) return { ok: false, erro: "Resultado do contato inválido." };
    return { ok: true, evento: { tipo, texto, canal, resultado, promessaAte: null } };
  }
  const data = parseDataFlex(o.promessaAte);
  const d = diasAte(data, hoje);
  if (!data || d === null) return { ok: false, erro: "Informe até quando o cliente prometeu pagar." };
  if (d < 0) return { ok: false, erro: "A data prometida não pode estar no passado." };
  if (d > PROMESSA_MAX_DIAS) return { ok: false, erro: `A promessa pode ir no máximo até ${PROMESSA_MAX_DIAS} dias à frente.` };
  return { ok: true, evento: { tipo, texto, canal: "", resultado: "", promessaAte: data } };
}

/** Etiquetas: minúsculas, sem espaços (viram "-"), 2–24 caracteres, sem repetição, no máximo 8. Aceita lista ou texto com vírgulas. */
export function sanitizarEtiquetas(bruto: unknown): string[] {
  const itens = Array.isArray(bruto) ? bruto : String(bruto ?? "").split(/[,;\n]+/);
  const saida: string[] = [];
  for (const item of itens) {
    const t = limparTexto(item, 60)
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9\u00e0-\u00fc_-]/g, "")
      .replace(/^-+|-+$/g, "");
    if (t.length >= 2 && t.length <= 24 && !saida.includes(t)) saida.push(t);
    if (saida.length >= ETIQUETAS_MAX) break;
  }
  return saida;
}

export const sanitizarResponsavel = (v: unknown) => limparTexto(v, 80);

/** Novo fim do teste: parte do maior entre o fim atual e agora; nunca passa de 90 dias a partir de agora. */
export function calcularNovoTeste(atual: Date | string | null, dias: unknown, agora: Date): { ok: true; de: string | null; para: string; dias: number } | { ok: false; erro: string } {
  const n = Math.trunc(Number(dias));
  if (!Number.isFinite(n) || n < 1 || n > TESTE_MAX_PRORROGACAO_DIAS) return { ok: false, erro: `Informe de 1 a ${TESTE_MAX_PRORROGACAO_DIAS} dias.` };
  const atualMs = atual ? new Date(atual).getTime() : NaN;
  const base = Number.isFinite(atualMs) && atualMs > agora.getTime() ? atualMs : agora.getTime();
  const paraMs = base + n * MS_DIA;
  if (paraMs > agora.getTime() + TESTE_MAX_TOTAL_DIAS * MS_DIA) return { ok: false, erro: `O teste não pode passar de ${TESTE_MAX_TOTAL_DIAS} dias a partir de hoje.` };
  return { ok: true, de: Number.isFinite(atualMs) ? new Date(atualMs).toISOString() : null, para: new Date(paraMs).toISOString(), dias: n };
}

export const cortesiaVigente = (ate: string | null | undefined, hoje: string): boolean => {
  const d = diasAte(parseDataFlex(ate), hoje);
  return d !== null && d >= 0;
};

/** `ate` nulo remove a cortesia; ambos exigem motivo. Concessão: de amanhã até 365 dias. */
export function validarCortesia(bruto: unknown, hoje: string): { ok: true; ate: string | null; motivo: string } | { ok: false; erro: string } {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const motivo = validarMotivoBloqueio(o.motivo);
  if (!motivo.ok) return motivo;
  if (o.ate === null || o.ate === undefined || o.ate === "") return { ok: true, ate: null, motivo: motivo.motivo };
  const ate = parseDataFlex(o.ate);
  const d = diasAte(ate, hoje);
  if (!ate || d === null) return { ok: false, erro: "Informe a data final da cortesia." };
  if (d < 1) return { ok: false, erro: "A cortesia deve terminar a partir de amanhã." };
  if (d > CORTESIA_MAX_DIAS) return { ok: false, erro: `A cortesia pode durar no máximo ${CORTESIA_MAX_DIAS} dias.` };
  return { ok: true, ate, motivo: motivo.motivo };
}

export type RetratoMrr = { dia: string; mrr: number; ativas: number; vencido: number };

/** Variação do MRR entre o primeiro e o último retrato (em R$ e %). Sem base → null. */
export function variacaoMrr(serie: RetratoMrr[]): { absoluta: number; percentual: number | null } | null {
  if (serie.length < 2) return null;
  const a = serie[0].mrr;
  const b = serie[serie.length - 1].mrr;
  return { absoluta: r2(b - a), percentual: a > 0 ? Math.round(((b - a) / a) * 1000) / 10 : null };
}
