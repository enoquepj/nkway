#!/usr/bin/env node
/**
 * NKWAY — Etapa 3 mobile: caixa no app (abrir, movimentar, fechar às cegas, homologar).
 * HTTP real na prévia com empresas temporárias (removidas no fim). Cobre: token bearer,
 * permissões por perfil, bloqueio total/somente leitura, operador entre usuários ativos,
 * idempotência `idFila`, `lerValorDinheiro` ("1.500,50"), sangria sem saldo, esperados SÓ no
 * servidor, DIVERGE pendente, PIN de gerente no fechamento e na homologação, limite de gaveta
 * (venda em dinheiro recusada), isolamento entre empresas e auditoria com origem app_android.
 * Uso: node scripts/testar-mobile-caixa.mjs [--http] · PORTA/BASE · SEM_HTTP=1 pula o HTTP.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import dotenv from "dotenv";
import pg from "pg";

const EXIGE_HTTP = process.argv.includes("--http");
const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORTA || 3000}`;
const SEGREDO = process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";
const SENHA = "SenhaCaixa123";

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
  const u = {};
  const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, "0");
  const login = async (email) => {
    const r = await fetch(`${BASE}/api/mobile/entrar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, senha: SENHA }) });
    return (await r.json()).token;
  };
  const post = async (rota, token, body) => {
    const r = await fetch(`${BASE}${rota}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const get = async (rota, token) => {
    const r = await fetch(`${BASE}${rota}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const q1 = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
  const q = async (sql, params = []) => (await pool.query(sql, params)).rows;
  const estado = (token) => get("/api/mobile/caixa/estado", token);
  const abrir = (token, body) => post("/api/mobile/caixa/abrir", token, body);
  const mover = (token, body) => post("/api/mobile/caixa/movimentar", token, body);
  const fechar = (token, body) => post("/api/mobile/caixa/fechar", token, body);
  const homologar = (token, body) => post("/api/mobile/caixa/homologar", token, body);

  let S_ADM, S_OP, S_GER, S_B, PROD, QUEBRA, tokAdm, tokGer, tokOp, tokVend, tokB;

  try {
    await pool.query("insert into nk_empresa (id, nome, cnpj, plano) values ($1,'TESTE MOBCAIXA A',$2,'me'),($3,'TESTE MOBCAIXA B',$4,'me')", [A, cnpj(), B, cnpj()]);
    for (const papel of ["administrador", "gerente", "operador", "vendedor"]) {
      const id = randomUUID(); u[papel] = { id, email: `${id}@mobcaixa.invalid`, nome: `Mob ${papel}` };
      await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$3,$4,$5,$6,true)", [id, A, u[papel].nome, u[papel].email, hash(SENHA), papel]);
    }
    u.inativo = { id: randomUUID(), email: `inativo@${A}.invalid`, nome: "Mob inativo" };
    await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$3,$4,$5,'operador',false)", [u.inativo.id, A, u.inativo.nome, u.inativo.email, hash(SENHA)]);
    u.adminB = { id: randomUUID(), email: `adminb@${B}.invalid`, nome: "Admin B" };
    await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$3,$4,$5,'administrador',true)", [u.adminB.id, B, u.adminB.nome, u.adminB.email, hash(SENHA)]);
    PROD = randomUUID();
    await pool.query("insert into nk_produto (id, empresa_id, nome, preco, estoque, gtin, sku, ativo) values ($1,$2,'PROD CAIXA',10,20,'7891234567895','SKU-CX',true)", [PROD, A]);
    // Sessão da empresa B existe apenas para provar isolamento entre tenants.
    S_B = randomUUID();
    await pool.query("insert into nk_caixa_sessao (id, empresa_id, numero, terminal, operador_id, operador_nome, status, saldo_inicial) values ($1,$2,1,'CAIXA B',$3,'Admin B','aberto',100)", [S_B, B, u.adminB.id]);

    tokAdm = await login(u.administrador.email);
    tokGer = await login(u.gerente.email);
    tokOp = await login(u.operador.email);
    tokVend = await login(u.vendedor.email);
    tokB = await login(u.adminB.email);
    const JUST = "Conferência do turno com divergência apurada no app";

    await caso("sem token / token inválido → 401; corpo lixo → 400 (sem 500)", async () => {
      assert.equal((await abrir(null, {})).status, 401);
      assert.equal((await abrir("lixo", {})).status, 401);
      assert.equal((await estado("lixo")).status, 401);
      const r = await fetch(`${BASE}/api/mobile/caixa/abrir`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokAdm}` }, body: "não-json" });
      assert.equal(r.status, 400);
    });

    await caso("GET estado: sem caixa, só operadores ativos da empresa, formas e limite — sem esperados", async () => {
      const { status, json } = await estado(tokAdm);
      assert.equal(status, 200); assert.equal(json.ok, true); assert.equal(json.sessao, null);
      assert.equal(json.operadores.length, 4);
      assert.ok(!json.operadores.some((o) => o.nome === "Mob inativo" || o.nome === "Admin B"));
      assert.equal(json.formas.length, 6); assert.equal(json.limiteDinheiroGaveta, 800);
      const txt = JSON.stringify(json);
      for (const proibido of ["esperados", "valoresEsperados", "saldoDinheiro", "senhaHash", "email"]) assert.ok(!txt.includes(proibido), `estado não pode expor ${proibido}`);
    });

    await caso("vendedor sem caixa.abrir/movimentar/fechar/homologar → 403 nas quatro rotas", async () => {
      for (const r of [await abrir(tokVend, {}), await mover(tokVend, { tipo: "suprimento", valor: "1,00", motivo: "teste" }), await fechar(tokVend, {}), await homologar(tokVend, { quebraId: randomUUID(), senha: SENHA })]) {
        assert.equal(r.status, 403); assert.match(r.json.erro, /Acesso negado|perfil/i);
      }
    });

    await caso("abrir: saldo em texto '150,50', operador entre usuários ativos, auditoria app_android", async () => {
      const { status, json } = await abrir(tokAdm, { saldoInicial: "150,50", terminal: "mob 1", observacao: "abertura app", operadorNome: "Mob operador" });
      assert.equal(status, 200); assert.equal(json.ok, true); assert.equal(json.numero, 1);
      S_ADM = json.id;
      const s = await q1("select saldo_inicial, terminal, operador_nome, operador_id, status from nk_caixa_sessao where id=$1", [S_ADM]);
      assert.equal(Number(s.saldo_inicial), 150.5); assert.equal(s.terminal, "MOB 1");
      assert.equal(s.operador_nome, "Mob operador"); assert.equal(s.operador_id, u.administrador.id); assert.equal(s.status, "aberto");
      const a = await q1("select alteracoes from nk_auditoria where registro_id=$1 and acao='caixa.abrir_mobile'", [S_ADM]);
      assert.equal(a.alteracoes.origem, "app_android");
    });

    await caso("abrir duas vezes para o mesmo operador → recusado (sem criar 2ª sessão)", async () => {
      const r = await abrir(tokAdm, { saldoInicial: "10,00" });
      assert.equal(r.status, 400); assert.match(r.json.erro, /já possui o caixa/i);
      const n = await q1("select count(*)::int n from nk_caixa_sessao where empresa_id=$1 and operador_id=$2 and status='aberto'", [A, u.administrador.id]);
      assert.equal(n.n, 1);
    });

    await caso("idFila na abertura: reenvio devolve duplicada:true sem duplicar sessão", async () => {
      const corpo = { saldoInicial: "100,00", terminal: "MOB 2", idFila: "cx-ab-1" };
      const r1 = await abrir(tokOp, corpo); assert.equal(r1.status, 200); assert.ok(!r1.json.duplicada); S_OP = r1.json.id;
      const r2 = await abrir(tokOp, corpo); assert.equal(r2.status, 200); assert.equal(r2.json.duplicada, true); assert.equal(r2.json.id, S_OP);
      const n = await q1("select count(*)::int n from nk_caixa_sessao where empresa_id=$1 and observacao_abertura like '%[fila:cx-ab-1]%'", [A]);
      assert.equal(n.n, 1);
    });

    await caso("operador de OUTRA empresa / inativo não é aceito: cai para o usuário do token", async () => {
      const r = await abrir(tokGer, { saldoInicial: "100,00", operadorNome: "Admin B" });
      assert.equal(r.status, 200); S_GER = r.json.id;
      let s = await q1("select operador_nome from nk_caixa_sessao where id=$1", [S_GER]);
      assert.equal(s.operador_nome, "Mob gerente");
      // segundo turno do mesmo gerente só depois de fechar o primeiro: aqui usamos o operador inativo como nome
      const r2 = await mover(tokGer, { sessaoId: S_GER, tipo: "suprimento", valor: "1,00", motivo: "teste operador", operadorNome: "Mob inativo" });
      assert.equal(r2.status, 200);
      assert.equal((await q1("select operador_nome from nk_caixa_sessao where id=$1", [S_GER])).operador_nome, "Mob gerente");
    });

    await caso("suprimento '1.500,50' → 1500.50 no banco; auditoria mobile com origem app_android", async () => {
      const { status, json } = await mover(tokAdm, { sessaoId: S_ADM, tipo: "suprimento", valor: "1.500,50", motivo: "Reforço de troco" });
      assert.equal(status, 200); assert.equal(json.ok, true);
      const m = await q1("select valor, forma from nk_caixa_movimento where id=$1", [json.id]);
      assert.equal(Number(m.valor), 1500.5); assert.equal(m.forma, "dinheiro");
      const a = await q1("select alteracoes from nk_auditoria where registro_id=$1 and acao='caixa.suprimento_mobile'", [S_ADM]);
      assert.equal(a.alteracoes.origem, "app_android");
    });

    await caso("idFila na movimentação: reenvio devolve duplicada:true e não duplica valor", async () => {
      const corpo = { sessaoId: S_ADM, tipo: "suprimento", valor: "0,50", motivo: "Moedas", idFila: "cx-mov-1" };
      const r1 = await mover(tokAdm, corpo); assert.equal(r1.status, 200); assert.ok(!r1.json.duplicada);
      const r2 = await mover(tokAdm, corpo); assert.equal(r2.status, 200); assert.equal(r2.json.duplicada, true); assert.equal(r2.json.id, r1.json.id);
      const n = await q1("select count(*)::int n from nk_caixa_movimento where sessao_id=$1 and motivo like '%[fila:cx-mov-1]%'", [S_ADM]);
      assert.equal(n.n, 1);
    });

    await caso("sangria acima do disponível → recusada; sessão de outra empresa → recusada", async () => {
      const r = await mover(tokAdm, { sessaoId: S_ADM, tipo: "sangria", valor: "9.999,00", motivo: "Retirada indevida" });
      assert.equal(r.status, 400); assert.match(r.json.erro, /Saldo insuficiente/i);
      const outro = await mover(tokAdm, { sessaoId: S_B, tipo: "suprimento", valor: "1,00", motivo: "Outra empresa" });
      assert.equal(outro.status, 400); assert.match(outro.json.erro, /nenhuma sessão aberta|caixa fechado/i);
    });

    await caso("sangria válida '50,50' → gravada; esperado em dinheiro fica 1.601,00 no servidor", async () => {
      const r = await mover(tokAdm, { sessaoId: S_ADM, tipo: "sangria", valor: "50,50", motivo: "Retirada parcial" });
      assert.equal(r.status, 200); assert.equal(r.json.ok, true);
      const m = await q1("select valor, tipo from nk_caixa_movimento where id=$1", [r.json.id]);
      assert.equal(Number(m.valor), 50.5); assert.equal(m.tipo, "sangria");
      const a = await q1("select alteracoes from nk_auditoria where registro_id=$1 and acao='caixa.sangria_mobile'", [S_ADM]);
      assert.equal(a.alteracoes.origem, "app_android");
    });

    await caso("fechamento CEGO sem divergência: resposta NUNCA traz esperados; snapshot gravado no banco", async () => {
      const { status, json } = await fechar(tokAdm, { sessaoId: S_ADM, valoresInformados: { dinheiro: "1.601,00" }, idFila: "cx-fech-1" });
      assert.equal(status, 200); assert.equal(json.ok, true); assert.equal(json.diverge, false);
      const txt = JSON.stringify(json);
      for (const proibido of ["esperados", "apuracao", "conferencia", "diferencaTotal", "saldoDinheiro", "1601"]) assert.ok(!txt.includes(proibido), `resposta cega não pode expor ${proibido}`);
      const s = await q1("select status, total_esperado, total_informado, diferenca_total, status_aprovacao from nk_caixa_sessao where id=$1", [S_ADM]);
      assert.equal(s.status, "fechado"); assert.equal(Number(s.total_esperado), 1601); assert.equal(Number(s.total_informado), 1601);
      assert.equal(Number(s.diferenca_total), 0); assert.equal(s.status_aprovacao, null);
      const a = await q1("select alteracoes from nk_auditoria where registro_id=$1 and acao='caixa.fechamento_cego_mobile'", [S_ADM]);
      assert.equal(a.alteracoes.origem, "app_android"); assert.equal(a.alteracoes.criticidade, "normal");
    });

    await caso("reenvio do fechamento: com idFila → duplicada:true; sem idFila → fechamento duplicado impedido", async () => {
      const corpo = { sessaoId: S_ADM, valoresInformados: { dinheiro: "1.601,00" }, idFila: "cx-fech-1" };
      const r1 = await fechar(tokAdm, corpo); assert.equal(r1.status, 200); assert.equal(r1.json.duplicada, true);
      const r2 = await fechar(tokAdm, { sessaoId: S_ADM, valoresInformados: { dinheiro: "1.601,00" } });
      assert.equal(r2.status, 400); assert.match(r2.json.erro, /Fechamento duplicado impedido/i);
    });

    await caso("DIVERGE sem justificativa → 400 requerHomologacao; com justificativa → DIVERGE pendente", async () => {
      const sem = await fechar(tokOp, { sessaoId: S_OP, valoresInformados: { dinheiro: "90,00" } });
      assert.equal(sem.status, 400); assert.equal(sem.json.requerHomologacao, true);
      const com = await fechar(tokOp, { sessaoId: S_OP, valoresInformados: { dinheiro: "90,00" }, justificativa: JUST });
      assert.equal(com.status, 200); assert.equal(com.json.diverge, true); assert.equal(com.json.pendenteHomologacao, true);
      const txt = JSON.stringify(com.json);
      for (const proibido of ["esperados", "apuracao", "conferencia", "diferencaTotal"]) assert.ok(!txt.includes(proibido));
      const s = await q1("select status, status_aprovacao, diferenca_total from nk_caixa_sessao where id=$1", [S_OP]);
      assert.equal(s.status, "fechado"); assert.equal(s.status_aprovacao, "pendente"); assert.equal(Number(s.diferenca_total), -10);
      const logs = await q("select tipo, valor_diferenca, homologado_por_usuario_id from nk_caixa_quebra_log where sessao_id=$1", [S_OP]);
      assert.equal(logs.length, 1); assert.equal(logs[0].tipo, "FALTA"); assert.equal(Number(logs[0].valor_diferenca), 10);
      assert.equal(logs[0].homologado_por_usuario_id, null);
      QUEBRA = (await q1("select id from nk_caixa_quebra_log where sessao_id=$1", [S_OP])).id;
    });

    await caso("GET estado do gerente lista quebra pendente (sem esperado) para homologar", async () => {
      const { status, json } = await estado(tokGer);
      assert.equal(status, 200); assert.equal(json.podeHomologar, true);
      assert.ok(json.quebrasPendentes.some((q) => q.id === QUEBRA && q.tipo === "FALTA"));
      const { json: jsonOp } = await estado(tokOp);
      assert.equal(jsonOp.podeHomologar, false); assert.deepEqual(jsonOp.quebrasPendentes, []);
    });

    await caso("homologar: sem permissão → 403; PIN errado → 400; gerente com PIN certo → ok; 2ª vez → 400", async () => {
      assert.equal((await homologar(tokOp, { quebraId: QUEBRA, senha: SENHA })).status, 403);
      const errado = await homologar(tokGer, { quebraId: QUEBRA, senha: "errada" });
      assert.equal(errado.status, 400); assert.match(errado.json.erro, /PIN\/senha do gerente inválido/i);
      const ok = await homologar(tokGer, { quebraId: QUEBRA, senha: SENHA });
      assert.equal(ok.status, 200); assert.equal(ok.json.ok, true);
      const l = await q1("select homologado_por_usuario_id from nk_caixa_quebra_log where id=$1", [QUEBRA]);
      assert.equal(l.homologado_por_usuario_id, u.gerente.id);
      assert.equal((await q1("select status_aprovacao from nk_caixa_sessao where id=$1", [S_OP])).status_aprovacao, "homologado");
      const outra = await homologar(tokGer, { quebraId: QUEBRA, senha: SENHA });
      assert.equal(outra.status, 400); assert.match(outra.json.erro, /já foi homologada/i);
      const a = await q1("select alteracoes from nk_auditoria where registro_id=$1 and acao='caixa.homologar_quebra_mobile'", [QUEBRA]);
      assert.equal(a.alteracoes.origem, "app_android");
    });

    await caso("PIN de gerente NO FECHAMENTO: inválido → nega; válido → DIVERGE homologado na hora", async () => {
      // S_GER tem saldo 100 + suprimento 1 = 101; contar 110 gera SOBRA de 9.
      const corpo = { sessaoId: S_GER, valoresInformados: { dinheiro: "110,00" }, justificativa: JUST };
      const errado = await fechar(tokGer, { ...corpo, gerenteEmail: u.gerente.email, gerenteSenha: "errada" });
      assert.equal(errado.status, 400); assert.match(errado.json.erro, /Homologação negada/i);
      assert.equal((await q1("select status from nk_caixa_sessao where id=$1", [S_GER])).status, "aberto", "PIN errado não pode fechar o turno");
      const ok = await fechar(tokGer, { ...corpo, gerenteEmail: u.gerente.email, gerenteSenha: SENHA });
      assert.equal(ok.status, 200); assert.equal(ok.json.diverge, true); assert.equal(ok.json.pendenteHomologacao, false);
      const s = await q1("select status_aprovacao, homologado_por_usuario_id from nk_caixa_sessao where id=$1", [S_GER]);
      assert.equal(s.status_aprovacao, "homologado"); assert.equal(s.homologado_por_usuario_id, u.gerente.id);
    });

    await caso("bloqueio total → 403 nas escritas e no estado; somente leitura → escrita 403, leitura ok", async () => {
      await pool.query("update nk_empresa set fiscal='{\"bloqueio\":{\"ativo\":true,\"modo\":\"total\",\"motivo\":\"teste mobile caixa\"}}'::jsonb where id=$1", [A]);
      assert.equal((await abrir(tokAdm, {})).status, 403);
      assert.equal((await mover(tokAdm, {})).status, 403);
      assert.equal((await estado(tokAdm)).status, 403);
      await pool.query("update nk_empresa set fiscal='{\"bloqueio\":{\"ativo\":true,\"modo\":\"leitura\",\"motivo\":\"teste mobile caixa leitura\"}}'::jsonb where id=$1", [A]);
      assert.equal((await abrir(tokAdm, {})).status, 403);
      assert.equal((await estado(tokAdm)).status, 200);
      await pool.query("update nk_empresa set fiscal='{}'::jsonb where id=$1", [A]);
      const liberado = await mover(tokAdm, { tipo: "suprimento", valor: "1,00", motivo: "apos desbloqueio" });
      assert.equal(liberado.status, 400, "sem bloqueio a escrita volta a ser avaliada pela regra de negócio");
    });

    await caso("limite de gaveta: estado bloqueado e venda mobile em dinheiro recusada (PIX passa)", async () => {
      const G = randomUUID();
      await pool.query("insert into nk_caixa_sessao (id, empresa_id, numero, terminal, operador_id, operador_nome, status, saldo_inicial) values ($1,$2,99,'GAVETA',$3,'Mob administrador','aberto',1000)", [G, A, u.administrador.id]);
      const { json } = await estado(tokAdm);
      assert.equal(json.sessao.estadoGaveta, "bloqueado"); assert.equal(json.sessao.bloquearVendaDinheiro, true);
      const item = { produtoId: PROD, qtd: 1, preco: 10 };
      const dinheiro = await post("/api/mobile/vendas", tokAdm, { tipo: "sem_nota", itens: [item], pagamentos: [{ forma: "dinheiro", valor: 10 }] });
      assert.equal(dinheiro.status, 400); assert.match(dinheiro.json.erro, /Gaveta bloqueada/i);
      const pix = await post("/api/mobile/vendas", tokAdm, { tipo: "sem_nota", itens: [item], pagamentos: [{ forma: "pix", valor: 10 }] });
      assert.equal(pix.status, 200); assert.equal(pix.json.ok, true);
    });

    await caso("isolamento entre empresas: token B não vê/fecha/homologa nada da empresa A", async () => {
      const { json } = await estado(tokB);
      assert.equal(json.sessao.sessaoId ?? json.sessao.id, S_B);
      assert.equal(json.operadores.length, 1); assert.equal(json.operadores[0].nome, "Admin B");
      const f = await fechar(tokB, { sessaoId: S_ADM, valoresInformados: { dinheiro: "1.601,00" } });
      assert.equal(f.status, 400); assert.match(f.json.erro, /Sessão de caixa não encontrada/i);
      const h = await homologar(tokB, { quebraId: QUEBRA, senha: SENHA });
      assert.equal(h.status, 400); assert.match(h.json.erro, /Registro de quebra não encontrado/i);
    });

    await caso("trilha mobile completa: abrir, suprimento, sangria, fechamento e homologação com origem app_android", async () => {
      const acoes = ["caixa.abrir_mobile", "caixa.suprimento_mobile", "caixa.sangria_mobile", "caixa.fechamento_cego_mobile", "caixa.homologar_quebra_mobile"];
      for (const acao of acoes) {
        const r = await q1("select count(*)::int n from nk_auditoria where empresa_id=$1 and acao=$2", [A, acao]);
        assert.ok(r.n >= 1, `falta auditoria ${acao}`);
      }
      const det = await q1("select alteracoes from nk_auditoria where empresa_id=$1 and acao='caixa.fechamento_cego_mobile' limit 1", [A]);
      assert.equal(det.alteracoes.origem, "app_android");
      const web = await q1("select count(*)::int n from nk_auditoria where empresa_id=$1 and acao='caixa.abrir'", [A]);
      assert.equal(web.n, 0, "ação web não deve ser usada pelas rotas mobile");
    });
  } finally {
    try { await pool.query("delete from nk_empresa where id=$1 or id=$2", [A, B]); } finally { await pool.end(); }
  }
}

console.log(`\nNKWAY mobile caixa (Etapa 3): ${passou} cenários aprovados (empresas temporárias removidas).`);
