#!/usr/bin/env node
/**
 * NKWAY — prova do cadastro de PESSOA FÍSICA pelo app (CPF) e do faturamento da assinatura com CPF.
 * Uso (com o site local no ar):  node --experimental-strip-types scripts/testar-pessoa-fisica.mjs
 * Cria uma empresa de teste, confere o contrato e apaga tudo no final. Só roda em localhost.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";

/** IP de teste único por requisição: bucket de rate-limit isolado (como atrás de proxy). */
const randomIP = () => `10.${randomBytes(1).readUInt8(0) % 254 + 1}.${randomBytes(1).readUInt8(0)}.${randomBytes(1).readUInt8(0)}`;
import { sql } from "drizzle-orm";
import { db, pegarPool } from "../src/db/index.ts";

const base = process.env.BASE_URL || process.argv[2] || "http://127.0.0.1:3000";
const url = new URL(base);
if (!["127.0.0.1", "localhost"].includes(url.hostname) && process.env.NKWAY_PERMITIR_SUITE_REMOTA !== "1") {
  throw new Error("Suíte com escrita permitida somente em localhost; use NKWAY_PERMITIR_SUITE_REMOTA=1 explicitamente.");
}

let empresaId = "";
let token = "";
let precoId = "";
let assinaturaId = "";
let pass = 0;
const email = `pf-${randomUUID().slice(0, 8)}@teste.nkway.invalid`;
const senha = "TestePF!123";

/** CPF válido a partir de uma base de 9 dígitos (evita sequências repetidas). */
function cpfComDv(base9) {
  const b = String(base9).replace(/\D/g, "").slice(0, 9).padStart(9, "0");
  const dv = (v) => {
    let soma = 0;
    for (let i = 0; i < v.length; i++) soma += Number(v[i]) * (v.length + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const d1 = dv(b);
  return `${b}${d1}${dv(`${b}${d1}`)}`;
}
const documento = cpfComDv(String(Date.now()).slice(-9));

async function req(path, body, bearer) {
  const r = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-Forwarded-For": randomIP(),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}
async function caso(nome, fn) {
  await fn();
  pass++;
  console.log(`  ok ${nome}`);
}

try {
  await caso("health 200", async () => assert.equal((await req("/api/health")).status, 200));

  await caso("versão expõe preço vigente do plano app", async () => {
    const r = await req("/api/versao");
    assert.equal(r.status, 200);
    assert.equal(r.json.precificacao.vigente.planoId, "app");
    precoId = r.json.precificacao.vigente.precoId;
    assert.ok(precoId);
  });

  await caso("CPF com dígitos repetidos é recusado", async () =>
    assert.equal((await req("/api/mobile/cadastro", { empresa: "Bar do Zé", nome: "Zé", email, senha, cnpj: "11111111111" })).status, 400));

  await caso("CPF com dígito verificador errado é recusado", async () => {
    const errado = `${documento.slice(0, 9)}${(Number(documento[9]) + 1) % 10}${documento[10]}`;
    assert.equal((await req("/api/mobile/cadastro", { empresa: "Bar do Zé", nome: "Zé", email, senha, cnpj: errado })).status, 400);
  });

  await caso("documento com tamanho inválido é recusado", async () =>
    assert.equal((await req("/api/mobile/cadastro", { empresa: "Bar do Zé", nome: "Zé", email, senha, cnpj: "1234567890" })).status, 400));

  await caso("cadastro com CPF cria empresa e usuário (201)", async () => {
    const r = await req("/api/mobile/cadastro", { empresa: "Bar do Zé", nome: "Zé da Silva", email, senha, cnpj: documento, telefone: "69999991234", uf: "RO" });
    assert.equal(r.status, 201);
    empresaId = r.json.empresa.id;
    token = r.json.token;
    assert.ok(token);
    assert.equal(r.json.empresa.cnpj, `${documento.slice(0, 3)}.${documento.slice(3, 6)}.${documento.slice(6, 9)}-${documento.slice(9)}`);
    assert.equal(Object.hasOwn(r.json.empresa, "fiscal"), false, "o JSONB fiscal não pode vazar no contrato");
  });

  await caso("empresa grava fiscal.tipoPessoa = F", async () => {
    const d = await db.execute(sql`select fiscal->>'tipoPessoa' as tipo, regexp_replace(cnpj, '[^0-9]', '', 'g') as doc from nk_empresa where id=${empresaId}::uuid`);
    assert.equal(d.rows[0].tipo, "F");
    assert.equal(d.rows[0].doc, documento);
  });

  await caso("sessão do CPF entra em trial D1", async () => {
    const r = await req("/api/mobile/sessao", undefined, token);
    assert.equal(r.status, 200);
    assert.equal(r.json.usuario.email, email);
    assert.equal(r.json.acesso.nivel, "trial");
  });

  await caso("login por e-mail e senha funciona", async () => {
    const r = await req("/api/mobile/entrar", { email, senha });
    assert.equal(r.status, 200);
    assert.ok(r.json.token);
  });

  await caso("CPF duplicado é 400", async () =>
    assert.equal((await req("/api/mobile/cadastro", { empresa: "Outro", nome: "Zé", email: `outro-${email}`, senha, cnpj: documento })).status, 400));

  await caso("assinatura mobile expõe plano Android", async () => {
    const r = await req("/api/mobile/assinatura", undefined, token);
    assert.equal(r.status, 200);
    assert.equal(r.json.plano.id, "app");
    assert.equal(r.json.plano.valor, 59.9);
  });

  await caso("contratação PIX com CPF grava documento de 11 dígitos", async () => {
    const r = await req("/api/mobile/assinatura", { planoId: "app", formaPagamento: "pix", precoId }, token);
    assert.equal(r.status, 200);
    assert.equal(r.json.valor, 59.9);
    assinaturaId = r.json.assinaturaId;
    const a = await db.execute(sql`select cnpj, valor_ciclo, preco_id, origem_valor from nk_assinatura where id=${assinaturaId}::uuid`);
    assert.equal(a.rows[0].cnpj, documento);
    assert.equal(Number(a.rows[0].valor_ciclo), 59.9);
    assert.equal(a.rows[0].preco_id, precoId);
    assert.equal(a.rows[0].origem_valor, "catalogo");
    const f = await db.execute(sql`select cnpj, forma_pagamento, status from nk_assinatura_fatura where assinatura_id=${assinaturaId}::uuid order by numero desc limit 1`);
    assert.equal(f.rows[0].cnpj, documento);
    assert.equal(f.rows[0].forma_pagamento, "pix");
    const e = await db.execute(sql`select fiscal->>'tipoPessoa' as tipo from nk_empresa where id=${empresaId}::uuid`);
    assert.equal(e.rows[0].tipo, "F", "contratar com CPF não pode transformar a conta em pessoa jurídica");
  });

  await caso("contratação com CPF inválido no corpo é 400", async () =>
    assert.equal((await req("/api/mobile/assinatura", { planoId: "app", formaPagamento: "boleto", precoId, cnpj: "11111111111" }, token)).status, 400));

  await caso("contratação com CNPJ válido regulariza a conta para J", async () => {
    const base12 = String(Date.now()).slice(-12).padStart(12, "0");
    const dv = (v) => { let p = v.length - 7, s = 0; for (const n of v) { s += Number(n) * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    const d1 = dv(base12);
    const cnpj = `${base12}${d1}${dv(`${base12}${d1}`)}`;
    // Ciclo anual: oferta diferente da anterior, senão a rota devolve a assinatura existente sem revalidar o documento.
    const r = await req("/api/mobile/assinatura", { planoId: "app", ciclo: "anual", formaPagamento: "pix", precoId, cnpj }, token);
    assert.equal(r.status, 200);
    const e = await db.execute(sql`select fiscal->>'tipoPessoa' as tipo, regexp_replace(cnpj, '[^0-9]', '', 'g') as doc from nk_empresa where id=${empresaId}::uuid`);
    assert.equal(e.rows[0].tipo, "J");
    assert.equal(e.rows[0].doc, cnpj);
  });

  console.log(`NKWAY pessoa física: ${pass}/14 aprovados.`);
} finally {
  if (empresaId) await db.execute(sql`delete from nk_empresa where id=${empresaId}::uuid`);
  await pegarPool().end();
}
