#!/usr/bin/env node
/**
 * Regressão E8 · contratos antigos não acompanham a tabela de preços.
 *
 * Verifica a fronteira de cobrança: a renovação só usa nk_assinatura.valor_ciclo,
 * valida o snapshot antes de inserir a fatura e nunca chama o catálogo atual.
 * Uso: node scripts/testar-preco-renovacao.mjs
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arquivo = path.join(raiz, "src/server/assinaturaGateway.ts");
const fonte = await readFile(arquivo, "utf8");
const inicio = fonte.indexOf("export async function criarFaturaCicloRenovacao(");
assert.notEqual(inicio, -1, "função criarFaturaCicloRenovacao deve existir");
const renovacao = fonte.slice(inicio);

assert.match(
  renovacao,
  /const valorCicloContratado = Number\(ass\.valorCiclo\)/,
  "a renovação deve usar o snapshot de valor_ciclo da assinatura",
);
assert.match(
  renovacao,
  /!Number\.isFinite\(valorCicloContratado\) \|\| valorCicloContratado <= 0/,
  "snapshot ausente/inválido precisa bloquear a cobrança",
);
assert.match(
  renovacao,
  /valor contratado ausente ou inválido/i,
  "o erro precisa orientar revisão manual sem cobrar",
);
assert.doesNotMatch(
  renovacao,
  /calcularPrecoAssinatura|calc\.valorCiclo/,
  "a renovação não pode recalcular o preço atual do catálogo",
);
assert.equal(
  (renovacao.match(/valor:\s*valorCicloContratado/g) ?? []).length,
  3,
  "PIX, boleto e fatura persistida precisam usar o mesmo valor contratado",
);
assert.ok(
  renovacao.indexOf("valorCicloContratado <= 0") < renovacao.indexOf(".insert(assinaturaFaturas)"),
  "a validação precisa acontecer antes de inserir uma fatura",
);

console.log("Preço contratado protegido: 6 verificações passaram.");
