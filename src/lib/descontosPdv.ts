/**
 * NKway · Regras de desconto do PDV.
 *
 * Ordem de decisão:
 * 1) habilitarDesconto (mestre) desligado → nenhum desconto passa, em item ou no fechamento;
 * 2) desconto no item → precisa de habilitarDescontoItem; com validarDescontoMaxItem, o % não pode
 *    passar do descontoMaximo do produto (campo "Desconto máximo" do cadastro);
 * 3) desconto no fechamento → precisa de habilitarDescontoFechamento; com validarDescontoMaxGeral,
 *    o valor não pode passar de descontoMaxGeralPct % do subtotal.
 *
 * Funções puras: rodam no cliente (feedback imediato) e no servidor (trava final) com a mesma regra.
 */

export type RegrasDescontoPdv = {
  habilitarDesconto: boolean;
  habilitarDescontoItem: boolean;
  habilitarDescontoFechamento: boolean;
  validarDescontoMaxItem: boolean;
  descontoMaxItemPadraoPct?: number;
  validarDescontoMaxGeral: boolean;
  descontoMaxGeralPct: number;
};

export const REGRAS_DESCONTO_PADRAO: RegrasDescontoPdv = {
  habilitarDesconto: true,
  habilitarDescontoItem: true,
  habilitarDescontoFechamento: true,
  validarDescontoMaxItem: true,
  validarDescontoMaxGeral: true,
  descontoMaxGeralPct: 10,
};

const duasCasas = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const num = (v: unknown, padrao: number) => (typeof v === "number" && Number.isFinite(v) ? v : padrao);
const boole = (v: unknown, padrao: boolean) => (typeof v === "boolean" ? v : v === 1 || v === "true" || v === "sim" ? true : v === 0 || v === "false" || v === "nao" ? false : padrao);

/** Lê as regras do bloco JSON livre (nk_pdv_config.dados.descontos ou chaves soltas legadas). Tolerante. */
export function lerRegrasDescontoPdv(config: unknown): RegrasDescontoPdv {
  const f = config && typeof config === "object" && !Array.isArray(config) ? (config as Record<string, unknown>) : {};
  const fonte = f.descontos && typeof f.descontos === "object" && !Array.isArray(f.descontos) ? (f.descontos as Record<string, unknown>) : f;
  return {
    habilitarDesconto: boole(fonte.habilitarDesconto, REGRAS_DESCONTO_PADRAO.habilitarDesconto),
    habilitarDescontoItem: boole(fonte.habilitarDescontoItem, REGRAS_DESCONTO_PADRAO.habilitarDescontoItem),
    habilitarDescontoFechamento: boole(fonte.habilitarDescontoFechamento, REGRAS_DESCONTO_PADRAO.habilitarDescontoFechamento),
    validarDescontoMaxItem: boole(fonte.validarDescontoMaxItem, REGRAS_DESCONTO_PADRAO.validarDescontoMaxItem),
    validarDescontoMaxGeral: boole(fonte.validarDescontoMaxGeral, REGRAS_DESCONTO_PADRAO.validarDescontoMaxGeral),
    descontoMaxGeralPct: Math.min(100, Math.max(0, num(fonte.descontoMaxGeralPct, REGRAS_DESCONTO_PADRAO.descontoMaxGeralPct))),
  };
}

export function serializarRegrasDescontoPdv(regras: RegrasDescontoPdv) {
  return {
    habilitarDesconto: regras.habilitarDesconto,
    habilitarDescontoItem: regras.habilitarDescontoItem,
    habilitarDescontoFechamento: regras.habilitarDescontoFechamento,
    validarDescontoMaxItem: regras.validarDescontoMaxItem,
    validarDescontoMaxGeral: regras.validarDescontoMaxGeral,
    descontoMaxGeralPct: Math.min(100, Math.max(0, regras.descontoMaxGeralPct)),
  };
}

export type ResultadoDesconto = { ok: true } | { ok: false; erro: string };

/** Desconto de item aprovado? Usa o descontoMaximo do produto como limite quando habilitado. */
export function validarDescontoItem(regras: RegrasDescontoPdv, valorDescontoItem: number, productDescontoMaximoPct: number): ResultadoDesconto {
  if (!regras.habilitarDesconto) return { ok: false, erro: "Descontos desabilitados nesta empresa (Configurações → PDV e impressão)." };
  if (!regras.habilitarDescontoItem) return { ok: false, erro: "Desconto no item está desabilitado (Configurações → PDV e impressão)." };
  if (regras.validarDescontoMaxItem) {
    const limite = Number.isFinite(productDescontoMaximoPct) && productDescontoMaximoPct > 0 ? productDescontoMaximoPct : 0;
    if (limite <= 0) return { ok: false, erro: "Este produto não aceita desconto (defina o % máximo no cadastro do produto)." };
    if (duasCasas(valorDescontoItem) > limite + 0.009) {
      return { ok: false, erro: `Desconto acima do máximo permitido para o item (${limite.toFixed(2).replace(".", ",")}%).` };
    }
  }
  return { ok: true };
}

export type ContextoFechamento = { subtotal: number; descontoItemTotal: number; descontoFechamento: number };

/** Desconto no fechamento: não pode exceder o que falta depois dos descontos de item nem o % geral. */
export function validarDescontoFechamento(regras: RegrasDescontoPdv, ctx: ContextoFechamento): ResultadoDesconto {
  if (!regras.habilitarDesconto) return { ok: false, erro: "Descontos desabilitados nesta empresa (Configurações → PDV e impressão)." };
  if (!regras.habilitarDescontoFechamento) return { ok: false, erro: "Desconto no fechamento da venda está desabilitado (Configurações → PDV e impressão)." };
  const base = duasCasas(Math.max(0, ctx.subtotal - duasCasas(ctx.descontoItemTotal)));
  if (ctx.descontoFechamento < 0) return { ok: false, erro: "Desconto inválido." };
  if (duasCasas(ctx.descontoFechamento) - base > 0.009) return { ok: false, erro: "Desconto maior que o subtotal da venda." };
  if (regras.validarDescontoMaxGeral) {
    const limite = duasCasas((base * regras.descontoMaxGeralPct) / 100);
    if (duasCasas(ctx.descontoFechamento) > limite + 0.009) {
      return { ok: false, erro: `Desconto geral acima do máximo configurado (${regras.descontoMaxGeralPct.toFixed(2).replace(".", ",")}% = R$ ${limite.toFixed(2).replace(".", ",")}).` };
    }
  }
  return { ok: true };
}

export function totalDesconto(regras: RegrasDescontoPdv, ctx: ContextoFechamento): number {
  if (!regras.habilitarDesconto) return 0;
  const item = regras.habilitarDescontoItem ? duasCasas(Math.max(0, ctx.descontoItemTotal)) : 0;
  const fechamento = regras.habilitarDescontoFechamento ? duasCasas(Math.max(0, ctx.descontoFechamento)) : 0;
  return Math.min(duasCasas(ctx.subtotal), duasCasas(item + fechamento));
}
