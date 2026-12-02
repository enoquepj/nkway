import { json, responderErro } from "@/lib/api";
import { exigirTecnica } from "@/lib/tecnica";
import { carregarPainelNegociacaoAssinaturas } from "@/server/assinaturaReajustes";
export const dynamic = "force-dynamic";
export async function GET() { try { await exigirTecnica(); const dados = await carregarPainelNegociacaoAssinaturas(); return json({ ok: true, ...dados, licencasProtegidas: dados.assinaturas.length }); } catch (e) { return responderErro(e); } }
