#!/usr/bin/env node
/**
 * NKWAY — Etapa 1 da API mobile (fundação somente leitura): token bearer, login, sessão/permissões
 * e sync do catálogo. Camadas: (1) token puro (assina/verifica/expira/marca mobile) · (2) HTTP real
 * na prévia com empresas temporárias (removidas no fim). Uso: node scripts/testar-mobile-api.mjs [--http]
 * Variáveis: PORTA (3000) ou BASE; SEM_HTTP=1 pula o HTTP. Só roda banco em ambiente local.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes, randomUUID } from "node:crypto";

/** IP de teste único por requisição: bucket de rate-limit isolado (como atrás de proxy). */
const randomIP = () => `10.${randomBytes(1).readUInt8(0) % 254 + 1}.${randomBytes(1).readUInt8(0)}.${randomBytes(1).readUInt8(0)}`;
import ts from "typescript";
import dotenv from "dotenv";
import pg from "pg";

const EXIGE_HTTP = process.argv.includes("--http");
const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORTA || 3000}`;
const SEGREDO = process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";
const SENHA = "SenhaMobile123";

let passou = 0;
const caso = async (nome, fn) => {
  try { await fn(); passou++; console.log(`  ok ${nome}`); }
  catch (e) { console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 900)}`); process.exitCode = 1; throw e; }
};

/* loader com require para o módulo puro de token (usa node:crypto) */
function compilar(arquivo) {
  const abs = path.resolve(arquivo);
  const codigo = ts.transpileModule(fs.readFileSync(abs, "utf8"), { fileName: abs, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const req = (n) => (n.startsWith("@/") ? compilar(path.resolve("src", n.slice(2))) : require(n));
  new Function("module", "exports", "require", codigo)(mod, mod.exports, req);
  return mod.exports;
}
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const mt = compilar("src/lib/mobileToken.ts");

const hash = (senha) => { const salt = randomBytes(16).toString("hex"); return `v1.${salt}.${createHmac("sha256", `${salt}:${SEGREDO}`).update(senha).digest("hex")}`; };
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sig = (p) => createHmac("sha256", SEGREDO).update(p).digest("base64url");
const tokenMobile = (eid, uid, exp) => { const now = Date.now(); const p = b64u({ empresaId: eid, usuarioId: uid, iat: now, exp: exp ?? now + 12 * 3600 * 1000, mob: 1 }); return `${p}.${sig(p)}`; };
const tokenWeb = (eid, uid) => { const p = b64u({ empresaId: eid, usuarioId: uid, iat: Date.now() }); return `${p}.${sig(p)}`; };

/* ================================================================== 1. token puro */
await caso("token mobile: assina e verifica o par empresa/usuário (roundtrip)", () => {
  const eid = randomUUID(), uid = randomUUID();
  const t = mt.assinarTokenMobile({ empresaId: eid, usuarioId: uid });
  assert.deepEqual(mt.lerTokenMobile(t), { empresaId: eid, usuarioId: uid });
  assert.equal(mt.TTL_MOBILE_SEGUNDOS, 12 * 3600);
});
await caso("token mobile: assinatura adulterada, lixo e partes faltando são recusados", () => {
  const t = mt.assinarTokenMobile({ empresaId: randomUUID(), usuarioId: randomUUID() });
  const [p, s] = t.split(".");
  const adulterado = `${p}.${s.slice(0, -2)}${s.slice(-2) === "aa" ? "bb" : "aa"}`;
  for (const ruim of [adulterado, "", "abc", "a.b", `${p}.`, null, undefined, 42]) assert.equal(mt.lerTokenMobile(ruim), null, JSON.stringify(ruim));
});
await caso("token mobile: expirado é recusado; válido no futuro é aceito", () => {
  const eid = randomUUID(), uid = randomUUID();
  assert.equal(mt.lerTokenMobile(tokenMobile(eid, uid, Date.now() - 1000)), null);
  assert.deepEqual(mt.lerTokenMobile(tokenMobile(eid, uid, Date.now() + 60000)), { empresaId: eid, usuarioId: uid });
});
await caso("token mobile: cookie web (sem marca mob/exp) NÃO vale como bearer; bearer extraído do header", () => {
  const eid = randomUUID(), uid = randomUUID();
  assert.equal(mt.lerTokenMobile(tokenWeb(eid, uid)), null);
  assert.equal(mt.bearerDeAuthorization(`Bearer ${tokenMobile(eid, uid)}`)?.split(".").length, 2);
  assert.equal(mt.bearerDeAuthorization("Basic xyz"), null);
  assert.equal(mt.bearerDeAuthorization(null), null);
});

/* ================================================================== 2. HTTP real */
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
  const u = {}; // usuarios por perfil (empresa A) + admin B + inativo
  const prodA = [], prodB = [];
  const login = async (email, senha) => { const r = await fetch(`${BASE}/api/mobile/entrar`, { method: "POST", headers: { "X-Forwarded-For": randomIP(), "content-type": "application/json" }, body: JSON.stringify({ email, senha }) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
  const get = async (rota, token) => { const r = await fetch(`${BASE}${rota}`, { headers: { "X-Forwarded-For": randomIP(), ...(token ? { authorization: `Bearer ${token}` } : {}) } }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
  const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, "0");

  try {
    await pool.query("insert into nk_empresa (id, nome, cnpj, plano) values ($1,'TESTE MOBILE A',$2,'me'),($3,'TESTE MOBILE B',$4,'me')", [A, cnpj(), B, cnpj()]);
    for (const papel of ["administrador", "gerente", "operador", "vendedor"]) {
      const id = randomUUID(); u[papel] = { id, email: `${id}@mobile.invalid` };
      await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$3,$4,$5,$6,true)", [id, A, `Mob ${papel}`, u[papel].email, hash(SENHA), papel]);
    }
    u.inativo = { id: randomUUID(), email: `${randomUUID()}@mobile.invalid` };
    await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,'Mob inativo',$3,$4,'operador',false)", [u.inativo.id, A, u.inativo.email, hash(SENHA)]);
    u.adminB = { id: randomUUID(), email: `${randomUUID()}@mobile.invalid` };
    await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,'Mob admin B',$3,$4,'administrador',true)", [u.adminB.id, B, u.adminB.email, hash(SENHA)]);
    // produtos: A tem 2 ativos + 1 inativo; B tem 1 ativo
    for (const [nome, ativo] of [["PRODUTO A1", true], ["PRODUTO A2", true], ["PRODUTO A INATIVO", false]]) {
      const id = randomUUID(); prodA.push({ id, nome, ativo });
      await pool.query("insert into nk_produto (id, empresa_id, nome, preco, estoque, gtin, sku, ativo) values ($1,$2,$3,10.5,7,'7891234567895','SKU-A', $4)", [id, A, nome, ativo]);
    }
    const idB = randomUUID(); prodB.push(idB);
    await pool.query("insert into nk_produto (id, empresa_id, nome, preco, estoque, gtin, sku, ativo) values ($1,$2,'PRODUTO B1',99,3,'7890000000001','SKU-B',true)", [idB, B]);
    await pool.query("insert into nk_cliente (id, empresa_id, nome, documento) values ($1,$2,'CLIENTE A','12345678909')", [randomUUID(), A]);
    await pool.query("insert into nk_cliente (id, empresa_id, nome, documento) values ($1,$2,'CLIENTE B','98765432100')", [randomUUID(), B]);

    const tokAdm = tokenMobile(A, u.administrador.id);
    const tokVend = tokenMobile(A, u.vendedor.id);
    const tokB = tokenMobile(B, u.adminB.id);

    await caso("HTTP · login ok devolve token bearer + permissões do administrador e empresa segura (sem fiscal/senha)", async () => {
      const { status, json } = await login(u.administrador.email, SENHA);
      assert.equal(status, 200); assert.equal(json.ok, true);
      assert.equal(json.tokenType, "Bearer"); assert.equal(json.expiresIn, 12 * 3600);
      assert.deepEqual(mt.lerTokenMobile(json.token), { empresaId: A, usuarioId: u.administrador.id });
      assert.ok(json.usuario.permissoes.includes("config.gerenciar"));
      assert.equal(json.usuario.senhaHash, undefined); assert.equal(json.empresa.fiscal, undefined);
      assert.equal(json.empresa.id, A);
    });
    await caso("HTTP · senha errada e e-mail inexistente devolvem 401 com a MESMA mensagem (sem enumeração)", async () => {
      const a = await login(u.administrador.email, "errada"); const b = await login("naoexiste@mobile.invalid", SENHA);
      assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.erro, b.json.erro);
    });
    await caso("HTTP · usuário inativo não entra (401); corpo lixo não gera 500", async () => {
      assert.equal((await login(u.inativo.email, SENHA)).status, 401);
      const r = await fetch(`${BASE}/api/mobile/entrar`, { method: "POST", headers: { "X-Forwarded-For": randomIP(), "content-type": "application/json" }, body: "não-json" });
      assert.ok([400, 401].includes(r.status));
      const vazio = await login("", ""); assert.equal(vazio.status, 401);
    });
    await caso("HTTP · sessão: sem token, adulterado, expirado e formato web caem em 401", async () => {
      assert.equal((await get("/api/mobile/sessao", null)).status, 401);
      assert.equal((await get("/api/mobile/sessao", "lixo")).status, 401);
      assert.equal((await get("/api/mobile/sessao", tokenMobile(A, u.administrador.id, Date.now() - 1000))).status, 401);
      assert.equal((await get("/api/mobile/sessao", tokenWeb(A, u.administrador.id))).status, 401);
      const [p, s] = tokAdm.split("."); const s2 = s.slice(0, -1) + (s.endsWith("x") ? "y" : "x"); assert.equal((await get("/api/mobile/sessao", `${p}.${s2}`)).status, 401);
    });
    await caso("HTTP · sessão ok devolve usuário/empresa/permissões; token de inativo é recusado", async () => {
      const { status, json } = await get("/api/mobile/sessao", tokAdm);
      assert.equal(status, 200); assert.equal(json.usuario.id, u.administrador.id); assert.equal(json.empresa.id, A);
      assert.ok(Array.isArray(json.permissoes)); assert.equal(json.bloqueada, false);
      assert.equal((await get("/api/mobile/sessao", tokenMobile(A, u.inativo.id))).status, 401);
    });
    await caso("HTTP · sync sem token = 401; com token devolve catálogo da empresa", async () => {
      assert.equal((await get("/api/mobile/sync", null)).status, 401);
      const { status, json } = await get("/api/mobile/sync", tokAdm);
      assert.equal(status, 200); assert.equal(json.ok, true);
      assert.ok(Array.isArray(json.produtos) && Array.isArray(json.clientes) && json.config && json.cursor);
    });
    await caso("HTTP · sync só traz ativos e SEM custo/margem/lucro/alíquota (privilégio mínimo)", async () => {
      const { json } = await get("/api/mobile/sync?full=1", tokAdm);
      const nomes = json.produtos.map((p) => p.nome);
      assert.ok(nomes.includes("PRODUTO A1") && nomes.includes("PRODUTO A2"));
      assert.ok(!nomes.includes("PRODUTO A INATIVO"), "inativo não vai ao app");
      for (const p of json.produtos) for (const proibido of ["custo", "margem", "markup", "lucro", "icmsAliq", "pisAliq", "cofinsAliq"]) assert.equal(p[proibido], undefined, `produto expõe ${proibido}`);
      assert.ok(json.produtos[0].preco > 0 && "gtin" in json.produtos[0] && "pesavel" in json.produtos[0]);
    });
    await caso("HTTP · sync delta: cursor antigo traz tudo, cursor futuro traz vazio, full=1 ignora cursor", async () => {
      const antigo = new Date(Date.now() - 86400000).toISOString();
      const futuro = new Date(Date.now() + 86400000).toISOString();
      const r1 = await get(`/api/mobile/sync?cursor=${encodeURIComponent(antigo)}`, tokAdm);
      assert.equal(r1.json.produtos.length, 2, "delta com cursor antigo traz os ativos");
      const r2 = await get(`/api/mobile/sync?cursor=${encodeURIComponent(futuro)}`, tokAdm);
      assert.equal(r2.json.produtos.length, 0, "delta com cursor futuro não traz nada");
      const r3 = await get(`/api/mobile/sync?cursor=${encodeURIComponent(futuro)}&full=1`, tokAdm);
      assert.equal(r3.json.produtos.length, 2, "full ignora o cursor");
    });
    await caso("HTTP · sync traz clientes e config do PDV sanitizada (layoutCupom/vias)", async () => {
      const { json } = await get("/api/mobile/sync?full=1", tokAdm);
      assert.ok(json.clientes.some((c) => c.nome === "CLIENTE A"));
      assert.ok(!json.clientes.some((c) => c.nome === "CLIENTE B"), "cliente de outra empresa não vaza");
      assert.ok(["80mm", "A4"].includes(json.config.layoutCupom)); assert.ok(json.config.nroVias >= 1);
    });
    await caso("HTTP · isolamento: token da empresa B só vê os dados de B", async () => {
      const { json } = await get("/api/mobile/sync?full=1", tokB);
      assert.deepEqual(json.produtos.map((p) => p.id), prodB);
      assert.ok(json.clientes.every((c) => c.nome === "CLIENTE B"));
      assert.ok(!json.produtos.some((p) => prodA.some((a) => a.id === p.id)));
    });
    await caso("HTTP · vendedor: permissões reduzidas (dav.criar sim, caixa.abrir não) e sync liberado", async () => {
      const { json } = await login(u.vendedor.email, SENHA);
      assert.ok(json.usuario.permissoes.includes("dav.criar"));
      assert.ok(!json.usuario.permissoes.includes("caixa.abrir"));
      assert.equal((await get("/api/mobile/sync?full=1", tokVend)).status, 200);
    });
    await caso("HTTP · empresa bloqueada (total): sync 403, sessão sinaliza bloqueada; desbloqueio restaura", async () => {
      await pool.query("update nk_empresa set fiscal = '{\"bloqueio\":{\"ativo\":true,\"modo\":\"total\",\"motivo\":\"teste mobile bloqueio total\"}}'::jsonb where id = $1", [A]);
      try {
        assert.equal((await get("/api/mobile/sync?full=1", tokAdm)).status, 403);
        const s = await get("/api/mobile/sessao", tokAdm); assert.equal(s.status, 200); assert.equal(s.json.bloqueada, true);
      } finally {
        await pool.query("update nk_empresa set fiscal = '{}'::jsonb where id = $1", [A]);
      }
      assert.equal((await get("/api/mobile/sync?full=1", tokAdm)).status, 200);
    });
    await caso("HTTP · as rotas mobile não aparecem como páginas e exigem bearer (não cookie)", async () => {
      // cookie web não autentica a API mobile
      const p = b64u({ empresaId: A, usuarioId: u.administrador.id, iat: Date.now() });
      const cookieWeb = `${p}.${sig(p)}`;
      const r = await fetch(`${BASE}/api/mobile/sync`, { headers: { "X-Forwarded-For": randomIP(), cookie: `nkway.sessao=${cookieWeb}` } });
      assert.equal(r.status, 401);
    });
  } finally {
    try { await pool.query("delete from nk_empresa where id = $1 or id = $2", [A, B]); } finally { await pool.end(); }
  }
}

console.log(`\nNKWAY API mobile (Etapa 1): ${passou} cenários aprovados (empresas temporárias removidas).`);
