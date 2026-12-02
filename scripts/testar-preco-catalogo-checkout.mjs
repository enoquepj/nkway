#!/usr/bin/env node
/** Regressão E8 · catálogo governa novas contratações, não contratos existentes. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (p) => readFile(path.join(root, p), "utf8");
const [lib, action, coreCompra, resolver, dados, view] = await Promise.all([
  ler("src/lib/assinatura.ts"),
  ler("src/server/acoes/assinatura.ts"),
  ler("src/server/assinaturaContratacao.ts"),
  ler("src/server/assinaturaPrecos.ts"),
  ler("src/server/dados.ts"),
  ler("src/views/Assinatura.tsx"),
]);

// Execute the actual pure function body with stubs for its two domain imports.
const start = lib.indexOf("export function calcularPrecoAssinaturaComCatalogo(");
const end = lib.indexOf("/** Compatibilidade para relatórios/contratos existentes", start);
assert.ok(start >= 0 && end > start, "função de cálculo por catálogo encontrada");
const body = lib.slice(start, end).replace("export function", "function");
const js = ts.transpileModule(
  `function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }\n` +
    `function planoById(id) { return { id, nome: id }; }\n${body}\n` +
    `globalThis.calcular = calcularPrecoAssinaturaComCatalogo;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } },
).outputText;
const sandbox = {};
vm.runInNewContext(js, sandbox);
const mensalAtual = sandbox.calcular("me", "mensal", 49.9, 20);
assert.equal(mensalAtual.valorCiclo, 49.9);
const anualAtual = sandbox.calcular("me", "anual", 49.9, 20);
assert.equal(anualAtual.valorCiclo, 479.04);
assert.equal(anualAtual.mensalEquivalente, 39.92);
const anualNovo = sandbox.calcular("me", "anual", 59.9, 20);
assert.equal(anualNovo.valorCiclo, 575.04);
assert.equal(anualNovo.mensalEquivalente, 47.92);
assert.equal(sandbox.calcular("start", "anual", 0, 20).valorCiclo, 0);
for (const [preco, desconto] of [[-1, 20], [49.9, 101]]) {
  let mensagem = "";
  try { sandbox.calcular("me", "mensal", preco, desconto); } catch (e) { mensagem = e.message; }
  assert.ok(mensagem, "preço/desconto inválido deve falhar fechado");
}

assert.match(action, /return contratarAssinaturaCore\(c, bruto\)/);
const compra = coreCompra.slice(coreCompra.indexOf("export async function contratarAssinaturaCore("));
assert.match(compra, /const precoCatalogo = await obterPrecoAssinaturaVigente\(planoId\)/);
assert.match(compra, /precoIdEnviado !== precoCatalogo\.id/);
assert.equal((compra.match(/precoId: precoCatalogo\.id/g) ?? []).length, 3, "contrato, fatura e auditoria levam a versão usada");
assert.ok(compra.indexOf("precoIdEnviado !== precoCatalogo.id") < compra.indexOf("provisionarAssinaturaNoGateway"), "preço trocado depois de abrir o checkout não deve cobrar sem revisão");

const preferencias = action.slice(action.indexOf("export async function atualizarPreferenciaRecorrencia("), action.indexOf("export async function emitirProximaFaturaAssinatura"));
assert.match(preferencias, /calcularPrecoAssinatura\(ass\.planoId, ciclo\)/);
assert.doesNotMatch(preferencias, /obterPrecoAssinaturaVigente/, "preferências atuais não seguem automaticamente o catálogo");

assert.match(resolver, /eq\(assinaturaPrecos\.status, "vigente"\)/);
assert.match(resolver, /vigenciaInicio, agora/);
assert.match(resolver, /vigenciaFim, agora/);
assert.match(dados, /catalogoPrecos: Record<string, PrecoCatalogoAssinatura>/);
assert.match(view, /calcularPrecoAssinaturaComCatalogo/);
assert.match(view, /dados\.contratoAtivo\.valorCiclo/);

console.log("Checkout por catálogo e proteção de contratos: 15 verificações passaram.");
