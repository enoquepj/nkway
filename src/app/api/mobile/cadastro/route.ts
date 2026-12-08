import { json, lerJson, responderErro } from "@/lib/api";
import { consumoRate, ipDe, MENSAGEM_RATE_LIMIT } from "@/lib/rateLimit";
import { cadastrarMobile } from "@/server/mobileCadastro";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(request: Request) { try { const consumo = consumoRate(`cadastro:${ipDe(request.headers)}`, 5, 60_000); if (!consumo.permitido) return json({ ok: false, erro: MENSAGEM_RATE_LIMIT }, 429); return json(await cadastrarMobile(await lerJson(request)), 201); } catch (erro) { return responderErro(erro); } }
