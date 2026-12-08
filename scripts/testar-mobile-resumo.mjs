#!/usr/bin/env node
/**
 * NKWAY — GET /api/mobile/resumo: totais de vendas da loja para a Home do app.
 * HTTP real na prévia com empresas temporárias (removidas no fim). Cobre: 401 sem token, totais de
 * hoje e do mês só com vendas faturadas, ticket médio do mês, exclusão de DAV/cancelada/mês anterior,
 * isolamento entre empresas, caixa do operador sem valor esperado e 403 para empresa bloqueada.
 * Uso: node scripts/testar-mobile-resumo.mjs [--http] · PORTA/BASE · SEM_HTTP=1 pula o HTTP.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHmac, randomBytes, randomUUID } from "node:crypto";

/** IP de teste único por requisição: bucket de rate-limit isolado (como atrás de proxy). */
const randomIP = () => `10.${randomBytes(1).readUInt8(0) % 254 + 1}.${randomBytes(1).readUInt8(0)}.${randomBytes(1).readUInt8(0)}`;
import dotenv from "dotenv";
import pg from "pg";

const EXIGE_HTTP = process.argv.includes("--http");
const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORTA || 3000}`;
const SEGREDO = process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";
const SENHA = "SenhaResumo123";

let passou = 0;
const caso = async (nome, fn) => {
  try { await fn(); passou++; console.log(`  ok ${nome}`); }
  catch (e) { console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 900)}`); process.exitCode = 1; throw e; }
};
const hash = (senha) => { const salt = randomBytes(16).toString("hex"); return `v1.${salt}.${createHmac("sha256", `${salt}:${SEGREDO}`).update(senha).digest("hex")}`; };

const env = dotenv.parse(fs.readFileSync(".env", "utf8"));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
const locais = ["localhost", "127.0.0.1", "::1", "[::1]"];
const servidorNoAr = process.env.SEM_HTTP ? false : await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);

if (!servidorNoAr) {
  if (EXIGE_HTTP) { console.error(`FALHA prévia fora do ar em ${BASE} (rode build_and_start)`); process.exitCode = 1; }
  else console.log(`  -- HTTP pulado (prévia fora do ar em ${BASE})`);
} else {
  if (!url || !locais.includes(new URL(url).hostname)) throw new Error("Teste permitido somente em banco local.");
  const pool = new pg.Pool({ connectionString: url });
  const A = randomUUID(), B = randomUUID();
  const uA = randomUUID(), uB = randomUUID();
  const emailA = `${uA}@resumo.invalid`, emailB = `${uB}@resumo.invalid`;
  const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, "0");
  const login = async (email) => {
    const r = await fetch(`${BASE}/api/mobile/entrar`, { method: "POST", headers: { "X-Forwarded-For": randomIP(), "content-type": "application/json" }, body: JSON.stringify({ email, senha: SENHA }) });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    return j.token;
  };
  const get = async (rota, token) => {
    const r = await fetch(`${BASE}${rota}`, { headers: { "X-Forwarded-For": randomIP(), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const venda = (empresaId, numero, total, status, data) =>
    pool.query("insert into nk_venda (id, empresa_id, numero, total, status, tipo, data, forma_pagamento, cliente_nome) values ($1,$2,$3,$4,$5,'sem_nota',$6,'dinheiro','CONSUMIDOR')", [randomUUID(), empresaId, numero, total, status, data]);

  try {
    await pool.query("insert into nk_empresa (id, nome, cnpj, plano) values ($1,'TESTE RESUMO A',$2,'app'),($3,'TESTE RESUMO B',$4,'app')", [A, cnpj(), B, cnpj()]);
    await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,'Mob Resumo',$3,$4,'administrador',true),($5,$6,'Mob Resumo B',$7,$4,'administrador',true)", [uA, A, emailA, hash(SENHA), uB, B, emailB]);
    await pool.query("insert into nk_caixa_sessao (id, empresa_id, numero, terminal, operador_id, operador_nome, status, saldo_inicial) values ($1,$2,7,'CAIXA 1',$3,'Mob Resumo','aberto',100)", [randomUUID(), A, uA]);

    // Limites do dia e do mês no fuso da loja, do mesmo jeito que a rota.
    const limites = (await pool.query("select (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as dia, (date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as mes")).rows[0];
    const dia = new Date(limites.dia).getTime();
    const mes = new Date(limites.mes).getTime();
    const temDiaAnteriorNoMes = mes < dia; // hoje não é dia 1
    const hora = 3600000;

    await venda(A, 1, 10, "faturado", new Date(dia + hora));
    await venda(A, 2, 20, "faturado", new Date(dia + 2 * hora));
    if (temDiaAnteriorNoMes) await venda(A, 3, 15, "faturado", new Date(mes + hora));
    await venda(A, 4, 100, "faturado", new Date(mes - 12 * hora)); // mês anterior: não entra
    await venda(A, 5, 50, "aberto", new Date(dia + hora)); // DAV em aberto: não entra
    await venda(A, 6, 70, "cancelado", new Date(dia + hora)); // cancelada: não entra
    await venda(B, 1, 999, "faturado", new Date(dia + hora)); // outra empresa

    const tokA = await login(emailA);
    const tokB = await login(emailB);

    await caso("sem token e token inválido → 401", async () => {
      assert.equal((await get("/api/mobile/resumo")).status, 401);
      assert.equal((await get("/api/mobile/resumo", "lixo")).status, 401);
    });
    await caso("resumo da loja: hoje e mês só com vendas faturadas; ticket médio do mês", async () => {
      const r = await get("/api/mobile/resumo", tokA);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.ok, true);
      assert.deepEqual(r.json.hoje, { vendas: 2, total: 30 });
      const vendasMes = 2 + (temDiaAnteriorNoMes ? 1 : 0);
      const totalMes = 30 + (temDiaAnteriorNoMes ? 15 : 0);
      assert.deepEqual(r.json.mes, { vendas: vendasMes, total: totalMes });
      assert.equal(r.json.ticketMedio, Math.round((totalMes / vendasMes) * 100) / 100);
      assert.ok(typeof r.json.servidorEm === "string");
    });
    await caso("caixa do operador: só a situação, nunca o valor esperado", async () => {
      const r = await get("/api/mobile/resumo", tokA);
      assert.deepEqual(r.json.caixa, { aberto: true, numero: 7, terminal: "CAIXA 1", operador: "Mob Resumo" });
      const texto = JSON.stringify(r.json).toLowerCase();
      for (const proibido of ["esperado", "saldoinicial", "valoresinformados", "gaveta"]) assert.ok(!texto.includes(proibido), `não pode vazar: ${proibido}`);
    });
    await caso("isolamento: outra empresa vê só as vendas dela", async () => {
      const r = await get("/api/mobile/resumo", tokB);
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.hoje, { vendas: 1, total: 999 });
      assert.equal(r.json.caixa.aberto, false);
    });
    await caso("empresa bloqueada → 403; depois de desbloquear volta", async () => {
      await pool.query("update nk_empresa set fiscal='{\"bloqueio\":{\"ativo\":true,\"modo\":\"total\",\"motivo\":\"teste resumo\"}}'::jsonb where id=$1", [A]);
      assert.equal((await get("/api/mobile/resumo", tokA)).status, 403);
      await pool.query("update nk_empresa set fiscal='{}'::jsonb where id=$1", [A]);
      assert.equal((await get("/api/mobile/resumo", tokA)).status, 200);
    });
  } finally {
    try { await pool.query("delete from nk_empresa where id=$1 or id=$2", [A, B]); } finally { await pool.end(); }
  }
}

console.log(`\nNKWAY mobile resumo: ${passou} cenários aprovados (empresas temporárias removidas).`);
