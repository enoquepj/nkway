import { contextoMobile, syncMobile } from "@/server/mobileCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };

/**
 * GET /api/mobile/sync?cursor=<ISO>&full=1 — catálogo da empresa para o app.
 * Produtos ativos (delta por `atualizado_em` quando há cursor), clientes completos e
 * config do PDV sanitizada. Empresa bloqueada (total) não sincroniza. Tenant do token.
 */
export async function GET(request: Request) {
  try {
    const c = await contextoMobile(request);
    if (!c) return Response.json({ ok: false, erro: "Sessão expirada. Entre novamente." }, { status: 401, headers: SEM_CACHE });
    if (c.bloqueada) return Response.json({ ok: false, erro: "Empresa bloqueada. Regularize o pagamento para usar o app." }, { status: 403, headers: SEM_CACHE });
    const params = new URL(request.url).searchParams;
    const dados = await syncMobile(c.empresaId, { cursor: params.get("cursor"), full: params.get("full") === "1" });
    return Response.json({ ok: true, ...dados }, { headers: SEM_CACHE });
  } catch (e) {
    console.error("[mobile/sync] falha", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível sincronizar. Tente novamente." }, { status: 500, headers: SEM_CACHE });
  }
}
