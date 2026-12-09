#!/usr/bin/env node
/**
 * NKWAY — Etapa 2 mobile: POST /api/mobile/vendas reutilizando o núcleo do PDV web.
 * HTTP real na prévia com empresas temporárias (removidas no fim). Cobre: DAV/sem nota/fiscal,
 * idempotência idFila, troco só em dinheiro, fiscal sem SEFAZ (nunca inventa chave/protocolo),
 * permissões por perfil, bloqueio/somente leitura, isolamento entre empresas, caixa fechado,
 * estoque insuficiente, crédito a prazo e efeitos em estoque/kardex/financeiro/auditoria.
 * Uso: node scripts/testar-mobile-vendas.mjs [--http] · PORTA/BASE · SEM_HTTP=1 pula o HTTP.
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
const SENHA = "SenhaVenda123";

let passou = 0;
const caso = async (nome, fn) => {
  try { await fn(); passou++; console.log(`  ok ${nome}`); }
  catch (e) { console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 900)}`); process.exitCode = 1; throw e; }
};
const hash = (senha) => { const salt = randomBytes(16).toString("hex"); return `v1.${salt}.${createHmac("sha256", `${salt}:${SEGREDO}`).update(senha).digest("hex")}`; };

const env = fs.existsSync(".env") ? dotenv.parse(fs.readFileSync(".env", "utf8")) : {};
const url = process.env.DATABASE_URL || env.DATABASE_URL;
const locais = ["localhost", "127.0.0.1", "::1", "[::1]"];
if (!locais.includes(new URL(BASE).hostname)) throw new Error("Teste permitido somente contra a prévia local do ERP.");
const servidorNoAr = process.env.SEM_HTTP ? false : await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);

if (!servidorNoAr) {
  if (EXIGE_HTTP) { console.error(`FALHA prévia fora do ar em ${BASE} (rode build_and_start)`); process.exitCode = 1; }
  else console.log(`  -- HTTP pulado (prévia fora do ar em ${BASE})`);
} else {
  if (!url || !locais.includes(new URL(url).hostname)) throw new Error("Teste permitido somente em banco local.");
  const pool = new pg.Pool({ connectionString: url });
  const A = randomUUID(), B = randomUUID();
  const u = {};
  const P = {}; // produtos por nome
  let CLI;
  const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, "0");
  const login = async (email) => { const r = await fetch(`${BASE}/api/mobile/entrar`, { method: "POST", headers: { "X-Forwarded-For": randomIP(), "content-type": "application/json" }, body: JSON.stringify({ email, senha: SENHA }) }); const j = await r.json(); return j.token; };
  const post = async (token, body) => { const r = await fetch(`${BASE}/api/mobile/vendas`, { method: "POST", headers: { "X-Forwarded-For": randomIP(), "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
  const estoque = async (id) => Number((await pool.query("select estoque from nk_produto where id=$1", [id])).rows[0].estoque);
  const q1 = async (sql, params) => (await pool.query(sql, params)).rows[0];

  try {
    await pool.query("insert into nk_empresa (id, nome, cnpj, plano) values ($1,'TESTE MOBVENDA A',$2,'me'),($3,'TESTE MOBVENDA B',$4,'me')", [A, cnpj(), B, cnpj()]);
    for (const papel of ["administrador", "vendedor", "operador"]) {
      const id = randomUUID(); u[papel] = { id, email: `${id}@mobvenda.invalid` };
      await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$3,$4,$5,$6,true)", [id, A, `Mob ${papel}`, u[papel].email, hash(SENHA), papel]);
    }
    const addProd = async (emp, nome, preco, est) => { const id = randomUUID(); P[nome] = id; await pool.query("insert into nk_produto (id, empresa_id, nome, preco, estoque, gtin, sku, ativo) values ($1,$2,$3,$4,$5,'7891234567895',$6,true)", [id, emp, nome, preco, est, `SKU-${nome}`]); };
    await addProd(A, "P1", 10, 10); await addProd(A, "P2", 20, 5); await addProd(A, "P3", 43.5, 10); await addProd(B, "PB", 99, 3);
    CLI = randomUUID();
    await pool.query("insert into nk_cliente (id, empresa_id, nome, documento, limite_credito, condicao_padrao) values ($1,$2,'CLIENTE PRAZO','12345678909',1000,'30d')", [CLI, A]);
    // caixa aberto para o administrador (sem nota/fiscal exigem sessão aberta do operador)
    await pool.query("insert into nk_caixa_sessao (id, empresa_id, numero, terminal, operador_id, operador_nome, status, saldo_inicial) values ($1,$2,1,'CAIXA 1',$3,'Mob administrador','aberto',100)", [randomUUID(), A, u.administrador.id]);

    const tokAdm = await login(u.administrador.email);
    const tokVend = await login(u.vendedor.email);
    const tokOp = await login(u.operador.email);
    const item = (nome, qtd, preco) => ({ produtoId: P[nome], qtd, preco });

    await caso("sem token e com token inválido → 401; corpo lixo → 400 (sem 500)", async () => {
      assert.equal((await post(null, { tipo: "dav", itens: [item("P1", 1, 10)] })).status, 401);
      assert.equal((await post("lixo", { tipo: "dav", itens: [item("P1", 1, 10)] })).status, 401);
      const r = await fetch(`${BASE}/api/mobile/vendas`, { method: "POST", headers: { "X-Forwarded-For": randomIP(), "content-type": "application/json", authorization: `Bearer ${tokAdm}` }, body: "não-json" });
      assert.equal(r.status, 400);
    });
    await caso("DAV mobile (vendedor, dav.criar) → ok, sem baixa de estoque e sem caixa", async () => {
      const antes = await estoque(P.P1);
      const { status, json } = await post(tokVend, { tipo: "dav", itens: [item("P1", 2, 10)], clienteNome: "FULANO" });
      assert.equal(status, 200); assert.equal(json.ok, true); assert.ok(json.numero > 0);
      assert.equal(await estoque(P.P1), antes, "DAV não baixa estoque");
      const v = await q1("select tipo, status from nk_venda where id=$1", [json.id]);
      assert.equal(v.tipo, "dav"); assert.equal(v.status, "aberto");
    });
    await caso("vendedor NÃO pode venda sem nota/fiscal (pdv.vender) → 403", async () => {
      assert.equal((await post(tokVend, { tipo: "sem_nota", itens: [item("P1", 1, 10)], pagamentos: [{ forma: "dinheiro", valor: 10 }] })).status, 403);
      assert.equal((await post(tokVend, { tipo: "fiscal", itens: [item("P1", 1, 10)], pagamentos: [{ forma: "dinheiro", valor: 10 }] })).status, 403);
    });
    await caso("venda sem nota (admin, caixa aberto) → ok, baixa estoque e gera kardex", async () => {
      const antes = await estoque(P.P1);
      const { status, json } = await post(tokAdm, { tipo: "sem_nota", itens: [item("P1", 2, 10)], pagamentos: [{ forma: "dinheiro", valor: 20 }] });
      assert.equal(status, 200); assert.equal(json.ok, true); assert.equal(json.total, 20); assert.equal(json.troco, 0);
      assert.equal(await estoque(P.P1), antes - 2);
      const k = await q1("select count(*)::int n from nk_movimento where produto_id=$1 and tipo='venda' and qtd=-2", [P.P1]);
      assert.ok(k.n >= 1, "kardex deve registrar a saída de 2 unidades");
    });
    await caso("idempotência: mesmo idFila reenviado → duplicada:true, sem duplicar venda/estoque", async () => {
      const idFila = `app-${randomUUID()}`;
      const antes = await estoque(P.P2);
      const corpo = { tipo: "sem_nota", itens: [item("P2", 1, 20)], pagamentos: [{ forma: "dinheiro", valor: 20 }], idFila };
      const r1 = await post(tokAdm, corpo); assert.equal(r1.status, 200); assert.equal(r1.json.ok, true); assert.ok(!r1.json.duplicada);
      const r2 = await post(tokAdm, corpo); assert.equal(r2.status, 200); assert.equal(r2.json.duplicada, true); assert.equal(r2.json.id, r1.json.id);
      assert.equal(await estoque(P.P2), antes - 1, "estoque baixado uma única vez");
      const n = await q1("select count(*)::int n from nk_venda where empresa_id=$1 and observacao like $2", [A, `%[fila:${idFila}]%`]);
      assert.equal(n.n, 1);
    });
    await caso("troco só em dinheiro: dinheiro 50/total 43.5 → troco 6.5; PIX acima do total → erro", async () => {
      const r1 = await post(tokAdm, { tipo: "sem_nota", itens: [item("P3", 1, 43.5)], pagamentos: [{ forma: "dinheiro", valor: 50 }] });
      assert.equal(r1.status, 200); assert.equal(r1.json.troco, 6.5);
      const r2 = await post(tokAdm, { tipo: "sem_nota", itens: [item("P3", 1, 43.5)], pagamentos: [{ forma: "pix", valor: 50 }] });
      assert.equal(r2.status, 400); assert.match(r2.json.erro, /troco permitido apenas em dinheiro/i);
    });
    await caso("venda dividida: dinheiro líquido e troco iguais no reenvio", async () => {
      const antes = await estoque(P.P3);
      const corpo = { tipo: "sem_nota", itens: [item("P3", 1, 43.5)], idFila: `app-${randomUUID()}`,
        pagamentos: [{ forma: "pix", valor: 40 }, { forma: "dinheiro", valor: 10 }] };
      const primeira = await post(tokAdm, corpo);
      assert.equal(primeira.status, 200);
      assert.equal(primeira.json.total, 43.5);
      assert.equal(primeira.json.troco, 6.5);
      const reenviada = await post(tokAdm, corpo);
      assert.equal(reenviada.status, 200);
      assert.equal(reenviada.json.id, primeira.json.id);
      assert.equal(reenviada.json.duplicada, true);
      assert.equal(reenviada.json.troco, 6.5);
      const v = await q1("select pagamentos from nk_venda where id=$1", [primeira.json.id]);
      assert.deepEqual(v.pagamentos, [{ forma: "pix", valor: 40 }, { forma: "dinheiro", valor: 3.5, recebido: 10 }]);
      assert.equal(await estoque(P.P3), antes - 1);
    });
    await caso("venda dividida: um centavo a mais sem dinheiro ou faltando não baixa estoque", async () => {
      const antes = await estoque(P.P3);
      const corpo = { tipo: "sem_nota", itens: [item("P3", 1, 43.5)] };
      const excesso = await post(tokAdm, { ...corpo, pagamentos: [{ forma: "pix", valor: 20 }, { forma: "debito", valor: 23.51 }] });
      assert.equal(excesso.status, 400);
      assert.match(excesso.json.erro, /troco permitido apenas em dinheiro/);
      const falta = await post(tokAdm, { ...corpo, pagamentos: [{ forma: "pix", valor: 20 }, { forma: "dinheiro", valor: 23.49 }] });
      assert.equal(falta.status, 400);
      assert.match(falta.json.erro, /Faltam/);
      assert.equal(await estoque(P.P3), antes);
    });
    await caso("cartão: crédito e débito são formas distintas (debito gravado na venda e na parcela)", async () => {
      const deb = await post(tokAdm, { tipo: "sem_nota", itens: [item("P1", 1, 10)], pagamentos: [{ forma: "debito", valor: 10 }], idFila: `app-${randomUUID()}` });
      assert.equal(deb.status, 200, JSON.stringify(deb.json)); assert.equal(deb.json.ok, true); assert.equal(deb.json.troco, 0);
      const vd = await q1("select forma_pagamento, pagamentos from nk_venda where id=$1", [deb.json.id]);
      assert.equal(vd.forma_pagamento, "debito");
      assert.equal(vd.pagamentos[0].forma, "debito");
      const cred = await post(tokAdm, { tipo: "sem_nota", itens: [item("P1", 1, 10)], pagamentos: [{ forma: "credito", valor: 10 }], idFila: `app-${randomUUID()}` });
      assert.equal(cred.status, 200, JSON.stringify(cred.json));
      const vc = await q1("select forma_pagamento from nk_venda where id=$1", [cred.json.id]);
      assert.equal(vc.forma_pagamento, "credito");
    });
    await caso("fiscal sem SEFAZ live → pendente_transmissao, chave/protocolo null (nunca inventa)", async () => {
      const { status, json } = await post(tokAdm, { tipo: "fiscal", modelo: "NFC-e", itens: [item("P1", 1, 10)], pagamentos: [{ forma: "dinheiro", valor: 10 }] });
      assert.equal(status, 200); assert.equal(json.ok, true);
      assert.equal(json.situacaoFiscal, "pendente_transmissao"); assert.equal(json.chave, null); assert.equal(json.protocolo, null);
      assert.ok(json.numeroNota > 0);
      const v = await q1("select status_sefaz, chave, protocolo from nk_venda where id=$1", [json.id]);
      assert.equal(v.status_sefaz, "pendente_envio"); assert.equal(v.chave, null);
    });
    await caso("a prazo sem cliente → erro; com cliente cadastrado → ok + conta a receber", async () => {
      const sem = await post(tokAdm, { tipo: "sem_nota", itens: [item("P3", 1, 43.5)], pagamentos: [{ forma: "prazo", valor: 43.5 }] });
      assert.equal(sem.status, 400); assert.match(sem.json.erro, /cliente/i);
      const com = await post(tokAdm, { tipo: "sem_nota", itens: [item("P3", 1, 43.5)], pagamentos: [{ forma: "prazo", valor: 43.5 }], clienteId: CLI, clienteNome: "CLIENTE PRAZO" });
      assert.equal(com.status, 200); assert.equal(com.json.ok, true);
      const c = await q1("select valor, contraparte_id from nk_conta where venda_id=$1 and tipo='receber'", [com.json.id]);
      assert.equal(Number(c.valor), 43.5); assert.equal(c.contraparte_id, CLI);
    });
    await caso("estoque insuficiente → erro; produto de outra empresa → erro (isolamento)", async () => {
      const insuf = await post(tokAdm, { tipo: "sem_nota", itens: [item("P2", 999, 20)], pagamentos: [{ forma: "dinheiro", valor: 19980 }] });
      assert.equal(insuf.status, 400); assert.match(insuf.json.erro, /estoque insuficiente/i);
      const outro = await post(tokAdm, { tipo: "sem_nota", itens: [{ produtoId: P.PB, qtd: 1, preco: 99 }], pagamentos: [{ forma: "dinheiro", valor: 99 }] });
      assert.equal(outro.status, 400); assert.match(outro.json.erro, /não pertence a esta empresa/i);
    });
    await caso("estoque zerado: bloqueia por padrão e baixa saldo negativo somente com a opção do ERP", async () => {
      await addProd(A, "ZERO", 10, 0);
      const corpo = { tipo: "sem_nota", itens: [item("ZERO", 1, 10)], pagamentos: [{ forma: "pix", valor: 10 }] };
      const negada = await post(tokAdm, corpo);
      assert.equal(negada.status, 400);
      assert.match(negada.json.erro, /estoque zerado/i);
      assert.equal(await estoque(P.ZERO), 0);
      await pool.query("insert into nk_pdv_config (empresa_id, dados) values ($1, $2::jsonb)", [A, JSON.stringify({ permitirVendaSemEstoque: true })]);
      try {
        const ok = await post(tokAdm, corpo);
        assert.equal(ok.status, 200, JSON.stringify(ok.json));
        const r = await fetch(`${BASE}/api/mobile/sync`, { headers: { authorization: `Bearer ${tokAdm}` } });
        const sync = await r.json();
        assert.equal(sync.config.permitirVendaSemEstoque, true);
        assert.equal(sync.produtos.find((p) => p.id === P.ZERO).estoque, -1);
        assert.equal(await estoque(P.ZERO), -1);
      } finally {
        await pool.query("delete from nk_pdv_config where empresa_id=$1", [A]);
      }
    });
    await caso("cardápio: sync completo e delta enviam marcação/removidos da loja, sem imagem no payload", async () => {
      const getSync = async (sufixo) => (await fetch(`${BASE}/api/mobile/sync${sufixo}`, { headers: { authorization: `Bearer ${tokAdm}` } })).json();
      await addProd(A, "CARDAPIO", 12, 3);
      await pool.query("insert into nk_produto_apresentacao (produto_id, cardapio) values ($1, true), ($2, true)", [P.CARDAPIO, P.PB]);
      const antes = await getSync("?full=1");
      assert.ok(antes.cardapioIds.includes(P.CARDAPIO));
      assert.ok(!antes.cardapioIds.includes(P.PB));
      const itemApp = antes.produtos.find((p) => p.id === P.CARDAPIO);
      assert.equal(itemApp.cardapio, true);
      assert.equal(itemApp.estoque, 3);
      assert.equal(itemApp.imagemJpeg, undefined);
      await pool.query("update nk_produto set ativo=false, atualizado_em=clock_timestamp() where id=$1", [P.CARDAPIO]);
      const depois = await getSync(`?cursor=${encodeURIComponent(antes.cursor)}`);
      assert.ok(depois.removidos.includes(P.CARDAPIO));
      assert.ok(!depois.cardapioIds.includes(P.CARDAPIO));
    });
    await caso("operador sem caixa aberto → venda sem nota recusada (Caixa fechado)", async () => {
      const r = await post(tokOp, { tipo: "sem_nota", itens: [item("P1", 1, 10)], pagamentos: [{ forma: "dinheiro", valor: 10 }] });
      assert.equal(r.status, 400); assert.match(r.json.erro, /caixa fechado/i);
    });
    await caso("bloqueio total e somente leitura → 403; desbloqueio restaura", async () => {
      await pool.query("update nk_empresa set fiscal='{\"bloqueio\":{\"ativo\":true,\"modo\":\"total\",\"motivo\":\"teste mobile venda\"}}'::jsonb where id=$1", [A]);
      assert.equal((await post(tokAdm, { tipo: "dav", itens: [item("P1", 1, 10)] })).status, 403);
      await pool.query("update nk_empresa set fiscal='{\"bloqueio\":{\"ativo\":true,\"modo\":\"leitura\",\"motivo\":\"teste mobile venda leitura\"}}'::jsonb where id=$1", [A]);
      assert.equal((await post(tokAdm, { tipo: "dav", itens: [item("P1", 1, 10)] })).status, 403);
      await pool.query("update nk_empresa set fiscal='{}'::jsonb where id=$1", [A]);
      assert.equal((await post(tokAdm, { tipo: "dav", itens: [item("P1", 1, 10)] })).status, 200);
    });
    await caso("auditoria venda.mobile registrada para venda nova (origem app_android)", async () => {
      const a = await q1("select count(*)::int n from nk_auditoria where empresa_id=$1 and acao='venda.mobile'", [A]);
      assert.ok(a.n >= 1, "deve haver trilha de venda mobile");
      const det = await q1("select alteracoes from nk_auditoria where empresa_id=$1 and acao='venda.mobile' limit 1", [A]);
      assert.equal(det.alteracoes.origem, "app_android");
    });
  } finally {
    try { await pool.query("delete from nk_empresa where id=$1 or id=$2", [A, B]); } finally { await pool.end(); }
  }
}

console.log(`\nNKWAY mobile vendas (Etapa 2): ${passou} cenários aprovados (empresas temporárias removidas).`);
