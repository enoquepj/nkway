import { ApiError, json, lerJson, responderErro } from "@/lib/api";
import { exigirTecnica } from "@/lib/tecnica";
import { criarNovaVersao } from "@/server/precificacao";
import { listarHistoricoPrecosAssinatura, listarPrecosAssinaturaVigentes } from "@/server/assinaturaPrecos";
export const dynamic = "force-dynamic";
export async function GET() { try { await exigirTecnica(); const [vigente, historico] = await Promise.all([listarPrecosAssinaturaVigentes(), listarHistoricoPrecosAssinatura()]); return json({ ok: true, vigente, historico, contratosAlteradosAutomaticamente: 0 }); } catch (e) { return responderErro(e); } }
export async function POST(request: Request) { try { const s = await exigirTecnica(); const r = await criarNovaVersao(s.autor, await lerJson(request)); if (!r.ok) throw new ApiError(r.erro, 400); return json(r, 201); } catch (e) { return responderErro(e); } }
