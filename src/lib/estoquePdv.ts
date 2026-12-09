const quantidadeBr = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

export function qtdEstoquePdv(valor: number) {
  return Math.round(valor * 1000) / 1000;
}

export function rotuloEstoquePdv(estoque: number, unidade: string) {
  const saldo = `${quantidadeBr.format(estoque)} ${unidade || "UN"}`;
  return estoque === 0 ? `Estoque zerado (${saldo})` : estoque < 0 ? `Estoque negativo (${saldo})` : `Estoque: ${saldo}`;
}

export function erroEstoquePdv(produto: { nome: string; estoque: number; unidade: string }, quantidade: number, permitirSemEstoque: boolean) {
  if (permitirSemEstoque || quantidade <= 0 || qtdEstoquePdv(produto.estoque) >= qtdEstoquePdv(quantidade)) return null;
  return `Estoque insuficiente de "${produto.nome}". ${rotuloEstoquePdv(produto.estoque, produto.unidade)}.`;
}

export function totalizarQuantidadesPdv(itens: readonly { produtoId: string; qtd: number }[]) {
  const quantidades = new Map<string, number>();
  for (const { produtoId, qtd } of itens) quantidades.set(produtoId, qtdEstoquePdv((quantidades.get(produtoId) ?? 0) + qtd));
  return quantidades;
}