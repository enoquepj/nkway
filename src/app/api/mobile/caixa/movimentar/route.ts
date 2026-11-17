import { movimentarCaixaMobile, responderMobile } from "@/server/mobileCaixa";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/mobile/caixa/movimentar — suprimento ou sangria no caixa aberto.
 * Corpo: { tipo: "suprimento"|"sangria", valor: "150,50", forma?, motivo, sessaoId?, idFila? }.
 * Permissão `caixa.movimentar`; mesma transação `FOR UPDATE` e mesmo limite de saldo do web.
 */
export async function POST(request: Request) {
  return responderMobile(request, movimentarCaixaMobile);
}
