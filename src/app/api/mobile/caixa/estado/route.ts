import { estadoCaixaMobile, responderMobile } from "@/server/mobileCaixa";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/mobile/caixa/estado — leitura de apoio (sem valores esperados).
 * Devolve a sessão aberta do operador (id, número, terminal, estado lógico da gaveta),
 * os usuários ativos da empresa para escolha do operador, as formas da contagem cega,
 * o limite de dinheiro em gaveta e as quebras pendentes só para quem pode homologar.
 */
export async function GET(request: Request) {
  return responderMobile(request, estadoCaixaMobile, { lerCorpo: false });
}
