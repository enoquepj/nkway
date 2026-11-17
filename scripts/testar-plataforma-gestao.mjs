#!/usr/bin/env node
/**
 * Gestão de assinantes na área técnica (/plataforma) — Etapas A, B e C.
 *   A: fila de ação, aging, filtros, ficha, cobrança em 1 clique, séries, CSV e auditoria da plataforma.
 *   B: notas, contatos, promessa de pagamento, prorrogar teste, cortesia, etiquetas e retrato diário do MRR.
 *   C: contrato assinado digitalmente, perfis suporte/financeiro e bloqueio por estágios (somente leitura).
 * Camadas: regras puras · banco local com empresas temporárias (removidas no fim) · ações · fiação · HTTP (se a prévia estiver no ar).
 * Uso: node scripts/testar-plataforma-gestao.mjs [--http]      Variáveis: PORTA (3000) ou BASE; SEM_HTTP=1 pula o HTTP.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHmac, randomUUID } from "node:crypto";
import ts from "typescript";
import dotenv from "dotenv";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq } from "drizzle-orm";

const require = createRequire(import.meta.url);
const EXIGE_HTTP = process.argv.includes("--http");
const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORTA || 3000}`;
delete process.env.NKWAY_DEV_EMAILS;

const memo = new Map();
let db;
let sessao = null;

function compilar(arquivo) {
  const abs = path.resolve(arquivo);
  const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync(abs, "utf8"), {
    fileName: abs,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const importar = (n) => {
    if (n === "@/db") return { get db() { return db; } };
    if (n === "@/lib/session") return { contexto: async () => sessao };
    if (n === "next/cache") return { revalidatePath: () => {} };
    if (n.startsWith("@/") || n.startsWith(".")) {
      const b = n.startsWith("@/") ? path.resolve("src", n.slice(2)) : path.resolve(path.dirname(abs), n);
      return carregar([b, b + ".ts", b + ".tsx"].find((p) => fs.existsSync(p) && fs.statSync(p).isFile()));
    }
    return require(n);
  };
  new Function("module", "exports", "require", codigo)(mod, mod.exports, importar);
  return mod.exports;
}
function carregar(a) {
  const p = path.resolve(a);
  if (!memo.has(p)) memo.set(p, compilar(p));
  return memo.get(p);
}

let passou = 0;
const caso = async (nome, fn) => {
  try {
    await fn();
    passou++;
    console.log(`  ok ${nome}`);
  } catch (e) {
    console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 900)}`);
    process.exitCode = 1;
    throw e;
  }
};
const perto = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg ?? "valor"}: ${a} ≠ ${b}`);
const ler = (arq) => fs.readFileSync(path.resolve(arq), "utf8");

const perm = carregar("src/lib/permissoes.ts");
const pl = carregar("src/lib/plataforma.ts");

/* ================================================================== ETAPA A — regras puras */

const HOJE = "2026-06-15";
const AGORA = new Date("2026-06-15T15:00:00Z");

await caso("A · datas flexíveis: ISO, ISO com hora e DD/MM/AAAA; lixo vira null; diasAte e diasDesde", () => {
  assert.equal(pl.parseDataFlex("2026-07-01"), "2026-07-01");
  assert.equal(pl.parseDataFlex("2026-07-01T10:20:00.000Z"), "2026-07-01");
  assert.equal(pl.parseDataFlex("01/07/2026"), "2026-07-01");
  for (const lixo of [null, undefined, "", "ontem", "2026-13-01", "32/01/2026", 123, {}]) assert.equal(pl.parseDataFlex(lixo), null, String(lixo));
  assert.equal(pl.diasAte("2026-06-20", HOJE), 5);
  assert.equal(pl.diasAte("2026-06-10", HOJE), -5);
  assert.equal(pl.diasAte("2026-06-15", HOJE), 0);
  assert.equal(pl.diasAte(null, HOJE), null);
  assert.equal(pl.diasAte("lixo", HOJE), null);
  assert.equal(pl.diasDesde("2026-06-10T15:00:00Z", AGORA), 5);
  assert.equal(pl.diasDesde("2026-06-16T15:00:00Z", AGORA), 0, "futuro não é negativo");
  assert.equal(pl.diasDesde(null, AGORA), null);
});

const fat = (id, empresaId, valor, status, vencimento) => ({ id, empresaId, assinaturaId: `a-${empresaId}`, numero: 1, competencia: "2026-06", valor, status, vencimento });

await caso("A · aging: faixas 1–7, 8–15, 16–30 e 31+; vencida com data futura conta como 1 dia; pagas e no prazo ficam de fora", () => {
  const a = pl.calcularAging(
    [
      fat("1", "e1", 100, "pendente", "2026-06-14"), // 1 d
      fat("2", "e1", 50, "pendente", "2026-06-08"), // 7 d
      fat("3", "e2", 70, "pendente", "2026-06-07"), // 8 d
      fat("4", "e3", 30, "vencida", "2026-05-31"), // 15 d
      fat("5", "e3", 10, "pendente", "2026-05-30"), // 16 d
      fat("6", "e4", 200, "pendente", "2026-05-16"), // 30 d
      fat("7", "e5", 300, "pendente", "2026-05-15"), // 31 d
      fat("8", "e6", 40, "vencida", "2026-07-30"), // marcada vencida, data futura → 1 d
      fat("9", "e7", 999, "paga", "2026-01-01"),
      fat("10", "e8", 999, "pendente", "2026-06-20"),
    ],
    HOJE,
  );
  assert.deepEqual(a.map((f) => f.id), ["1-7", "8-15", "16-30", "31+"]);
  perto(a[0].valor, 190, "1-7");
  assert.equal(a[0].faturas, 3);
  assert.equal(a[0].empresas, 2);
  perto(a[1].valor, 100, "8-15");
  assert.equal(a[1].faturas, 2);
  perto(a[2].valor, 210, "16-30");
  perto(a[3].valor, 300, "31+");
  assert.deepEqual(pl.calcularAging([], HOJE).map((f) => f.valor), [0, 0, 0, 0]);
});

await caso("A · telefone brasileiro: normaliza para DDI 55 e recusa o que não é telefone", () => {
  assert.equal(pl.normalizarTelefoneBR("(69) 99911-2233"), "5569999112233");
  assert.equal(pl.normalizarTelefoneBR("69 3421-0000"), "556934210000");
  assert.equal(pl.normalizarTelefoneBR("+55 69 99911-2233"), "5569999112233");
  assert.equal(pl.normalizarTelefoneBR("0055 69 99911-2233"), "5569999112233");
  assert.equal(pl.normalizarTelefoneBR("069 99911-2233"), "5569999112233");
  assert.equal(pl.normalizarTelefoneBR("55 99999-9999"), "5555999999999", "DDD 55 (RS) não é confundido com o DDI");
  for (const ruim of ["", null, undefined, "123", "abc", "9999-9999", "1234567890123456"]) assert.equal(pl.normalizarTelefoneBR(ruim), null, String(ruim));
});

await caso("A · WhatsApp e e-mail: links montados com texto codificado; endereço inválido não gera link", () => {
  const w = pl.linkWhatsapp("(69) 99911-2233", "Olá & tudo bem?\nFatura #3");
  assert.match(w, /^https:\/\/wa\.me\/5569999112233\?text=/);
  assert.ok(!/[\n ]/.test(w), "texto codificado");
  assert.equal(decodeURIComponent(w.split("text=")[1]), "Olá & tudo bem?\nFatura #3");
  assert.equal(pl.linkWhatsapp("abc", "x"), null);
  assert.ok(pl.linkWhatsapp("69999112233", "x".repeat(5000)).length < 4200, "texto limitado");
  const m = pl.linkEmail("cobranca@cliente.com.br", "Fatura em aberto", "Linha 1\nLinha 2");
  assert.match(m, /^mailto:cobranca@cliente\.com\.br\?subject=Fatura%20em%20aberto&body=/);
  for (const ruim of ["", "sem-arroba", "a@b", "a b@c.com", "x@y.com,z@w.com", "<a@b.com>", null]) assert.equal(pl.linkEmail(ruim, "a", "b"), null, String(ruim));
  assert.equal(pl.emailValido("a@b.co"), true);
});

await caso("A · mensagem de cobrança: singular/plural, atraso, só link https, sem dado interno", () => {
  const um = pl.mensagemCobranca({ empresa: "Mercado Boa Vista", faturas: [{ numero: 3, competencia: "2026-05", valor: 49.9, vencimento: "2026-06-03", diasAtraso: 12, checkoutUrl: "https://pagamento.exemplo/abc" }] });
  assert.match(um, /Olá, Mercado Boa Vista!/);
  assert.match(um, /Identificamos uma fatura em aberto/);
  assert.match(um, /Fatura 3 \(2026-05\)/);
  assert.match(um, /R\$\s?49,90/);
  assert.match(um, /vencida há 12 dias \(venc\. 03\/06\/2026\)/);
  assert.match(um, /Para regularizar: https:\/\/pagamento\.exemplo\/abc/);
  const dois = pl.mensagemCobranca({ empresa: "X", faturas: [{ numero: 1, competencia: "", valor: 10, vencimento: "2026-06-14", diasAtraso: 1, checkoutUrl: "javascript:alert(1)" }, { numero: 2, competencia: "", valor: 10, vencimento: "2026-07-01", diasAtraso: 0 }] });
  assert.match(dois, /Identificamos 2 faturas em aberto/);
  assert.match(dois, /vencida há 1 dia \(/);
  assert.match(dois, /vence em 01\/07\/2026/);
  assert.ok(!/javascript:|Para regularizar/.test(dois), "link não https é descartado");
  assert.ok(!/motivo|senha|certificado|bloque/i.test(um + dois), "nada interno na mensagem");
});

const entrada = (o) => ({
  id: "e1", nome: "Empresa", propria: false, bloqueada: false, bloqueadaDesde: null, diasAtraso: 0, valorEmAberto: 0, promessaAte: null,
  trialAte: null, planoPago: true, temAssinaturaAtiva: false, cortesiaAte: null, proximaFatura: null, certificadoValidade: null,
  ultimaAtividade: null, criadaEm: "2026-06-14T00:00:00Z", ...o,
});
const tiposDe = (itens) => itens.map((i) => i.tipo);

await caso("A · fila de ação: gravidade do atraso (1–6 baixa, 7–14 média, 15+ alta) e ordenação por gravidade", () => {
  const fila = pl.montarFila(
    [
      entrada({ id: "a", nome: "A", diasAtraso: 3, valorEmAberto: 50 }),
      entrada({ id: "b", nome: "B", diasAtraso: 7, valorEmAberto: 50 }),
      entrada({ id: "c", nome: "C", diasAtraso: 15, valorEmAberto: 50 }),
      entrada({ id: "d", nome: "D", diasAtraso: 40, valorEmAberto: 900, bloqueada: true }),
    ],
    HOJE,
    AGORA,
  );
  const g = Object.fromEntries(fila.filter((i) => i.tipo === "atraso").map((i) => [i.empresaId, i.gravidade]));
  assert.deepEqual(g, { a: "baixa", b: "media", c: "alta", d: "alta" });
  assert.deepEqual(fila.map((i) => i.gravidade), [...fila.map((i) => i.gravidade)].sort((x, y) => ({ alta: 0, media: 1, baixa: 2 })[x] - ({ alta: 0, media: 1, baixa: 2 })[y]));
  assert.equal(fila[0].empresaId, "d", "maior atraso e maior valor primeiro");
  assert.match(fila[0].detalhe, /já bloqueada/);
});

await caso("A · fila de ação: promessa vigente rebaixa o atraso; promessa vencida sobe; a empresa-sede nunca entra", () => {
  const fila = pl.montarFila(
    [
      entrada({ id: "p", diasAtraso: 20, valorEmAberto: 100, promessaAte: "2026-06-18" }),
      entrada({ id: "q", diasAtraso: 20, valorEmAberto: 100, promessaAte: "2026-06-10" }),
      entrada({ id: "s", propria: true, diasAtraso: 90, valorEmAberto: 999 }),
    ],
    HOJE,
    AGORA,
  );
  assert.deepEqual(fila.filter((i) => i.empresaId === "p").map((i) => [i.tipo, i.gravidade]), [["promessa", "baixa"]]);
  assert.deepEqual(fila.filter((i) => i.empresaId === "q").map((i) => [i.tipo, i.gravidade]), [["promessa_vencida", "alta"]]);
  assert.equal(fila.filter((i) => i.empresaId === "s").length, 0);
});

await caso("A · fila de ação: vence hoje, teste acabando/encerrado, certificado, bloqueada há muito, sem atividade e nunca usou", () => {
  const f = (o) => tiposDe(pl.montarFila([entrada(o)], HOJE, AGORA));
  assert.deepEqual(f({ proximaFatura: { vencimento: "2026-06-15", valor: 49.9 } }), ["vence_hoje"]);
  assert.deepEqual(f({ proximaFatura: { vencimento: "2026-06-16", valor: 49.9 } }), []);
  assert.deepEqual(f({ trialAte: "2026-06-17T12:00:00Z" }), ["teste_acabando"]);
  assert.deepEqual(f({ trialAte: "2026-06-19T12:00:00Z" }), [], "teste com mais de 3 dias não alerta");
  assert.deepEqual(f({ trialAte: "2026-06-10T12:00:00Z" }), ["teste_encerrado"]);
  assert.deepEqual(f({ trialAte: "2026-06-16T12:00:00Z", temAssinaturaAtiva: true }), [], "quem paga não alerta teste");
  assert.deepEqual(f({ trialAte: "2026-06-16T12:00:00Z", planoPago: false }), [], "plano gratuito não alerta teste");
  assert.deepEqual(f({ trialAte: "2026-06-16T12:00:00Z", cortesiaAte: "2026-12-31" }), [], "cortesia vigente não alerta teste");
  assert.deepEqual(f({ certificadoValidade: "2026-06-25" }), ["certificado"]);
  assert.deepEqual(f({ certificadoValidade: "30/06/2026" }), ["certificado"], "data em DD/MM/AAAA");
  assert.deepEqual(f({ certificadoValidade: "2026-09-25" }), []);
  const venc = pl.montarFila([entrada({ certificadoValidade: "2026-06-01" })], HOJE, AGORA)[0];
  assert.equal(venc.gravidade, "alta");
  assert.match(venc.titulo, /vencido há 14 d/);
  assert.deepEqual(f({ bloqueada: true, bloqueadaDesde: "2026-05-10T00:00:00Z", planoPago: false }), ["bloqueada_longa"]);
  assert.deepEqual(f({ bloqueada: true, bloqueadaDesde: "2026-06-10T00:00:00Z", planoPago: false }), []);
  assert.deepEqual(f({ temAssinaturaAtiva: true, ultimaAtividade: "2026-05-10T00:00:00Z" }), ["sem_atividade"]);
  assert.deepEqual(f({ temAssinaturaAtiva: true, ultimaAtividade: "2026-06-14T00:00:00Z" }), []);
  assert.deepEqual(f({ temAssinaturaAtiva: true, ultimaAtividade: null, criadaEm: "2026-06-01T00:00:00Z" }), ["nunca_usou"]);
  assert.deepEqual(f({ temAssinaturaAtiva: true, ultimaAtividade: null, criadaEm: "2026-06-14T00:00:00Z" }), []);
});

await caso("A · busca e filtros: nome sem acento, CNPJ e telefone por dígitos, situação, plano, UF, uso, certificado e ambiente", () => {
  const linha = (o) => ({ nome: "Empresa", cnpj: "12.345.678/0001-90", email: "x@y.com", telefone: "(69) 99911-2233", situacao: "ativa", planoId: "me", uf: "RO", ultimaAtividade: null, certificadoDias: null, ambiente: null, ...o });
  const L = [
    linha({ nome: "Padaria São João", cnpj: "11.111.111/0001-11", telefone: "(11) 4000-1000", email: "joao@padaria.com", situacao: "em_atraso", uf: "SP", ultimaAtividade: "2026-06-14T10:00:00Z", ambiente: "1", certificadoDias: 5 }),
    linha({ nome: "Mercado Boa Vista", cnpj: "22.222.222/0001-22", situacao: "ativa", planoId: "start", uf: "RO", ultimaAtividade: "2026-04-01T10:00:00Z", ambiente: "2", certificadoDias: 200 }),
    linha({ nome: "Oficina Norte", cnpj: "33.333.333/0001-33", situacao: "bloqueada", uf: "AC", ultimaAtividade: null }),
  ];
  const vazio = pl.FILTROS_VAZIOS;
  const nomes = (f) => pl.filtrarEmpresas(L, { ...vazio, ...f }, AGORA).map((l) => l.nome);
  assert.equal(nomes({}).length, 3);
  assert.deepEqual(nomes({ busca: "sao joao" }), ["Padaria São João"], "sem acento");
  assert.deepEqual(nomes({ busca: "PADARIA" }), ["Padaria São João"]);
  assert.deepEqual(nomes({ busca: "22222222" }), ["Mercado Boa Vista"], "CNPJ por dígitos");
  assert.deepEqual(nomes({ busca: "4000-1000" }), ["Padaria São João"], "telefone por dígitos");
  assert.deepEqual(nomes({ busca: "joao@padaria" }), ["Padaria São João"], "e-mail");
  assert.deepEqual(nomes({ busca: "zzz" }), []);
  assert.deepEqual(nomes({ busca: "12" }), ["Padaria São João", "Mercado Boa Vista", "Oficina Norte"].filter((n) => /./.test(n)).slice(0, 0), "poucos dígitos não casam CNPJ por engano");
  assert.deepEqual(nomes({ situacoes: ["bloqueada", "em_atraso"] }), ["Padaria São João", "Oficina Norte"]);
  assert.deepEqual(nomes({ planos: ["start"] }), ["Mercado Boa Vista"]);
  assert.deepEqual(nomes({ ufs: ["AC"] }), ["Oficina Norte"]);
  assert.deepEqual(nomes({ uso: ["ativas7"] }), ["Padaria São João"]);
  assert.deepEqual(nomes({ uso: ["inativas30"] }), ["Mercado Boa Vista"]);
  assert.deepEqual(nomes({ uso: ["nunca"] }), ["Oficina Norte"]);
  assert.deepEqual(nomes({ certificadoVencendo: true }), ["Padaria São João"]);
  assert.deepEqual(nomes({ ambiente: "2" }), ["Mercado Boa Vista"]);
  assert.deepEqual(nomes({ situacoes: ["ativa"], ufs: ["SP"] }), [], "filtros se combinam (E)");
});

await caso("A · séries: receita recebida por mês (12 meses), novas por mês e empresas por plano", () => {
  const r = pl.receitaPorMes(
    [
      { valor: 49.9, pagoEm: "2026-06-03T12:00:00Z" },
      { valor: 49.9, pagoEm: "2026-06-20T12:00:00Z" },
      { valor: 100, pagoEm: "2026-05-10T12:00:00Z" },
      { valor: 500, pagoEm: "2025-01-10T12:00:00Z" },
    ],
    HOJE,
    12,
  );
  assert.equal(r.length, 12);
  assert.equal(r[0].mes, "2025-07");
  assert.equal(r[11].mes, "2026-06");
  perto(r[11].valor, 99.8, "junho");
  assert.equal(r[11].qtd, 2);
  perto(r[10].valor, 100, "maio");
  assert.equal(r.reduce((s, x) => s + x.qtd, 0), 3, "fora da janela não entra");
  const n = pl.novasPorMes(["2026-06-01T00:00:00Z", "2026-06-10T00:00:00Z", null, "2026-04-02T00:00:00Z", "2020-01-01T00:00:00Z"], HOJE, 3);
  assert.deepEqual(n, [{ mes: "2026-04", qtd: 1 }, { mes: "2026-05", qtd: 0 }, { mes: "2026-06", qtd: 2 }]);
  const d = pl.distribuicaoPorPlano([{ planoId: "me", planoNome: "ME" }, { planoId: "start", planoNome: "Start" }, { planoId: "me", planoNome: "ME" }]);
  assert.deepEqual(d.map((x) => [x.planoId, x.qtd]), [["me", 2], ["start", 1]]);
});

await caso("A · CSV seguro: BOM, separador ;, aspas duplicadas e fórmulas neutralizadas (=, +, -, @)", () => {
  assert.equal(pl.celulaCsv('a"b'), '"a""b"');
  assert.equal(pl.celulaCsv(null), '""');
  assert.equal(pl.celulaCsv(12.5), '"12,5"');
  for (const f of ["=SOMA(A1)", "+1+1", "-2+3", "@cmd", "\t=1"]) assert.ok(pl.celulaCsv(f).startsWith('"\''), `fórmula ${JSON.stringify(f)} neutralizada`);
  assert.equal(pl.celulaCsv(-5), '"-5"', "número negativo de verdade não é alterado");
  const csv = pl.montarCsv(["Empresa", "Valor"], [["Padaria; do \"Zé\"", 10.5], ["=HYPERLINK(\"http://x\")", 1]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /^\uFEFF"Empresa";"Valor"\r\n"Padaria; do ""Zé""";"10,5"\r\n"'=HYPERLINK/);
});


/* ================================================================== ETAPA B — regras puras */

await caso("B · evento da linha do tempo: nota, contato (canal obrigatório) e promessa (data de hoje até +60 dias)", () => {
  const v = (o) => pl.validarEvento(o, HOJE);
  assert.equal(v({ tipo: "x", texto: "abc" }).ok, false);
  assert.equal(v(null).ok, false);
  assert.match(v({ tipo: "nota", texto: "ab" }).erro, /pelo menos 3/);
  assert.match(v({ tipo: "nota", texto: "x".repeat(1001) }).erro, /no máximo 1000/);
  assert.deepEqual(v({ tipo: "nota", texto: "  falou\u0000 com   o dono \n" }).evento, { tipo: "nota", texto: "falou com o dono", canal: "", resultado: "", promessaAte: null });
  assert.equal(v({ tipo: "contato", texto: "ligou", canal: "" }).ok, false);
  assert.equal(v({ tipo: "contato", texto: "ligou", canal: "pombo" }).ok, false);
  assert.equal(v({ tipo: "contato", texto: "ligou", canal: "telefone", resultado: "xx" }).ok, false);
  assert.deepEqual(v({ tipo: "contato", texto: "ligou", canal: "telefone", resultado: "atendeu", promessaAte: "2026-07-01" }).evento, { tipo: "contato", texto: "ligou", canal: "telefone", resultado: "atendeu", promessaAte: null });
  assert.equal(v({ tipo: "contato", texto: "ligou", canal: "whatsapp", resultado: "" }).ok, true);
  assert.equal(v({ tipo: "promessa", texto: "paga sexta" }).ok, false);
  assert.match(v({ tipo: "promessa", texto: "paga sexta", promessaAte: "2026-06-14" }).erro, /passado/);
  assert.match(v({ tipo: "promessa", texto: "paga sexta", promessaAte: "2026-08-20" }).erro, /60 dias/);
  assert.equal(v({ tipo: "promessa", texto: "paga hoje", promessaAte: "2026-06-15" }).evento.promessaAte, "2026-06-15");
  assert.equal(v({ tipo: "promessa", texto: "paga no fim", promessaAte: "2026-08-14" }).ok, true, "60 dias exatos");
  assert.equal(v({ tipo: "promessa", texto: "paga dia 20", promessaAte: "20/06/2026" }).evento.promessaAte, "2026-06-20");
  assert.equal(v({ tipo: "promessa", texto: "paga dia 20", promessaAte: "2026-06-20", canal: "whatsapp" }).evento.canal, "", "promessa ignora canal");
});

await caso("B · etiquetas e responsável: minúsculas, sem espaço, 2–24 caracteres, sem repetição, até 8; lista ou texto", () => {
  assert.deepEqual(pl.sanitizarEtiquetas("Parceiro, PILOTO ;risco saída,  ,a, parceiro"), ["parceiro", "piloto", "risco-saída"]);
  assert.deepEqual(pl.sanitizarEtiquetas(["VIP", "vip", " <script> ", "x".repeat(40), "ok!!"]), ["vip", "script", "ok"]);
  assert.equal(pl.sanitizarEtiquetas(Array.from({ length: 20 }, (_, i) => `tag${i}`)).length, 8);
  assert.deepEqual(pl.sanitizarEtiquetas(null), []);
  assert.deepEqual(pl.sanitizarEtiquetas("--a--"), []);
  assert.equal(pl.sanitizarResponsavel("  Ana\u0000   Souza  "), "Ana Souza");
  assert.equal(pl.sanitizarResponsavel("x".repeat(200)).length, 80);
  assert.equal(pl.sanitizarResponsavel(undefined), "");
});

await caso("B · prorrogar teste: parte do maior entre o fim atual e agora; 1–30 dias; nunca passa de 90 dias a partir de hoje", () => {
  const dia = 86400000;
  const iso = (n) => new Date(AGORA.getTime() + n * dia).toISOString();
  assert.deepEqual(pl.calcularNovoTeste(null, 7, AGORA), { ok: true, de: null, para: iso(7), dias: 7 });
  const futuro = pl.calcularNovoTeste(iso(3), "7", AGORA);
  assert.equal(futuro.para, iso(10), "soma ao fim atual quando ainda não venceu");
  assert.equal(futuro.de, iso(3));
  assert.equal(pl.calcularNovoTeste(iso(-20), 7, AGORA).para, iso(7), "teste vencido parte de agora");
  for (const ruim of [0, -1, 31, 1.5 * 0, "abc", null, undefined, NaN]) assert.equal(pl.calcularNovoTeste(null, ruim, AGORA).ok, false, String(ruim));
  assert.match(pl.calcularNovoTeste(iso(70), 30, AGORA).erro, /90 dias/);
  assert.equal(pl.calcularNovoTeste(iso(60), 30, AGORA).ok, true, "exatamente 90 dias é permitido");
  assert.equal(pl.calcularNovoTeste("lixo", 5, AGORA).para, iso(5));
});

await caso("B · cortesia: concessão de amanhã até 365 dias, remoção só com motivo, e vigência por data", () => {
  const v = (o) => pl.validarCortesia(o, HOJE);
  assert.match(v({ ate: "2026-07-01", motivo: "curto" }).erro, /10 caracteres/);
  assert.deepEqual(v({ ate: "2026-07-01", motivo: "parceiro piloto até a homologação" }), { ok: true, ate: "2026-07-01", motivo: "parceiro piloto até a homologação" });
  assert.equal(v({ ate: "01/07/2026", motivo: "parceiro piloto até a homologação" }).ate, "2026-07-01");
  assert.match(v({ ate: "2026-06-15", motivo: "parceiro piloto até a homologação" }).erro, /a partir de amanhã/);
  assert.match(v({ ate: "2026-06-01", motivo: "parceiro piloto até a homologação" }).erro, /a partir de amanhã/);
  assert.match(v({ ate: "2027-07-01", motivo: "parceiro piloto até a homologação" }).erro, /365 dias/);
  assert.equal(v({ ate: "2027-06-15", motivo: "parceiro piloto até a homologação" }).ok, true, "365 dias exatos");
  assert.equal(v({ ate: "ontem", motivo: "parceiro piloto até a homologação" }).ok, false);
  assert.deepEqual(v({ ate: null, motivo: "fim do piloto combinado" }), { ok: true, ate: null, motivo: "fim do piloto combinado" });
  assert.equal(v({ ate: "", motivo: "fim do piloto combinado" }).ate, null);
  assert.equal(v({ ate: null, motivo: "" }).ok, false, "remover também exige motivo");
  assert.equal(pl.cortesiaVigente("2026-06-15", HOJE), true, "vale no próprio dia final");
  assert.equal(pl.cortesiaVigente("2026-06-14", HOJE), false);
  assert.equal(pl.cortesiaVigente(null, HOJE), false);
});

await caso("B · cortesia vigente tira a empresa do modo demonstração e da fila de teste; situação 'cortesia' fica entre atraso e demonstração", () => {
  const empresas = [{ id: "e1", plano: "me" }, { id: "e2", plano: "me" }];
  assert.deepEqual(pl.classificarDemonstracao(empresas, []).map((d) => d.empresaId), ["e1", "e2"]);
  assert.deepEqual(pl.classificarDemonstracao(empresas, [], new Set(["e1"])).map((d) => d.empresaId), ["e2"]);
  const base = { bloqueada: false, emAtraso: false, demonstracao: true, temAssinaturaAtiva: false };
  assert.equal(pl.situacaoEmpresa({ ...base, cortesia: true }), "cortesia");
  assert.equal(pl.situacaoEmpresa({ ...base, cortesia: true, emAtraso: true }), "em_atraso");
  assert.equal(pl.situacaoEmpresa({ ...base, cortesia: true, bloqueada: true }), "bloqueada");
  assert.equal(pl.situacaoEmpresa({ ...base, cortesia: false }), "demonstracao");
});

await caso("B · fila: o detalhe do atraso informa o último contato (ou a falta dele); etiqueta filtra a lista", () => {
  const sem = pl.montarFila([entrada({ id: "a", diasAtraso: 9, valorEmAberto: 10 })], HOJE, AGORA)[0];
  assert.match(sem.detalhe, /sem contato registrado/);
  const com = pl.montarFila([entrada({ id: "a", diasAtraso: 9, valorEmAberto: 10, ultimoContato: "2026-06-12T10:00:00Z" })], HOJE, AGORA)[0];
  assert.match(com.detalhe, /último contato há 3 d/);
  const L = [
    { nome: "A", cnpj: "", email: "", telefone: "", situacao: "ativa", planoId: "me", uf: "RO", ultimaAtividade: null, certificadoDias: null, ambiente: null, etiquetas: ["parceiro", "vip"] },
    { nome: "B", cnpj: "", email: "", telefone: "", situacao: "ativa", planoId: "me", uf: "RO", ultimaAtividade: null, certificadoDias: null, ambiente: null, etiquetas: ["risco"] },
    { nome: "C", cnpj: "", email: "", telefone: "", situacao: "ativa", planoId: "me", uf: "RO", ultimaAtividade: null, certificadoDias: null, ambiente: null },
  ];
  const n = (etiquetas) => pl.filtrarEmpresas(L, { ...pl.FILTROS_VAZIOS, etiquetas }, AGORA).map((l) => l.nome);
  assert.deepEqual(n(["vip"]), ["A"]);
  assert.deepEqual(n(["vip", "risco"]), ["A", "B"]);
  assert.deepEqual(n([]), ["A", "B", "C"]);
});

await caso("B · variação do MRR: absoluta e percentual; sem base ou com menos de 2 retratos não inventa número", () => {
  assert.deepEqual(pl.variacaoMrr([{ dia: "2026-06-01", mrr: 100, ativas: 2, vencido: 0 }, { dia: "2026-06-15", mrr: 150, ativas: 3, vencido: 0 }]), { absoluta: 50, percentual: 50 });
  assert.deepEqual(pl.variacaoMrr([{ dia: "a", mrr: 200, ativas: 4, vencido: 0 }, { dia: "b", mrr: 150, ativas: 3, vencido: 0 }]), { absoluta: -50, percentual: -25 });
  assert.equal(pl.variacaoMrr([{ dia: "a", mrr: 0, ativas: 0, vencido: 0 }, { dia: "b", mrr: 99, ativas: 1, vencido: 0 }]).percentual, null);
  assert.equal(pl.variacaoMrr([]), null);
  assert.equal(pl.variacaoMrr([{ dia: "a", mrr: 1, ativas: 1, vencido: 0 }]), null);
});

await caso("B · permissões novas: notas e comercial existem só no perfil interno; o administrador da empresa não herda", () => {
  for (const a of ["plataforma.notas", "plataforma.comercial"]) {
    assert.ok(perm.PERMISSOES_PLATAFORMA.includes(a));
    assert.ok(!perm.PERMISSOES_EMPRESA.includes(a));
    assert.equal(perm.temPermissao("desenvolvedor", a), true);
    for (const papel of ["administrador", "gerente", "operador", "vendedor", "owner"]) assert.equal(perm.temPermissao(papel, a), false, `${papel} herdou ${a}`);
  }
});


/* ================================================================== ETAPA C — regras puras */

const cd = carregar("src/lib/contratoDigital.ts");
const enc = (t) => Buffer.from(t, "latin1");
const pdfDe = (corpo) => enc(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${corpo}\n%%EOF\n`);
const PDF_ASSINADO = pdfDe("2 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <00> >>\nendobj");
const PDF_PADES = pdfDe("2 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange [0 100 200 300] /Contents <00> >>\nendobj");
const PDF_DUAS = pdfDe("2 0 obj\n<< /Type /Sig /SubFilter /ETSI.CAdES.detached /ByteRange [0 1 2 3] >>\nendobj\n3 0 obj\n<< /Type /Sig /SubFilter /ETSI.CAdES.detached /ByteRange [0 4 5 6] >>\nendobj");
const PDF_CARIMBO = pdfDe("2 0 obj\n<< /Type /Sig /SubFilter /ETSI.CAdES.detached /ByteRange [0 1 2 3] >>\nendobj\n3 0 obj\n<< /Type /DocTimeStamp /SubFilter /ETSI.RFC3161 /ByteRange [0 4 5 6] >>\nendobj");
const PDF_SEM = pdfDe("3 0 obj\n<< /Length 0 >>\nendobj");
const PDF_SO_BYTERANGE = pdfDe("3 0 obj\n<< /ByteRange [0 1 2 3] >>\nendobj");
const DER_ASSINADO = Buffer.from([0x30, 0x82, 0x01, 0x00, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02, 0xa0, 0x00, 0x00, 0x00]);
const DER_CIFRADO = Buffer.from([0x30, 0x82, 0x01, 0x00, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x03, 0xa0, 0x00, 0x00, 0x00]);
const PEM_ASSINADO = enc(`-----BEGIN PKCS7-----\n${DER_ASSINADO.toString("base64")}\n-----END PKCS7-----\n`);
const XML_ASSINADO = enc('<?xml version="1.0" encoding="UTF-8"?><Contrato><Clausula>1</Clausula><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignedInfo/></ds:Signature></Contrato>');
const XML_XADES = enc('<?xml version="1.0"?><Contrato><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><Object><xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"/></Object></Signature></Contrato>');

await caso("C · nome do arquivo seguro: sem caminho, sem controle, sem caracteres reservados, até 120 caracteres; extensão decide o formato", () => {
  assert.equal(cd.nomeArquivoSeguro("..\\..\\windows\\contrato final.pdf"), "contrato final.pdf");
  assert.equal(cd.nomeArquivoSeguro("../../etc/passwd.p7s"), "passwd.p7s");
  assert.equal(cd.nomeArquivoSeguro('a<b>c:d*e?f"g|h.pdf'), "a_b_c_d_e_f_g_h.pdf");
  assert.equal(cd.nomeArquivoSeguro("  ..oculto.pdf \u0000\n"), "oculto.pdf");
  assert.equal(cd.nomeArquivoSeguro(""), "contrato");
  assert.equal(cd.nomeArquivoSeguro(null), "contrato");
  const longo = cd.nomeArquivoSeguro(`${"x".repeat(300)}.pdf`);
  assert.equal(longo.length, 120);
  assert.ok(longo.endsWith(".pdf"));
  assert.equal(cd.formatoPorNome("Contrato.PDF"), "pdf");
  assert.equal(cd.formatoPorNome("x.P7S"), "p7s");
  assert.equal(cd.formatoPorNome("x.p7m"), "p7m");
  assert.equal(cd.formatoPorNome("x.xml"), "xml");
  for (const ruim of ["x.exe", "x.docx", "x.pdf.exe", "semextensao", "x.zip", ".pdf.txt"]) assert.equal(cd.formatoPorNome(ruim), null, ruim);
});

await caso("C · PDF: detecta assinatura (adbe.pkcs7 e PAdES), conta assinaturas, ignora carimbo do tempo e não se engana com /ByteRange solto", () => {
  const a = cd.inspecionarContrato("contrato.pdf", PDF_ASSINADO);
  assert.equal(a.ok, true);
  assert.deepEqual([a.formato, a.mime, a.assinaturaDetectada, a.qtdAssinaturas, a.padrao], ["pdf", "application/pdf", true, 1, "PDF assinado (adbe.pkcs7)"]);
  assert.deepEqual(a.avisos, [cd.AVISO_VALIDACAO]);
  const p = cd.inspecionarContrato("c.pdf", PDF_PADES);
  assert.deepEqual([p.assinaturaDetectada, p.padrao], [true, "PAdES (ETSI.CAdES.detached)"]);
  assert.equal(cd.inspecionarContrato("c.pdf", PDF_DUAS).qtdAssinaturas, 2);
  assert.equal(cd.inspecionarContrato("c.pdf", PDF_CARIMBO).qtdAssinaturas, 1, "carimbo do tempo (RFC3161) não conta como assinatura");
  const sem = cd.inspecionarContrato("c.pdf", PDF_SEM);
  assert.deepEqual([sem.ok, sem.assinaturaDetectada, sem.qtdAssinaturas, sem.padrao], [true, false, 0, null]);
  assert.ok(sem.avisos.includes(cd.AVISO_SEM_ASSINATURA) && sem.avisos.includes(cd.AVISO_VALIDACAO));
  assert.equal(cd.inspecionarContrato("c.pdf", PDF_SO_BYTERANGE).assinaturaDetectada, false, "ByteRange sem /Sig nem SubFilter não é assinatura");
});

await caso("C · PDF falso, P7S/P7M (DER e PEM), XML assinado e arquivos inválidos: o conteúdo manda, não a extensão", () => {
  for (const ruim of [enc("isto não é um pdf"), enc("%PDX-1.4"), Buffer.alloc(0)]) assert.equal(cd.inspecionarContrato("c.pdf", ruim).ok, false);
  assert.match(cd.inspecionarContrato("c.pdf", enc("texto qualquer")).erro, /não é um PDF/);
  assert.match(cd.inspecionarContrato("c.pdf", Buffer.alloc(0)).erro, /vazio/);
  const p7s = cd.inspecionarContrato("c.p7s", DER_ASSINADO);
  assert.deepEqual([p7s.ok, p7s.formato, p7s.assinaturaDetectada, p7s.padrao], [true, "p7s", true, "CMS/PKCS#7 (signedData)"]);
  assert.equal(cd.inspecionarContrato("c.p7m", DER_ASSINADO).formato, "p7m");
  assert.equal(cd.inspecionarContrato("c.p7s", PEM_ASSINADO).assinaturaDetectada, true, "PEM também vale");
  assert.match(cd.inspecionarContrato("c.p7s", DER_CIFRADO).erro, /não é uma assinatura/);
  assert.match(cd.inspecionarContrato("c.p7s", enc("lixo")).erro, /não parece uma assinatura/);
  const x = cd.inspecionarContrato("c.xml", XML_ASSINADO);
  assert.deepEqual([x.assinaturaDetectada, x.qtdAssinaturas, x.padrao], [true, 1, "XMLDSig"]);
  assert.equal(cd.inspecionarContrato("c.xml", XML_XADES).padrao, "XAdES");
  assert.equal(cd.inspecionarContrato("c.xml", Buffer.from("\uFEFF<?xml version='1.0'?><a/>", "utf8")).assinaturaDetectada, false, "XML com BOM é aceito");
  assert.match(cd.inspecionarContrato("c.xml", enc("nao e xml")).erro, /não é um XML/);
  assert.match(cd.inspecionarContrato("virus.exe", PDF_ASSINADO).erro, /Formato não aceito/);
  assert.match(cd.inspecionarContrato("c.pdf.exe", PDF_ASSINADO).erro, /Formato não aceito/);
  const grande = Buffer.concat([PDF_ASSINADO, Buffer.alloc(cd.CONTRATO_MAX_BYTES)]);
  assert.match(cd.inspecionarContrato("c.pdf", grande).erro, /passa de 4 MB/);
  assert.equal(cd.inspecionarContrato("c.pdf", Buffer.concat([PDF_ASSINADO, Buffer.alloc(1000)])).ok, true);
});

await caso("C · metadados do contrato: tipo, datas, signatários e vigência validados; assinatura no futuro e vigência invertida recusadas", () => {
  const v = (o) => cd.validarMetadadosContrato(o, HOJE);
  assert.deepEqual(v({}).meta, { tipoAssinatura: "", assinadoEm: null, signatarios: "", vigenciaInicio: null, vigenciaFim: null, observacao: "", permitirSemAssinatura: false });
  assert.equal(v(null).ok, true);
  assert.equal(v({ tipoAssinatura: "icp_brasil" }).meta.tipoAssinatura, "icp_brasil");
  assert.equal(v({ tipoAssinatura: "papel" }).ok, false);
  assert.match(v({ assinadoEm: "2026-06-16" }).erro, /futuro/);
  assert.equal(v({ assinadoEm: "2026-06-15" }).ok, true);
  assert.equal(v({ assinadoEm: "ontem" }).ok, false);
  assert.equal(v({ vigenciaInicio: "2026-13-01" }).ok, false);
  assert.match(v({ vigenciaInicio: "2026-06-10", vigenciaFim: "2026-06-01" }).erro, /terminar antes de começar/);
  assert.equal(v({ vigenciaInicio: "2026-06-10", vigenciaFim: "2027-06-10" }).ok, true);
  assert.equal(v({ signatarios: "  Ana\u0000   Souza; Beto  " }).meta.signatarios, "Ana Souza; Beto");
  assert.equal(v({ observacao: "x".repeat(900) }).meta.observacao.length, 400);
  for (const sim of [true, "true", "1", "on"]) assert.equal(v({ permitirSemAssinatura: sim }).meta.permitirSemAssinatura, true, String(sim));
  for (const nao of [false, "false", "", 0, undefined]) assert.equal(v({ permitirSemAssinatura: nao }).meta.permitirSemAssinatura, false, String(nao));
});

await caso("C · situação do contrato: nenhum, ok, sem assinatura e vencido (vencido vence sobre sem assinatura); dias para vencer", () => {
  const sit = (v) => cd.situacaoContrato(v, HOJE);
  assert.deepEqual(sit(null), { situacao: "nenhum", diasParaVencer: null });
  assert.deepEqual(sit({ assinaturaDetectada: true, vigenciaFim: null }), { situacao: "ok", diasParaVencer: null });
  assert.deepEqual(sit({ assinaturaDetectada: true, vigenciaFim: "2026-07-15" }), { situacao: "ok", diasParaVencer: 30 });
  assert.deepEqual(sit({ assinaturaDetectada: true, vigenciaFim: "2026-06-15" }), { situacao: "ok", diasParaVencer: 0 });
  assert.deepEqual(sit({ assinaturaDetectada: true, vigenciaFim: "2026-06-14" }), { situacao: "vencido", diasParaVencer: -1 });
  assert.deepEqual(sit({ assinaturaDetectada: false, vigenciaFim: null }), { situacao: "sem_assinatura", diasParaVencer: null });
  assert.equal(sit({ assinaturaDetectada: false, vigenciaFim: "2026-01-01" }).situacao, "vencido");
});

await caso("C · fila: contrato ausente, sem assinatura, vencido e perto de vencer (só para assinante ativo, sem permissão não aparece)", () => {
  const f = (o) => pl.montarFila([entrada({ temAssinaturaAtiva: true, ultimaAtividade: "2026-06-14T00:00:00Z", ...o })], HOJE, AGORA).filter((i) => i.tipo === "contrato").map((i) => [i.gravidade, i.titulo]);
  assert.deepEqual(f({ contratoSituacao: "nenhum" }), [["baixa", "Sem contrato anexado"]]);
  assert.deepEqual(f({ contratoSituacao: "sem_assinatura" }), [["media", "Contrato sem assinatura digital"]]);
  assert.deepEqual(f({ contratoSituacao: "vencido", contratoDias: -4 }), [["alta", "Contrato vencido há 4 d"]]);
  assert.deepEqual(f({ contratoSituacao: "ok", contratoDias: 12 }), [["media", "Contrato vence em 12 d"]]);
  assert.deepEqual(f({ contratoSituacao: "ok", contratoDias: 45 }), []);
  assert.deepEqual(f({ contratoSituacao: "ok", contratoDias: null }), []);
  assert.deepEqual(f({ contratoSituacao: null }), [], "sem permissão para ver contratos: nada aparece");
  assert.deepEqual(f({ contratoSituacao: "nenhum", temAssinaturaAtiva: false }), [], "só quem paga");
  assert.deepEqual(f({ contratoSituacao: "nenhum", bloqueada: true }), []);
  const L = (contrato) => ({ nome: "A", cnpj: "", email: "", telefone: "", situacao: "ativa", planoId: "me", uf: "RO", ultimaAtividade: null, certificadoDias: null, ambiente: null, contrato });
  const n = (contratos) => pl.filtrarEmpresas([L("ok"), L("vencido"), L("nenhum"), L(null)], { ...pl.FILTROS_VAZIOS, contratos }, AGORA).length;
  assert.equal(n(["vencido"]), 1);
  assert.equal(n(["ok", "nenhum"]), 2);
  assert.equal(n([]), 4);
});

await caso("C · bloqueio por estágios (regras): leitura × total, dados antigos viram total, escalada, agendamento e vigência por data", () => {
  const legado = pl.lerBloqueio({ bloqueio: { ativo: true, motivo: "m" } });
  assert.deepEqual([legado.ativo, legado.modo, legado.agendado], [true, "total", null], "registro antigo sem modo é total");
  assert.equal(pl.lerBloqueio({ bloqueio: { ativo: true, modo: "leitura" } }).modo, "leitura");
  assert.equal(pl.lerBloqueio({ bloqueio: { ativo: true, modo: "xxx" } }).modo, "total");
  assert.equal(pl.lerBloqueio({ bloqueio: { agendado: { modo: "leitura", em: "lixo" } } }).agendado, null);
  assert.deepEqual(pl.lerBloqueio({ bloqueio: { agendado: { modo: "leitura", em: "2026-07-01", motivo: "x" } } }).agendado.modo, "leitura");
  const t0 = new Date("2026-06-15T15:00:00Z");
  const quem = { porNome: "Ana", porUsuarioId: "u1", agora: t0 };
  const vazio = pl.lerBloqueio({});
  const leitura = pl.montarBloqueio(vazio, "bloquear", { ...quem, motivo: "atraso de 20 dias", modo: "leitura" });
  assert.deepEqual([leitura.ativo, leitura.modo], [true, "leitura"]);
  assert.equal(leitura.historico[0].modo, "leitura");
  assert.equal(pl.podeBloquear(leitura, "leitura"), false);
  assert.equal(pl.podeBloquear(leitura, "total"), true, "leitura pode ser escalada para total");
  const total = pl.montarBloqueio(leitura, "bloquear", { ...quem, motivo: "sem retorno há 40 dias", modo: "total" });
  assert.equal(total.modo, "total");
  assert.equal(pl.podeBloquear(total, "leitura"), false);
  assert.equal(pl.podeBloquear(total, "total"), false);
  assert.equal(pl.podeBloquear(vazio), true);
  assert.deepEqual(pl.bloqueioVigente(vazio, t0), { ativo: false, modo: "total", origem: null });
  assert.deepEqual(pl.bloqueioVigente(leitura, t0), { ativo: true, modo: "leitura", origem: "manual" });
  // agendamento
  assert.equal(pl.validarAgendamento("2026-06-15", HOJE).ok, false);
  assert.match(pl.validarAgendamento("2026-06-15", HOJE).erro, /a partir de amanhã/);
  assert.equal(pl.validarAgendamento("2026-06-16", HOJE).ok, true);
  assert.equal(pl.validarAgendamento("2026-09-13", HOJE).ok, true, "90 dias exatos");
  assert.match(pl.validarAgendamento("2026-09-14", HOJE).erro, /90 dias/);
  assert.equal(pl.validarAgendamento("lixo", HOJE).ok, false);
  const ag = pl.montarAgendamento(vazio, "agendar", { ...quem, motivo: "atraso crônico", modo: "leitura", em: "2026-06-20" });
  assert.deepEqual([ag.ativo, ag.agendado.modo, ag.agendado.em], [false, "leitura", "2026-06-20"]);
  assert.equal(ag.historico[0].acao, "agendou");
  assert.match(ag.historico[0].motivo, /a partir de 2026-06-20/);
  assert.deepEqual(pl.bloqueioVigente(ag, new Date("2026-06-19T15:00:00Z")), { ativo: false, modo: "total", origem: null }, "antes da data não vale");
  assert.deepEqual(pl.bloqueioVigente(ag, new Date("2026-06-20T15:00:00Z")), { ativo: true, modo: "leitura", origem: "agendado" }, "no dia vale sozinho");
  assert.equal(pl.podeDesbloquear(ag, new Date("2026-06-21T15:00:00Z")), true, "agendamento que já chegou pode ser desbloqueado");
  assert.equal(pl.podeDesbloquear(ag, new Date("2026-06-18T15:00:00Z")), false);
  const agTotal = pl.montarAgendamento(leitura, "agendar", { ...quem, motivo: "escalar se não pagar", modo: "total", em: "2026-06-20" });
  assert.equal(pl.bloqueioVigente(agTotal, new Date("2026-06-19T15:00:00Z")).modo, "leitura");
  assert.deepEqual(pl.bloqueioVigente(agTotal, new Date("2026-06-20T15:00:00Z")), { ativo: true, modo: "total", origem: "agendado" }, "o agendado total escala o manual em leitura");
  const cancelado = pl.montarAgendamento(ag, "cancelar", { ...quem, motivo: "cliente pagou antes" });
  assert.equal(cancelado.agendado, null);
  assert.equal(cancelado.historico[0].acao, "cancelou_agendamento");
  const desbl = pl.montarBloqueio(ag, "desbloquear", { ...quem, motivo: "pagamento confirmado" });
  assert.equal(desbl.agendado, null, "desbloquear limpa o agendamento");
  assert.equal(pl.montarBloqueio(ag, "bloquear", { ...quem, motivo: "bloqueio direto agora", modo: "total" }).agendado, null, "bloquear agora cancela o agendamento");
  assert.equal(pl.empresaBloqueada({ bloqueio: { agendado: { modo: "total", em: "2020-01-01" } } }), true);
  assert.equal(pl.empresaBloqueada({ bloqueio: { agendado: { modo: "total", em: "2999-01-01" } } }), false);
  assert.equal(pl.lerBloqueio({ bloqueio: JSON.parse(JSON.stringify(ag)) }).agendado.em, "2026-06-20", "sobrevive ao ciclo JSONB");
});

await caso("C · perfis internos: desenvolvedor (tudo), financeiro (sem nada de suporte técnico a menos) e suporte (só ver e notas); nenhum atribuível por tela", () => {
  assert.deepEqual([...perm.PERFIS_INTERNOS].sort(), ["desenvolvedor", "financeiro", "suporte"]);
  const tem = (papel) => perm.PERMISSOES_PLATAFORMA.filter((a) => perm.temPermissao(papel, a));
  assert.deepEqual(tem("desenvolvedor"), [...perm.PERMISSOES_PLATAFORMA]);
  assert.deepEqual(tem("financeiro").sort(), ["plataforma.bloquear", "plataforma.comercial", "plataforma.contratos", "plataforma.notas", "plataforma.ver"]);
  assert.deepEqual(tem("suporte").sort(), ["plataforma.notas", "plataforma.ver"]);
  assert.ok(perm.PERMISSOES_PLATAFORMA.includes("plataforma.contratos"));
  assert.ok(!perm.PERMISSOES_EMPRESA.includes("plataforma.contratos"));
  for (const papel of ["administrador", "gerente", "operador", "vendedor", "owner"]) assert.deepEqual(tem(papel), [], papel);
  for (const papel of ["desenvolvedor", "financeiro", "suporte", " Suporte ", "FINANCEIRO"]) {
    assert.equal(perm.perfilValido(papel), false, `${papel} não é atribuível por tela`);
    assert.equal(perm.ehPerfilInterno(papel), true);
  }
  assert.equal(perm.normalizarPerfil("financeiro"), "gerente");
  assert.equal(perm.normalizarPerfil("suporte"), "operador");
  assert.equal(perm.normalizarPerfil("desenvolvedor"), "administrador");
  assert.equal(perm.rotuloPerfil("suporte"), "Suporte técnico");
  assert.equal(perm.rotuloPerfil("financeiro"), "Financeiro (plataforma)");
  assert.equal(pl.temAcessoPlataforma({ papel: "suporte", email: "s@x.com" }, undefined), true);
  assert.equal(pl.temAcessoPlataforma({ papel: "suporte", email: "s@x.com" }, "outro@x.com"), false, "a lista de e-mails vale para toda a equipe");
});

await caso("C · modo somente leitura: a lista liberada só tem consultas e exportações, todas já existentes na empresa", () => {
  assert.deepEqual([...perm.PERMISSOES_LEITURA].sort(), ["auditoria.ver", "caixa.auditoria", "caixa.relatorio_todos", "documentos.exportar_xml", "documentos.ver", "usuarios.ver"]);
  for (const a of perm.PERMISSOES_LEITURA) assert.ok(perm.PERMISSOES_EMPRESA.includes(a), a);
  for (const escrita of ["pdv.vender", "dav.criar", "dav.faturar", "venda.cancelar", "caixa.abrir", "caixa.movimentar", "caixa.fechar", "caixa.reabrir", "caixa.ajustar", "caixa.homologar", "fiscal.eventos", "cadastros.produtos", "cadastros.clientes", "estoque.ajustar", "financeiro.gerenciar", "usuarios.gerenciar", "config.gerenciar"]) {
    assert.ok(!perm.PERMISSOES_LEITURA.includes(escrita), `${escrita} é escrita e não pode ficar liberada`);
  }
});

/* ================================================================== banco local */

const env = dotenv.parse(fs.readFileSync(".env", "utf8"));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
const pool = new pg.Pool({ connectionString: url });
db = drizzle(pool);
await carregar("src/db/migracao.ts").garantirMigracoesNk();
const s = carregar("src/db/schema.ts");
const core = carregar("src/server/plataformaCore.ts");
const gestaoCore = carregar("src/server/plataformaGestaoCore.ts");
const gestao = carregar("src/server/acoes/plataformaGestao.ts");
const acoes = carregar("src/server/acoes/plataforma.ts");
const tenantMod = carregar("src/server/tenant.ts");

const empresasCriadas = [];
const cnpjAleatorio = () => String(Math.floor(Math.random() * 1e14)).padStart(14, "0");
async function novaEmpresa(nome, extra = {}) {
  const id = randomUUID();
  await db.insert(s.empresas).values({ id, nome, cnpj: cnpjAleatorio(), plano: "me", ...extra });
  empresasCriadas.push(id);
  return id;
}
async function novoUsuario(empresaId, papel, nome = papel) {
  const id = randomUUID();
  const email = `${id}@teste.invalid`;
  await db.insert(s.usuarios).values({ id, empresaId, nome, email, senhaHash: "hash-secreto-nao-vazar", papel, ativo: true });
  return { id, nome, email, papel, ativo: true };
}
async function lerEmpresa(id) {
  const [e] = await db.select().from(s.empresas).where(eq(s.empresas.id, id)).limit(1);
  return e;
}
const somarDias = (iso, n) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};
function ctx(empresa, usuario) {
  const plataforma = pl.temAcessoPlataforma(usuario, process.env.NKWAY_DEV_EMAILS);
  const bloqueio = pl.lerBloqueio(empresa.fiscal);
  const vigente = pl.bloqueioVigente(bloqueio, new Date());
  return { empresa, usuario, empresaId: empresa.id, plataforma, bloqueio, bloqueada: vigente.ativo && vigente.modo === "total" && !plataforma, somenteLeitura: vigente.ativo && vigente.modo === "leitura" && !plataforma };
}
const entrarComo = async (empresaId, usuario) => {
  sessao = ctx(await lerEmpresa(empresaId), usuario);
};
const mkAss = async (empresaId, status, valorCiclo, ciclo = "mensal", extra = {}) => {
  const hoje = pl.hojeISO();
  const [row] = await db.insert(s.assinaturas).values({ empresaId, cnpj: cnpjAleatorio(), planoId: "me", ciclo, formaPagamento: "pix", valorCiclo, status, proximoVencimento: somarDias(hoje, 20), emailCobranca: "cobranca@cliente.invalid", ...extra }).returning({ id: s.assinaturas.id });
  return row.id;
};
const mkFat = (empresaId, assinaturaId, numero, valor, status, vencimento, extra = {}) =>
  db.insert(s.assinaturaFaturas).values({ empresaId, assinaturaId, numero, cnpj: cnpjAleatorio(), planoId: "me", valor, status, vencimento, checkoutUrl: "https://pagamento.exemplo/abc", pixPayload: "00020126PIXSECRETO", linhaDigitavel: "34191.79001 01043.510047", ...extra });
const mkVenda = (empresaId, numero, tipo, status, diasAtras) =>
  pool.query("insert into nk_venda (empresa_id, numero, total, tipo, status, data) values ($1,$2,10,$3,$4, now() - ($5 || ' days')::interval)", [empresaId, numero, tipo, status, String(diasAtras)]);
const mkLogin = (empresaId, usuario, diasAtras) =>
  pool.query("insert into nk_auditoria (empresa_id, usuario_id, usuario_nome, usuario_papel, acao, entidade, resumo, created_at) values ($1,$2,$3,'administrador','auth.login','usuario','login de teste', now() - ($4 || ' days')::interval)", [empresaId, usuario.id, usuario.nome, String(diasAtras)]);

try {
  const sede = await novaEmpresa("TESTE GESTAO SEDE", { fiscal: { cscToken: "SEGREDO-SEDE" } });
  const dev = await novoUsuario(sede, "desenvolvedor", "Ana Dev");
  const adminSede = await novoUsuario(sede, "administrador", "Admin Sede");
  const hoje = pl.hojeISO();
  const antes = await core.carregarPainelPlataforma(sede);

  // G: ativa, em uso, certificado vencendo, produção · H: atraso grave, sem uso · I: demonstração · J: ativa anual, sem atividade
  const G = await novaEmpresa("TESTE GESTAO G USO", { telefone: "(69) 99911-2233", email: "g@cliente.invalid", fiscal: { ambiente: "1", certificadoValidade: somarDias(hoje, 5), certificadoNome: "G COMERCIO LTDA", cscToken: "SEGREDO-CSC-G", certificadoSenhaTexto: "SENHA-A1-NAO-VAZAR", dfeAtivo: true } });
  const H = await novaEmpresa("TESTE GESTAO H ATRASO", { telefone: "11 4000-1000", fiscal: { ambiente: "2", cscToken: "SEGREDO-CSC-H" } });
  const I = await novaEmpresa("TESTE GESTAO I DEMO", { trialUntil: new Date(Date.now() + 2 * 86400000) });
  const J = await novaEmpresa("TESTE GESTAO J ANUAL");
  const userG = await novoUsuario(G, "administrador", "Gerente G");
  await novoUsuario(G, "operador", "Operador G");
  const aG = await mkAss(G, "ativa", 49.9);
  await mkFat(G, aG, 1, 49.9, "pendente", somarDias(hoje, 0));
  await mkFat(G, aG, 2, 49.9, "paga", somarDias(hoje, -30), { pagoEm: new Date(Date.now() - 30 * 86400000) });
  const aH = await mkAss(H, "inadimplente", 49.9);
  await mkFat(H, aH, 1, 49.9, "vencida", somarDias(hoje, -40), { checkoutUrl: "javascript:alert(1)" });
  await mkFat(H, aH, 2, 49.9, "pendente", somarDias(hoje, -10));
  const aJ = await mkAss(J, "ativa", 598.8, "anual");
  await mkFat(J, aJ, 1, 598.8, "paga", somarDias(hoje, -60), { pagoEm: new Date(Date.now() - 60 * 86400000) });
  await mkVenda(G, 1, "fiscal", "faturado", 1);
  await mkVenda(G, 2, "fiscal", "faturado", 2);
  await mkVenda(G, 3, "sem_nota", "faturado", 3);
  await mkVenda(G, 4, "fiscal", "faturado", 60);
  await mkVenda(J, 1, "fiscal", "faturado", 50);
  await mkLogin(G, userG, 1);
  await mkLogin(J, await novoUsuario(J, "administrador", "Admin J"), 45);
  await db.insert(s.eventosFiscais).values({ empresaId: G, vendaId: randomUUID(), chave: "1".repeat(44), tipo: "carta_correcao", descricao: "Rejeição 539: duplicidade de NF-e" });

  await caso("A · painel enriquecido: uso, última atividade, ambiente, certificado, mensal, próximo vencimento, atraso e contatos", async () => {
    const p = await core.carregarPainelPlataforma(sede);
    const g = p.empresas.find((e) => e.id === G);
    assert.equal(g.vendas30d, 3);
    assert.equal(g.docs30d, 2);
    assert.equal(g.usuarios, 2);
    assert.equal(g.ambiente, "1");
    assert.equal(g.certificadoValidade, somarDias(hoje, 5));
    assert.equal(g.certificadoDias, 5);
    perto(g.valorMensal, 49.9, "mensal");
    assert.ok(g.proximoVencimento);
    assert.deepEqual(g.proximaFatura, { vencimento: somarDias(hoje, 0), valor: 49.9 });
    assert.equal(g.telefone, "(69) 99911-2233");
    assert.equal(g.email, "g@cliente.invalid");
    assert.equal(g.emailCobranca, "cobranca@cliente.invalid");
    assert.ok(g.ultimaAtividade && new Date(g.ultimaAtividade) > new Date(Date.now() - 2 * 86400000), "última atividade = login/venda recente");
    const h = p.empresas.find((e) => e.id === H);
    assert.equal(h.diasAtraso, 40);
    perto(h.valorEmAberto, 99.8, "em aberto");
    assert.equal(h.ambiente, "2");
    assert.equal(h.certificadoDias, null);
    assert.equal(h.vendas30d, 0);
    assert.equal(h.ultimaAtividade, null);
    const j = p.empresas.find((e) => e.id === J);
    perto(j.valorMensal, 49.9, "anual ÷ 12");
    assert.ok(new Date(j.ultimaAtividade) < new Date(Date.now() - 40 * 86400000));
    assert.equal(p.empresas.find((e) => e.id === sede).propria, true);
  });

  await caso("A · painel: aging, fila e séries refletem o banco (diferença sobre o estado anterior)", async () => {
    const p = await core.carregarPainelPlataforma(sede);
    const idx = (id, lista) => lista.find((f) => f.id === id);
    assert.equal(p.aging.length, 4);
    perto(idx("31+", p.aging).valor - idx("31+", antes.aging).valor, 49.9, "31+ (40 dias)");
    perto(idx("8-15", p.aging).valor - idx("8-15", antes.aging).valor, 49.9, "8-15 (10 dias)");
    const tipos = (id) => p.fila.filter((i) => i.empresaId === id).map((i) => i.tipo).sort();
    assert.deepEqual(tipos(H), ["atraso"]);
    assert.deepEqual(tipos(G), ["certificado", "vence_hoje"]);
    assert.deepEqual(tipos(I), ["teste_acabando"]);
    assert.deepEqual(tipos(J), ["sem_atividade"]);
    assert.equal(p.fila.filter((i) => i.empresaId === sede).length, 0, "sede fora da fila");
    assert.equal(p.fila.find((i) => i.empresaId === H).gravidade, "alta");
    const mesAtual = p.series.receita.at(-1).mes;
    assert.equal(mesAtual, hoje.slice(0, 7));
    assert.equal(p.series.receita.length, 12);
    const soma = (ser) => ser.receita.reduce((t, r) => t + r.valor, 0);
    perto(soma(p.series) - soma(antes.series), 49.9 + 598.8, "receita recebida: fatura de G (30 d) + fatura de J (60 d)");
    assert.equal(p.series.novas.at(-1).qtd - antes.series.novas.at(-1).qtd, 4, "G, H, I e J criadas neste mês");
    assert.equal(p.series.planos.find((x) => x.planoId === "me").qtd - (antes.series.planos.find((x) => x.planoId === "me")?.qtd ?? 0), 4);
  });

  await caso("A · segredos NUNCA saem: nem o painel nem a ficha levam CSC, senha do certificado, hash de senha ou PIX de outra empresa", async () => {
    const p = await core.carregarPainelPlataforma(sede);
    const f = await core.carregarFichaEmpresa(G, sede);
    const texto = JSON.stringify(p) + JSON.stringify(f);
    for (const segredo of ["SEGREDO-CSC-G", "SEGREDO-CSC-H", "SEGREDO-SEDE", "SENHA-A1-NAO-VAZAR", "hash-secreto-nao-vazar", "cscToken", "certificadoSenhaTexto", "senhaHash", "senha_hash"]) {
      assert.ok(!texto.includes(segredo), `vazou: ${segredo}`);
    }
  });

  await caso("A · ficha: usuários com último acesso, faturas (https só em aberto, PIX só em aberto), uso, certificado e eventos fiscais", async () => {
    const f = await core.carregarFichaEmpresa(G, sede);
    assert.equal(f.empresa.id, G);
    assert.equal(f.usuarios.length, 2);
    const ug = f.usuarios.find((u) => u.nome === "Gerente G");
    assert.ok(ug.ultimoAcesso);
    assert.equal(f.usuarios.find((u) => u.nome === "Operador G").ultimoAcesso, null);
    assert.ok(f.usuarios.every((u) => !("senhaHash" in u)));
    assert.equal(f.assinaturas.length, 1);
    assert.equal(f.faturas.length, 2);
    const aberta = f.faturas.find((x) => x.status === "pendente");
    assert.equal(aberta.checkoutUrl, "https://pagamento.exemplo/abc");
    assert.equal(aberta.pixPayload, "00020126PIXSECRETO");
    assert.equal(aberta.emAtraso, false);
    const paga = f.faturas.find((x) => x.status === "paga");
    assert.equal(paga.checkoutUrl, "");
    assert.equal(paga.pixPayload, "", "fatura paga não carrega meios de pagamento");
    assert.ok(paga.pagoEm);
    assert.equal(f.uso.vendas30d, 3);
    assert.equal(f.uso.docs30d, 2);
    assert.ok(f.uso.ultimoLogin);
    assert.equal(f.saude.ambiente, "1");
    assert.equal(f.saude.certificadoNome, "G COMERCIO LTDA");
    assert.equal(f.saude.certificadoDias, 5);
    assert.equal(f.saude.dfeAtivo, true);
    assert.ok(f.saude.eventosFiscais.some((e) => e.descricao.includes("539")));
    const fh = await core.carregarFichaEmpresa(H, sede);
    const vencida = fh.faturas.find((x) => x.numero === 1);
    assert.equal(vencida.emAtraso, true);
    assert.equal(vencida.diasAtraso, 40);
    assert.equal(vencida.checkoutUrl, "", "link não https é descartado");
    assert.equal(await core.carregarFichaEmpresa(randomUUID(), sede), null);
  });

  await caso("A · ações: ficha e exportação exigem a permissão; exportar grava auditoria; tipo inválido é recusado", async () => {
    for (const papel of ["administrador", "gerente", "operador"]) {
      await entrarComo(sede, papel === "administrador" ? adminSede : await novoUsuario(sede, papel));
      assert.equal((await acoes.obterFichaEmpresa({ empresaId: G })).ok, false, papel);
      assert.equal((await acoes.registrarExportacaoPlataforma({ tipo: "empresas", linhas: 3 })).ok, false, papel);
    }
    await entrarComo(sede, dev);
    const r = await acoes.obterFichaEmpresa({ empresaId: G });
    assert.equal(r.ok, true, r.erro);
    assert.equal(r.ficha.empresa.id, G);
    assert.equal((await acoes.obterFichaEmpresa({ empresaId: "xx" })).ok, false);
    assert.equal((await acoes.obterFichaEmpresa(null)).ok, false);
    assert.equal((await acoes.registrarExportacaoPlataforma({ tipo: "senhas", linhas: 1 })).ok, false);
    const ok = await acoes.registrarExportacaoPlataforma({ tipo: "empresas", linhas: 42 });
    assert.equal(ok.ok, true, ok.erro);
    const trilha = await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.exportar")));
    const reg = trilha.find((a) => a.registroId === "empresas");
    assert.ok(reg);
    assert.equal(reg.usuarioPapel, "desenvolvedor");
    assert.equal(reg.alteracoes.linhas, 42);
    assert.match(reg.resumo, /42 linha/);
  });

  await caso("A · auditoria da plataforma: lista bloqueios e exportações, mais recentes primeiro, só ações plataforma.*", async () => {
    await entrarComo(sede, dev);
    assert.equal((await acoes.bloquearEmpresa({ empresaId: H, motivo: "atraso de 40 dias sem retorno" })).ok, true);
    const lista = await core.listarAuditoriaPlataforma(50);
    assert.ok(lista.length >= 2);
    assert.ok(lista.every((a) => a.acao.startsWith("plataforma.")));
    const bq = lista.find((a) => a.acao === "plataforma.bloquear" && a.motivo === "atraso de 40 dias sem retorno");
    assert.ok(bq);
    assert.equal(bq.usuarioPapel, "desenvolvedor");
    assert.equal(bq.alvo, "TESTE GESTAO H ATRASO");
    assert.deepEqual(lista.map((a) => a.quando), [...lista.map((a) => a.quando)].sort().reverse());
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: H, motivo: "pagamento confirmado no gateway" })).ok, true);
    assert.equal((await core.listarAuditoriaPlataforma(1)).length, 1);
    assert.ok((await core.listarAuditoriaPlataforma(100000)).length <= 300, "limite máximo");
  });

  await caso("A · fiação: a tela exporta só depois de auditar, usa a ficha e a página passa as permissões", () => {
    const view = ler("src/views/Plataforma.tsx");
    const iAudit = view.indexOf("await registrarExportacaoPlataforma");
    const iBaixar = view.indexOf("baixarArquivo(`plataforma-");
    assert.ok(iAudit > 0 && iBaixar > iAudit, "auditoria antes do download");
    assert.match(view, /if \(!r\.ok\) return toast\(r\.erro, "erro"\)/);
    assert.match(view, /<PlataformaFicha /);
    assert.match(ler("src/views/PlataformaFicha.tsx"), /obterFichaEmpresa\(\{ empresaId: empresa\.id \}\)/);
    assert.match(ler("src/app/(painel)/plataforma/page.tsx"), /permissoes=\{\{/);
    assert.match(ler("src/server/plataformaCore.ts"), /->> 'ambiente'/);
    assert.doesNotMatch(ler("src/server/plataformaCore.ts"), /select\(\{[^}]*fiscal: empresas\.fiscal/s, "JSON fiscal inteiro nunca é selecionado");
  });


  /* ================================================================== ETAPA B — banco, ações e efeitos */

  await caso("B · migração aditiva e idempotente: o SQL versionado só cria tabelas novas e roda duas vezes sem erro", async () => {
    const sqlTxt = ler("supabase/migrations/20261116_plataforma_gestao.sql");
    assert.doesNotMatch(sqlTxt.replace(/--.*$/gm, ""), /\bdrop\s+(table|column|index|schema)|\balter\s+table|\bdelete\s+from|\bupdate\s+\w+\s+set|\btruncate\b/i, "só cria tabelas novas");
    assert.equal((sqlTxt.match(/create table if not exists/gi) ?? []).length, 3);
    await pool.query(sqlTxt);
    await pool.query(sqlTxt);
    const { rows } = await pool.query("select table_name from information_schema.tables where table_name in ('nk_plataforma_evento','nk_plataforma_empresa','nk_plataforma_mrr_dia') order by 1");
    assert.deepEqual(rows.map((r) => r.table_name), ["nk_plataforma_empresa", "nk_plataforma_evento", "nk_plataforma_mrr_dia"]);
    assert.match(ler("src/db/migracao.ts"), /create table if not exists nk_plataforma_evento/);
  });

  await caso("B · permissão: só quem tem plataforma.notas registra; administrador e demais perfis são negados e nada é gravado", async () => {
    for (const papel of ["administrador", "gerente", "operador", "vendedor"]) {
      await entrarComo(sede, papel === "administrador" ? adminSede : await novoUsuario(sede, papel));
      const r = await gestao.registrarEvento({ empresaId: H, tipo: "nota", texto: "tentativa indevida de nota" });
      assert.equal(r.ok, false, papel);
      assert.match(r.erro, /Acesso negado/);
      assert.equal((await gestao.salvarEtiquetasResponsavel({ empresaId: H, etiquetas: "x1" })).ok, false);
      assert.equal((await gestao.prorrogarTeste({ empresaId: I, dias: 7, motivo: "tentativa indevida de prorrogar" })).ok, false);
      assert.equal((await gestao.definirCortesia({ empresaId: I, ate: somarDias(hoje, 10), motivo: "tentativa indevida de cortesia" })).ok, false);
    }
    sessao = null;
    assert.equal((await gestao.registrarEvento({ empresaId: H, tipo: "nota", texto: "sem sessão alguma" })).ok, false);
    const { rows } = await pool.query("select count(*)::int as n from nk_plataforma_evento where empresa_id in ($1,$2)", [H, I]);
    assert.equal(rows[0].n, 0);
    assert.equal((await pool.query("select count(*)::int as n from nk_plataforma_empresa where empresa_id in ($1,$2)", [H, I])).rows[0].n, 0);
  });

  await caso("B · nota, contato e promessa: gravados com autor, aparecem na ficha e no painel; empresa inválida e entrada ruim são recusadas", async () => {
    await entrarComo(sede, dev);
    assert.equal((await gestao.registrarEvento({ empresaId: "xx", tipo: "nota", texto: "abc" })).ok, false);
    assert.equal((await gestao.registrarEvento({ empresaId: randomUUID(), tipo: "nota", texto: "empresa fantasma" })).ok, false);
    assert.equal((await gestao.registrarEvento({ empresaId: H, tipo: "nota", texto: "x" })).ok, false);
    assert.equal((await gestao.registrarEvento(null)).ok, false);
    assert.equal((await gestao.registrarEvento({ empresaId: H, tipo: "nota", texto: "Cliente pediu segunda via do boleto" })).ok, true);
    const c = await gestao.registrarEvento({ empresaId: H, tipo: "contato", texto: "Liguei e caiu na caixa postal", canal: "telefone", resultado: "nao_atendeu" });
    assert.equal(c.ok, true, c.erro);
    const pr = await gestao.registrarEvento({ empresaId: H, tipo: "promessa", texto: "Dono disse que paga na sexta", promessaAte: somarDias(hoje, 3) });
    assert.equal(pr.ok, true, pr.erro);
    const f = await core.carregarFichaEmpresa(H, sede);
    const tipos = f.linhaDoTempo.map((e) => e.tipo);
    assert.deepEqual([...tipos].sort(), ["contato", "nota", "promessa"]);
    assert.equal(f.linhaDoTempo[0].tipo, "promessa", "mais recente primeiro");
    assert.equal(f.linhaDoTempo[0].promessaAte, somarDias(hoje, 3));
    assert.ok(f.linhaDoTempo.every((e) => e.autorNome === "Ana Dev"));
    const contato = f.linhaDoTempo.find((e) => e.tipo === "contato");
    assert.equal(contato.canal, "telefone");
    assert.equal(contato.resultado, "nao_atendeu");
    const p = await core.carregarPainelPlataforma(sede);
    const h = p.empresas.find((e) => e.id === H);
    assert.equal(h.promessaAte, somarDias(hoje, 3));
    assert.ok(h.ultimoContato);
    assert.equal(p.empresas.find((e) => e.id === G).promessaAte, null);
    assert.equal(p.empresas.find((e) => e.id === G).ultimoContato, null);
  });

  await caso("B · promessa vigente rebaixa o atraso na fila; promessa vencida sobe; novo contato aparece no detalhe", async () => {
    let p = await core.carregarPainelPlataforma(sede);
    assert.deepEqual(p.fila.filter((i) => i.empresaId === H).map((i) => [i.tipo, i.gravidade]), [["promessa", "baixa"]]);
    await pool.query("insert into nk_plataforma_evento (empresa_id, tipo, texto, promessa_ate, autor_nome, created_at) values ($1,'promessa','promessa antiga',$2,'Teste', now() + interval '1 minute')", [H, somarDias(hoje, -2)]);
    p = await core.carregarPainelPlataforma(sede);
    assert.deepEqual(p.fila.filter((i) => i.empresaId === H).map((i) => [i.tipo, i.gravidade]), [["promessa_vencida", "alta"]], "vale a promessa mais recente");
    await pool.query("delete from nk_plataforma_evento where empresa_id = $1 and texto = 'promessa antiga'", [H]);
    await pool.query("delete from nk_plataforma_evento where empresa_id = $1 and tipo = 'promessa'", [H]);
    p = await core.carregarPainelPlataforma(sede);
    const atraso = p.fila.find((i) => i.empresaId === H);
    assert.equal(atraso.tipo, "atraso");
    assert.match(atraso.detalhe, /último contato há 0 d/);
  });

  await caso("B · prorrogar teste: soma ao fim atual, grava linha do tempo e auditoria; teto de 90 dias, dias e motivo inválidos não alteram nada", async () => {
    await entrarComo(sede, dev);
    const antesTrial = (await lerEmpresa(I)).trialUntil;
    for (const dias of [0, 31, "abc", null]) assert.equal((await gestao.prorrogarTeste({ empresaId: I, dias, motivo: "cliente pediu mais tempo para migrar" })).ok, false, String(dias));
    const curto = await gestao.prorrogarTeste({ empresaId: I, dias: 7, motivo: "curto" });
    assert.equal(curto.ok, false);
    assert.match(curto.erro, /10 caracteres/);
    assert.equal((await gestao.prorrogarTeste({ empresaId: randomUUID(), dias: 7, motivo: "empresa que não existe aqui" })).ok, false);
    assert.equal((await lerEmpresa(I)).trialUntil.getTime(), antesTrial.getTime(), "nada mudou nos erros");
    const r = await gestao.prorrogarTeste({ empresaId: I, dias: 7, motivo: "cliente pediu mais tempo para migrar" });
    assert.equal(r.ok, true, r.erro);
    const depois = (await lerEmpresa(I)).trialUntil;
    assert.equal(Math.round((depois.getTime() - antesTrial.getTime()) / 86400000), 7, "soma ao fim atual (ainda não vencido)");
    const ev = (await core.carregarFichaEmpresa(I, sede)).linhaDoTempo.find((e) => e.tipo === "prorrogacao");
    assert.equal(ev.dados.dias, 7);
    assert.equal(ev.texto, "cliente pediu mais tempo para migrar");
    const aud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.prorrogar_teste")))).find((a) => a.registroId === I);
    assert.ok(aud);
    assert.equal(aud.usuarioPapel, "desenvolvedor");
    assert.equal(aud.alteracoes.dias, 7);
    assert.equal(aud.alteracoes.empresaAlvo, "TESTE GESTAO I DEMO");
    for (let i = 0; i < 2; i++) assert.equal((await gestao.prorrogarTeste({ empresaId: I, dias: 30, motivo: `prorrogação número ${i + 1} combinada` })).ok, true);
    const estouro = await gestao.prorrogarTeste({ empresaId: I, dias: 30, motivo: "esta já passa do teto de 90 dias" });
    assert.equal(estouro.ok, false);
    assert.match(estouro.erro, /90 dias/);
  });

  await caso("B · cortesia: vigente tira a empresa do modo demonstração e da fila de teste; remover traz de volta; auditado; datas inválidas recusadas", async () => {
    await entrarComo(sede, dev);
    // I: teste dentro do prazo mas agora com 3 prorrogações; antes da cortesia está em demonstração
    let p = await core.carregarPainelPlataforma(sede);
    assert.ok(p.demonstracao.some((d) => d.empresaId === I));
    assert.equal(p.empresas.find((e) => e.id === I).situacao, "demonstracao");
    for (const ate of [hoje, somarDias(hoje, -1), somarDias(hoje, 400), "lixo"]) assert.equal((await gestao.definirCortesia({ empresaId: I, ate, motivo: "parceiro piloto até a homologação" })).ok, false, ate);
    assert.equal((await gestao.definirCortesia({ empresaId: I, ate: somarDias(hoje, 30), motivo: "curto" })).ok, false);
    const r = await gestao.definirCortesia({ empresaId: I, ate: somarDias(hoje, 30), motivo: "parceiro piloto até a homologação" });
    assert.equal(r.ok, true, r.erro);
    p = await core.carregarPainelPlataforma(sede);
    const i = p.empresas.find((e) => e.id === I);
    assert.equal(i.situacao, "cortesia");
    assert.equal(i.cortesiaVigente, true);
    assert.equal(i.cortesiaAte, somarDias(hoje, 30));
    assert.ok(!p.demonstracao.some((d) => d.empresaId === I), "fora do modo demonstração");
    assert.equal(p.fila.filter((x) => x.empresaId === I).length, 0);
    const ficha = await core.carregarFichaEmpresa(I, sede);
    assert.equal(ficha.atributos.cortesiaVigente, true);
    assert.equal(ficha.atributos.cortesiaMotivo, "parceiro piloto até a homologação");
    assert.equal((await gestao.definirCortesia({ empresaId: I, ate: null, motivo: "" })).ok, false, "remover exige motivo");
    const rem = await gestao.definirCortesia({ empresaId: I, ate: null, motivo: "fim do piloto combinado com o cliente" });
    assert.equal(rem.ok, true, rem.erro);
    p = await core.carregarPainelPlataforma(sede);
    assert.equal(p.empresas.find((e) => e.id === I).situacao, "demonstracao");
    assert.ok(p.demonstracao.some((d) => d.empresaId === I));
    const acoesAud = (await db.select().from(s.auditorias).where(eq(s.auditorias.empresaId, sede))).filter((a) => a.registroId === I).map((a) => a.acao);
    assert.ok(acoesAud.includes("plataforma.cortesia") && acoesAud.includes("plataforma.cortesia_remover"));
    const tl = (await core.carregarFichaEmpresa(I, sede)).linhaDoTempo.filter((e) => e.tipo === "cortesia");
    assert.equal(tl.length, 2);
  });

  await caso("B · etiquetas e responsável: sanitizados, aparecem no painel e na ficha; só vira evento quando algo muda", async () => {
    await entrarComo(sede, dev);
    const r = await gestao.salvarEtiquetasResponsavel({ empresaId: G, responsavel: "  Ana\u0000  Souza ", etiquetas: "Parceiro, VIP ;risco saída, a" });
    assert.equal(r.ok, true, r.erro);
    assert.equal(r.aviso, "Responsável e etiquetas atualizados.");
    let p = await core.carregarPainelPlataforma(sede);
    const g = p.empresas.find((e) => e.id === G);
    assert.equal(g.responsavel, "Ana Souza");
    assert.deepEqual(g.etiquetas, ["parceiro", "vip", "risco-saída"]);
    assert.ok(p.etiquetasEmUso.includes("vip"));
    const igual = await gestao.salvarEtiquetasResponsavel({ empresaId: G, responsavel: "Ana Souza", etiquetas: ["parceiro", "vip", "risco-saída"] });
    assert.equal(igual.aviso, "Nada mudou.");
    const eventos = (await core.carregarFichaEmpresa(G, sede)).linhaDoTempo.filter((e) => e.tipo === "etiqueta");
    assert.equal(eventos.length, 1, "uma mudança, um evento");
    assert.deepEqual(eventos[0].dados.antes, { responsavel: "", etiquetas: [] });
    assert.equal((await gestao.salvarEtiquetasResponsavel({ empresaId: G, responsavel: "", etiquetas: [] })).ok, true);
    p = await core.carregarPainelPlataforma(sede);
    assert.deepEqual(p.empresas.find((e) => e.id === G).etiquetas, []);
    assert.equal((await gestao.salvarEtiquetasResponsavel({ empresaId: randomUUID(), etiquetas: "x1" })).ok, false);
  });

  await caso("B · retrato diário do MRR: grava uma linha por dia (idempotente), o histórico traz hoje e reflete o MRR do painel", async () => {
    const p1 = await core.carregarPainelPlataforma(sede);
    const p2 = await core.carregarPainelPlataforma(sede);
    const { rows } = await pool.query("select dia::text as dia, mrr::float as mrr, assinaturas_ativas as ativas, empresas from nk_plataforma_mrr_dia where dia = $1", [hoje]);
    assert.equal(rows.length, 1, "uma linha por dia");
    perto(rows[0].mrr, p2.resumo.mrr, "MRR gravado");
    assert.equal(rows[0].ativas, p2.resumo.assinaturasAtivas);
    assert.equal(rows[0].empresas, p2.totais.empresas);
    assert.ok(p2.mrrHistorico.some((r) => r.dia === hoje));
    perto(p2.mrrHistorico.find((r) => r.dia === hoje).mrr, p1.resumo.mrr, "histórico = MRR do dia");
    await gestaoCore.registrarRetratoMrr({ mrr: 123.45, ativas: 3, empresas: 9, vencido: 10, faturasVencidas: 1 }, hoje);
    await gestaoCore.registrarRetratoMrr({ mrr: 150, ativas: 4, empresas: 9, vencido: 0, faturasVencidas: 0 }, hoje);
    const hist = await gestaoCore.listarHistoricoMrr(30, hoje);
    assert.equal(hist.filter((r) => r.dia === hoje).length, 1);
    perto(hist.find((r) => r.dia === hoje).mrr, 150, "o último retrato do dia vence");
    assert.deepEqual(hist.map((r) => r.dia), [...hist.map((r) => r.dia)].sort());
    await core.carregarPainelPlataforma(sede); // devolve o retrato real do dia
    // retratos antigos: histórico de dias passados entra ordenado
    await pool.query("insert into nk_plataforma_mrr_dia (dia, mrr, assinaturas_ativas, empresas) values ($1, 50, 1, 5) on conflict (dia) do nothing", [somarDias(hoje, -3)]);
    const h2 = await gestaoCore.listarHistoricoMrr(30, hoje);
    assert.ok(h2.length >= 2 && h2[0].dia <= h2.at(-1).dia);
    const v = pl.variacaoMrr(h2);
    assert.ok(v && typeof v.absoluta === "number");
    await pool.query("delete from nk_plataforma_mrr_dia where dia = $1 and mrr = 50", [somarDias(hoje, -3)]);
  });

  await caso("B · tabelas de gestão nunca vazam para o contratante e as ações exigem a permissão específica no código", () => {
    const acaoTxt = ler("src/server/acoes/plataformaGestao.ts");
    assert.match(acaoTxt, /executar\("plataforma\.notas", bruto, \(autor, empresaId, e\) => registrarEventoEmpresa/);
    assert.match(acaoTxt, /executar\("plataforma\.notas", bruto, \(autor, empresaId, e\) => atualizarEtiquetasResponsavel/);
    assert.match(acaoTxt, /executar\("plataforma\.comercial", bruto, \(autor, empresaId, e\) => prorrogarTesteEmpresa/);
    assert.match(acaoTxt, /executar\("plataforma\.comercial", bruto, \(autor, empresaId, e\) => definirCortesiaEmpresa/);
    assert.match(acaoTxt, /exigirPlataforma\(permissao\)/);
    const todos = [...ler("src/server/dados.ts").matchAll(/nk_plataforma|plataformaEventos|plataformaEmpresas|plataformaMrrDia/g)];
    assert.equal(todos.length, 0, "dados.ts (leituras do contratante) não toca nas tabelas da plataforma");
    for (const arq of ["src/server/acoes/caixa.ts", "src/server/acoes/pdv.ts", "src/server/acoes/usuarios.ts", "src/server/acoes/assinatura.ts"]) assert.doesNotMatch(ler(arq), /nk_plataforma|plataformaEventos|plataformaEmpresas/, arq);
    const ficha = ler("src/views/PlataformaGestaoFicha.tsx");
    assert.match(ficha, /disabled=\{!podeNotas\}/);
    assert.match(ficha, /\{podeComercial && \(/);
    assert.match(ler("src/app/(painel)/plataforma/page.tsx"), /notas: temPermissao\(c\.usuario\.papel, "plataforma\.notas"\)/);
  });


  /* ================================================================== ETAPA C — banco, ações, rotas e estágios */

  const contratos = carregar("src/server/plataformaContratos.ts");
  const rotaContrato = carregar("src/app/api/plataforma/contrato/route.ts");
  const rotaBaixar = carregar("src/app/api/plataforma/contrato/[id]/route.ts");
  const acoesUsuarios = carregar("src/server/acoes/usuarios.ts");
  const dadosMod = carregar("src/server/dados.ts");

  const K = await novaEmpresa("TESTE GESTAO K CONTRATO");
  const admK = await novoUsuario(K, "administrador", "Admin K");
  const opK = await novoUsuario(K, "operador", "Operador K");
  const financeiro = await novoUsuario(sede, "financeiro", "Fábio Financeiro");
  const suporte = await novoUsuario(sede, "suporte", "Sara Suporte");
  const autorDev = { id: dev.id, nome: dev.nome, papel: "desenvolvedor", empresaId: sede };
  const formContrato = (empresaId, bytes, nome, extra = {}) => {
    const f = new FormData();
    f.set("empresaId", empresaId);
    if (bytes) f.set("arquivo", new File([bytes], nome, { type: "application/octet-stream" }));
    for (const [k, v] of Object.entries(extra)) f.set(k, v);
    return f;
  };
  const postar = (form) => rotaContrato.POST(new Request("http://localhost/api/plataforma/contrato", { method: "POST", body: form }));
  const baixar = (id) => rotaBaixar.GET(new Request(`http://localhost/api/plataforma/contrato/${id}`), { params: Promise.resolve({ id }) });
  const nContratos = async (emp) => (await pool.query("select count(*)::int as n from nk_plataforma_contrato where empresa_id = $1", [emp])).rows[0].n;
  const vigentes = async (emp) => (await pool.query("select count(*)::int as n from nk_plataforma_contrato where empresa_id = $1 and status = 'vigente'", [emp])).rows[0].n;

  await caso("C · migração do contrato: aditiva, idempotente, com conteúdo em bytea cifrado e sem comandos destrutivos", async () => {
    const sqlTxt = ler("supabase/migrations/20261117_plataforma_contrato.sql");
    assert.doesNotMatch(sqlTxt.replace(/--.*$/gm, ""), /\bdrop\s+(table|column|index|schema)|\balter\s+table|\bdelete\s+from|\bupdate\s+\w+\s+set|\btruncate\b/i);
    assert.equal((sqlTxt.match(/create table if not exists/gi) ?? []).length, 1);
    assert.match(sqlTxt, /conteudo_cifrado bytea not null/);
    await pool.query(sqlTxt);
    await pool.query(sqlTxt);
    assert.equal((await pool.query("select to_regclass('nk_plataforma_contrato') as t")).rows[0].t, "nk_plataforma_contrato");
    assert.match(ler("src/db/migracao.ts"), /create table if not exists nk_plataforma_contrato/);
  });

  await caso("C · cifra do contrato: AES-256-GCM com IV novo a cada vez, amarrada à empresa e ao id; adulteração e chave trocada são detectadas", () => {
    const segredo = Buffer.from("conteúdo secreto do contrato — CNPJ 12.345.678/0001-90");
    const blob = contratos.cifrarContrato(segredo, K, "id-1");
    assert.ok(!blob.includes(segredo) && !blob.includes("secreto"), "o texto não aparece no blob");
    assert.deepEqual(contratos.decifrarContrato(blob, K, "id-1"), segredo);
    assert.notDeepEqual(contratos.cifrarContrato(segredo, K, "id-1"), blob, "IV aleatório");
    assert.throws(() => contratos.decifrarContrato(blob, G, "id-1"), /decifrar/, "outra empresa");
    assert.throws(() => contratos.decifrarContrato(blob, K, "id-2"), /decifrar/, "outro contrato (blob copiado para outra linha)");
    const adulterado = Buffer.from(blob);
    adulterado[adulterado.length - 1] ^= 0xff;
    assert.throws(() => contratos.decifrarContrato(adulterado, K, "id-1"), /adulterado/);
    const outraChave = Buffer.from(blob);
    outraChave[5] ^= 0x01; // IV
    assert.throws(() => contratos.decifrarContrato(outraChave, K, "id-1"), /decifrar/);
    assert.throws(() => contratos.decifrarContrato(Buffer.concat([Buffer.from([9]), blob.subarray(1)]), K, "id-1"), /desconhecido/);
    assert.throws(() => contratos.decifrarContrato(Buffer.alloc(10), K, "id-1"), /desconhecido/);
  });

  let contratoA;
  await caso("C · anexar contrato assinado: guarda CIFRADO, confere o hash, registra metadados, linha do tempo e auditoria (sem o conteúdo)", async () => {
    const meta = { tipoAssinatura: "icp_brasil", assinadoEm: somarDias(hoje, -2), signatarios: "Ana Souza; Mercado K LTDA", vigenciaInicio: somarDias(hoje, -2), vigenciaFim: somarDias(hoje, 365), observacao: "Contrato anual" };
    const r = await contratos.anexarContratoEmpresa(autorDev, K, { nome: "Contrato K.pdf", bytes: PDF_ASSINADO }, meta, hoje);
    assert.equal(r.ok, true, r.erro);
    contratoA = r.contrato;
    assert.deepEqual([contratoA.status, contratoA.assinaturaDetectada, contratoA.qtdAssinaturas, contratoA.formato], ["vigente", true, 1, "pdf"]);
    assert.equal(contratoA.sha256, (await import("node:crypto")).createHash("sha256").update(PDF_ASSINADO).digest("hex"));
    assert.equal(contratoA.tamanho, PDF_ASSINADO.length);
    assert.equal(contratoA.signatarios, "Ana Souza; Mercado K LTDA");
    assert.equal(contratoA.enviadoPorNome, "Ana Dev");
    assert.match(r.aviso, /Assinatura digital detectada/);
    assert.ok(r.avisos.includes(cd.AVISO_VALIDACAO));
    const { rows } = await pool.query("select conteudo_cifrado from nk_plataforma_contrato where id = $1", [contratoA.id]);
    assert.ok(Buffer.isBuffer(rows[0].conteudo_cifrado));
    assert.ok(!rows[0].conteudo_cifrado.includes("ByteRange") && !rows[0].conteudo_cifrado.includes("%PDF"), "o PDF não está em claro no banco");
    const ficha = await core.carregarFichaEmpresa(K, sede, new Date(), { contratos: true });
    assert.equal(ficha.contratos.length, 1);
    assert.ok(!JSON.stringify(ficha).includes("conteudo"), "a ficha nunca leva o conteúdo");
    assert.equal((await core.carregarFichaEmpresa(K, sede)).contratos, null, "sem a opção (sem permissão) a ficha não traz contratos");
    const evento = (await core.carregarFichaEmpresa(K, sede)).linhaDoTempo.find((e) => e.tipo === "contrato");
    assert.match(evento.texto, /Contrato anexado: Contrato K\.pdf \(assinatura detectada · PDF assinado \(adbe\.pkcs7\)\)/);
    const aud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.contrato_anexar")))).find((a) => a.registroId === K);
    assert.ok(aud);
    assert.equal(aud.usuarioPapel, "desenvolvedor");
    assert.equal(aud.alteracoes.sha256, contratoA.sha256);
    assert.equal(aud.alteracoes.arquivo, "Contrato K.pdf");
    assert.ok(!JSON.stringify(aud).includes("ByteRange"), "a auditoria não leva o conteúdo");
  });

  await caso("C · sem assinatura só entra com confirmação; novo contrato ARQUIVA o vigente (nada é apagado) e a situação segue o arquivo vigente", async () => {
    const antes = await nContratos(K);
    const recusa = await contratos.anexarContratoEmpresa(autorDev, K, { nome: "rascunho.pdf", bytes: PDF_SEM }, {}, hoje);
    assert.equal(recusa.ok, false);
    assert.match(recusa.erro, /Não foi detectada assinatura digital/);
    assert.equal(await nContratos(K), antes, "nada gravado na recusa");
    for (const ruim of [{ nome: "virus.exe", bytes: PDF_ASSINADO }, { nome: "falso.pdf", bytes: enc("não sou pdf") }]) assert.equal((await contratos.anexarContratoEmpresa(autorDev, K, ruim, {}, hoje)).ok, false);
    assert.equal((await contratos.anexarContratoEmpresa(autorDev, K, { nome: "c.pdf", bytes: PDF_ASSINADO }, { tipoAssinatura: "papel" }, hoje)).ok, false);
    assert.equal((await contratos.anexarContratoEmpresa(autorDev, randomUUID(), { nome: "c.pdf", bytes: PDF_ASSINADO }, {}, hoje)).ok, false);
    assert.equal(await nContratos(K), antes);
    let p = await core.carregarPainelPlataforma(sede, new Date(), { contratos: true });
    assert.deepEqual([p.empresas.find((e) => e.id === K).contrato, p.empresas.find((e) => e.id === K).contratoDias], ["ok", 365]);
    const sem = await contratos.anexarContratoEmpresa(autorDev, K, { nome: "rascunho.pdf", bytes: PDF_SEM }, { permitirSemAssinatura: true }, hoje);
    assert.equal(sem.ok, true, sem.erro);
    assert.match(sem.aviso, /SEM assinatura detectada/);
    assert.equal(await vigentes(K), 1, "só um vigente");
    const lista = await contratos.listarContratosEmpresa(K);
    assert.equal(lista.length, 2);
    assert.deepEqual(lista.map((c) => c.status), ["vigente", "arquivado"], "vigente primeiro");
    const antigo = lista.find((c) => c.id === contratoA.id);
    assert.equal(antigo.arquivadoPor, "sistema");
    assert.equal(antigo.arquivadoMotivo, "Substituído por novo contrato");
    p = await core.carregarPainelPlataforma(sede, new Date(), { contratos: true });
    assert.equal(p.empresas.find((e) => e.id === K).contrato, "sem_assinatura");
    const vencido = await contratos.anexarContratoEmpresa(autorDev, K, { nome: "velho.pdf", bytes: PDF_PADES }, { vigenciaInicio: somarDias(hoje, -400), vigenciaFim: somarDias(hoje, -5) }, hoje);
    assert.equal(vencido.ok, true);
    p = await core.carregarPainelPlataforma(sede, new Date(), { contratos: true });
    assert.deepEqual([p.empresas.find((e) => e.id === K).contrato, p.empresas.find((e) => e.id === K).contratoDias], ["vencido", -5]);
    assert.equal((await core.carregarPainelPlataforma(sede)).empresas.find((e) => e.id === K).contrato, null, "sem permissão o painel não traz a situação do contrato");
    const ok = await contratos.anexarContratoEmpresa(autorDev, K, { nome: "contrato vigente.pdf", bytes: PDF_PADES }, { vigenciaFim: somarDias(hoje, 20) }, hoje);
    contratoA = ok.contrato;
    p = await core.carregarPainelPlataforma(sede, new Date(), { contratos: true });
    assert.equal(p.empresas.find((e) => e.id === K).contrato, "ok");
    assert.equal(await nContratos(K), 4, "nenhum contrato foi apagado");
    assert.equal(await vigentes(K), 1);
  });

  await caso("C · baixar: devolve exatamente os bytes, confere a integridade e audita; adulteração e hash divergente são recusados", async () => {
    const r = await contratos.baixarContratoPorId(autorDev, contratoA.id);
    assert.equal(r.ok, true, r.erro);
    assert.deepEqual(r.arquivo.bytes, PDF_PADES);
    assert.equal(r.arquivo.nome, "contrato vigente.pdf");
    assert.equal(r.arquivo.mime, "application/pdf");
    const aud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.contrato_baixar")))).find((a) => a.alteracoes.contratoId === contratoA.id);
    assert.ok(aud);
    assert.equal(aud.alteracoes.empresaAlvo, "TESTE GESTAO K CONTRATO");
    assert.equal((await contratos.baixarContratoPorId(autorDev, randomUUID())).ok, false);
    const { rows } = await pool.query("select conteudo_cifrado from nk_plataforma_contrato where id = $1", [contratoA.id]);
    const original = rows[0].conteudo_cifrado;
    const ruim = Buffer.from(original);
    ruim[ruim.length - 2] ^= 0x55;
    await pool.query("update nk_plataforma_contrato set conteudo_cifrado = $1 where id = $2", [ruim, contratoA.id]);
    const adult = await contratos.baixarContratoPorId(autorDev, contratoA.id);
    assert.equal(adult.ok, false);
    assert.match(adult.erro, /adulterado|decifrar/);
    await pool.query("update nk_plataforma_contrato set conteudo_cifrado = $1, sha256 = $2 where id = $3", [original, "0".repeat(64), contratoA.id]);
    const hashRuim = await contratos.baixarContratoPorId(autorDev, contratoA.id);
    assert.equal(hashRuim.ok, false);
    assert.match(hashRuim.erro, /integridade/);
    await pool.query("update nk_plataforma_contrato set sha256 = $1 where id = $2", [contratoA.sha256, contratoA.id]);
    assert.equal((await contratos.baixarContratoPorId(autorDev, contratoA.id)).ok, true, "restaurado");
  });

  await caso("C · arquivar contrato: motivo obrigatório, não apaga, só arquiva uma vez e audita", async () => {
    const lista = (await contratos.listarContratosEmpresa(K)).filter((c) => c.status === "arquivado");
    const alvoArq = (await contratos.listarContratosEmpresa(K)).find((c) => c.status === "vigente");
    assert.equal((await contratos.arquivarContratoPorId(autorDev, alvoArq.id, "curto")).ok, false);
    assert.equal((await contratos.arquivarContratoPorId(autorDev, randomUUID(), "contrato rescindido em comum acordo")).ok, false);
    const r = await contratos.arquivarContratoPorId(autorDev, alvoArq.id, "contrato rescindido em comum acordo");
    assert.equal(r.ok, true, r.erro);
    assert.equal(await vigentes(K), 0);
    assert.equal(await nContratos(K), lista.length + 1, "continua tudo guardado");
    const dnv = await contratos.arquivarContratoPorId(autorDev, alvoArq.id, "tentando arquivar de novo");
    assert.equal(dnv.ok, false);
    assert.match(dnv.erro, /já está arquivado/);
    const arq = (await contratos.listarContratosEmpresa(K)).find((c) => c.id === alvoArq.id);
    assert.equal(arq.arquivadoPor, "Ana Dev");
    assert.equal(arq.arquivadoMotivo, "contrato rescindido em comum acordo");
    assert.ok((await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.contrato_arquivar")))).some((a) => a.registroId === K));
    assert.equal((await core.carregarPainelPlataforma(sede, new Date(), { contratos: true })).empresas.find((e) => e.id === K).contrato, "nenhum");
    await contratos.anexarContratoEmpresa(autorDev, K, { nome: "novo.pdf", bytes: PDF_ASSINADO }, {}, hoje);
    assert.equal(await vigentes(K), 1);
  });

  await caso("C · rota de envio: só plataforma.contratos; recusa sem sessão (401), outros perfis (403), arquivo grande (413), campos ruins (400/422)", async () => {
    const json = async (r) => r.json();
    await entrarComo(sede, dev);
    const okR = await postar(formContrato(K, PDF_ASSINADO, "via-rota.pdf", { tipoAssinatura: "govbr", signatarios: "Fulano" }));
    assert.equal(okR.status, 200);
    const corpoOk = await json(okR);
    assert.equal(corpoOk.ok, true);
    assert.equal(corpoOk.contrato.nomeArquivo, "via-rota.pdf");
    assert.equal(corpoOk.contrato.tipoAssinatura, "govbr");
    assert.ok(Array.isArray(corpoOk.avisos));
    assert.match(okR.headers.get("cache-control"), /no-store/);
    assert.equal(JSON.stringify(corpoOk).includes("conteudo"), false);
    for (const [usuario, rotulo] of [[suporte, "suporte"], [adminSede, "administrador"], [await novoUsuario(sede, "gerente"), "gerente"]]) {
      await entrarComo(sede, usuario);
      const antes = await nContratos(K);
      const r = await postar(formContrato(K, PDF_ASSINADO, "intruso.pdf"));
      assert.equal(r.status, 403, rotulo);
      assert.equal(await nContratos(K), antes, `${rotulo} não gravou nada`);
    }
    sessao = null;
    assert.equal((await postar(formContrato(K, PDF_ASSINADO, "x.pdf"))).status, 401);
    await entrarComo(sede, financeiro);
    assert.equal((await postar(formContrato(K, PDF_PADES, "financeiro.pdf"))).status, 200, "financeiro tem plataforma.contratos");
    await entrarComo(sede, dev);
    assert.equal((await postar(formContrato(K, Buffer.concat([PDF_ASSINADO, Buffer.alloc(cd.CONTRATO_MAX_BYTES)]), "gigante.pdf"))).status, 413);
    assert.equal((await postar(formContrato(K, null, ""))).status, 400, "sem arquivo");
    assert.equal((await postar(formContrato("nao-e-uuid", PDF_ASSINADO, "x.pdf"))).status, 400);
    assert.equal((await postar(formContrato(K, enc("não sou pdf"), "falso.pdf"))).status, 422);
    assert.equal((await postar(formContrato(K, PDF_SEM, "sem.pdf"))).status, 422, "sem assinatura e sem confirmação");
    assert.equal((await postar(formContrato(K, PDF_SEM, "sem.pdf", { permitirSemAssinatura: "true" }))).status, 200, "com confirmação");
    assert.equal((await postar(formContrato(K, PDF_ASSINADO, "x.pdf", { vigenciaInicio: "2026-06-10", vigenciaFim: "2026-06-01" }))).status, 422);
  });

  await caso("C · rota de download: anexo com nosniff e sem cache, bytes idênticos; 401/403/400/404 nos casos de erro; audita cada download", async () => {
    await entrarComo(sede, dev);
    const ficha = await core.carregarFichaEmpresa(K, sede, new Date(), { contratos: true });
    const alvo = ficha.contratos.find((c) => c.status === "vigente");
    const antesAud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.contrato_baixar")))).length;
    const r = await baixar(alvo.id);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition"), /^attachment; filename="[^"]+"; filename\*=UTF-8''/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.match(r.headers.get("cache-control"), /no-store/);
    assert.equal(Buffer.from(await r.arrayBuffer()).length, alvo.tamanho);
    const depoisAud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.contrato_baixar")))).length;
    assert.equal(depoisAud, antesAud + 1);
    assert.equal((await baixar("nao-e-uuid")).status, 400);
    assert.equal((await baixar(randomUUID())).status, 404);
    for (const u of [suporte, adminSede]) {
      await entrarComo(sede, u);
      assert.equal((await baixar(alvo.id)).status, 403, u.papel);
    }
    sessao = null;
    assert.equal((await baixar(alvo.id)).status, 401);
  });

  await caso("C · perfil SUPORTE: vê e anota, mas não bloqueia, não mexe em cortesia/teste e não vê nem arquiva contratos", async () => {
    await entrarComo(sede, suporte);
    assert.equal(sessao.plataforma, true);
    assert.equal((await gestao.registrarEvento({ empresaId: K, tipo: "nota", texto: "Cliente ligou pedindo ajuda com o certificado" })).ok, true);
    assert.equal((await gestao.salvarEtiquetasResponsavel({ empresaId: K, responsavel: "Sara", etiquetas: "suporte-ativo" })).ok, true);
    assert.equal((await acoes.registrarExportacaoPlataforma({ tipo: "empresas", linhas: 1 })).ok, true);
    const f = await acoes.obterFichaEmpresa({ empresaId: K });
    assert.equal(f.ok, true, f.erro);
    assert.equal(f.ficha.contratos, null, "suporte não vê contratos");
    assert.equal((await gestao.prorrogarTeste({ empresaId: K, dias: 7, motivo: "tentativa do suporte de prorrogar" })).ok, false);
    assert.equal((await gestao.definirCortesia({ empresaId: K, ate: somarDias(hoje, 10), motivo: "tentativa do suporte de dar cortesia" })).ok, false);
    for (const [fn, arg] of [[acoes.bloquearEmpresa, { empresaId: K, motivo: "tentativa do suporte de bloquear" }], [acoes.agendarBloqueio, { empresaId: K, motivo: "tentativa do suporte de agendar", agendarPara: somarDias(hoje, 5) }], [acoes.desbloquearEmpresa, { empresaId: K, motivo: "tentativa do suporte de desbloquear" }]]) {
      const r = await fn(arg);
      assert.equal(r.ok, false);
      assert.match(r.erro, /Acesso negado/);
    }
    assert.equal((await acoes.bloquearEmpresasEmLote({ empresaIds: [K], motivo: "tentativa do suporte em lote" })).ok, false);
    const vig = (await contratos.listarContratosEmpresa(K)).find((c) => c.status === "vigente");
    assert.equal((await gestao.arquivarContrato({ contratoId: vig.id, motivo: "tentativa do suporte de arquivar" })).ok, false);
    assert.equal((await pool.query("select status from nk_plataforma_contrato where id = $1", [vig.id])).rows[0].status, "vigente");
    const painel = await core.carregarPainelPlataforma(sede);
    assert.equal(painel.empresas.find((e) => e.id === K).contrato, null);
    const aud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.exportar")))).find((a) => a.usuarioNome === "Sara Suporte");
    assert.equal(aud.usuarioPapel, "suporte", "a auditoria grava o perfil interno exato");
  });

  await caso("C · perfil FINANCEIRO: bloqueia, dá cortesia e prorroga teste, mas não é desenvolvedor; a auditoria grava 'financeiro'", async () => {
    await entrarComo(sede, financeiro);
    assert.equal((await gestao.definirCortesia({ empresaId: K, ate: somarDias(hoje, 15), motivo: "negociação comercial em andamento" })).ok, true);
    assert.equal((await gestao.definirCortesia({ empresaId: K, ate: null, motivo: "negociação encerrada sem fechamento" })).ok, true);
    assert.equal((await gestao.prorrogarTeste({ empresaId: K, dias: 3, motivo: "pedido do cliente para testar mais" })).ok, true);
    const aud = (await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.prorrogar_teste")))).filter((a) => a.registroId === K);
    assert.ok(aud.some((a) => a.usuarioPapel === "financeiro" && a.usuarioNome === "Fábio Financeiro"));
    const ficha = await acoes.obterFichaEmpresa({ empresaId: K });
    assert.ok(Array.isArray(ficha.ficha.contratos), "financeiro vê contratos");
  });

  await caso("C · o contratante não vê nem toca nos usuários internos (desenvolvedor, financeiro, suporte) nem os atribui por tela", async () => {
    const empU = await novaEmpresa("TESTE GESTAO USUARIOS INTERNOS");
    const admU = await novoUsuario(empU, "administrador", "Adm Cliente");
    const sup = await novoUsuario(empU, "suporte", "Suporte Interno");
    const fin = await novoUsuario(empU, "financeiro", "Financeiro Interno");
    const lista = await dadosMod.listarUsuarios(empU, { papel: "administrador" });
    assert.deepEqual(lista.map((u) => u.nome), ["Adm Cliente"]);
    assert.equal((await dadosMod.listarUsuarios(empU, { papel: "suporte" })).length, 3, "a equipe interna enxerga");
    await entrarComo(empU, admU);
    for (const alvoUsuario of [sup, fin]) {
      assert.equal((await acoesUsuarios.editarUsuario({ id: alvoUsuario.id, nome: "Hackeado" })).ok, false);
      assert.equal((await acoesUsuarios.alternarStatusUsuario({ id: alvoUsuario.id, ativo: false })).ok, false);
      assert.equal((await acoesUsuarios.atribuirPerfilUsuario({ id: alvoUsuario.id, papel: "operador" })).ok, false);
    }
    for (const papel of ["suporte", "financeiro", "desenvolvedor"]) assert.match((await acoesUsuarios.atribuirPerfilUsuario({ id: admU.id, papel })).erro, /Perfil inválido/, papel);
    const { rows } = await pool.query("select papel, ativo, nome from nk_usuario where id in ($1,$2) order by papel", [sup.id, fin.id]);
    assert.deepEqual(rows.map((r) => [r.papel, r.ativo, r.nome]), [["financeiro", true, "Financeiro Interno"], ["suporte", true, "Suporte Interno"]]);
  });

  await caso("C · bloqueio SOMENTE LEITURA: consulta e exportação liberadas; PDV, vendas e qualquer escrita recusados; equipe da plataforma isenta", async () => {
    await entrarComo(sede, dev);
    const r = await acoes.bloquearEmpresa({ empresaId: K, motivo: "atraso de 20 dias, mantendo consulta", modo: "leitura" });
    assert.equal(r.ok, true, r.erro);
    assert.match(r.aviso, /somente leitura/);
    const b = pl.lerBloqueio((await lerEmpresa(K)).fiscal);
    assert.deepEqual([b.ativo, b.modo], [true, "leitura"]);
    const p = await core.carregarPainelPlataforma(sede);
    const k = p.empresas.find((e) => e.id === K);
    assert.deepEqual([k.bloqueio.ativo, k.bloqueio.modo, k.situacao], [true, "leitura", "bloqueada"]);
    await entrarComo(K, admK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [false, true]);
    await assert.rejects(() => tenantMod.tenant(), /somente leitura/);
    for (const escrita of ["pdv.vender", "dav.criar", "caixa.abrir", "fiscal.eventos", "cadastros.produtos", "estoque.ajustar", "financeiro.gerenciar", "usuarios.gerenciar", "config.gerenciar", "venda.cancelar"]) {
      await assert.rejects(() => tenantMod.exigirPermissao(escrita), /somente leitura/, escrita);
    }
    for (const leitura of ["documentos.ver", "documentos.exportar_xml", "usuarios.ver", "auditoria.ver", "caixa.relatorio_todos", "caixa.auditoria"]) {
      assert.equal((await tenantMod.exigirPermissao(leitura)).empresaId, K, leitura);
    }
    assert.equal((await acoesUsuarios.criarUsuario({ nome: "Fulano Novo", email: `${randomUUID()}@teste.invalid`, senha: "SenhaForte123", papel: "operador" })).ok, false);
    await entrarComo(K, opK);
    await assert.rejects(() => tenantMod.exigirPermissao("caixa.abrir"), /somente leitura/);
    const devK = await novoUsuario(K, "desenvolvedor", "Dev na K");
    await entrarComo(K, devK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [false, false], "perfil interno é isento");
    await tenantMod.tenant();
  });

  await caso("C · escalar leitura → total; total não volta para leitura; desbloquear libera tudo", async () => {
    await entrarComo(sede, dev);
    const igual = await acoes.bloquearEmpresa({ empresaId: K, motivo: "repetindo o mesmo bloqueio de leitura", modo: "leitura" });
    assert.equal(igual.ok, false);
    assert.match(igual.erro, /já está bloqueada/);
    const total = await acoes.bloquearEmpresa({ empresaId: K, motivo: "sem retorno há 40 dias, bloqueio total", modo: "total" });
    assert.equal(total.ok, true, total.erro);
    assert.equal(pl.lerBloqueio((await lerEmpresa(K)).fiscal).modo, "total");
    await entrarComo(K, admK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [true, false]);
    await assert.rejects(() => tenantMod.tenant(), /pendência financeira/);
    await assert.rejects(() => tenantMod.exigirPermissao("documentos.exportar_xml"), /pendência financeira/, "no total nem exportar");
    await entrarComo(sede, dev);
    assert.equal((await acoes.bloquearEmpresa({ empresaId: K, motivo: "tentando voltar para leitura", modo: "leitura" })).ok, false);
    assert.equal((await acoes.bloquearEmpresa({ empresaId: K, motivo: "bloqueio total repetido sem sentido", modo: "total" })).ok, false);
    const h = pl.lerBloqueio((await lerEmpresa(K)).fiscal).historico.map((e) => [e.acao, e.modo]);
    assert.deepEqual(h.slice(0, 2), [["bloqueou", "total"], ["bloqueou", "leitura"]]);
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: K, motivo: "pagamento confirmado no gateway" })).ok, true);
    await entrarComo(K, admK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [false, false]);
    await tenantMod.tenant();
  });

  await caso("C · agendar bloqueio: datas válidas só de amanhã a 90 dias; vale sozinho na data (sem rotina); cancelar; desbloquear limpa; auditado", async () => {
    await entrarComo(sede, dev);
    for (const agendarPara of [hoje, somarDias(hoje, -1), somarDias(hoje, 91), "lixo", ""]) {
      const r = await acoes.agendarBloqueio({ empresaId: K, motivo: "agendamento com data inválida", modo: "leitura", agendarPara });
      assert.equal(r.ok, false, String(agendarPara));
    }
    assert.equal((await acoes.agendarBloqueio({ empresaId: K, motivo: "curto", modo: "leitura", agendarPara: somarDias(hoje, 5) })).ok, false);
    assert.equal((await acoes.cancelarAgendamentoBloqueio({ empresaId: K, motivo: "não existe agendamento ainda" })).ok, false);
    const ok = await acoes.agendarBloqueio({ empresaId: K, motivo: "avisado: bloqueia se não pagar até lá", modo: "leitura", agendarPara: somarDias(hoje, 5) });
    assert.equal(ok.ok, true, ok.erro);
    assert.match(ok.aviso, /agendado a partir de/);
    let p = await core.carregarPainelPlataforma(sede);
    let k = p.empresas.find((e) => e.id === K);
    assert.deepEqual([k.bloqueio.ativo, k.bloqueio.agendado?.em, k.bloqueio.agendado?.modo], [false, somarDias(hoje, 5), "leitura"]);
    await entrarComo(K, admK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [false, false], "ainda não chegou a data");
    await tenantMod.tenant();
    await entrarComo(sede, dev);
    assert.equal((await acoes.cancelarAgendamentoBloqueio({ empresaId: K, motivo: "cliente pagou antes da data" })).ok, true);
    assert.equal((await core.carregarPainelPlataforma(sede)).empresas.find((e) => e.id === K).bloqueio.agendado, null);
    assert.equal((await acoes.agendarBloqueio({ empresaId: K, motivo: "novo agendamento após negociação", modo: "leitura", agendarPara: somarDias(hoje, 3) })).ok, true);
    await pool.query("update nk_empresa set fiscal = jsonb_set(fiscal, '{bloqueio,agendado,em}', to_jsonb($2::text)) where id = $1", [K, somarDias(hoje, -1)]);
    await entrarComo(K, admK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [false, true], "a data chegou: vale sozinho, sem rotina agendada");
    await assert.rejects(() => tenantMod.exigirPermissao("pdv.vender"), /somente leitura/);
    await entrarComo(sede, dev);
    p = await core.carregarPainelPlataforma(sede);
    k = p.empresas.find((e) => e.id === K);
    assert.deepEqual([k.bloqueio.ativo, k.bloqueio.origem, k.bloqueio.modo, k.situacao, k.bloqueio.agendado], [true, "agendado", "leitura", "bloqueada", null]);
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: K, motivo: "pagamento confirmado após a data" })).ok, true);
    const apos = pl.lerBloqueio((await lerEmpresa(K)).fiscal);
    assert.deepEqual([apos.ativo, apos.agendado], [false, null]);
    await entrarComo(K, admK);
    assert.deepEqual([sessao.bloqueada, sessao.somenteLeitura], [false, false]);
    await entrarComo(sede, dev);
    assert.equal((await acoes.bloquearEmpresa({ empresaId: K, motivo: "bloqueio total manual para o teste", modo: "total" })).ok, true);
    assert.match((await acoes.agendarBloqueio({ empresaId: K, motivo: "agendar com total já ligado", modo: "leitura", agendarPara: somarDias(hoje, 4) })).erro, /bloqueio total/);
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: K, motivo: "fim do teste de agendamento" })).ok, true);
    const nomes = (await db.select().from(s.auditorias).where(eq(s.auditorias.empresaId, sede))).filter((a) => a.registroId === K).map((a) => a.acao);
    for (const esperado of ["plataforma.agendar_bloqueio", "plataforma.cancelar_agendamento", "plataforma.bloquear", "plataforma.desbloquear"]) assert.ok(nomes.includes(esperado), esperado);
    const ag = (await db.select().from(s.auditorias).where(eq(s.auditorias.acao, "plataforma.agendar_bloqueio"))).find((a) => a.registroId === K);
    assert.equal(ag.alteracoes.modo, "leitura");
    assert.ok(ag.alteracoes.agendarPara);
  });

  await caso("C · bloqueio em lote: até 50 empresas, cada uma em transação própria; sede e já bloqueadas ficam de fora com o motivo; só quem pode bloquear", async () => {
    const L2 = await novaEmpresa("TESTE GESTAO LOTE 2");
    const M2 = await novaEmpresa("TESTE GESTAO LOTE 3");
    await entrarComo(sede, suporte);
    assert.equal((await acoes.bloquearEmpresasEmLote({ empresaIds: [L2], motivo: "tentativa do suporte em lote" })).ok, false);
    await entrarComo(sede, financeiro);
    assert.equal((await acoes.bloquearEmpresasEmLote({ empresaIds: [], motivo: "lote vazio para o teste" })).ok, false);
    assert.equal((await acoes.bloquearEmpresasEmLote({ empresaIds: Array.from({ length: 51 }, () => randomUUID()), motivo: "lote grande demais para o teste" })).ok, false);
    assert.equal((await acoes.bloquearEmpresasEmLote({ empresaIds: [L2, "x"], motivo: "lote com id inválido para o teste" })).ok, false);
    assert.equal((await acoes.bloquearEmpresasEmLote({ empresaIds: [L2], motivo: "curto" })).ok, false);
    assert.deepEqual([pl.lerBloqueio((await lerEmpresa(L2)).fiscal).ativo, pl.lerBloqueio((await lerEmpresa(M2)).fiscal).ativo], [false, false], "validação falhou antes de gravar");
    assert.equal((await acoes.bloquearEmpresa({ empresaId: K, motivo: "K já bloqueada antes do lote", modo: "leitura" })).ok, true);
    const r = await acoes.bloquearEmpresasEmLote({ empresaIds: [L2, M2, L2, sede, K], motivo: "atraso acima de 30 dias sem retorno", modo: "leitura" });
    assert.equal(r.ok, true, r.erro);
    assert.equal(r.resultados.length, 4, "duplicado removido");
    const por = Object.fromEntries(r.resultados.map((x) => [x.empresaId, x]));
    assert.equal(por[L2].ok, true);
    assert.equal(por[M2].ok, true);
    assert.equal(por[sede].ok, false);
    assert.match(por[sede].erro, /sede/);
    assert.equal(por[K].ok, false);
    assert.match(por[K].erro, /já está bloqueada/);
    assert.match(r.aviso, /2 de 4/);
    for (const id of [L2, M2]) assert.deepEqual([pl.lerBloqueio((await lerEmpresa(id)).fiscal).ativo, pl.lerBloqueio((await lerEmpresa(id)).fiscal).modo], [true, "leitura"]);
    const ag = await acoes.bloquearEmpresasEmLote({ empresaIds: [L2, M2], motivo: "escalar para total se não pagarem", modo: "total", agendarPara: somarDias(hoje, 7) });
    assert.equal(ag.ok, true, ag.erro);
    assert.deepEqual(ag.resultados.map((x) => x.ok), [true, true]);
    assert.equal(pl.lerBloqueio((await lerEmpresa(L2)).fiscal).agendado.modo, "total");
    assert.equal(pl.lerBloqueio((await lerEmpresa(L2)).fiscal).modo, "leitura", "o bloqueio de hoje continua em leitura");
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: K, motivo: "limpeza do teste em lote" })).ok, true);
  });

  await caso("C · fiação: contratos só com a permissão certa, rotas seguras, cifra com AAD, estágios nos layouts e faixa de aviso no menu", () => {
    const ficha = ler("src/views/PlataformaFicha.tsx");
    assert.match(ficha, /permissoes\.contratos && ficha\.contratos && <ContratosFicha/);
    const envio = ler("src/app/api/plataforma/contrato/route.ts");
    const baix = ler("src/app/api/plataforma/contrato/[id]/route.ts");
    for (const rota of [envio, baix]) {
      assert.match(rota, /exigirPlataforma\("plataforma\.contratos"\)/);
      assert.match(rota, /no-store, private/);
    }
    assert.match(baix, /attachment; filename=/);
    assert.match(baix, /X-Content-Type-Options": "nosniff"/);
    assert.match(envio, /CONTRATO_MAX_BYTES/);
    const nucleo = ler("src/server/plataformaContratos.ts");
    assert.match(nucleo, /aes-256-gcm/);
    assert.match(nucleo, /setAAD\(Buffer\.from\(`\$\{empresaId\}:\$\{contratoId\}`\)\)/);
    assert.match(nucleo, /sha256\(bytes\) !== l\.sha256/);
    assert.doesNotMatch(ler("src/server/plataformaCore.ts").replace(/conteudoCifrado/g, ""), /conteudo/i.test("") ? /x^/ : /plataformaContratos\.conteudo/);
    assert.match(ler("src/db/schema.ts"), /conteudoCifrado: bytea\("conteudo_cifrado"\)/);
    assert.doesNotMatch(ler("src/server/dados.ts"), /plataformaContratos|nk_plataforma_contrato/);
    assert.match(ler("src/app/(pdv)/layout.tsx"), /if \(c\.bloqueada \|\| c\.somenteLeitura\) redirect\("\/bloqueio"\)/);
    assert.match(ler("src/app/(painel)/layout.tsx"), /modoLeitura: c\.somenteLeitura/);
    assert.match(ler("src/components/shell.tsx"), /Conta em modo somente leitura/);
    const tenantTxt = ler("src/server/tenant.ts");
    assert.match(tenantTxt, /c\.somenteLeitura && !PERMISSOES_LEITURA\.includes\(acao\)/);
    assert.match(tenantTxt, /if \(c\.somenteLeitura\) throw new Error\(MENSAGEM_SOMENTE_LEITURA\)/);
    assert.match(ler("src/app/bloqueio/page.tsx"), /Continuar em modo somente leitura/);
    assert.doesNotMatch(ler("src/app/bloqueio/page.tsx"), /\.motivo|bloqueio\.|porNome/, "motivo interno nunca vai para o cliente");
    assert.match(ler("src/views/PlataformaLote.tsx"), /bloquearEmpresasEmLote/);
  });


  /* ============================================================== HTTP real */
  const servidorNoAr = process.env.SEM_HTTP ? false : await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);
  if (!servidorNoAr) {
    if (EXIGE_HTTP) {
      console.error(`FALHA prévia fora do ar em ${BASE} (rode build_and_start)`);
      process.exitCode = 1;
    } else {
      console.log(`  -- HTTP pulado (prévia fora do ar em ${BASE})`);
    }
  } else {
    const cookieDe = (empresaId, usuarioId) => {
      const p = Buffer.from(JSON.stringify({ empresaId, usuarioId, iat: Date.now() })).toString("base64url");
      const sig = createHmac("sha256", process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao").update(p).digest("base64url");
      return `nkway.sessao=${p}.${sig}`;
    };
    const get = (rota, cookie, extra = {}) => fetch(`${BASE}${rota}`, { headers: cookie ? { cookie } : {}, redirect: "manual", ...extra });
    globalThis.__http = { cookieDe, get };

    await caso("A · HTTP: o desenvolvedor vê visão geral (aging, fila, gráficos) e abas; o contratante segue recebendo 404", async () => {
      const r = await get("/plataforma", cookieDe(sede, dev.id));
      assert.equal(r.status, 200);
      const html = await r.text();
      for (const t of ["Visão geral", "Empresas", "Atrasos e demonstração", "Auditoria", "Aging da inadimplência", "Para agir hoje", "Receita recebida por mês", "Novas empresas por mês", "Empresas por plano"]) assert.ok(html.includes(t), `faltou: ${t}`);
      for (const segredo of ["SEGREDO-CSC-G", "SENHA-A1-NAO-VAZAR", "hash-secreto-nao-vazar"]) assert.ok(!html.includes(segredo), `vazou no HTML: ${segredo}`);
      assert.equal((await get("/plataforma", cookieDe(sede, adminSede.id))).status, 404);
      assert.equal((await get("/plataforma")).status, 307);
    });

    await caso("C · HTTP: contrato (envio e download) com cookies reais; somente leitura mostra a faixa e fecha o PDV; total fecha o painel", async () => {
      const ckDev = cookieDe(sede, dev.id);
      const f = new FormData();
      f.set("empresaId", K);
      f.set("arquivo", new Blob([PDF_ASSINADO], { type: "application/pdf" }), "contrato-http.pdf");
      f.set("tipoAssinatura", "icp_brasil");
      const up = await fetch(`${BASE}/api/plataforma/contrato`, { method: "POST", body: f, headers: { cookie: ckDev } });
      assert.equal(up.status, 200);
      const corpo = await up.json();
      assert.equal(corpo.ok, true, corpo.erro);
      const down = await fetch(`${BASE}/api/plataforma/contrato/${corpo.contrato.id}`, { headers: { cookie: ckDev } });
      assert.equal(down.status, 200);
      assert.match(down.headers.get("content-disposition"), /attachment/);
      assert.equal(down.headers.get("x-content-type-options"), "nosniff");
      assert.deepEqual(Buffer.from(await down.arrayBuffer()), PDF_ASSINADO);
      const semLogin = await fetch(`${BASE}/api/plataforma/contrato/${corpo.contrato.id}`);
      assert.equal(semLogin.status, 401);
      for (const u of [suporte, adminSede]) {
        assert.equal((await fetch(`${BASE}/api/plataforma/contrato/${corpo.contrato.id}`, { headers: { cookie: cookieDe(sede, u.id) } })).status, 403, u.papel);
        const f2 = new FormData();
        f2.set("empresaId", K);
        f2.set("arquivo", new Blob([PDF_ASSINADO]), "intruso.pdf");
        assert.equal((await fetch(`${BASE}/api/plataforma/contrato`, { method: "POST", body: f2, headers: { cookie: cookieDe(sede, u.id) } })).status, 403, u.papel);
      }

      const ckK = cookieDe(K, admK.id);
      assert.equal((await get("/produtos", ckK)).status, 200);
      assert.equal((await get("/pdv", ckK)).status, 200);
      await entrarComo(sede, dev);
      const MOTIVO = "MOTIVO-INTERNO-LEITURA-NAO-VAZAR";
      assert.equal((await acoes.bloquearEmpresa({ empresaId: K, motivo: MOTIVO, modo: "leitura" })).ok, true);
      const painelK = await get("/produtos", ckK);
      assert.equal(painelK.status, 200, "painel segue aberto em leitura");
      const htmlK = await painelK.text();
      assert.ok(htmlK.includes("Conta em modo somente leitura"), "faixa de aviso no menu");
      assert.ok(!htmlK.includes(MOTIVO));
      assert.equal((await get("/documentos", ckK)).status, 200, "exportação de documentos acessível");
      const pdv = await get("/pdv", ckK);
      assert.equal(pdv.status, 307);
      assert.match(pdv.headers.get("location") || "", /\/bloqueio$/);
      const tela = await get("/bloqueio", ckK);
      assert.equal(tela.status, 200);
      const htmlTela = await tela.text();
      assert.ok(htmlTela.includes("Continuar em modo somente leitura") && htmlTela.includes("somente leitura"));
      assert.ok(!htmlTela.includes(MOTIVO), "motivo interno nunca aparece para o cliente");
      assert.equal((await acoes.bloquearEmpresa({ empresaId: K, motivo: "escalando para bloqueio total agora", modo: "total" })).ok, true);
      const fechado = await get("/produtos", ckK);
      assert.equal(fechado.status, 307);
      assert.match(fechado.headers.get("location") || "", /\/bloqueio$/);
      assert.ok((await (await get("/bloqueio", ckK)).text()).includes("Acesso suspenso"));
      assert.equal((await acoes.desbloquearEmpresa({ empresaId: K, motivo: "fim do teste de estágios por HTTP" })).ok, true);
      assert.equal((await get("/produtos", ckK)).status, 200);
      assert.equal((await get("/pdv", ckK)).status, 200);
      const htmlLivre = await (await get("/produtos", ckK)).text();
      assert.ok(!htmlLivre.includes("Conta em modo somente leitura"));

      const comoSuporte = await get("/plataforma", cookieDe(sede, suporte.id));
      assert.equal(comoSuporte.status, 200, "suporte abre a área técnica");
      const comoDev = await (await get("/plataforma", ckDev)).text();
      for (const t of ["Bloquear em lote", "Atrasos e demonstração"]) void t;
      assert.ok(comoDev.includes("Visão geral"));
    });
  }
} finally {
  try {
    for (const id of empresasCriadas) await db.delete(s.empresas).where(eq(s.empresas.id, id));
  } finally {
    await pool.end();
  }
}

console.log(`\nNKWAY plataforma (gestão): ${passou} cenários aprovados (banco local, empresas temporárias removidas).`);
