#!/usr/bin/env node
/**
 * Menu lateral × Configurações: "Assinatura e plano" e "Tributação de produtos" saem do menu lateral e ficam em
 * Configurações (aba Assinatura; aba Fiscal e certificado → cartão da tributação). As rotas continuam existindo.
 *
 * Camadas: (1) regras puras da aba inicial · (2) fiação do código · (3) HTML real por perfil na prévia, se estiver no ar
 * (empresa temporária, removida no fim). Uso: node scripts/testar-menu-config.mjs [--http]
 * Variáveis: PORTA (3000) ou BASE; SEM_HTTP=1 pula o HTTP.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import ts from "typescript";
import dotenv from "dotenv";
import pg from "pg";

const EXIGE_HTTP = process.argv.includes("--http");
const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORTA || 3000}`;
const SEGREDO = process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";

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

function carregarPuro(arq) {
  const codigo = ts.transpileModule(ler(arq), { fileName: arq, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const mod = { exports: {} };
  new Function("module", "exports", codigo)(mod, mod.exports);
  return mod.exports;
}

const cfg = carregarPuro("src/lib/configAbas.ts");

/* ================================================================== 1. regras puras */

await caso("abas de Configurações: lista fixa e atalho do plano apontando para a aba certa", () => {
  assert.deepEqual([...cfg.ABAS_CONFIG], ["empresa", "pdv", "fiscal", "plano", "equipe", "ambiente"]);
  assert.equal(cfg.HREF_ASSINATURA_CONFIG, "/config?aba=plano");
  assert.equal(cfg.abaPadraoConfig(true), "empresa");
  assert.equal(cfg.abaPadraoConfig(false), "equipe");
});

await caso("aba inicial: aceita só id da lista (sem maiúsculas/espaços); lixo, script e vazio voltam ao padrão do perfil", () => {
  for (const id of cfg.ABAS_CONFIG) {
    assert.equal(cfg.abaInicialConfig(id, true), id, id);
    assert.equal(cfg.abaInicialConfig(id, false), id, `${id} (sem permissão também abre a aba pedida)`);
  }
  assert.equal(cfg.abaInicialConfig("  PLANO ", false), "plano");
  assert.equal(cfg.abaInicialConfig(["fiscal", "plano"], true), "fiscal", "?aba=a&aba=b usa a primeira");
  for (const ruim of [undefined, null, "", "   ", "inexistente", "plano;fiscal", "../../etc", "<script>alert(1)</script>", "plano\u0000", 42, {}, [], [""], true]) {
    assert.equal(cfg.abaInicialConfig(ruim, true), "empresa", `ruim ${JSON.stringify(ruim)} (admin)`);
    assert.equal(cfg.abaInicialConfig(ruim, false), "equipe", `ruim ${JSON.stringify(ruim)} (sem permissão)`);
  }
});

await caso("aba pedida válida: só quando a URL trouxe um id da lista (é o que decide trocar de aba ao navegar)", () => {
  assert.equal(cfg.abaPedidaValida("plano"), true);
  assert.equal(cfg.abaPedidaValida(" Fiscal "), true);
  assert.equal(cfg.abaPedidaValida(["equipe"]), true);
  for (const ruim of [undefined, null, "", "x", "plano,fiscal", 7, []]) assert.equal(cfg.abaPedidaValida(ruim), false, JSON.stringify(ruim));
});

/* ================================================================== 2. fiação do código */

await caso("menu lateral: os dois itens saíram dos grupos, o selo e o aviso de teste levam à aba Assinatura de Configurações", () => {
  const shell = ler("src/components/shell.tsx");
  const codigo = semComentarios(shell);
  const grupos = codigo.slice(codigo.indexOf("const GRUPOS"), codigo.indexOf("const GRUPO_PLATAFORMA"));
  assert.ok(grupos.length > 500, "bloco GRUPOS localizado");
  for (const proibido of ['href: "/assinatura"', 'href: "/config/fiscal/produtos"', "Assinatura e plano", "Tributação de produtos"]) {
    assert.ok(!grupos.includes(proibido), `o menu ainda lista: ${proibido}`);
  }
  for (const mantido of ['href: "/emissor"', 'href: "/dfe"', 'href: "/transporte"', 'href: "/financeiro"', 'href: "/config"', 'href: "/prontidao"', 'href: "/migracao"', 'href: "/relatorios"', 'href: "/usuarios"']) {
    assert.ok(grupos.includes(mantido), `o menu perdeu: ${mantido}`);
  }
  assert.equal((codigo.match(/href=\{HREF_ASSINATURA_CONFIG\}/g) ?? []).length, 2, "selo do plano e aviso de teste");
  assert.ok(!/href="\/assinatura"/.test(codigo), "nenhum link direto para /assinatura no Shell");
  assert.match(codigo, /import \{ HREF_ASSINATURA_CONFIG \} from "@\/lib\/configAbas"/);
});

await caso("Configurações fica destacada em /config/*, incluindo a tributação, e em /assinatura (sem item próprio no menu)", () => {
  const shell = semComentarios(ler("src/components/shell.tsx"));
  const m = /if \(href === "\/config"\) return ([^;]+);/.exec(shell);
  assert.ok(m, "regra de destaque de /config encontrada");
  const regra = m[1];
  for (const trecho of ['pathname === "/config"', 'pathname.startsWith("/config/")', 'pathname === "/assinatura"', 'pathname.startsWith("/assinatura/")']) assert.ok(regra.includes(trecho), `falta: ${trecho}`);
  assert.ok(!regra.includes("!pathname.startsWith"), "a exclusão antiga de /config/fiscal/produtos foi removida");
  // a mesma regra, executada
  const ativo = (pathname) => new Function("pathname", `return ${regra};`)(pathname);
  for (const sim of ["/config", "/config/fiscal/produtos", "/config/fiscal/produtos/", "/assinatura", "/assinatura/x"]) assert.equal(ativo(sim), true, sim);
  for (const nao of ["/", "/caixa", "/produtos", "/configuracao", "/assinaturas-antigas", "/prontidao"]) assert.equal(ativo(nao), false, nao);
});

await caso("Configurações: aba Assinatura e cartão da Tributação de produtos (só config.gerenciar) existem; ids das abas = lista do módulo", () => {
  const view = ler("src/views/Config.tsx");
  const codigo = semComentarios(view);
  const ids = [...codigo.matchAll(/\{ id: "([a-z]+)", rotulo: "[^"]+"(?:, contagem: [^}]+)? \}/g)].map((m) => m[1]);
  assert.deepEqual(ids, [...cfg.ABAS_CONFIG], "abas na ordem do módulo");
  assert.match(codigo, /\{ id: "plano", rotulo: "Assinatura" \}/);
  assert.match(codigo, /aba === "plano" && \(\s*<PainelAssinatura/);
  assert.match(codigo, /podeConfig && <Card[\s\S]{0,400}Tributação de produtos[\s\S]{0,500}href="\/config\/fiscal\/produtos"/);
  assert.match(codigo, /abaInicialConfig\(abaInicial, podeConfig\)/);
  assert.match(codigo, /abaPedidaValida\(abaInicial\)/);
  const pagina = semComentarios(ler("src/app/(painel)/config/page.tsx"));
  assert.match(pagina, /searchParams: Promise</);
  assert.match(pagina, /abaInicial=\{Array\.isArray\(aba\) \? aba\[0\] : aba\}/);
});

await caso("as rotas continuam existindo (bookmarks, retorno do pagamento e atalhos do Produtos) e nada de permissão foi alterado", () => {
  for (const arq of ["src/app/(painel)/assinatura/page.tsx", "src/app/(painel)/config/fiscal/produtos/page.tsx", "src/app/(painel)/config/page.tsx"]) assert.ok(fs.existsSync(arq), arq);
  const produtos = ler("src/views/Produtos.tsx");
  assert.match(produtos, /href=\{`\/config\/fiscal\/produtos\?produto=/, "atalho 'Parametrizar impostos' do cadastro de produtos preservado");
  const perm = ler("src/lib/permissoes.ts");
  assert.match(perm, /"config\.gerenciar"/);
});

/* ================================================================== 3. HTML real por perfil */

const env = dotenv.parse(fs.readFileSync(".env", "utf8"));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
const locais = ["localhost", "127.0.0.1", "::1", "[::1]"];

const servidorNoAr = process.env.SEM_HTTP ? false : await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok).catch(() => false);
if (!servidorNoAr) {
  if (EXIGE_HTTP) {
    console.error(`FALHA prévia fora do ar em ${BASE} (rode build_and_start)`);
    process.exitCode = 1;
  } else {
    console.log(`  -- HTTP pulado (prévia fora do ar em ${BASE})`);
  }
} else {
  if (!url || !locais.includes(new URL(url).hostname)) throw new Error("Teste permitido somente em banco local.");
  const pool = new pg.Pool({ connectionString: url });
  const empresa = randomUUID();
  const hash = (senha) => {
    const salt = randomBytes(16).toString("hex");
    return `v1.${salt}.${createHmac("sha256", `${salt}:${SEGREDO}`).update(senha).digest("hex")}`;
  };
  const usuarios = {};
  try {
    await pool.query("insert into nk_empresa (id, nome, cnpj, plano) values ($1,'TESTE MENUCFG',$2,'me')", [empresa, String(Math.floor(Math.random() * 1e14)).padStart(14, "0")]);
    for (const papel of ["administrador", "gerente", "operador", "vendedor"]) {
      const id = randomUUID();
      await pool.query("insert into nk_usuario (id, empresa_id, nome, email, senha_hash, papel, ativo) values ($1,$2,$3,$4,$5,$6,true)", [id, empresa, `Teste ${papel}`, `${id}@teste.invalid`, hash("SenhaQualquer123"), papel]);
      const p = Buffer.from(JSON.stringify({ empresaId: empresa, usuarioId: id, iat: Date.now() })).toString("base64url");
      usuarios[papel] = `nkway.sessao=${p}.${createHmac("sha256", SEGREDO).update(p).digest("base64url")}`;
    }
    const pagina = async (rota, papel) => {
      const r = await fetch(`${BASE}${rota}`, { headers: { cookie: usuarios[papel] }, redirect: "manual" });
      return { status: r.status, html: r.status === 200 ? await r.text() : "", local: r.headers.get("location") || "" };
    };
    const ancoras = (html) => [...html.matchAll(/<a\b[^>]*>/g)].map((m) => ({ tag: m[0], href: (/href="([^"]*)"/.exec(m[0]) ?? [])[1] ?? "" }));
    const temLink = (html, href) => ancoras(html).some((a) => a.href === href);
    const ativoEm = (html, href) => ancoras(html).some((a) => a.href === href && /aria-current="page"/.test(a.tag));
    const PAPEIS = ["administrador", "gerente", "operador", "vendedor"];

    await caso("HTTP · menu lateral de todos os perfis: sem 'Assinatura e plano' e sem 'Tributação de produtos'; Configurações e o selo do plano presentes", async () => {
      for (const papel of PAPEIS) {
        const { status, html } = await pagina("/estoque", papel);
        assert.equal(status, 200, `${papel}: /estoque`);
        for (const t of ["Assinatura e plano", "Tributação de produtos", "Perfis, CST, CFOP"]) assert.ok(!html.includes(t), `${papel}: o menu ainda mostra "${t}"`);
        assert.ok(!temLink(html, "/assinatura"), `${papel}: link direto para /assinatura`);
        assert.ok(!ancoras(html).some((a) => a.href.startsWith("/config/fiscal/produtos")), `${papel}: link para a tributação no menu`);
        assert.ok(temLink(html, "/config"), `${papel}: o item Configurações some`);
        assert.ok(temLink(html, "/config?aba=plano"), `${papel}: o selo do plano deve levar à aba Assinatura`);
      }
    });

    await caso("HTTP · o resto do menu não mudou: grupo Fiscal mantém Emissor, DF-e e MDF-e; Financeiro some só para quem não tem financeiro.gerenciar", async () => {
      const adm = (await pagina("/estoque", "administrador")).html;
      for (const t of ["Emissor SEFAZ", "DF-e e Certificado A1", "MDF-e", "Contas e fluxo de caixa", "Central de prontidão", "Migração do legado", "Auditoria de Caixa"]) assert.ok(adm.includes(t), `administrador perdeu "${t}"`);
      assert.ok(/>Financeiro</.test(adm) && />Fiscal</.test(adm));
      const ger = (await pagina("/estoque", "gerente")).html;
      assert.ok(ger.includes("Contas e fluxo de caixa") && />Financeiro</.test(ger));
      for (const papel of ["operador", "vendedor"]) {
        const html = (await pagina("/estoque", papel)).html;
        assert.ok(!html.includes("Contas e fluxo de caixa"), `${papel}: Contas e fluxo de caixa`);
        assert.ok(!/>Financeiro</.test(html), `${papel}: o grupo Financeiro ficaria vazio e deve sumir`);
        assert.ok(html.includes("Configurações"), `${papel}: Configurações`);
      }
    });

    await caso("HTTP · item Configurações destacado em /config, /config/fiscal/produtos e /assinatura (nenhum outro item destacado como se fosse um deles)", async () => {
      for (const rota of ["/config", "/config/fiscal/produtos", "/assinatura"]) {
        const { status, html } = await pagina(rota, "administrador");
        assert.equal(status, 200, rota);
        assert.ok(ativoEm(html, "/config"), `${rota}: Configurações não ficou destacada`);
        assert.ok(!ativoEm(html, "/financeiro") && !ativoEm(html, "/emissor"), `${rota}: destaque no item errado`);
      }
      const fora = (await pagina("/estoque", "administrador")).html;
      assert.ok(!ativoEm(fora, "/config"), "em /estoque Configurações não deve estar destacada");
      assert.ok(ativoEm(fora, "/estoque"));
    });

    await caso("HTTP · /config?aba=plano abre direto a aba Assinatura para todos os perfis; sem aba ou com aba inválida mantém o padrão do perfil", async () => {
      // texto do painel de assinatura que aparece na aba (o título "Assinatura e faturamento por CNPJ" é só da página avulsa /assinatura)
      const MARCA_ASSINATURA = "Planos NKWAY por porte";
      for (const papel of PAPEIS) {
        const { status, html } = await pagina("/config?aba=plano", papel);
        assert.equal(status, 200, papel);
        assert.ok(html.includes(MARCA_ASSINATURA), `${papel}: aba Assinatura não abriu`);
      }
      const padraoAdm = (await pagina("/config", "administrador")).html;
      assert.ok(padraoAdm.includes("Cadastro da empresa") && !padraoAdm.includes(MARCA_ASSINATURA), "admin sem ?aba= abre em Empresa");
      for (const lixo of ["/config?aba=inexistente", "/config?aba=%3Cscript%3E", "/config?aba=", "/config?aba=plano;fiscal"]) {
        const h = (await pagina(lixo, "administrador")).html;
        assert.ok(h.includes("Cadastro da empresa") && !h.includes(MARCA_ASSINATURA), `${lixo}: voltou ao padrão?`);
        assert.ok(!h.includes("<script>alert"), `${lixo}: nada de HTML injetado`);
      }
      const padraoOp = (await pagina("/config", "operador")).html;
      assert.ok(!padraoOp.includes(MARCA_ASSINATURA), "operador sem ?aba= abre em Equipe, não em Assinatura");
    });

    await caso("HTTP · Tributação de produtos em Configurações (aba Fiscal): cartão só para quem tem config.gerenciar; a rota segue protegida", async () => {
      const adm = await pagina("/config?aba=fiscal", "administrador");
      assert.ok(adm.html.includes("Tributação de produtos") && adm.html.includes("Abrir parametrização fiscal"), "administrador vê o cartão");
      assert.ok(temLink(adm.html, "/config/fiscal/produtos"), "o cartão leva à parametrização");
      for (const papel of ["gerente", "operador", "vendedor"]) {
        const r = await pagina("/config?aba=fiscal", papel);
        assert.equal(r.status, 200, papel);
        assert.ok(!r.html.includes("Abrir parametrização fiscal"), `${papel}: não deve ver o cartão da tributação`);
        assert.ok(!temLink(r.html, "/config/fiscal/produtos"), `${papel}: nenhum link para a tributação`);
      }
      assert.equal((await pagina("/config/fiscal/produtos", "administrador")).status, 200);
      const anon = await fetch(`${BASE}/config/fiscal/produtos`, { redirect: "manual" });
      assert.equal(anon.status, 307);
      assert.match(anon.headers.get("location") || "", /\/login$/);
      const anonAss = await fetch(`${BASE}/assinatura`, { redirect: "manual" });
      assert.equal(anonAss.status, 307, "/assinatura sem sessão vai ao login");
    });

    await caso("HTTP · o aviso de teste do topo também leva à aba Assinatura (quando a empresa está em teste)", async () => {
      await pool.query("update nk_empresa set trial_until = now() + interval '5 days' where id = $1", [empresa]);
      const { html } = await pagina("/estoque", "administrador");
      assert.ok(/Trial: \d+ dia/.test(html), "aviso de teste aparece");
      const ancoraTrial = ancoras(html).filter((a) => a.href === "/config?aba=plano");
      assert.ok(ancoraTrial.length >= 2, "selo do plano e aviso de teste apontam para a aba Assinatura");
      assert.ok(!temLink(html, "/assinatura"));
    });
  } finally {
    try {
      await pool.query("delete from nk_empresa where id = $1", [empresa]);
    } finally {
      await pool.end();
    }
  }
}

console.log(`\nNKWAY menu × configurações: ${passou} cenários aprovados (empresa temporária removida).`);
