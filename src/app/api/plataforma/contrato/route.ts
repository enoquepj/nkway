import { CONTRATO_MAX_BYTES } from "@/lib/contratoDigital";
import { anexarContratoEmpresa } from "@/server/plataformaContratos";
import { exigirPlataforma } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const resposta = (corpo: unknown, status = 200) => Response.json(corpo, { status, headers: SEM_CACHE });

/**
 * Envia o contrato assinado (multipart). Exige `plataforma.contratos` no servidor.
 * Campos: empresaId, arquivo (PDF/P7S/P7M/XML até 4 MB) e, opcionais, tipoAssinatura, assinadoEm, signatarios,
 * vigenciaInicio, vigenciaFim, observacao, permitirSemAssinatura.
 */
export async function POST(req: Request) {
  try {
    const c = await exigirPlataforma("plataforma.contratos");
    const declarado = Number(req.headers.get("content-length") ?? 0);
    if (declarado > CONTRATO_MAX_BYTES + 200_000) return resposta({ ok: false, erro: "Arquivo grande demais (máximo 4 MB)." }, 413);
    const form = await req.formData();
    const empresaId = String(form.get("empresaId") ?? "");
    if (!UUID.test(empresaId)) return resposta({ ok: false, erro: "Empresa inválida." }, 400);
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File)) return resposta({ ok: false, erro: "Selecione o arquivo do contrato." }, 400);
    if (arquivo.size > CONTRATO_MAX_BYTES) return resposta({ ok: false, erro: "Arquivo grande demais (máximo 4 MB)." }, 413);
    const meta = Object.fromEntries(["tipoAssinatura", "assinadoEm", "signatarios", "vigenciaInicio", "vigenciaFim", "observacao", "permitirSemAssinatura"].map((k) => [k, form.get(k) ?? ""]));
    const r = await anexarContratoEmpresa(
      { id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId },
      empresaId,
      { nome: arquivo.name, bytes: Buffer.from(await arquivo.arrayBuffer()) },
      meta,
    );
    return resposta(r, r.ok ? 200 : 422);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falha ao anexar.";
    return resposta({ ok: false, erro: msg.slice(0, 300) }, msg.startsWith("Sessão") ? 401 : msg === "Acesso negado." ? 403 : 500);
  }
}
