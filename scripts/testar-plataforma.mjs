#!/usr/bin/env node
/**
 * Área técnica da plataforma (/plataforma): perfil interno, financeiro, atrasos, demonstração e bloqueio por
 * falta de pagamento (fiscal.bloqueio, sem DDL).
 *
 * Camadas: (1) regras puras; (2) banco local com empresas temporárias (removidas no fim); (3) ações com
 * permissão, auditoria e guardas de usuários; (4) fiação do código; (5) HTTP real na prévia (se estiver no ar).
 * Uso: node scripts/testar-plataforma.mjs [--http]      Variáveis: PORTA (3000) ou BASE; SEM_HTTP=1 pula a camada HTTP.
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
delete process.env.NKWAY_DEV_EMAILS; // lista testada de forma explícita nos cenários puros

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
    console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 800)}`);
    process.exitCode = 1;
    throw e;
  }
};
const perto = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg ?? "valor"}: ${a} ≠ ${b}`);
const ler = (arq) => fs.readFileSync(path.resolve(arq), "utf8");

const perm = carregar("src/lib/permissoes.ts");
const pl = carregar("src/lib/plataforma.ts");

/* ================================================================== 1. regras puras */

await caso("perfil desenvolvedor é INTERNO: fora de PERFIS_USUARIO, recusado por perfilValido(), mapeado só para a própria empresa", () => {
  assert.ok(!perm.PERFIS_USUARIO.includes("desenvolvedor"));
  assert.deepEqual([...perm.PERFIS_INTERNOS], ["desenvolvedor", "financeiro", "suporte"]);
  assert.equal(perm.perfilValido("desenvolvedor"), false);
  assert.equal(perm.perfilValido("DESENVOLVEDOR"), false);
  assert.equal(perm.ehPerfilInterno(" Desenvolvedor "), true);
  assert.equal(perm.ehPerfilInterno("administrador"), false);
  assert.equal(perm.normalizarPerfil("desenvolvedor"), "administrador");
  assert.equal(perm.rotuloPerfil("desenvolvedor"), "Desenvolvedor");
});

await caso("administrador da empresa NÃO herda plataforma.* (PERMISSOES_PLATAFORMA fora de PERMISSOES_EMPRESA)", () => {
  assert.ok(perm.PERMISSOES_PLATAFORMA.length >= 2);
  for (const a of perm.PERMISSOES_PLATAFORMA) {
    assert.ok(a.startsWith("plataforma."));
    assert.ok(!perm.PERMISSOES_EMPRESA.includes(a), `${a} vazou para PERMISSOES_EMPRESA`);
    for (const papel of ["administrador", "owner", "admin", "gerente", "operador", "vendedor", "", null, undefined, "qualquer"]) {
      assert.equal(perm.temPermissao(papel, a), false, `${papel} herdou ${a}`);
    }
    assert.equal(perm.temPermissao("desenvolvedor", a), true);
  }
  assert.deepEqual(perm.permissoesDoPerfil("administrador"), [...perm.PERMISSOES_EMPRESA]);
  assert.ok(perm.PERMISSOES_ACAO === perm.PERMISSOES_EMPRESA, "alias de compatibilidade");
});

await caso("desenvolvedor mantém, na própria empresa, o poder do administrador (todas as permissões da empresa)", () => {
  for (const a of perm.PERMISSOES_EMPRESA) assert.equal(perm.temPermissao("desenvolvedor", a), true, a);
});

await caso("NKWAY_DEV_EMAILS: sem lista vale só o perfil; com lista só os e-mails dela; lixo não libera ninguém", () => {
  const dev = { papel: "desenvolvedor", email: "Eu@Nkway.com" };
  assert.equal(pl.temAcessoPlataforma(dev, undefined), true);
  assert.equal(pl.temAcessoPlataforma(dev, ""), true);
  assert.equal(pl.temAcessoPlataforma(dev, "   "), true);
  assert.equal(pl.temAcessoPlataforma(dev, "eu@nkway.com"), true);
  assert.equal(pl.temAcessoPlataforma(dev, "outro@x.com, eu@nkway.com"), true);
  assert.equal(pl.temAcessoPlataforma(dev, "outro@x.com;terceiro@x.com"), false);
  assert.equal(pl.temAcessoPlataforma(dev, ",;,"), false, "lista definida só com separadores = configuração estragada: fecha, não abre");
  assert.equal(pl.temAcessoPlataforma(dev, "sem-arroba"), false, "conteúdo sem e-mail válido não libera");
  assert.equal(pl.temAcessoPlataforma({ papel: "desenvolvedor", email: "" }, "a@x.com"), false);
  assert.deepEqual(pl.listaEmailsDev(" A@x.com ,b@y.com;A@X.COM  c@z.com"), ["a@x.com", "b@y.com", "c@z.com"]);
});

await caso("e-mail na lista NÃO basta: sem o perfil interno não há acesso, nem com a lista definida", () => {
  for (const papel of ["administrador", "gerente", "operador", "vendedor", "owner", ""]) {
    assert.equal(pl.temAcessoPlataforma({ papel, email: "eu@nkway.com" }, "eu@nkway.com"), false, papel);
    assert.equal(pl.temAcessoPlataforma({ papel, email: "eu@nkway.com" }, undefined), false, papel);
  }
  assert.equal(pl.temAcessoPlataforma(null, undefined), false);
});

await caso("motivo obrigatório: ≥ 10 caracteres úteis, ≤ 400, sem controle e sem espaços repetidos", () => {
  for (const ruim of [undefined, null, "", "   ", "curto", "123456789", "         x         ", "a".repeat(9)]) {
    assert.equal(pl.validarMotivoBloqueio(ruim).ok, false, String(ruim));
  }
  assert.equal(pl.validarMotivoBloqueio("1234567890").ok, true);
  const r = pl.validarMotivoBloqueio("  fatura   3\t\tvencida\u0000 há 35 dias \n");
  assert.equal(r.ok, true);
  assert.equal(r.motivo, "fatura 3 vencida há 35 dias");
  assert.equal(pl.validarMotivoBloqueio("x".repeat(400)).ok, true);
  assert.equal(pl.validarMotivoBloqueio("x".repeat(401)).ok, false);
  assert.match(pl.validarMotivoBloqueio("abc").erro, /10 caracteres/);
});

await caso("fiscal.bloqueio: leitura tolerante (lixo = não bloqueada; ativo exige true estrito) e histórico limitado", () => {
  for (const lixo of [null, undefined, 1, "x", [], {}, { bloqueio: null }, { bloqueio: "sim" }, { bloqueio: [] }, { bloqueio: { ativo: "true" } }, { bloqueio: { ativo: 1 } }]) {
    assert.equal(pl.lerBloqueio(lixo).ativo, false);
    assert.equal(pl.empresaBloqueada(lixo), false);
  }
  assert.equal(pl.empresaBloqueada({ bloqueio: { ativo: true } }), true);
  const muitos = Array.from({ length: 50 }, (_, i) => ({ acao: i % 2 ? "desbloqueou" : "bloqueou", motivo: `m${i}`, em: "2026-01-01T00:00:00Z", porNome: "x", porUsuarioId: "1" }));
  const b = pl.lerBloqueio({ bloqueio: { ativo: true, historico: [...muitos, { acao: "?" }, null, 7] } });
  assert.equal(b.historico.length, pl.MAX_HISTORICO_BLOQUEIO);
  assert.ok(b.historico.every((e) => e.acao === "bloqueou" || e.acao === "desbloqueou"));
});

await caso("montarBloqueio: bloquear/desbloquear registram quem, quando e por quê; nada é apagado e o histórico cresce", () => {
  const t0 = new Date("2026-03-01T12:00:00Z");
  const t1 = new Date("2026-03-05T09:30:00Z");
  const vazio = pl.lerBloqueio({});
  assert.equal(pl.podeBloquear(vazio), true);
  assert.equal(pl.podeDesbloquear(vazio), false);
  const b1 = pl.montarBloqueio(vazio, "bloquear", { motivo: "fatura vencida há 40 dias", porNome: "Ana Dev", porUsuarioId: "u1", agora: t0 });
  assert.equal(b1.ativo, true);
  assert.equal(b1.desde, t0.toISOString());
  assert.equal(b1.porNome, "Ana Dev");
  assert.equal(pl.podeBloquear(b1), false);
  assert.equal(pl.podeDesbloquear(b1), true);
  const b2 = pl.montarBloqueio(b1, "desbloquear", { motivo: "pagamento confirmado", porNome: "Ana Dev", porUsuarioId: "u1", agora: t1 });
  assert.equal(b2.ativo, false);
  assert.equal(b2.desbloqueadoEm, t1.toISOString());
  assert.equal(b2.motivo, "fatura vencida há 40 dias", "motivo do bloqueio é mantido no registro");
  assert.deepEqual(b2.historico.map((e) => e.acao), ["desbloqueou", "bloqueou"]);
  assert.equal(b2.historico[0].motivo, "pagamento confirmado");
  assert.equal(pl.lerBloqueio({ bloqueio: JSON.parse(JSON.stringify(b2)) }).historico.length, 2, "sobrevive ao ciclo JSONB");
});

const HOJE = "2026-06-15";
const ass = (id, empresaId, status, valorCiclo, ciclo = "mensal") => ({ id, empresaId, status, ciclo, valorCiclo, planoId: "me", proximoVencimento: "2026-07-01" });
const fat = (id, empresaId, assinaturaId, valor, status, vencimento) => ({ id, empresaId, assinaturaId, numero: 1, competencia: "2026-06", valor, status, vencimento });

await caso("dias de atraso e fatura em atraso: 0 no vencimento, 1 no dia seguinte; paga/cancelada/estornada nunca", () => {
  assert.equal(pl.diasDeAtraso("2026-06-15", HOJE), 0);
  assert.equal(pl.diasDeAtraso("2026-06-14", HOJE), 1);
  assert.equal(pl.diasDeAtraso("2026-05-16", HOJE), 30);
  assert.equal(pl.diasDeAtraso("2026-12-31", HOJE), 0);
  assert.equal(pl.diasDeAtraso("lixo", HOJE), 0);
  assert.equal(pl.diasDeAtraso("2025-06-15", HOJE), 365);
  assert.equal(pl.faturaEmAtraso({ status: "vencida", vencimento: "2026-06-30" }, HOJE), true, "marcada vencida conta mesmo com data futura");
  assert.equal(pl.faturaEmAtraso({ status: "pendente", vencimento: "2026-06-14" }, HOJE), true);
  assert.equal(pl.faturaEmAtraso({ status: "pendente", vencimento: "2026-06-15" }, HOJE), false);
  for (const st of ["paga", "cancelada", "estornada"]) assert.equal(pl.faturaEmAtraso({ status: st, vencimento: "2020-01-01" }, HOJE), false, st);
  assert.equal(pl.faturaAVencer({ status: "pendente", vencimento: "2026-06-15" }, HOJE), true);
  assert.equal(pl.faturaAVencer({ status: "pendente", vencimento: "2026-06-14" }, HOJE), false);
  assert.match(pl.hojeISO(new Date("2026-06-15T02:00:00Z")), /^2026-06-14$/, "fuso de Rondônia (UTC-4)");
});

await caso("financeiro: MRR só de assinaturas ativas (anual ÷ 12), vencido em risco, pendente e contagem de faturas vencidas", () => {
  const assinaturas = [ass("a1", "e1", "ativa", 49.9), ass("a2", "e2", "ativa", 598.8, "anual"), ass("a3", "e3", "inadimplente", 99), ass("a4", "e4", "cancelada", 49.9), ass("a5", "e5", "aguardando_pagamento", 49.9)];
  const faturas = [
    fat("f1", "e3", "a3", 99, "vencida", "2026-05-01"),
    fat("f2", "e3", "a3", 99, "pendente", "2026-06-10"),
    fat("f3", "e1", "a1", 49.9, "pendente", "2026-06-20"),
    fat("f4", "e2", "a2", 598.8, "paga", "2026-05-01"),
    fat("f5", "e4", "a4", 49.9, "cancelada", "2026-04-01"),
    fat("f6", "e5", "a5", 49.9, "pendente", "2026-06-15"),
  ];
  const r = pl.calcularFinanceiro(assinaturas, faturas, HOJE);
  perto(r.mrr, 99.8, "mrr");
  perto(r.arr, 1197.6, "arr");
  assert.equal(r.assinaturasAtivas, 2);
  perto(r.valorVencido, 198, "vencido em risco");
  assert.equal(r.faturasVencidas, 2);
  perto(r.valorPendente, 99.8, "pendente");
  assert.equal(r.faturasPendentes, 2);
  assert.equal(r.empresasEmAtraso, 1);
  const vazio = pl.calcularFinanceiro([], [], HOJE);
  assert.deepEqual([vazio.mrr, vazio.valorVencido, vazio.valorPendente, vazio.faturasVencidas], [0, 0, 0, 0]);
});

await caso("assinaturas em atraso: uma linha por assinatura com vencimento mais antigo, dias de atraso e valor em aberto, mais graves primeiro", () => {
  const faturas = [
    fat("f1", "e3", "a3", 99, "vencida", "2026-05-01"),
    fat("f2", "e3", "a3", 99, "pendente", "2026-06-10"),
    fat("f3", "e7", "a7", 49.9, "pendente", "2026-06-12"),
    fat("f4", "e8", "a8", 10, "paga", "2026-01-01"),
    fat("f5", "e9", "a9", 70, "pendente", "2026-06-30"),
  ];
  const a = pl.listarAtrasos(faturas, HOJE);
  assert.equal(a.length, 2);
  assert.equal(a[0].empresaId, "e3");
  assert.equal(a[0].vencimento, "2026-05-01");
  assert.equal(a[0].diasAtraso, 45);
  perto(a[0].valorEmAberto, 198, "valor em aberto");
  assert.equal(a[0].faturas, 2);
  assert.equal(a[1].empresaId, "e7");
  assert.equal(a[1].diasAtraso, 3);
});

await caso("modo demonstração: plano pago sem assinatura ATIVA; plano gratuito e quem paga ficam de fora", () => {
  const empresas = [
    { id: "e1", plano: "me", trialUntil: "2026-07-01T00:00:00Z" },
    { id: "e2", plano: "me" },
    { id: "e3", plano: "start" },
    { id: "e4", plano: "me" },
    { id: "e5", plano: "inexistente" },
  ];
  const assinaturas = [{ empresaId: "e2", status: "ativa" }, { empresaId: "e4", status: "inadimplente" }, { empresaId: "e4", status: "cancelada" }];
  const d = pl.classificarDemonstracao(empresas, assinaturas);
  const ids = d.map((x) => x.empresaId);
  assert.ok(ids.includes("e1") && ids.includes("e4"));
  assert.ok(!ids.includes("e2") && !ids.includes("e3") && !ids.includes("e5"));
  assert.equal(d.find((x) => x.empresaId === "e1").assinaturaStatus, "nenhuma");
  assert.equal(d.find((x) => x.empresaId === "e4").assinaturaStatus, "inadimplente", "usa o status mais recente");
  assert.equal(d.find((x) => x.empresaId === "e1").trialUntil, "2026-07-01T00:00:00Z");
  assert.equal(pl.situacaoEmpresa({ bloqueada: true, emAtraso: true, demonstracao: true, temAssinaturaAtiva: true }), "bloqueada");
  assert.equal(pl.situacaoEmpresa({ bloqueada: false, emAtraso: true, demonstracao: true, temAssinaturaAtiva: false }), "em_atraso");
  assert.equal(pl.situacaoEmpresa({ bloqueada: false, emAtraso: false, demonstracao: false, temAssinaturaAtiva: false }), "gratuita");
});

/* ================================================================== 2. banco local */

const env = dotenv.parse(fs.readFileSync(".env", "utf8"));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
const pool = new pg.Pool({ connectionString: url });
db = drizzle(pool);
const s = carregar("src/db/schema.ts");
const core = carregar("src/server/plataformaCore.ts");
const acoes = carregar("src/server/acoes/plataforma.ts");
const acoesUsuarios = carregar("src/server/acoes/usuarios.ts");
const dados = carregar("src/server/dados.ts");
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
  await db.insert(s.usuarios).values({ id, empresaId, nome, email, senhaHash: "x", papel, ativo: true });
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
/** replica a lógica de `contexto()` (src/lib/session.ts): conferida por teste estático mais abaixo */
function ctx(empresa, usuario) {
  const plataforma = pl.temAcessoPlataforma(usuario, process.env.NKWAY_DEV_EMAILS);
  const bloqueio = pl.lerBloqueio(empresa.fiscal);
  const vigente = pl.bloqueioVigente(bloqueio, new Date());
  return { empresa, usuario, empresaId: empresa.id, plataforma, bloqueio, bloqueada: vigente.ativo && vigente.modo === "total" && !plataforma, somenteLeitura: vigente.ativo && vigente.modo === "leitura" && !plataforma };
}
const entrarComo = async (empresaId, usuario) => {
  sessao = ctx(await lerEmpresa(empresaId), usuario);
};

try {
  const sede = await novaEmpresa("TESTE PLATAFORMA SEDE", { fiscal: { cscToken: "SEGREDO-SEDE" } });
  const dev = await novoUsuario(sede, "desenvolvedor", "Ana Dev");
  const adminSede = await novoUsuario(sede, "administrador", "Admin Sede");

  const antes = await core.carregarPainelPlataforma(sede);
  const hoje = pl.hojeISO();

  // B: ativa mensal + fatura no prazo · C: plano pago sem assinatura · D: inadimplente, 2 faturas vencidas · E: ativa anual
  const B = await novaEmpresa("TESTE PLAT B ATIVA");
  const C = await novaEmpresa("TESTE PLAT C DEMO", { fiscal: { cscToken: "SEGREDO-XYZ-123", certificadoSerial: "SERIAL-SECRETO" } });
  const D = await novaEmpresa("TESTE PLAT D ATRASO", { fiscal: { cscToken: "SEGREDO-D", serieNfce: "7" } });
  const E = await novaEmpresa("TESTE PLAT E ANUAL");
  const mkAss = async (empresaId, status, valorCiclo, ciclo = "mensal") => {
    const [row] = await db.insert(s.assinaturas).values({ empresaId, cnpj: cnpjAleatorio(), planoId: "me", ciclo, formaPagamento: "pix", valorCiclo, status, proximoVencimento: somarDias(hoje, 20) }).returning({ id: s.assinaturas.id });
    return row.id;
  };
  const mkFat = (empresaId, assinaturaId, numero, valor, status, vencimento) =>
    db.insert(s.assinaturaFaturas).values({ empresaId, assinaturaId, numero, cnpj: cnpjAleatorio(), planoId: "me", valor, status, vencimento, checkoutUrl: numero === 1 ? "https://pagamento.exemplo/abc" : "javascript:alert(1)" });
  const aB = await mkAss(B, "ativa", 49.9);
  await mkFat(B, aB, 1, 49.9, "pendente", somarDias(hoje, 10));
  const aE = await mkAss(E, "ativa", 598.8, "anual");
  await mkFat(E, aE, 1, 598.8, "paga", somarDias(hoje, -30));
  const aD = await mkAss(D, "inadimplente", 49.9);
  await mkFat(D, aD, 1, 49.9, "vencida", somarDias(hoje, -40));
  await mkFat(D, aD, 2, 49.9, "pendente", somarDias(hoje, -10));

  await caso("painel: MRR, vencido em risco, pendente e faturas vencidas refletem o banco (diferença sobre o estado anterior)", async () => {
    const depois = await core.carregarPainelPlataforma(sede);
    perto(depois.resumo.mrr - antes.resumo.mrr, 99.8, "Δ MRR (B 49,90 + E 598,80÷12)");
    perto(depois.resumo.valorVencido - antes.resumo.valorVencido, 99.8, "Δ vencido");
    assert.equal(depois.resumo.faturasVencidas - antes.resumo.faturasVencidas, 2);
    perto(depois.resumo.valorPendente - antes.resumo.valorPendente, 49.9, "Δ pendente");
    assert.equal(depois.totais.empresas - antes.totais.empresas, 4);
  });

  await caso("painel: atraso de D com vencimento mais antigo, 40 dias e R$ 99,80; demonstração traz C e D, nunca B e E", async () => {
    const p = await core.carregarPainelPlataforma(sede);
    const atrasoD = p.atrasos.find((a) => a.empresaId === D);
    assert.ok(atrasoD, "D deve estar em atraso");
    assert.equal(atrasoD.diasAtraso, 40);
    assert.equal(atrasoD.faturas, 2);
    perto(atrasoD.valorEmAberto, 99.8);
    assert.equal(atrasoD.vencimento, somarDias(hoje, -40));
    assert.ok(!p.atrasos.some((a) => a.empresaId === B || a.empresaId === E || a.empresaId === C));
    const demo = p.demonstracao.map((d) => d.empresaId);
    assert.ok(demo.includes(C) && demo.includes(D));
    assert.ok(!demo.includes(B) && !demo.includes(E));
    const linhaC = p.empresas.find((e) => e.id === C);
    assert.equal(linhaC.situacao, "demonstracao");
    assert.equal(p.empresas.find((e) => e.id === D).situacao, "em_atraso");
    assert.equal(p.empresas.find((e) => e.id === B).situacao, "ativa");
    assert.equal(p.empresas.find((e) => e.id === sede).propria, true);
  });

  await caso("painel NUNCA leva o JSON fiscal (CSC, certificado) para o DTO: só a chave bloqueio é lida", async () => {
    const p = await core.carregarPainelPlataforma(sede);
    const texto = JSON.stringify(p);
    for (const segredo of ["SEGREDO-XYZ-123", "SERIAL-SECRETO", "SEGREDO-D", "SEGREDO-SEDE", "cscToken", "certificadoSerial"]) {
      assert.ok(!texto.includes(segredo), `vazou: ${segredo}`);
    }
  });

  /* ============================================================== 3. ações, permissão e auditoria */

  await caso("permissão: administrador (e outros perfis) NÃO bloqueia nem desbloqueia — 'Acesso negado.' e nada muda", async () => {
    for (const papel of ["administrador", "gerente", "operador", "vendedor"]) {
      const u = papel === "administrador" ? adminSede : await novoUsuario(sede, papel);
      await entrarComo(sede, u);
      const r = await acoes.bloquearEmpresa({ empresaId: D, motivo: "tentativa indevida de bloqueio" });
      assert.equal(r.ok, false, papel);
      assert.match(r.erro, /Acesso negado/);
      const r2 = await acoes.desbloquearEmpresa({ empresaId: D, motivo: "tentativa indevida de desbloqueio" });
      assert.equal(r2.ok, false, papel);
    }
    assert.equal(pl.lerBloqueio((await lerEmpresa(D)).fiscal).ativo, false);
  });

  await caso("permissão: sem sessão a ação falha; desenvolvedor com e-mail fora de NKWAY_DEV_EMAILS também é negado", async () => {
    sessao = null;
    const r = await acoes.bloquearEmpresa({ empresaId: D, motivo: "sem sessão alguma aqui" });
    assert.equal(r.ok, false);
    process.env.NKWAY_DEV_EMAILS = "outra.pessoa@nkway.com";
    try {
      await entrarComo(sede, dev);
      assert.equal(sessao.plataforma, false);
      const r2 = await acoes.bloquearEmpresa({ empresaId: D, motivo: "dev fora da lista permitida" });
      assert.equal(r2.ok, false);
      assert.match(r2.erro, /Acesso negado/);
      process.env.NKWAY_DEV_EMAILS = `${dev.email}`;
      await entrarComo(sede, dev);
      assert.equal(sessao.plataforma, true);
    } finally {
      delete process.env.NKWAY_DEV_EMAILS;
    }
  });

  await caso("validação: motivo curto/vazio, empresa inválida e a própria empresa-sede são recusados sem alterar nada", async () => {
    await entrarComo(sede, dev);
    for (const motivo of [undefined, "", "   ", "curto", "123456789"]) {
      const r = await acoes.bloquearEmpresa({ empresaId: D, motivo });
      assert.equal(r.ok, false);
      assert.match(r.erro, /10 caracteres/);
    }
    assert.equal((await acoes.bloquearEmpresa({ empresaId: "nao-e-uuid", motivo: "motivo suficientemente longo" })).ok, false);
    assert.equal((await acoes.bloquearEmpresa({ empresaId: randomUUID(), motivo: "empresa que não existe aqui" })).ok, false);
    const propria = await acoes.bloquearEmpresa({ empresaId: sede, motivo: "tentando bloquear a própria sede" });
    assert.equal(propria.ok, false);
    assert.match(propria.erro, /sede/);
    assert.equal((await acoes.bloquearEmpresa(null)).ok, false);
    assert.equal(pl.lerBloqueio((await lerEmpresa(D)).fiscal).ativo, false);
  });

  await caso("bloquear: grava só fiscal.bloqueio (demais chaves intactas), nada é apagado, auditoria na sede com perfil desenvolvedor", async () => {
    await entrarComo(sede, dev);
    const r = await acoes.bloquearEmpresa({ empresaId: D, motivo: "  fatura 1 vencida há 40 dias, sem retorno  " });
    assert.equal(r.ok, true, r.erro);
    const e = await lerEmpresa(D);
    const b = pl.lerBloqueio(e.fiscal);
    assert.equal(b.ativo, true);
    assert.equal(b.motivo, "fatura 1 vencida há 40 dias, sem retorno");
    assert.equal(b.porNome, "Ana Dev");
    assert.equal(b.porUsuarioId, dev.id);
    assert.ok(b.desde);
    assert.equal(e.fiscal.cscToken, "SEGREDO-D", "chaves fiscais preservadas");
    assert.equal(e.fiscal.serieNfce, "7");
    assert.equal(e.nome, "TESTE PLAT D ATRASO");
    const faturas = await db.select().from(s.assinaturaFaturas).where(eq(s.assinaturaFaturas.empresaId, D));
    assert.equal(faturas.length, 2, "nenhuma fatura apagada");
    const trilha = await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.bloquear")));
    const reg = trilha.find((a) => a.registroId === D);
    assert.ok(reg, "auditoria na empresa-sede");
    assert.equal(reg.usuarioPapel, "desenvolvedor");
    assert.equal(reg.usuarioNome, "Ana Dev");
    assert.equal(reg.alteracoes.motivo, "fatura 1 vencida há 40 dias, sem retorno");
    assert.equal(reg.alteracoes.empresaAlvoId, D);
    const naAlvo = await db.select().from(s.auditorias).where(eq(s.auditorias.empresaId, D));
    assert.equal(naAlvo.filter((a) => a.acao.startsWith("plataforma.")).length, 0, "o contratante não recebe a auditoria interna");
    assert.equal((await acoes.bloquearEmpresa({ empresaId: D, motivo: "segundo bloqueio na mesma empresa" })).ok, false);
  });

  await caso("bloqueio é isolado: outras empresas seguem sem bloqueio e o painel marca a empresa como bloqueada", async () => {
    for (const id of [B, C, E, sede]) assert.equal(pl.lerBloqueio((await lerEmpresa(id)).fiscal).ativo, false);
    const p = await core.carregarPainelPlataforma(sede);
    const d = p.empresas.find((e) => e.id === D);
    assert.equal(d.situacao, "bloqueada");
    assert.equal(d.bloqueio.ativo, true);
    assert.equal(p.atrasos.find((a) => a.empresaId === D).bloqueada, true);
    assert.equal(p.totais.bloqueadas - antes.totais.bloqueadas, 1);
  });

  await caso("empresa bloqueada: tenant() recusa as ações do contratante; a equipe da plataforma não fica trancada", async () => {
    const usuarioD = await novoUsuario(D, "administrador", "Admin D");
    await entrarComo(D, usuarioD);
    assert.equal(sessao.bloqueada, true);
    await assert.rejects(() => tenantMod.tenant(), /pendência financeira/);
    await assert.rejects(() => tenantMod.exigirPermissao("pdv.vender"), /pendência financeira/);
    const r = await acoesUsuarios.criarUsuario({ nome: "Fulano", email: `${randomUUID()}@teste.invalid`, senha: "SenhaForte123", papel: "operador" });
    assert.equal(r.ok, false);
    await entrarComo(sede, dev);
    assert.equal(sessao.bloqueada, false);
    await tenantMod.tenant();
    await tenantMod.exigirPlataforma("plataforma.ver");
    const devEmD = await novoUsuario(D, "desenvolvedor", "Dev na D");
    await entrarComo(D, devEmD);
    assert.equal(sessao.bloqueada, false, "perfil interno é isento do bloqueio da própria empresa");
  });

  await caso("desbloquear: exige motivo, volta a operar, histórico guarda os dois eventos e a auditoria registra", async () => {
    await entrarComo(sede, dev);
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: D, motivo: "ok" })).ok, false);
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: B, motivo: "empresa nunca esteve bloqueada" })).ok, false);
    const r = await acoes.desbloquearEmpresa({ empresaId: D, motivo: "pagamento confirmado no gateway" });
    assert.equal(r.ok, true, r.erro);
    const e = await lerEmpresa(D);
    const b = pl.lerBloqueio(e.fiscal);
    assert.equal(b.ativo, false);
    assert.ok(b.desbloqueadoEm);
    assert.deepEqual(b.historico.map((x) => x.acao), ["desbloqueou", "bloqueou"]);
    assert.equal(b.historico[0].motivo, "pagamento confirmado no gateway");
    assert.equal(e.fiscal.cscToken, "SEGREDO-D");
    const trilha = await db.select().from(s.auditorias).where(and(eq(s.auditorias.empresaId, sede), eq(s.auditorias.acao, "plataforma.desbloquear")));
    assert.ok(trilha.some((a) => a.registroId === D && a.usuarioPapel === "desenvolvedor"));
    assert.equal((await acoes.desbloquearEmpresa({ empresaId: D, motivo: "desbloqueio repetido sem sentido" })).ok, false);
    await entrarComo(D, (await db.select().from(s.usuarios).where(and(eq(s.usuarios.empresaId, D), eq(s.usuarios.papel, "administrador"))).limit(1))[0]);
    assert.equal(sessao.bloqueada, false);
    await tenantMod.tenant();
  });

  await caso("faturas da tela de bloqueio: só da própria empresa, só em aberto e só links https", async () => {
    const fD = await core.listarFaturasAbertasDaEmpresa(D);
    assert.equal(fD.length, 2);
    assert.ok(fD.every((f) => f.checkoutUrl === "" || f.checkoutUrl.startsWith("https://")));
    assert.ok(fD.some((f) => f.checkoutUrl === "https://pagamento.exemplo/abc"));
    assert.ok(!fD.some((f) => /javascript:/i.test(f.checkoutUrl)));
    assert.equal((await core.listarFaturasAbertasDaEmpresa(E)).length, 0, "E só tem fatura paga");
    assert.equal((await core.listarFaturasAbertasDaEmpresa(randomUUID())).length, 0);
  });

  /* ============================================================== guardas de usuários */

  const empUsuarios = await novaEmpresa("TESTE PLAT USUARIOS");
  const adm = await novoUsuario(empUsuarios, "administrador", "Adm Cliente");
  const devAlvo = await novoUsuario(empUsuarios, "desenvolvedor", "Dev Interno");

  await caso("contratante não vê nem toca em usuário interno: lista oculta, editar/ativar/atribuir recusados, perfil não é atribuível por tela", async () => {
    const paraAdmin = await dados.listarUsuarios(empUsuarios, { papel: "administrador" });
    assert.ok(paraAdmin.some((u) => u.id === adm.id));
    assert.ok(!paraAdmin.some((u) => u.id === devAlvo.id), "dev oculto para o contratante");
    assert.ok(!(await dados.listarUsuarios(empUsuarios)).some((u) => u.id === devAlvo.id), "sem visão informada também oculta");
    assert.ok((await dados.listarUsuarios(empUsuarios, { papel: "desenvolvedor" })).some((u) => u.id === devAlvo.id), "interno enxerga");

    await entrarComo(empUsuarios, adm);
    const edit = await acoesUsuarios.editarUsuario({ id: devAlvo.id, nome: "Hackeado", novaSenha: "OutraSenha123" });
    assert.equal(edit.ok, false);
    assert.match(edit.erro, /não encontrado/);
    const alt = await acoesUsuarios.alternarStatusUsuario({ id: devAlvo.id, ativo: false });
    assert.equal(alt.ok, false);
    const atr = await acoesUsuarios.atribuirPerfilUsuario({ id: devAlvo.id, papel: "operador" });
    assert.equal(atr.ok, false);
    const dar = await acoesUsuarios.atribuirPerfilUsuario({ id: adm.id, papel: "desenvolvedor" });
    assert.equal(dar.ok, false);
    assert.match(dar.erro, /Perfil inválido/);
    const criar = await acoesUsuarios.criarUsuario({ nome: "Novo Dev", email: `${randomUUID()}@teste.invalid`, senha: "SenhaForte123", papel: "desenvolvedor" });
    assert.equal(criar.ok, false);
    const [aindaDev] = await db.select().from(s.usuarios).where(eq(s.usuarios.id, devAlvo.id));
    assert.equal(aindaDev.papel, "desenvolvedor");
    assert.equal(aindaDev.ativo, true);
    assert.equal(aindaDev.nome, "Dev Interno");
    const [aindaAdm] = await db.select().from(s.usuarios).where(eq(s.usuarios.id, adm.id));
    assert.equal(aindaAdm.papel, "administrador");
  });

  /* ============================================================== 4. fiação do código */

  await caso("fiação: layouts redirecionam bloqueada para /bloqueio, /plataforma é 404 para o contratante, sem DDL e sem migração", () => {
    const painel = ler("src/app/(painel)/layout.tsx");
    const pdv = ler("src/app/(pdv)/layout.tsx");
    assert.match(painel, /if \(c\.bloqueada\) redirect\("\/bloqueio"\)/);
    assert.match(pdv, /if \(c\.bloqueada \|\| c\.somenteLeitura\) redirect\("\/bloqueio"\)/);
    assert.match(painel, /acessoPlataforma: c\.plataforma/);
    const pagina = ler("src/app/(painel)/plataforma/page.tsx");
    assert.match(pagina, /if \(!c\.plataforma\) notFound\(\)/);
    const sessaoTxt = ler("src/lib/session.ts");
    assert.match(sessaoTxt, /const plataforma = temAcessoPlataforma\(usuario, process\.env\[ENV_DEV_EMAILS\]\)/);
    assert.match(sessaoTxt, /const bloqueada = vigente\.ativo && vigente\.modo === "total" && !plataforma/);
    assert.match(ler("src/server/tenant.ts"), /if \(c\.bloqueada\) throw new Error\(MENSAGEM_EMPRESA_BLOQUEADA\)/);
    const nucleo = ler("src/server/plataformaCore.ts");
    assert.match(nucleo, /jsonb_set\(coalesce\(fiscal, '\{\}'::jsonb\), '\{bloqueio\}'/);
    assert.match(nucleo, /\.for\("update"\)/);
    for (const arq of ["src/lib/plataforma.ts", "src/server/plataformaCore.ts", "src/server/acoes/plataforma.ts", "src/app/bloqueio/page.tsx"]) {
      assert.doesNotMatch(ler(arq), /create\s+table|alter\s+table|drop\s+table|drizzle-kit/i, arq);
    }
    // o BLOQUEIO continua sem migração (vive em fiscal.bloqueio); só a gestão de assinantes tem tabelas novas, aditivas
    const migracoes = fs.readdirSync("supabase/migrations").filter((f) => /plataforma|bloqueio/i.test(f)).sort();
    assert.deepEqual(migracoes, ["20261116_plataforma_gestao.sql", "20261117_plataforma_contrato.sql"], "só as migrações aditivas da gestão");
    assert.ok(!migracoes.some((f) => /bloqueio/i.test(f)), "bloqueio não tem migração");
    const esquema = ler("src/db/schema.ts");
    assert.doesNotMatch(esquema, /bloqueio/i, "o bloqueio não ganhou coluna nem tabela");
    assert.deepEqual([...esquema.matchAll(/"(nk_plataforma_[a-z_]+)"/g)].map((m) => m[1]).sort(), ["nk_plataforma_contrato", "nk_plataforma_empresa", "nk_plataforma_evento", "nk_plataforma_mrr_dia"]);
  });

  await caso("tela de bloqueio do cliente mostra aviso e faturas, mas NUNCA o motivo interno; menu da plataforma só com acesso confirmado", () => {
    const pagina = ler("src/app/bloqueio/page.tsx");
    assert.doesNotMatch(pagina, /\.motivo|bloqueio\.|porNome/, "motivo interno fora da tela do cliente");
    assert.match(pagina, /if \(!c\.bloqueada && !c\.somenteLeitura\) redirect\("\/"\)/);
    assert.match(pagina, /MENSAGEM_EMPRESA_BLOQUEADA/);
    const shell = ler("src/components/shell.tsx");
    assert.match(shell, /dados\.acessoPlataforma \? \[\.\.\.GRUPOS, GRUPO_PLATAFORMA\] : GRUPOS/);
    assert.ok(!/href: "\/plataforma"/.test(shell.slice(0, shell.indexOf("const GRUPO_PLATAFORMA"))), "/plataforma fora dos grupos do contratante");
  });

  /* ============================================================== 5. HTTP real */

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
    const get = (rota, cookie) => fetch(`${BASE}${rota}`, { headers: cookie ? { cookie } : {}, redirect: "manual" });
    const MOTIVO_INTERNO = "MOTIVO-INTERNO-NAO-VAZAR-123";

    await caso("HTTP: /plataforma sem sessão vai para /login; contratante (administrador) recebe 404; desenvolvedor abre", async () => {
      const anon = await get("/plataforma");
      assert.equal(anon.status, 307);
      assert.match(anon.headers.get("location") || "", /\/login$/);
      const comoAdmin = await get("/plataforma", cookieDe(sede, adminSede.id));
      assert.equal(comoAdmin.status, 404, "invisível ao contratante");
      const html404 = await comoAdmin.text();
      assert.ok(!/MRR|Vencido em risco|Modo demonstração/.test(html404), "nada da área técnica no 404");
      const comoDev = await get("/plataforma", cookieDe(sede, dev.id));
      assert.equal(comoDev.status, 200);
      const html = await comoDev.text();
      assert.match(html, /MRR/);
      assert.match(html, /Para agir hoje/, "visão geral abre com a fila do dia");
      assert.match(html, /Atrasos e demonstração/, "aba com as tabelas de atraso e modo demonstração");
      assert.match(html, /Financeiro e bloqueios/, "grupo no menu do desenvolvedor");
      for (const segredo of ["SEGREDO-XYZ-123", "SERIAL-SECRETO", "SEGREDO-D"]) assert.ok(!html.includes(segredo), `vazou no HTML: ${segredo}`);
      const menuAdmin = await (await get("/produtos", cookieDe(sede, adminSede.id))).text();
      assert.ok(!menuAdmin.includes("Financeiro e bloqueios"), "menu do contratante não mostra a plataforma");
    });

    await caso("HTTP: empresa bloqueada → /painel e /pdv vão para /bloqueio; /bloqueio mostra o aviso sem o motivo interno; desbloqueio reabre", async () => {
      const cli = await novaEmpresa("TESTE PLAT CLIENTE BLOQUEADO");
      const admCli = await novoUsuario(cli, "administrador", "Adm Cliente HTTP");
      const ck = cookieDe(cli, admCli.id);
      assert.equal((await get("/produtos", ck)).status, 200);
      assert.equal((await get("/pdv", ck)).status, 200);

      await entrarComo(sede, dev);
      const bq = await acoes.bloquearEmpresa({ empresaId: cli, motivo: MOTIVO_INTERNO });
      assert.equal(bq.ok, true, bq.erro);

      for (const rota of ["/produtos", "/pdv", "/caixa", "/", "/usuarios", "/plataforma"]) {
        const r = await get(rota, ck);
        assert.equal(r.status, rota === "/plataforma" ? 307 : 307, `${rota} status`);
        assert.match(r.headers.get("location") || "", /\/bloqueio$/, `${rota} → /bloqueio`);
      }
      const tela = await get("/bloqueio", ck);
      assert.equal(tela.status, 200);
      const htmlTela = await tela.text();
      assert.match(htmlTela, /Acesso suspenso por pendência financeira/);
      assert.ok(!htmlTela.includes(MOTIVO_INTERNO), "motivo interno nunca aparece para o cliente");
      assert.match(htmlTela, /Sair da conta/);

      // quem não está bloqueado não fica preso em /bloqueio
      const livre = await get("/bloqueio", cookieDe(sede, adminSede.id));
      assert.equal(livre.status, 307);
      assert.match(livre.headers.get("location") || "", /\/$/);
      assert.equal((await get("/bloqueio")).status, 307, "sem sessão → login");

      const ub = await acoes.desbloquearEmpresa({ empresaId: cli, motivo: "pagamento confirmado — teste HTTP" });
      assert.equal(ub.ok, true, ub.erro);
      assert.equal((await get("/produtos", ck)).status, 200, "reabre no desbloqueio");
      assert.equal((await get("/pdv", ck)).status, 200);
      const volta = await get("/bloqueio", ck);
      assert.equal(volta.status, 307);
    });
  }
} finally {
  try {
    for (const id of empresasCriadas) await db.delete(s.empresas).where(eq(s.empresas.id, id));
  } finally {
    await pool.end();
  }
}

console.log(`\nNKWAY plataforma: ${passou} cenários aprovados (banco local, empresas temporárias removidas).`);
