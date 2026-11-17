import { homologarCaixaMobile, responderMobile } from "@/server/mobileCaixa";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/mobile/caixa/homologar — homologa uma quebra DIVERGE pendente.
 * Corpo: { quebraId, senha } — `senha` é o PIN do PRÓPRIO usuário do token.
 * Permissão `caixa.homologar`; mesma validação `confereSenha` da Auditoria de Caixa web.
 */
export async function POST(request: Request) {
  return responderMobile(request, homologarCaixaMobile);
}
