/**
 * NKway · Promoções do cardápio/PDV.
 *
 * Regra: produto ativo com `precoPromo` > 0 e (se houver data) dentro de promocaoInicio/promocaoFim.
 * O slide do PDV e da consulta de preço mostra até N itens, com destaque primeiro.
 * Funções puras: mesmo critério no servidor e nas telas.
 */

export type ProdutoPromoPdv = {
  id?: string;
  preco: number;
  precoPromo?: number | null;
  promocaoInicio?: string | null;
  promocaoFim?: string | null;
  destacarPromo?: boolean | null;
};

const hojeLocal = () => new Date().toISOString().slice(0, 10);
const doisMil = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
};

export function promocaoVigenteEm(p: ProdutoPromoPdv, hoje = hojeLocal()): boolean {
  const promo = doisMil(p.precoPromo);
  if (promo === null || promo <= 0) return false;
  const original = doisMil(p.preco);
  if (original === null || original <= 0) return false;
  if (promo >= original) return false; // oferta precisa ser menor que o preço normal
  const ini = typeof p.promocaoInicio === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.promocaoInicio) ? p.promocaoInicio : null;
  const fim = typeof p.promocaoFim === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.promocaoFim) ? p.promocaoFim : null;
  if (ini && hoje < ini) return false;
  if (fim && hoje > fim) return false;
  return true;
}

/** Produtos promocionais no momento, destaque primeiro, até `limite`. */
export function promocoesAtivas<T extends ProdutoPromoPdv>(produtos: readonly T[], limite = 8, hoje = hojeLocal()): T[] {
  return produtos
    .filter((p) => promocaoVigenteEm(p, hoje))
    .slice()
    .sort((a, b) => Number(Boolean(b.destacarPromo)) - Number(Boolean(a.destacarPromo)))
    .slice(0, Math.max(0, limite));
}

/** Preço efetivo da venda quando a promoção estiver vigente; senão o preço normal. */
export function precoVendidoPdv(p: ProdutoPromoPdv, usarPrecoPromocional: boolean, hoje = hojeLocal()): number {
  const original = doisMil(p.preco) ?? 0;
  if (!usarPrecoPromocional) return original;
  return promocaoVigenteEm(p, hoje) ? (doisMil(p.precoPromo) ?? original) : original;
}
