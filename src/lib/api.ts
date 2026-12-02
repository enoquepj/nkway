export class ApiError extends Error {
  constructor(message: string, public status = 400, public campo?: string) { super(message); this.name = "ApiError"; }
}
export const headersJson = { "Cache-Control": "no-store, private", "Content-Type": "application/json; charset=utf-8" };
export function json(dados: unknown, status = 200) { return Response.json(dados, { status, headers: headersJson }); }
export function responderErro(erro: unknown) {
  if (erro instanceof ApiError) return json({ ok: false, erro: erro.message, ...(erro.campo ? { campo: erro.campo } : {}) }, erro.status);
  console.error("[nkway/api]", erro instanceof Error ? erro.message : "Erro interno");
  return json({ ok: false, erro: "Não foi possível concluir a operação. Tente novamente." }, 500);
}
export async function lerJson(request: Request): Promise<Record<string, unknown>> {
  const tipo = request.headers.get("content-type") || "";
  if (tipo && !tipo.includes("application/json")) throw new ApiError("Envie os dados em JSON.", 415);
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("objeto");
    return body as Record<string, unknown>;
  } catch { throw new ApiError("Corpo JSON inválido. Envie um objeto válido.", 400); }
}
export const texto = (valor: unknown, max = 200) => String(valor ?? "").trim().slice(0, max);
