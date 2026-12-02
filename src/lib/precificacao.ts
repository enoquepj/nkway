/** Regras puras E8; operações transacionais permanecem em src/server/precificacao.ts. */
export function snapshotContrato(valor: number, precoId: string | null, origem = "catalogo") { return { valor, precoId, origem }; }
export function contratosAlterados(antes: { valor: number; precoId: string | null }[], depois: { valor: number; precoId: string | null }[]) { return antes.reduce((n, a, i) => n + (a.valor !== depois[i]?.valor || a.precoId !== depois[i]?.precoId ? 1 : 0), 0); }
