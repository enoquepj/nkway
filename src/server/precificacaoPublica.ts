import { PLANO_APP } from "@/lib/plano";
import { obterPrecoAssinaturaVigente } from "@/server/assinaturaPrecos";
export async function obterPrecificacaoPublica() { try { const p = await obterPrecoAssinaturaVigente("app"); return { vigente: { planoId: p.planoId, precoId: p.id, valor: p.precoMensal, descontoAnualPct: p.descontoAnualPct }, fonte: "catalogo" }; } catch { return { vigente: { planoId: PLANO_APP.id, precoId: null, valor: PLANO_APP.valor, descontoAnualPct: PLANO_APP.descontoAnualPct }, fonte: "fallback" }; } }
