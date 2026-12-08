#!/usr/bin/env node
/**
 * NKWAY — duplicar produto (mesma ficha e mesmos parâmetros fiscais, sem estoque e sem código de
 * barras) e blindagem de escala para vários assinantes: pool de conexão limitado por instância,
 * migrações do boot com marca de versão (não repetem dezenas de DDL a cada cold start) e índices
 * por empresa nas consultas mais usadas.
 * Uso: node scripts/testar-produtos-e-escala.mjs · banco local, empresas temporárias removidas.
 */
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { randomUUID } from "node:crypto";
import ts from "typescript"; import dotenv from "dotenv"; import pg from "pg"; import { drizzle } from "drizzle-orm/node-postgres"; import { eq } from "drizzle-orm";
const require = createRequire(import.meta.url); const memo = new Map(); let db, sessao = null;
function compilar(arquivo) {
  const abs = path.resolve(arquivo); const mod = { exports: {} };
  const codigo = ts.transpileModule(fs.readFileSync(abs, "utf8"), { fileName: abs, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const importar = (n) => {
    if (n === "@/db") return { get db() { return db; } };
    if (n === "@/lib/session") return { contexto: async () => sessao };
    if (n === "next/cache") return { revalidatePath: () => {} };
    if (n.startsWith("@/") || n.startsWith(".")) { const b = n.startsWith("@/") ? path.resolve("src", n.slice(2)) : path.resolve(path.dirname(abs), n); return carregar([b, b + ".ts", b + ".tsx"].find((p) => fs.existsSync(p) && fs.statSync(p).isFile())); }
    return require(n);
  };
  new Function("module", "exports", "require", codigo)(mod, mod.exports, importar); return mod.exports;
}
function carregar(a) { const p = path.resolve(a); if (!memo.has(p)) memo.set(p, compilar(p)); return memo.get(p); }
let passou = 0; const caso = async (nome, fn) => { try { await fn(); passou++; console.log(`  ok ${nome}`); } catch (e) { console.error(`FALHA ${nome}: ${String(e?.message ?? e).slice(0, 900)}`); process.exitCode = 1; throw e; } };

const env = dotenv.parse(fs.readFileSync(".env", "utf8"));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
process.env.DATABASE_URL = url; // o módulo real de conexão lê daqui
const pool = new pg.Pool({ connectionString: url });
db = drizzle(pool);
const s = carregar("src/db/schema.ts");
const acoes = carregar("src/server/acoes/cadastros.ts");
const migracao = carregar("src/db/migracao.ts");
const { pegarPool } = carregar("src/db/index.ts");
const poolDoApp = pegarPool();

const A = randomUUID(), B = randomUUID();
const adm = randomUUID(), vend = randomUUID();
try {
  await db.insert(s.empresas).values([
    { id: A, nome: "Fixture Duplicar A", cnpj: "00000000000000", plano: "loja_mais", regime: "simples" },
    { id: B, nome: "Fixture Duplicar B", cnpj: "00000000000000", plano: "loja_mais", regime: "simples" },
  ]);
  await db.insert(s.usuarios).values([
    { id: adm, empresaId: A, nome: "Admin Duplicar", email: `${adm}@t.invalid`, senhaHash: "x", papel: "administrador", ativo: true },
    { id: vend, empresaId: A, nome: "Vendedor Duplicar", email: `${vend}@t.invalid`, senhaHash: "x", papel: "vendedor", ativo: true },
  ]);
  const [empresa] = await db.select().from(s.empresas).where(eq(s.empresas.id, A));
  sessao = { empresaId: A, empresa, usuario: { id: adm, nome: "Admin Duplicar", papel: "administrador" } };
  const [origem] = await db
    .insert(s.produtos)
    .values({ empresaId: A, nome: "Arroz Tipo 1", sku: "ARROZ-1", gtin: "7891234567895", categoria: "Mercearia", marca: "Boa", unidade: "KG", custo: 4.5, preco: 6.79, estoque: 30, estoqueMin: 5, pesavel: true, ativo: true, ncm: "10063021", cest: "2800700", lote: "L-1", validade: "2027-01-01", localizacao: "Corredor 2", cfop: "5102", csosn: "102", icmsAliq: 18, pisAliq: 1.65, cofinsAliq: 7.6, ibsAliq: 0.1, cbsAliq: 0.9 })
    .returning();
  await db.insert(s.produtoTributacoes).values({ empresaId: A, produtoId: origem.id, perfilId: null, dados: { cfop: "5102", csosn: "102", tipoIcms: "csosn" } });

  await caso("duplicar: mesma ficha e mesmos parâmetros fiscais, sem estoque, sem GTIN e com código interno numérico próprio", async () => {
    const r = await acoes.duplicarProduto(origem.id);
    assert.equal(r.ok, true, r.erro);
    const [copia] = await db.select().from(s.produtos).where(eq(s.produtos.id, r.id));
    assert.equal(copia.nome, "Arroz Tipo 1 (cópia)");
    assert.equal(copia.sku, "1");
    assert.match(copia.sku, /^[0-9]+$/);
    assert.equal(copia.gtin, "SEM GTIN");
    assert.equal(copia.estoque, 0);
    assert.equal(copia.lote, "");
    assert.equal(copia.validade, null);
    assert.equal(copia.ativo, true);
    assert.equal(copia.custo, 4.5);
    assert.equal(copia.preco, 6.79);
    assert.equal(copia.unidade, "KG");
    assert.equal(copia.categoria, "Mercearia");
    assert.equal(copia.marca, "Boa");
    assert.equal(copia.pesavel, true);
    assert.equal(copia.estoqueMin, 5);
    assert.equal(copia.localizacao, "Corredor 2");
    assert.equal(copia.ncm, "10063021");
    assert.equal(copia.cest, "2800700");
    assert.equal(copia.cfop, "5102");
    assert.equal(copia.csosn, "102");
    assert.equal(copia.icmsAliq, 18);
    const [complemento] = await db.select().from(s.produtoTributacoes).where(eq(s.produtoTributacoes.produtoId, copia.id));
    assert.deepEqual(complemento.dados, { cfop: "5102", csosn: "102", tipoIcms: "csosn" });
    const [auditoria] = await db.select().from(s.auditorias).where(eq(s.auditorias.registroId, copia.id));
    assert.equal(auditoria.acao, "produto.duplicar");
    const [depois] = await db.select().from(s.produtos).where(eq(s.produtos.id, origem.id));
    assert.equal(depois.estoque, 30);
    assert.equal(depois.gtin, "7891234567895");
  });

  await caso("duplicar de novo: código interno numérico sequencial e único, devolvendo id, sku e nome para abrir a edição", async () => {
    const r = await acoes.duplicarProduto(origem.id);
    assert.equal(r.ok, true, r.erro);
    assert.equal(r.sku, "2");
    assert.equal(r.nome, "Arroz Tipo 1 (cópia)");
    const [copia] = await db.select().from(s.produtos).where(eq(s.produtos.id, r.id));
    assert.equal(copia.sku, "2");
  });

  await caso("cadastro novo: código interno numérico automático e imutável na edição (chave única)", async () => {
    const novo = await acoes.salvarProduto({
      nome: "Feijão Carioca 1KG",
      sku: "TEXTO-IGNORADO",
      gtin: "SEM GTIN",
      categoria: "Mercearia",
      marca: "Boa",
      unidade: "KG",
      custo: 5,
      preco: 8.5,
      estoque: 10,
      estoqueMin: 2,
      pesavel: false,
      ativo: true,
      ncm: "07133399",
      cfop: "5102",
      csosn: "102",
      icmsAliq: 7,
    });
    assert.equal(novo.ok, true, novo.erro);
    const [criado] = await db.select().from(s.produtos).where(eq(s.produtos.id, novo.id));
    assert.equal(criado.sku, "3");
    assert.match(criado.sku, /^[0-9]+$/);
    // tentar alterar o código interno na edição: deve manter o código original imutável ("3")
    const editado = await acoes.salvarProduto({
      id: criado.id,
      nome: "Feijão Carioca 1KG Especial",
      sku: "999999",
      gtin: "SEM GTIN",
      categoria: "Mercearia",
      marca: "Boa",
      unidade: "KG",
      custo: 5.5,
      preco: 9.2,
      estoque: 12,
      estoqueMin: 2,
      pesavel: false,
      ativo: true,
      ncm: "07133399",
      cfop: "5102",
      csosn: "102",
      icmsAliq: 7,
    });
    assert.equal(editado.ok, true, editado.erro);
    const [aposEdicao] = await db.select().from(s.produtos).where(eq(s.produtos.id, criado.id));
    assert.equal(aposEdicao.sku, "3", "código interno é chave imutável e não pode ser alterado na edição");
    assert.equal(aposEdicao.nome, "FEIJÃO CARIOCA 1KG ESPECIAL");
    assert.equal(Number(aposEdicao.estoque), 12, "estoque pode ser editado tanto no cadastro quanto na alteração");
    // CFOP e CSOSN/CST fora do tamanho/tipo oficial são recusados no servidor
    const cfopInvalido = await acoes.salvarProduto({
      id: criado.id,
      nome: "Feijão Carioca 1KG Especial",
      sku: "3",
      gtin: "SEM GTIN",
      categoria: "Mercearia",
      marca: "Boa",
      unidade: "KG",
      custo: 5.5,
      preco: 9.2,
      estoque: 12,
      estoqueMin: 2,
      pesavel: false,
      ativo: true,
      ncm: "07133399",
      cfop: "51A",
      csosn: "102",
      icmsAliq: 7,
    });
    assert.equal(cfopInvalido.ok, false);
    assert.match(cfopInvalido.erro, /CFOP.*4 dígitos/i);
    const csosnInvalido = await acoes.salvarProduto({
      id: criado.id,
      nome: "Feijão Carioca 1KG Especial",
      sku: "3",
      gtin: "SEM GTIN",
      categoria: "Mercearia",
      marca: "Boa",
      unidade: "KG",
      custo: 5.5,
      preco: 9.2,
      estoque: 12,
      estoqueMin: 2,
      pesavel: false,
      ativo: true,
      ncm: "07133399",
      cfop: "5102",
      csosn: "1",
      icmsAliq: 7,
    });
    assert.equal(csosnInvalido.ok, false);
    assert.match(csosnInvalido.erro, /CSOSN\/CST.*2 ou 3 dígitos/i);
  });

  await caso("tela de produtos: margem/markup reativos, duplicar abre edição, estoque editável e máscaras fiscais", async () => {
    const view = fs.readFileSync("src/views/Produtos.tsx", "utf8");
    const ncmComp = fs.readFileSync("src/components/ConsultaNcm.tsx", "utf8");
    const cestComp = fs.readFileSync("src/components/ConsultaCest.tsx", "utf8");
    assert.doesNotMatch(view, /disabled=\{!!editando\.id\}/, "campo estoque não deve ficar desabilitado na edição");
    assert.match(view, /duplicarProduto\(p\.id\)[\s\S]{0,600}setEditando\(\{/, "duplicar produto abre imediatamente o modal de edição");
    assert.match(view, /novoPreco[\s\S]{0,250}setMarkupSugerido/, "alterar o preço de venda recalcula o markup");
    assert.match(view, /novoCusto[\s\S]{0,350}setMarkupSugerido/, "alterar o custo recalcula o markup");
    assert.match(ncmComp, /maxLength=\{8\}/, "NCM limitado a 8 dígitos");
    assert.match(cestComp, /maxLength=\{7\}/, "CEST limitado a 7 dígitos");
  });

  await caso("isolamento e permissão: produto de outra empresa e perfil sem acesso são recusados", async () => {
    const [outro] = await db.insert(s.produtos).values({ empresaId: B, nome: "De outra empresa", sku: "B-1" }).returning();
    const r = await acoes.duplicarProduto(outro.id);
    assert.equal(r.ok, false);
    assert.match(r.erro, /não encontrado/i);
    sessao = { empresaId: A, empresa, usuario: { id: vend, nome: "Vendedor Duplicar", papel: "vendedor" } };
    const negado = await acoes.duplicarProduto(origem.id);
    assert.equal(negado.ok, false);
    sessao = { empresaId: A, empresa, usuario: { id: adm, nome: "Admin Duplicar", papel: "administrador" } };
  });

  await caso("escala: pool com poucas conexões por instância e tempo limite de conexão e de consulta", async () => {
    const opcoes = poolDoApp.options;
    assert.ok(opcoes.max >= 1 && opcoes.max <= 10, `max=${opcoes.max}`);
    assert.ok(opcoes.connectionTimeoutMillis > 0, "connectionTimeoutMillis");
    assert.ok(opcoes.statement_timeout > 0, "statement_timeout");
    assert.ok(opcoes.idleTimeoutMillis > 0, "idleTimeoutMillis");
  });

  await caso("escala: migrações do boot têm marca de versão e não repetem o DDL quando ela já está gravada", async () => {
    await migracao.garantirMigracoesNk();
    const antes = (await pool.query("select valor, atualizado_em from nk_manutencao where chave = 'migracoes_nk'")).rows[0];
    assert.ok(antes, "marca de versão gravada");
    memo.delete(path.resolve("src/db/migracao.ts")); // módulo novo: zera o memo interno de "já aplicado"
    const novoModulo = carregar("src/db/migracao.ts");
    await novoModulo.garantirMigracoesNk();
    const depois = (await pool.query("select valor, atualizado_em from nk_manutencao where chave = 'migracoes_nk'")).rows[0];
    assert.equal(depois.valor, antes.valor);
    assert.equal(new Date(depois.atualizado_em).getTime(), new Date(antes.atualizado_em).getTime(), "com a marca presente, nenhum DDL é reexecutado");
  });

  await caso("escala: índices por empresa nas consultas mais usadas (sync por delta e resumo por período)", async () => {
    const r = await pool.query("select indexname from pg_indexes where schemaname = 'public' and indexname in ('nk_produto_empresa_atualizado_idx', 'nk_venda_empresa_data_idx')");
    assert.equal(r.rows.length, 2, JSON.stringify(r.rows));
  });
} finally {
  try { await db.delete(s.empresas).where(eq(s.empresas.id, A)); await db.delete(s.empresas).where(eq(s.empresas.id, B)); } finally { await pool.end(); await poolDoApp.end().catch(() => undefined); }
}
console.log(`\nNKWAY produtos e escala: ${passou} cenários aprovados (empresas temporárias removidas).`);
