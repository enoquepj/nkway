import { contextoMobile } from "@/server/mobileCore";
import { registrarVendaMobile } from "@/server/mobileVendas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };

/**
 * POST /api/mobile/vendas — registra DAV / venda sem nota / venda com NFC-e pelo app.
 * Mesmo núcleo e mesma idempotência (`idFila`) do PDV web. Tenant e permissão do token.
 * Corpo: { tipo, itens[], pagamentos[], clienteId?, clienteNome?, desconto?, frete?,
 *          modelo?, validade?, observacao?, idFila? }. Devolve o ResultadoVenda do web.
 */
export async function POST(request: Request) {
  const c = await contextoMobile(request);
  if (!c) return Response.json({ ok: false, erro: "Sessão expirada. Entre novamente." }, { status: 401, headers: SEM_CACHE });
  let bruto: unknown;
  try {
    bruto = await request.json();
  } catch {
    return Response.json({ ok: false, erro: "Corpo inválido." }, { status: 400, headers: SEM_CACHE });
  }
  try {
    const { status, body } = await registrarVendaMobile(c, bruto);
    return Response.json(body, { status, headers: SEM_CACHE });
  } catch (e) {
    console.error("[mobile/vendas] falha", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível registrar a venda. Tente novamente." }, { status: 500, headers: SEM_CACHE });
  }
}
