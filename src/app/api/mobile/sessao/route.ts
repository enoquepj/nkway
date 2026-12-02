import { contextoMobile, dtoEmpresa, dtoUsuario } from "@/server/mobileCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };

/**
 * GET /api/mobile/sessao — valida o bearer e devolve o contexto atual (usuário, empresa,
 * permissões e situação de bloqueio). O app chama ao abrir para confirmar o token.
 */
export async function GET(request: Request) {
  try {
    const c = await contextoMobile(request);
    if (!c) return Response.json({ ok: false, erro: "Sessão expirada. Entre novamente." }, { status: 401, headers: SEM_CACHE });
    return Response.json(
      { ok: true, usuario: dtoUsuario(c.usuario), empresa: dtoEmpresa(c.empresa), permissoes: c.permissoes, bloqueada: c.bloqueada, somenteLeitura: c.somenteLeitura, acesso: c.acesso },
      { headers: SEM_CACHE },
    );
  } catch (e) {
    console.error("[mobile/sessao] falha", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível validar a sessão." }, { status: 500, headers: SEM_CACHE });
  }
}
