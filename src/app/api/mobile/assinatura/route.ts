import { ApiError, json, lerJson, responderErro } from "@/lib/api";
import { contextoMobile } from "@/server/mobileCore";
import { assinaturaMobile, contratarMobile } from "@/server/mobileAssinatura";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: Request) { try { const c = await contextoMobile(request); if (!c) throw new ApiError("Sessão expirada. Entre novamente.", 401); return json(await assinaturaMobile(c)); } catch (e) { return responderErro(e); } }
export async function POST(request: Request) { try { const c = await contextoMobile(request); if (!c) throw new ApiError("Sessão expirada. Entre novamente.", 401); return json(await contratarMobile(c, await lerJson(request))); } catch (e) { return responderErro(e); } }
