import { ApiError, json, lerJson, responderErro } from "@/lib/api";
import { exigirTecnica } from "@/lib/tecnica";
import { proporReajusteCore } from "@/server/reajustesCore";
import { carregarPainelNegociacaoAssinaturas } from "@/server/assinaturaReajustes";
export const dynamic = "force-dynamic";
export async function GET() { try { await exigirTecnica(); const p = await carregarPainelNegociacaoAssinaturas(); return json({ ok: true, reajustes: p.reajustes }); } catch (e) { return responderErro(e); } }
export async function POST(request: Request) { try { const s = await exigirTecnica(); const b = await lerJson(request); const r = await proporReajusteCore(s.autor, { assinaturaId: String(b.assinaturaId ?? ""), valorProposto: b.valorProposto as string | number, motivo: String(b.motivo ?? "") }); if (!r.ok) throw new ApiError(r.erro, 400); return json(r, 201); } catch (e) { return responderErro(e); } }
