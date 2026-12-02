import { ApiError, json, responderErro } from "@/lib/api";
import { contexto } from "@/lib/session";
import { sessaoTecnica } from "@/lib/tecnica";
import { autotesteE7E8 } from "@/server/autotesteE7E8";
export const dynamic = "force-dynamic";
export async function GET() { try { if (!await contexto() && !await sessaoTecnica()) throw new ApiError("Sessão expirada. Entre novamente.", 401); return json(await autotesteE7E8()); } catch (e) { return responderErro(e); } }
