export const PLANO_APP = { id: "app", nome: "NKWAY Vendas", valor: 59.9, descontoAnualPct: 20 } as const;
export const DECISOES = { D1: { trialDias: 14, carenciaDias: 3, leituraDias: 30 }, D2: "nova_versao_somente_novos_contratos", D3: "reajuste_individual_com_aceite" } as const;
export function planoMobile(valor: unknown): string { const p = String(valor ?? "").trim().toLowerCase(); if (["app", "android", "mobile", "app_only", "vendas"].includes(p)) return "app"; return p || "app"; }
export function planoPagoMobile(plano: string): boolean { return ["app", "me", "loja_mais"].includes(plano); }
