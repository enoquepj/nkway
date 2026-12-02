import { obterPrecificacaoPublica } from "@/server/precificacaoPublica";
import { cabecalhosVersaoDeploy, obterVersaoDeploy } from "@/server/versaoDeploy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Identificação pública e somente leitura desta publicação.
 * Identificação não depende do banco; preço público usa fallback seguro se o catálogo estiver indisponível.
 */
export async function GET() {
  const versao = obterVersaoDeploy();
  const precificacao = await obterPrecificacaoPublica();
  return Response.json({ ...versao, precificacao }, { headers: cabecalhosVersaoDeploy(versao) });
}
