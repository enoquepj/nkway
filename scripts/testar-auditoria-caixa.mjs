#!/usr/bin/env node
/**
 * Auditoria de Caixa — tela única `/caixa` (substitui "Abertura e fechamento" e a antiga "Auditoria de caixa").
 *
 * Camadas: (1) regras puras de situação · (2) banco local com empresas temporárias (removidas no fim): consulta das
 * quebras, isolamento entre empresas, escopo de leitura por perfil e a homologação já existente · (3) fiação do código
 * (menu, rota antiga, ações que permanecem) · (4) HTTP real na prévia, se estiver no ar.
 * Uso: node scripts/testar-auditoria-caixa.mjs [--http]      Variáveis: PORTA (3000) ou BASE; SEM_HTTP=1 pula o HTTP.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import ts from "typescript";
import dotenv from "dotenv";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";

const require = createRequire(import.meta.url);
const EXIGE_HTTP = process.argv.includes("--http");
const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORTA || 3000}`;
delete process.env.NKWAY_DEV_EMAILS;
const SEGREDO = process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";

const memo = new Map();
let db;
let sessao = null;

const hashSenha = (senha) => {
  const salt = randomBytes(16).toString("hex");
  return `v1.${salt}.${createHmac("sha256", `${salt}:${SEGREDO}`).update(senha).digest("hex")}`;
};
const confereSenha = (senha, armazenada) => {
  const [, salt, hash] = String(armazenada || "").split(".");
  if (!salt || !hash) return false;
  return createHmac("sha256", `${salt}:${SEGREDO}`).update(senha).digest("hex") === hash;
};

function compilar(arquivo) {
  const abs = path.resolve(arquivo);
  const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync(abs, "utf8"), {
    fileName: abs,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const importar = (n) => {
    if (n === "@/db") return { get db() { return db; } };
    if (n === "@/lib/session") return { contexto: async () => sessao, confereSenha, hashSenha };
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
const ler = (arq) => fs.readFileSync(path.resolve(arq), "utf8");
const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const aud = carregar("src/lib/caixaAuditoria.ts");

/* ================================================================== 1. regras puras */

const fechada = (o = {}) => ({ status: "fechado", diferencaTotal: 0, diferencas: {}, statusAprovacao: null, ...o });
const q = (o = {}) => ({ id: randomUUID(), valorDiferenca: 10, tipo: "FALTA", justificativa: "j", homologadoPorUsuarioId: null, homologadoEm: null, ...o });
const homologada = (o = {}) => q({ homologadoPorUsuarioId: randomUUID(), homologadoEm: "2026-06-15T10:00:00Z", ...o });

await caso("regra: turno aberto não tem situação de auditoria e nunca conta como divergente", () => {
  const aberto = { status: "aberto", diferencaTotal: 500, diferencas: { dinheiro: 500 }, statusAprovacao: "pendente" };
  assert.deepEqual(aud.situacaoAuditoria(aberto, [q()]), { codigo: "aberto", rotulo: "Em andamento", tom: "info" });
  assert.equal(aud.sessaoTemDivergencia(aberto), false);
});

await caso("regra: OK, pendente, sem homologação e homologado (a mesma lógica da tela antiga)", () => {
  const cod = (s, qs = []) => aud.situacaoAuditoria(s, qs).codigo;
  assert.equal(cod(fechada()), "ok");
  assert.equal(cod(fechada({ statusAprovacao: "homologado" })), "ok", "homologado sem divergência continua OK");
  assert.equal(cod(fechada({ diferencaTotal: -10, diferencas: { dinheiro: -10 } }), [q()]), "pendente", "quebra sem homologação");
  assert.equal(cod(fechada({ statusAprovacao: "pendente" })), "pendente", "status_aprovacao pendente basta");
  assert.equal(cod(fechada({ diferencaTotal: -10, diferencas: { dinheiro: -10 } })), "sem_homologacao", "divergiu sem quebra registrada");
  assert.equal(cod(fechada({ diferencaTotal: -10, diferencas: { dinheiro: -10 }, statusAprovacao: "homologado" })), "ok", "regra preservada da tela antiga");
  assert.equal(cod(fechada({ diferencaTotal: -3, diferencas: { dinheiro: -3 }, statusAprovacao: "homologado" }), [homologada()]), "homologado");
  assert.equal(cod(fechada({ diferencaTotal: 0, diferencas: { dinheiro: -10, pix: 10 } }), [q(), q({ tipo: "SOBRA" })]), "pendente", "divergência compensada por forma");
  assert.equal(cod(fechada({ diferencaTotal: 0, diferencas: { dinheiro: -10, pix: 10 } })), "sem_homologacao");
  assert.equal(cod(fechada({ diferencaTotal: -10 }), [homologada(), q()]), "pendente", "uma quebra pendente basta, mesmo com outra homologada");
  assert.equal(cod(fechada({ statusAprovacao: "homologado" }), [homologada(), q()]), "pendente", "status 'homologado' não esconde quebra pendente");
});

await caso("regra: centavos, valores sujos e rótulos/tons", () => {
  assert.equal(aud.sessaoTemDivergencia(fechada({ diferencaTotal: 0.009 })), false, "menos de 1 centavo não diverge");
  assert.equal(aud.sessaoTemDivergencia(fechada({ diferencaTotal: 0.01 })), true);
  assert.equal(aud.sessaoTemDivergencia(fechada({ diferencaTotal: -0.01 })), true);
  assert.equal(aud.sessaoTemDivergencia(fechada({ diferencas: { pix: "abc", dinheiro: null } })), false, "lixo vira zero");
  assert.equal(aud.sessaoTemDivergencia(fechada({ diferencas: null })), false);
  assert.equal(aud.sessaoTemDivergencia(fechada({ diferencaTotal: "x" })), false);
  const t = (s, qs) => aud.situacaoAuditoria(s, qs);
  assert.deepEqual([t(fechada(), []).rotulo, t(fechada(), []).tom], ["OK", "ok"]);
  assert.deepEqual([t(fechada({ statusAprovacao: "pendente" }), []).rotulo, t(fechada({ statusAprovacao: "pendente" }), []).tom], ["DIVERGE · pendente", "erro"]);
  assert.deepEqual([t(fechada({ diferencaTotal: -1 }), []).rotulo, t(fechada({ diferencaTotal: -1 }), []).tom], ["DIVERGE · sem homologação", "alerta"]);
  assert.deepEqual([t(fechada(), [homologada()]).rotulo, t(fechada(), [homologada()]).tom], ["DIVERGE · homologado", "alerta"]);
});

await caso("regra: quebras pendentes mantêm a ordem; rótulo da janela do PIN", () => {
  const a = q({ tipo: "FALTA", valorDiferenca: 10 });
  const b = homologada({ tipo: "SOBRA" });
  const c = q({ tipo: "SOBRA", valorDiferenca: 4.5 });
  assert.deepEqual(aud.quebrasPendentes([a, b, c]).map((x) => x.id), [a.id, c.id]);
  assert.deepEqual(aud.quebrasPendentes([]), []);
  const moeda = (n) => `R$ ${n.toFixed(2).replace(".", ",")}`;
  assert.equal(aud.rotuloQuebra(a, 7, moeda), "FALTA de R$ 10,00 no Caixa #7");
});

/* ================================================================== 2. banco local */

const env = dotenv.parse(fs.readFileSync(".env", "utf8"));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
const locais = ["localhost", "127.0.0.1", "::1", "[::1]"];
if (!url || !locais.includes(new URL(url).hostname)) throw new Error("Teste permitido somente em banco local.");
const pool = new pg.Pool({ connectionString: url });
db = drizzle(pool);
const s = carregar("src/db/schema.ts");
const nucleo = carregar("src/server/caixaCore.ts");
const dados = carregar("src/server/dados.ts");
const acoes = carregar("src/server/acoes/caixa.ts");
const visivel = carregar("src/lib/caixaVisivel.ts");
const perm = carregar("src/lib/permissoes.ts");

const empresas = [];
const cnpj = () => String(Math.floor(Math.random() * 1e14)).padStart(14, "0");
async function novaEmpresa(nome) {
  const id = randomUUID();
  await db.insert(s.empresas).values({ id, nome, cnpj: cnpj(), plano: "me" });
  empresas.push(id);
  return id;
}
const PIN_GERENTE = randomBytes(12).toString("base64url");
async function novoUsuario(empresaId, papel, nome, senha = "SenhaQualquer123") {
  const id = randomUUID();
  await db.insert(s.usuarios).values({ id, empresaId, nome, email: `${id}@teste.invalid`, senhaHash: hashSenha(senha), papel, ativo: true });
  const [u] = await db.select().from(s.usuarios).where(eq(s.usuarios.id, id)).limit(1);
  return u;
}
let seqSessao = 700;
async function criarSessao(empresaId, op, o = {}) {
  const id = randomUUID();
  const f = { status: "fechado", esperados: { dinheiro: 100 }, informados: { dinheiro: 100 }, dif: {}, totEsp: 100, totInf: 100, difTotal: 0, aprov: null, just: "", ...o };
  await pool.query(
    `insert into nk_caixa_sessao (id, empresa_id, numero, terminal, operador_id, operador_nome, status, saldo_inicial, valores_esperados, valores_informados, diferencas,
       total_esperado, total_informado, diferenca_total, justificativa_fechamento, aberto_em, fechado_em, status_aprovacao)
     values ($1,$2,$3,'CAIXA 1',$4,$5,$6,100,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,$12,$13, now() - interval '3 hours', $14, $15)`,
    [id, empresaId, ++seqSessao, op.id, op.nome, f.status, JSON.stringify(f.esperados), JSON.stringify(f.informados), JSON.stringify(f.dif), f.totEsp, f.totInf, f.difTotal, f.just, f.status === "fechado" ? new Date() : null, f.aprov],
  );
  return id;
}
let relogio = 0;
async function criarQuebra(empresaId, sessaoId, o = {}) {
  const id = randomUUID();
  const hom = o.homologadoPor ?? null;
  await pool.query(
    `insert into nk_caixa_quebra_log (id, empresa_id, sessao_id, valor_diferenca, tipo, justificativa, homologado_por_usuario_id, homologado_em, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8, now() - ($9 || ' seconds')::interval)`,
    [id, empresaId, sessaoId, o.valor ?? 10, o.tipo ?? "FALTA", o.just ?? "justificativa de teste", hom, hom ? new Date() : null, String(1000 - ++relogio)],
  );
  return id;
}
const entrarComo = async (empresaId, usuario) => {
  const [empresa] = await db.select().from(s.empresas).where(eq(s.empresas.id, empresaId)).limit(1);
  sessao = { empresa, usuario, empresaId, plataforma: false, bloqueio: {}, bloqueada: false, somenteLeitura: false };
};
const TOKEN_JUSTIF = `JUSTIF-QUEBRA-${randomBytes(4).toString("hex")}`;
const ESPERADO_ABERTO = 9876543.21;

try {
  const E = await novaEmpresa("TESTE AUDCX EMPRESA");
  const X = await novaEmpresa("TESTE AUDCX OUTRA");
  const adm = await novoUsuario(E, "administrador", "Admin E");
  const ger = await novoUsuario(E, "gerente", "Gerente E", PIN_GERENTE);
  const op = await novoUsuario(E, "operador", "Operador E");
  const op2 = await novoUsuario(E, "operador", "Operador Dois");
  const vend = await novoUsuario(E, "vendedor", "Vendedor E");
  const opX = await novoUsuario(X, "operador", "Operador X");

  const S_ab = await criarSessao(E, op, { status: "aberto", esperados: { dinheiro: ESPERADO_ABERTO }, totEsp: ESPERADO_ABERTO });
  const S_ok = await criarSessao(E, op);
  const S_pend = await criarSessao(E, op2, { esperados: { dinheiro: 100, pix: 100 }, informados: { dinheiro: 90, pix: 110 }, dif: { dinheiro: -10, pix: 10 }, totInf: 200, totEsp: 200, difTotal: 0, aprov: "pendente", just: "DIVERGE aceito sem gerente" });
  const S_sem = await criarSessao(E, op, { informados: { dinheiro: 95 }, dif: { dinheiro: -5 }, totInf: 95, difTotal: -5 });
  const S_hom = await criarSessao(E, op, { informados: { dinheiro: 97 }, dif: { dinheiro: -3 }, totInf: 97, difTotal: -3, aprov: "homologado" });
  const Q_falta = await criarQuebra(E, S_pend, { tipo: "FALTA", valor: 10, just: TOKEN_JUSTIF });
  const Q_sobra = await criarQuebra(E, S_pend, { tipo: "SOBRA", valor: 10, just: "sobra de teste" });
  const Q_hom = await criarQuebra(E, S_hom, { tipo: "FALTA", valor: 3, homologadoPor: ger.id });
  const S_x = await criarSessao(X, opX, { difTotal: -7, dif: { dinheiro: -7 }, aprov: "pendente" });
  const Q_x = await criarQuebra(X, S_x, { tipo: "FALTA", valor: 7, just: "quebra de OUTRA empresa" });
  const todos = [S_ab, S_ok, S_pend, S_sem, S_hom];

  await caso("consulta das quebras: só dos turnos pedidos, ordenadas, sem nenhum valor esperado e sem sobrar nada fora", async () => {
    const r = await nucleo.listarQuebrasPorSessao(E, todos);
    assert.deepEqual(Object.keys(r).sort(), [S_pend, S_hom].sort(), "só turnos com quebra aparecem");
    assert.deepEqual(r[S_pend].map((x) => x.tipo), ["FALTA", "SOBRA"], "ordem de criação preservada");
    assert.deepEqual(r[S_pend].map((x) => x.id), [Q_falta, Q_sobra]);
    assert.equal(r[S_pend][0].justificativa, TOKEN_JUSTIF);
    assert.deepEqual([r[S_pend][0].valorDiferenca, r[S_pend][0].homologadoPorUsuarioId, r[S_pend][0].homologadoEm], [10, null, null]);
    assert.equal(r[S_hom][0].homologadoPorUsuarioId, ger.id);
    assert.ok(r[S_hom][0].homologadoEm);
    assert.deepEqual(Object.keys(r[S_pend][0]).sort(), ["homologadoEm", "homologadoPorUsuarioId", "id", "justificativa", "tipo", "valorDiferenca"]);
    const json = JSON.stringify(r);
    for (const proibido of ["valoresEsperados", "totalEsperado", "esperadosMap", String(ESPERADO_ABERTO)]) assert.ok(!json.includes(proibido), `vazou ${proibido}`);
    assert.deepEqual(await nucleo.listarQuebrasPorSessao(E, []), {});
    assert.deepEqual(await nucleo.listarQuebrasPorSessao(E, [randomUUID()]), {});
    assert.deepEqual(Object.keys(await nucleo.listarQuebrasPorSessao(E, [S_pend, S_pend, S_pend])), [S_pend], "ids repetidos não duplicam");
  });

  await caso("isolamento entre empresas: a empresa A não lê quebra da empresa B, nem pedindo o id dela", async () => {
    assert.deepEqual(await nucleo.listarQuebrasPorSessao(E, [S_x]), {});
    assert.deepEqual(await nucleo.listarQuebrasPorSessao(E, [...todos, S_x]).then((r) => Object.keys(r).sort()), [S_pend, S_hom].sort());
    const deX = await nucleo.listarQuebrasPorSessao(X, [S_x, S_pend]);
    assert.deepEqual(Object.keys(deX), [S_x]);
    assert.equal(deX[S_x][0].id, Q_x);
    assert.ok(!JSON.stringify(await nucleo.listarQuebrasPorSessao(E, [...todos, S_x])).includes("OUTRA empresa"));
  });

  await caso("escopo do histórico: operador vê só os próprios turnos; gerente e administrador veem todos; vendedor não vê nenhum", async () => {
    const ids = async (u) => (await dados.listarSessoesCaixa(E, u.id, u.papel)).map((x) => x.id).sort();
    assert.deepEqual(await ids(op), [S_ab, S_ok, S_sem, S_hom].sort());
    assert.deepEqual(await ids(op2), [S_pend]);
    assert.deepEqual(await ids(ger), todos.slice().sort());
    assert.deepEqual(await ids(adm), todos.slice().sort());
    assert.deepEqual(await ids(vend), []);
    assert.ok(!(await ids(ger)).includes(S_x), "turno de outra empresa nunca entra");
  });

  await caso("situação de auditoria sobre o histórico real: aberto, ok, pendente, sem homologação e homologado", async () => {
    const hist = (await dados.listarSessoesCaixa(E, ger.id, ger.papel)).map(visivel.projetarCaixaVisivel);
    const quebras = await nucleo.listarQuebrasPorSessao(E, hist.filter((h) => h.status === "fechado").map((h) => h.id));
    const sit = (id) => aud.situacaoAuditoria(hist.find((h) => h.id === id), quebras[id] ?? []).codigo;
    assert.deepEqual([S_ab, S_ok, S_pend, S_sem, S_hom].map(sit), ["aberto", "ok", "pendente", "sem_homologacao", "homologado"]);
    assert.equal(aud.quebrasPendentes(quebras[S_pend]).length, 2);
    assert.equal(aud.sessaoTemDivergencia(hist.find((h) => h.id === S_pend)), true, "divergência compensada por forma é divergência");
  });

  await caso("sigilo: o turno ABERTO nunca leva valor esperado ao navegador, nem no histórico do gerente", async () => {
    const hist = (await dados.listarSessoesCaixa(E, ger.id, ger.papel)).map(visivel.projetarCaixaVisivel);
    const aberto = hist.find((h) => h.id === S_ab);
    assert.equal(aberto.status, "aberto");
    const json = JSON.stringify(aberto);
    for (const proibido of [String(ESPERADO_ABERTO), "valoresEsperados", "totalEsperado", "esperadosMap"]) assert.ok(!json.includes(proibido), `vazou ${proibido}`);
    const fechado = hist.find((h) => h.id === S_pend);
    assert.deepEqual(fechado.valoresEsperados, { dinheiro: 100, pix: 100 }, "turno FECHADO preserva a conferência completa");
    assert.equal(fechado.totalEsperado, 200);
  });

  await caso("homologar (ação existente, agora usada na tela única): só gerente/administrador, PIN correto, uma vez, só da própria empresa", async () => {
    await entrarComo(E, op);
    const negado = await acoes.homologarQuebraCaixa({ quebraId: Q_falta, senha: PIN_GERENTE });
    assert.equal(negado.ok, false);
    assert.match(negado.erro, /Acesso negado/);
    await entrarComo(E, vend);
    assert.equal((await acoes.homologarQuebraCaixa({ quebraId: Q_falta, senha: PIN_GERENTE })).ok, false);
    await entrarComo(E, ger);
    assert.match((await acoes.homologarQuebraCaixa({ quebraId: Q_falta, senha: "pin-errado" })).erro, /PIN\/senha do gerente inválido/);
    assert.equal((await acoes.homologarQuebraCaixa({ quebraId: Q_falta, senha: "" })).ok, false);
    assert.equal((await acoes.homologarQuebraCaixa({ quebraId: "", senha: PIN_GERENTE })).ok, false);
    assert.match((await acoes.homologarQuebraCaixa({ quebraId: randomUUID(), senha: PIN_GERENTE })).erro, /não encontrado/);
    assert.match((await acoes.homologarQuebraCaixa({ quebraId: Q_x, senha: PIN_GERENTE })).erro, /não encontrado/, "quebra de OUTRA empresa");
    const aindaX = (await pool.query("select homologado_por_usuario_id from nk_caixa_quebra_log where id = $1", [Q_x])).rows[0];
    assert.equal(aindaX.homologado_por_usuario_id, null, "a quebra da outra empresa não foi tocada");
    const antes = (await nucleo.listarQuebrasPorSessao(E, [S_pend]))[S_pend];
    assert.equal(aud.quebrasPendentes(antes).length, 2, "nada foi gravado nas tentativas negadas");

    const ok1 = await acoes.homologarQuebraCaixa({ quebraId: Q_falta, senha: PIN_GERENTE });
    assert.equal(ok1.ok, true, ok1.erro);
    assert.match((await acoes.homologarQuebraCaixa({ quebraId: Q_falta, senha: PIN_GERENTE })).erro, /já foi homologada/);
    const meio = (await nucleo.listarQuebrasPorSessao(E, [S_pend]))[S_pend];
    assert.deepEqual(meio.map((x) => !!x.homologadoPorUsuarioId), [true, false], "só a primeira foi homologada");
    const hist1 = (await dados.listarSessoesCaixa(E, ger.id, ger.papel)).find((h) => h.id === S_pend);
    assert.equal(aud.situacaoAuditoria(hist1, meio).codigo, "pendente", "ainda há uma quebra pendente: o turno segue pendente");

    await entrarComo(E, adm);
    const admOk = await acoes.homologarQuebraCaixa({ quebraId: Q_sobra, senha: "SenhaQualquer123" });
    assert.equal(admOk.ok, true, admOk.erro);
    const fim = (await nucleo.listarQuebrasPorSessao(E, [S_pend]))[S_pend];
    assert.equal(aud.quebrasPendentes(fim).length, 0);
    const hist2 = (await dados.listarSessoesCaixa(E, ger.id, ger.papel)).find((h) => h.id === S_pend);
    assert.equal(aud.situacaoAuditoria(hist2, fim).codigo, "homologado");
    const trilha = (await db.select().from(s.auditorias).where(eq(s.auditorias.empresaId, E))).filter((a) => a.acao === "caixa.homologar_quebra");
    assert.equal(trilha.length, 2, "cada homologação foi auditada");
    assert.ok(trilha.every((a) => !JSON.stringify(a).includes(PIN_GERENTE)), "o PIN nunca vai para a auditoria");
  });

  await caso("as ações usadas pelo PDV e pela auditoria continuam; o fechamento tem via única (a fecharCaixa da tela extinta saiu)", () => {
    const acaoTxt = ler("src/server/acoes/caixa.ts");
    for (const nome of ["abrirCaixa", "registrarMovimentoCaixa", "fecharTurnoCego", "reabrirCaixa", "ajustarCaixaFechado", "homologarQuebraCaixa"]) {
      assert.match(acaoTxt, new RegExp(`export async function ${nome}\\b`), nome);
    }
    // via única de fechamento: a `fecharCaixa` da tela extinta saiu do servidor, junto com a regra da caixinha "confirmado"
    const codigoAcoes = semComentarios(acaoTxt);
    assert.ok(!/export async function fecharCaixa\b/.test(codigoAcoes), "fecharCaixa não existe mais");
    assert.ok(!/origem === "caixa"|confirmado/.test(codigoAcoes), "a regra da tela antiga foi removida");
    assert.match(codigoAcoes, /origem: "pdv"/);
    const pdv = ler("src/views/Pdv.tsx");
    assert.match(pdv, /import \{ abrirCaixa, registrarMovimentoCaixa \} from "@\/server\/acoes\/caixa"/);
    assert.match(ler("src/components/ModalFechamentoCego.tsx"), /fecharTurnoCego/);
  });

  await caso("fiação da tela: título, sem abrir/fechar/suprimento/sangria, conferência e reabertura preservadas, rota antiga só redireciona", () => {
    const view = ler("src/views/Caixa.tsx");
    const codigo = semComentarios(view);
    assert.match(codigo, /titulo="Auditoria de Caixa"/);
    // `\b` evita confundir `abrirCaixa(` com `reabrirCaixa(` (função mantida)
    for (const removido of [/\babrirCaixa\(/, /\bfecharCaixa\(/, /\bregistrarMovimentoCaixa\(/, /Abrir meu caixa/, /Meu caixa aberto/, /Conferir e fechar caixa/, /Registrar suprimento/, /Registrar sangria/, /<Abas/, /sessaoAtual/, /gerenteSenhaFechar/, /\bfecharCaixa\b/, /\babrirCaixa\b/]) {
      assert.ok(!removido.test(codigo), `a tela ainda tem: ${removido}`);
    }
    for (const mantido of ["reabrirCaixa(", "ajustarCaixaFechado(", "homologarQuebraCaixa(", "Histórico", "Conferência", "nkway-fechamentos-caixa", "Reabrir caixa", "Ajustar conferência", "LinkPdv", "esperadosMap", "valoresEsperados"]) {
      assert.ok(codigo.includes(mantido) || view.includes(mantido), `a tela perdeu: ${mantido}`);
    }
    assert.ok(!codigo.includes("conferenciaAoVivo") && !codigo.includes("esp.toFixed(2)"), "sem conferência ao vivo");
    assert.ok(!fs.existsSync("src/views/AuditoriaCaixa.tsx"), "a view antiga foi extinta");
    assert.ok(!/AuditoriaCaixa\b/.test(codigo.replace(/auditoriaDeSessao/g, "")), "nada importa a view antiga");
    const rotaAntiga = semComentarios(ler("src/app/(painel)/dashboard/auditoria-caixa/page.tsx"));
    assert.match(rotaAntiga, /redirect\("\/caixa"\)/);
    assert.ok(!/listarQuebras|listarAuditoria|CaixaView|contexto\(/.test(rotaAntiga), "a rota antiga não carrega dado nenhum");
    const pagina = semComentarios(ler("src/app/(painel)/caixa/page.tsx"));
    assert.match(pagina, /podeAuditar\s*\n?\s*\? await listarQuebrasPorSessao/);
    assert.match(pagina, /if \(!podeAuditar && !temPermissao\(papel, "caixa\.abrir"\)\) redirect\("\/"\)/);
    assert.ok(!pagina.includes("listarAuditoriaCaixa"), "a função antiga foi extinta");
    assert.ok(!semComentarios(ler("src/server/caixaCore.ts")).includes("listarAuditoriaCaixa"), "a função antiga não existe mais no código (só citada em comentário)");
  });


  /* ================================================================== 3. modo somente leitura e 4. HTTP real */

  const TOKEN_HTTP = `JUSTIF-HTTP-${randomBytes(4).toString("hex")}`;
  const S_http = await criarSessao(E, op2, { informados: { dinheiro: 80 }, dif: { dinheiro: -20 }, totInf: 80, difTotal: -20, aprov: "pendente", just: "DIVERGE aceito sem gerente" });
  const Q_http = await criarQuebra(E, S_http, { tipo: "FALTA", valor: 20, just: TOKEN_HTTP });

  await caso("em modo somente leitura a homologação é recusada no servidor (a tela abre, mas não escreve)", async () => {
    await entrarComo(E, ger);
    sessao.somenteLeitura = true;
    const r = await acoes.homologarQuebraCaixa({ quebraId: Q_http, senha: PIN_GERENTE });
    assert.equal(r.ok, false);
    assert.match(r.erro, /somente leitura/);
    assert.equal((await pool.query("select homologado_por_usuario_id from nk_caixa_quebra_log where id = $1", [Q_http])).rows[0].homologado_por_usuario_id, null);
    sessao.somenteLeitura = false;
    sessao.bloqueada = true;
    assert.match((await acoes.homologarQuebraCaixa({ quebraId: Q_http, senha: PIN_GERENTE })).erro, /pendência financeira/);
    assert.ok(perm.PERMISSOES_LEITURA.every((a) => !["caixa.homologar", "caixa.reabrir", "caixa.ajustar"].includes(a)));
  });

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
      return `nkway.sessao=${p}.${createHmac("sha256", SEGREDO).update(p).digest("base64url")}`;
    };
    const get = (rota, ck) => fetch(`${BASE}${rota}`, { headers: ck ? { cookie: ck } : {}, redirect: "manual" });
    const ckGer = cookieDe(E, ger.id), ckAdm = cookieDe(E, adm.id), ckOp = cookieDe(E, op.id), ckVend = cookieDe(E, vend.id);
    const termina = (r, fim) => (r.headers.get("location") || "").replace(/^https?:\/\/[^/]+/, "") === fim;

    await caso("HTTP · gerente e administrador: Auditoria de Caixa única com situação e pendentes; sem abrir/fechar/suprimento/sangria; sem esperado de turno aberto", async () => {
      for (const [ck, quem] of [[ckGer, "gerente"], [ckAdm, "administrador"]]) {
        const r = await get("/caixa", ck);
        assert.equal(r.status, 200, quem);
        const html = await r.text();
        for (const t of ["Auditoria de Caixa", "Histórico e relatório de fechamentos", "Pendentes de homologação", "Acesso gerencial", TOKEN_HTTP]) assert.ok(html.includes(t), `${quem}: faltou "${t}"`);
        for (const t of ["Abrir meu caixa", "Meu caixa aberto", "Conferir e fechar caixa", "Registrar suprimento", "Registrar sangria", String(ESPERADO_ABERTO)]) assert.ok(!html.includes(t), `${quem}: não devia ter "${t}"`);
        assert.ok(html.includes("Operador Dois") && html.includes("Operador E"), `${quem} vê os turnos de todos`);
      }
    });

    await caso("HTTP · operador: vê só os próprios turnos, sem situação de auditoria, sem quebras e sem nenhum esperado de turno aberto", async () => {
      const r = await get("/caixa", ckOp);
      assert.equal(r.status, 200);
      const html = await r.text();
      assert.ok(html.includes("Auditoria de Caixa") && html.includes("Histórico e relatório dos seus fechamentos"), "operador vê o subtítulo dos próprios fechamentos");
      for (const t of [TOKEN_HTTP, TOKEN_JUSTIF, "Pendentes de homologação", "Acesso gerencial", "Operador Dois", String(ESPERADO_ABERTO), "Abrir meu caixa", "Conferir e fechar caixa"]) {
        assert.ok(!html.includes(t), `operador não devia receber "${t}"`);
      }
    });

    await caso("HTTP · vendedor volta ao painel; sem sessão vai ao login; a rota antiga só redireciona para /caixa", async () => {
      const v = await get("/caixa", ckVend);
      assert.equal(v.status, 307);
      assert.ok(termina(v, "/"), `vendedor → ${v.headers.get("location")}`);
      const anon = await get("/caixa");
      assert.equal(anon.status, 307);
      assert.ok(termina(anon, "/login"));
      for (const [ck, quem] of [[ckGer, "gerente"], [ckOp, "operador"], [ckVend, "vendedor"]]) {
        const r = await get("/dashboard/auditoria-caixa", ck);
        assert.equal(r.status, 307, quem);
        assert.ok(termina(r, "/caixa"), `${quem}: ${r.headers.get("location")}`);
      }
      // sem sessão, o painel manda ao login ANTES de a rota antiga redirecionar (nada do antigo fica acessível)
      const semLogin = await get("/dashboard/auditoria-caixa");
      assert.equal(semLogin.status, 307);
      assert.ok(termina(semLogin, "/login"), `anônimo: ${semLogin.headers.get("location")}`);
    });

    await caso("HTTP · menu: um único item 'Auditoria de Caixa' para quem opera ou audita; vendedor não vê; 'Abertura e fechamento' e a rota antiga sumiram", async () => {
      const links = (html) => (html.match(/href="\/caixa"/g) ?? []).length;
      for (const [ck, quem, deve] of [[ckGer, "gerente", true], [ckAdm, "administrador", true], [ckOp, "operador", true], [ckVend, "vendedor", false]]) {
        const html = await (await get("/produtos", ck)).text();
        assert.equal(links(html), deve ? 1 : 0, `${quem}: links para /caixa`);
        assert.equal(html.includes("Auditoria de Caixa"), deve, `${quem}: texto do menu`);
        for (const t of ["Abertura e fechamento", 'href="/dashboard/auditoria-caixa"', "Turnos DIVERGE e homologação"]) assert.ok(!html.includes(t), `${quem}: menu ainda tem "${t}"`);
      }
    });

    await caso("HTTP · relatórios do PDV: o atalho gerencial agora aponta para a Auditoria de Caixa em /caixa", async () => {
      const html = await (await get("/dashboard/relatorios/pdv", ckGer)).text();
      assert.ok(html.includes('href="/caixa"'));
      assert.ok(!html.includes("/dashboard/auditoria-caixa"));
    });
  }

} finally {
  try {
    for (const id of empresas) await db.delete(s.empresas).where(eq(s.empresas.id, id));
  } finally {
    await pool.end();
  }
}

console.log(`\nNKWAY auditoria de caixa: ${passou} cenários aprovados (banco local, empresas temporárias removidas).`);
