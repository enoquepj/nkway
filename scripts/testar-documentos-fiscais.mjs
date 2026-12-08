#!/usr/bin/env node
/**
 * NKWAY — documentos fiscais (cupom NFC-e 80 mm e DANFE NF-e A4): tributos por item, bloco
 * "Total do IBS/CBS/IS" (NT 2026.010), CRT do emitente e a carga tributária que saía zerada.
 * Uso: node scripts/testar-documentos-fiscais.mjs · sem banco.
 */
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
import ts from "typescript"; import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server";
const require = createRequire(import.meta.url); const memo = new Map();
function compilar(arquivo) {
  const abs = path.resolve(arquivo); const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync(abs, "utf8"), { fileName: abs, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const importar = (n) => {
    // A interface (Modal, Button, Icon) não é o alvo do teste: um stub simples renderiza o conteúdo.
    if (n === "@/components/ui") return { Button: ({ children }) => createElement("button", null, children), Icon: () => null, Modal: ({ aberto, children }) => (aberto ? createElement("div", null, children) : null), cn: (...partes) => partes.filter(Boolean).join(" ") };
    if (n === "@/components/QrCode") return { QrCode: () => null };
    if (n.startsWith("@/") || n.startsWith(".")) { const b = n.startsWith("@/") ? path.resolve("src", n.slice(2)) : path.resolve(path.dirname(abs), n); return carregar([b, b + ".ts", b + ".tsx"].find((p) => fs.existsSync(p) && fs.statSync(p).isFile())); }
    return require(n);
  };
  new Function("module", "exports", "require", codigo)(mod, mod.exports, importar); return mod.exports;
}
function carregar(a) { const p = path.resolve(a); if (!memo.has(p)) memo.set(p, compilar(p)); return memo.get(p); }
let passou = 0; const caso = async (nome, fn) => { try { await fn(); passou++; console.log(`  ok ${nome}`); } catch (e) { console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 900)}`); process.exitCode = 1; throw e; } };

const danfe = carregar("src/lib/danfe.ts");
const qrNfce = carregar("src/lib/qrNfce.ts");
const qrcode = carregar("src/lib/qrcode.ts");
const reforma = carregar("src/lib/reformaTributaria.ts");
const imp = carregar("src/components/Impressao.tsx");

const emit = { nome: "MERCADO TESTE", fantasia: "MERCADO TESTE", cnpj: "12.345.678/0001-99", ie: "123", regime: "simples", endereco: "Rua A, 1", municipio: "Ji-Paraná", uf: "RO", codMunicipio: "1100122" };
const item = (nome, total, aliq, classTrib) => ({ nome, qtd: 1, unidade: "UN", precoUnit: total, total, ncm: "10063021", cfop: "5102", csosn: "102", icmsAliq: aliq.icms, pisAliq: aliq.pis, cofinsAliq: aliq.cofins, ibsAliq: aliq.ibs, cbsAliq: aliq.cbs, ...(classTrib ? { classTrib } : {}) });
const doc = (modelo) => ({
  modelo, serie: "1", numero: 12, numeroInterno: 12, chave: "1".repeat(44), protocolo: "123", autorizadaEm: null, status: "autorizada", ambiente: 2,
  data: "2026-12-04T10:00:00", operador: "Caixa", cliente: "CONSUMIDOR",
  itens: [item("Arroz", 100, { icms: 18, pis: 1.65, cofins: 7.6, ibs: 0.1, cbs: 0.9 }, "000001"), item("Feijão", 50, { icms: 12, pis: 1.65, cofins: 7.6, ibs: 0.1, cbs: 0.9 })],
  subtotal: 150, desconto: 0, frete: 0, total: 150, pagamentos: [{ forma: "dinheiro", valor: 150 }], forma: "dinheiro", troco: 0, observacao: null,
});
const render = (modelo) => renderToStaticMarkup(createElement(imp.Impressao, { alvo: { tipo: "nfe", doc: doc(modelo), emit, cscId: "000001" }, aoFechar: () => {} }));

await caso("tributos do documento: usa as alíquotas do item (antes saía zerado sem o produto no mapa)", () => {
  const t = danfe.tributosDoDoc(doc("NFC-e").itens, new Map());
  const por = (rotulo) => t.itens.find((i) => i.label.startsWith(rotulo))?.valor ?? -1;
  assert.equal(por("ICMS"), 24);
  assert.equal(por("IBS"), 0.15);
  assert.equal(por("CBS"), 1.35);
  assert.ok(t.total > 0);
});

await caso("tributos do documento: sem alíquota no item, usa a do produto cadastrado", () => {
  const semAliq = [{ nome: "Arroz", qtd: 1, unidade: "UN", precoUnit: 100, total: 100 }];
  const mapa = new Map([["Arroz", { icmsAliq: 18, pisAliq: 1.65, cofinsAliq: 7.6, ibsAliq: 0.1, cbsAliq: 0.9 }]]);
  const t = danfe.tributosDoDoc(semAliq, mapa);
  assert.equal(t.itens.find((i) => i.label.startsWith("CBS"))?.valor, 0.9);
});

await caso("Total do IBS/CBS/IS: CBS e IBS UF preenchidos; o que não existe na operação fica sem valor", () => {
  const b = danfe.totalIbsCbsIs(doc("NF-e").itens);
  assert.equal(b.vCBS, 1.35);
  assert.equal(b.vIBSUF, 0.15);
  assert.equal(b.vIBSMun, null);
  assert.equal(b.vIS, null);
  assert.equal(b.vIBSMono, null);
  assert.equal(b.vCBSMono, null);
});

await caso("CRT do emitente pelo regime", () => {
  assert.equal(danfe.crtDoEmitente({ ...emit, regime: "mei" }), 4);
  assert.equal(danfe.crtDoEmitente({ ...emit, regime: "simples" }), 1);
  assert.equal(danfe.crtDoEmitente({ ...emit, regime: "presumido" }), 3);
  assert.equal(danfe.crtDoEmitente({ ...emit, regime: "real" }), 3);
});

await caso("cupom NFC-e 80 mm: mostra os tributos e a linha de IBS e CBS", () => {
  const html = render("NFC-e");
  assert.match(html, /Tributos aproximados/);
  assert.match(html, /IBS R\$\s*0,15/);
  assert.match(html, /CBS R\$\s*1,35/);
});

await caso("DANFE NF-e A4: bloco Total do IBS/CBS/IS, CRT e tributos por item", () => {
  const html = render("NF-e");
  for (const texto of ["Total do IBS/CBS/IS", "Valor da CBS", "Valor do IBS UF", "Valor do IBS Município", "Valor do Imposto Seletivo", "Valor do IBS Monofásico", "CRT", "1 — Simples Nacional"]) {
    assert.ok(html.includes(texto), `faltou no DANFE: ${texto}`);
  }
  assert.match(html, /Base R\$\s*100,00 · IBS UF 0,1% R\$\s*0,10 · CBS 0,9% R\$\s*0,90 · cClassTrib 000001/);
  const semValor = (html.match(/—/g) ?? []).length;
  assert.ok(semValor >= 4, `campos sem valor no DANFE: ${semValor}`);
});

await caso("QR Code oficial da NFC-e v2: URL da UF, 7 campos separados por |, SHA-1 40 hex e cabe na matriz QR (versão 1–9)", () => {
  const url = danfe.payloadQrNfce(doc("NFC-e"), emit, "000001", "TOKEN-CSC-HOMOLOG");
  assert.match(url, /^https:\/\/www\.nfce\.sefin\.ro\.gov\.br\/consultaNFCe\/qrcode\?p=/);
  const campos = new URL(url).searchParams.get("p").split("|");
  assert.equal(campos.length, 7);
  assert.equal(campos[0], "1".repeat(44));
  assert.equal(campos[1], "2");
  assert.equal(campos[2], "2");
  assert.equal(campos[3], "04");
  assert.equal(campos[4], "150.00");
  assert.match(campos[5], /^[0-9A-F]{40}$/);
  assert.equal(campos[6], "1");
  assert.equal(url.includes("TOKEN-CSC-HOMOLOG"), false, "token CSC nunca aparece na URL");
  const m = qrcode.qrMatriz(url, "L");
  assert.ok(m.length >= 21 && (m.length - 17) / 4 <= 9);
  assert.equal(qrNfce.montarQrNfce({ chave: "123", ambiente: 2, emissao: "2026-12-04", valorTotal: 10, cscId: "1", cscToken: "x", uf: "SP" }).ok, false);
});

await caso("Régua da Reforma Tributária 2026–2033 (LC 214/2025): transição 2027 (CBS 3,7% + IS 0,1%, PIS/COFINS fora) e alertas", () => {
  const f26 = reforma.faseDaReforma(2026);
  assert.equal(f26.ibsPct, 0.1);
  assert.equal(f26.cbsPct, 0.9);
  assert.equal(f26.pisCofins, true);
  const f27 = reforma.faseDaReforma(2027);
  assert.equal(f27.cbsPct, 3.7);
  assert.equal(f27.isPct, 0.1);
  assert.equal(f27.pisCofins, false);
  const avisos27 = reforma.conferirAliquotasDaFase({ ibsAliq: 0.1, cbsAliq: 0.9, pisAliq: 1.65, cofinsAliq: 7.6 }, 2027).map((a) => a.codigo);
  assert.ok(avisos27.includes("NKWAY-REFORMA-PISCOFINS"));
  assert.ok(avisos27.includes("NKWAY-REFORMA-CBS"));
});

console.log(`\nNKWAY documentos fiscais: ${passou} cenários aprovados.`);
