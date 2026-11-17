import { fecharCaixaMobile, responderMobile } from "@/server/mobileCaixa";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/mobile/caixa/fechar — FECHAMENTO CEGO do turno.
 * Corpo: { valoresInformados: { dinheiro: "150,50", pix: "0", ... }, justificativa?,
 *          gerenteEmail?, gerenteSenha?, sessaoId?, idFila? }.
 * O app envia só o que contou; esperados ficam no servidor e NUNCA voltam na resposta.
 * Permissão `caixa.fechar`; divergência sem gerente → DIVERGE pendente de homologação.
 */
export async function POST(request: Request) {
  return responderMobile(request, fecharCaixaMobile);
}
