import { abrirCaixaMobile, responderMobile } from "@/server/mobileCaixa";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/mobile/caixa/abrir — abre o turno do operador.
 * Corpo: { saldoInicial?, terminal?, observacao?, operadorNome?, idFila? }.
 * `operadorNome` é validado entre os usuários ativos da empresa no núcleo web.
 * Permissão `caixa.abrir`; reenvio com o mesmo `idFila` devolve `duplicada:true`.
 */
export async function POST(request: Request) {
  return responderMobile(request, abrirCaixaMobile);
}
