/**
 * NKWAY — abas da tela Configurações (`/config`) e escolha da aba inicial.
 *
 * "Assinatura e plano" e "Tributação de produtos" NÃO ficam mais no menu lateral: vivem aqui, em Configurações
 * (aba `plano` e, dentro de `fiscal`, o cartão que abre `/config/fiscal/produtos`). O selo do plano e o aviso de
 * teste do menu levam direto a `/config?aba=plano`.
 *
 * Módulo puro (sem Next, sem banco): `?aba=` vem da URL e é tratado como entrada NÃO confiável — só vale um id da lista.
 */

export const ABAS_CONFIG = ["empresa", "pdv", "fiscal", "plano", "equipe", "ambiente"] as const;
export type AbaConfig = (typeof ABAS_CONFIG)[number];

/** Atalho do menu para a aba Assinatura de Configurações. */
export const HREF_ASSINATURA_CONFIG = "/config?aba=plano";

/** Aba padrão: quem gerencia a configuração abre em "empresa"; os demais perfis, em "equipe" (como sempre foi). */
export function abaPadraoConfig(podeConfig: boolean): AbaConfig {
  return podeConfig ? "empresa" : "equipe";
}

/** Aceita só um id da lista (sem diferenciar maiúsculas nem espaços); qualquer outra coisa volta ao padrão. */
export function abaInicialConfig(valor: unknown, podeConfig: boolean): AbaConfig {
  const bruto = Array.isArray(valor) ? valor[0] : valor;
  if (typeof bruto === "string") {
    const id = bruto.trim().toLowerCase();
    const achada = ABAS_CONFIG.find((a) => a === id);
    if (achada) return achada;
  }
  return abaPadraoConfig(podeConfig);
}

/** Verdadeiro quando a URL pediu uma aba válida (usado para trocar de aba ao navegar de `/config` para `/config?aba=...`). */
export function abaPedidaValida(valor: unknown): valor is string {
  const bruto = Array.isArray(valor) ? valor[0] : valor;
  return typeof bruto === "string" && ABAS_CONFIG.some((a) => a === bruto.trim().toLowerCase());
}
