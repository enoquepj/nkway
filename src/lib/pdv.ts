/** Aceita o contrato atual e envelopes compatíveis sem alterar a semântica do PDV. */
export function normalizarCorpoPdv(bruto: unknown): Record<string, unknown> {
  if (Array.isArray(bruto)) return bruto.length === 1 && bruto[0] && typeof bruto[0] === "object" ? bruto[0] as Record<string, unknown> : {};
  if (!bruto || typeof bruto !== "object") return {};
  const b = bruto as Record<string, unknown>;
  const interno = b.venda ?? b.caixa ?? b.operacao ?? b.dados ?? b.payload;
  return interno && typeof interno === "object" && !Array.isArray(interno) ? { ...interno as Record<string, unknown>, ...(b.idFila ? { idFila: b.idFila } : {}) } : b;
}
export function normalizarLotePdv(bruto: unknown): Record<string, unknown>[] { if (Array.isArray(bruto)) return bruto.filter((i): i is Record<string, unknown> => Boolean(i && typeof i === "object" && !Array.isArray(i))); const item = normalizarCorpoPdv(bruto); return Object.keys(item).length ? [item] : []; }
