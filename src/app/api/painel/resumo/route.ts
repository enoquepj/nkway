import { ApiError, json, responderErro } from "@/lib/api";
import { contexto } from "@/lib/session";
import { sessaoTecnica } from "@/lib/tecnica";
import { obterPrecificacaoPublica } from "@/server/precificacaoPublica";
export const dynamic = "force-dynamic";
export async function GET() { try { const c = await contexto(); if (!c && !await sessaoTecnica()) throw new ApiError("Sessão expirada. Entre novamente.", 401); return json({ ok: true, precificacao: await obterPrecificacaoPublica(), e7: { cadastro: true, assinatura: true, acesso: "trial 14 → carência 3 → leitura 30 → bloqueado" }, e8: { contratosAlteradosAutomaticamente: 0, reajuste: "aceite_explicito" } }); } catch (e) { return responderErro(e); } }
