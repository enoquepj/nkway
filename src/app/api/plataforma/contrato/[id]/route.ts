import { baixarContratoPorId } from "@/server/plataformaContratos";
import { exigirPlataforma } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const erro = (mensagem: string, status: number) => Response.json({ ok: false, erro: mensagem }, { status, headers: { "Cache-Control": "no-store, private" } });

/** Baixa o contrato decifrado (sempre como anexo, sem deixar o navegador interpretar). Exige `plataforma.contratos`; registra o download na auditoria. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const c = await exigirPlataforma("plataforma.contratos");
    const { id } = await params;
    if (!UUID.test(id)) return erro("Contrato inválido.", 400);
    const r = await baixarContratoPorId({ id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId }, id);
    if (!r.ok) return erro(r.erro, r.erro.startsWith("Contrato não") ? 404 : 500);
    const ascii = r.arquivo.nome.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return new Response(new Uint8Array(r.arquivo.bytes), {
      headers: {
        "Content-Type": r.arquivo.mime,
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(r.arquivo.nome)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store, private",
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falha ao baixar.";
    return erro(msg.slice(0, 300), msg.startsWith("Sessão") ? 401 : msg === "Acesso negado." ? 403 : 500);
  }
}
