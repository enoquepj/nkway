/**
 * NKWAY — Auditoria de Caixa: regras puras da situação de homologação de um turno.
 *
 * Migradas, sem mudar a lógica, da antiga tela `/dashboard/auditoria-caixa` (extinta) para a tela única
 * `/caixa`. Módulo sem Next e sem banco: o servidor só alimenta as quebras; a decisão é toda daqui.
 * Nada aqui toca em valor ESPERADO de turno aberto (sigilo do fechamento cego).
 */

export type QuebraCaixaView = {
  id: string;
  valorDiferenca: number;
  /** FALTA | SOBRA */
  tipo: string;
  justificativa: string;
  homologadoPorUsuarioId: string | null;
  homologadoEm: string | null;
};

export type SessaoParaAuditoria = {
  status: string;
  diferencaTotal: number;
  diferencas?: Record<string, number> | null;
  statusAprovacao?: string | null;
};

export type CodigoAuditoria = "aberto" | "ok" | "pendente" | "sem_homologacao" | "homologado";
export type SituacaoAuditoria = { codigo: CodigoAuditoria; rotulo: string; tom: "ok" | "alerta" | "erro" | "info" };

const CENTAVO = 0.01;

/** Turno FECHADO com diferença no total ou em qualquer forma (divergências compensadas contam). */
export function sessaoTemDivergencia(s: SessaoParaAuditoria): boolean {
  return (
    s.status === "fechado" &&
    (Math.abs(Number(s.diferencaTotal) || 0) >= CENTAVO || Object.values(s.diferencas ?? {}).some((v) => Math.abs(Number(v) || 0) >= CENTAVO))
  );
}

export const quebrasPendentes = (quebras: QuebraCaixaView[]) => quebras.filter((q) => !q.homologadoPorUsuarioId);

/** Divergiu, mas não há nenhum registro de quebra nem homologação (turno antigo ou ajuste): revisar à mão. */
export function semHomologacaoRegistrada(s: SessaoParaAuditoria, quebras: QuebraCaixaView[]): boolean {
  return sessaoTemDivergencia(s) && quebras.length === 0 && s.statusAprovacao !== "homologado";
}

/**
 * Situação de auditoria — mesma regra da tela antiga:
 *  pendente = alguma quebra sem homologação OU status_aprovacao "pendente";
 *  sem_homologacao = divergiu sem registro de quebra; homologado = há quebras e todas homologadas; senão OK.
 * Turno aberto não tem situação de auditoria ("aberto").
 */
export function situacaoAuditoria(s: SessaoParaAuditoria, quebras: QuebraCaixaView[]): SituacaoAuditoria {
  if (s.status !== "fechado") return { codigo: "aberto", rotulo: "Em andamento", tom: "info" };
  const pendente = quebras.some((q) => !q.homologadoPorUsuarioId) || s.statusAprovacao === "pendente";
  if (pendente) return { codigo: "pendente", rotulo: "DIVERGE · pendente", tom: "erro" };
  if (semHomologacaoRegistrada(s, quebras)) return { codigo: "sem_homologacao", rotulo: "DIVERGE · sem homologação", tom: "alerta" };
  if (quebras.length > 0) return { codigo: "homologado", rotulo: "DIVERGE · homologado", tom: "alerta" };
  return { codigo: "ok", rotulo: "OK", tom: "ok" };
}

/** Texto do botão e da janela de PIN para a primeira quebra pendente do turno. */
export function rotuloQuebra(q: Pick<QuebraCaixaView, "tipo" | "valorDiferenca">, numeroTurno: number, moeda: (n: number) => string): string {
  return `${q.tipo} de ${moeda(q.valorDiferenca)} no Caixa #${numeroTurno}`;
}
