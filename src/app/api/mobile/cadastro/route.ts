import { json, lerJson, responderErro } from "@/lib/api";
import { cadastrarMobile } from "@/server/mobileCadastro";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(request: Request) { try { return json(await cadastrarMobile(await lerJson(request)), 201); } catch (erro) { return responderErro(erro); } }
