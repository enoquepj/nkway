import { contextoMobile } from "@/server/mobileCore";
import { resumoMobile } from "@/server/mobileResumo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };

/**
 * GET /api/mobile/resumo — totais de vendas da loja (hoje, mês, ticket médio) e a situação do
 * caixa do operador, sem nenhum valor esperado. Empresa bloqueada (total) → 403. Tenant do token.
 */
export async function GET(request: Request) {
  try {
    const c = await contextoMobile(request);
    if (!c) return Response.json({ ok: false, erro: "Sessão expirada. Entre novamente." }, { status: 401, headers: SEM_CACHE });
    if (c.bloqueada) return Response.json({ ok: false, erro: "Empresa bloqueada. Regularize o pagamento para usar o app." }, { status: 403, headers: SEM_CACHE });
    return Response.json(await resumoMobile(c), { headers: SEM_CACHE });
  } catch (e) {
    console.error("[mobile/resumo] falha", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível carregar o resumo. Tente novamente." }, { status: 500, headers: SEM_CACHE });
  }
}
