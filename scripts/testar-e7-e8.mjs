#!/usr/bin/env node
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";

/** IP de teste único por requisição: bucket de rate-limit isolado (como atrás de proxy). */
const randomIP = () => `10.${randomBytes(1).readUInt8(0) % 254 + 1}.${randomBytes(1).readUInt8(0)}.${randomBytes(1).readUInt8(0)}`;
import { sql } from "drizzle-orm";
import { db, pegarPool } from "../src/db/index.ts";
const base = process.env.BASE_URL || process.argv[2] || "http://127.0.0.1:3000";
const url = new URL(base);
if (!["127.0.0.1", "localhost"].includes(url.hostname) && process.env.NKWAY_PERMITIR_SUITE_REMOTA !== "1") throw new Error("Suíte com escrita permitida somente em localhost; use NKWAY_PERMITIR_SUITE_REMOTA=1 explicitamente.");
let empresaId = ""; let empresaSpId = ""; let empresaPfId = ""; let token = ""; let tokenPf = ""; let precoId = ""; let assinaturaId = ""; let pass = 0;
const email = `e7-${randomUUID().slice(0, 8)}@teste.nkway.invalid`;
const senha = "TesteE7!123";
function cnpj(base) { const b = base.padEnd(12, "0").slice(0, 12); const dv = v => { let p=v.length-7,s=0; for(const n of v){s+=Number(n)*p--;if(p<2)p=9;}const r=s%11;return r<2?0:11-r; }; const d=dv(b); return `${b}${d}${dv(`${b}${d}`)}`; }
/** CPF válido (11 dígitos) a partir de uma base de 9 dígitos. */
function cpf(base9) { const b = base9.padEnd(9, "0").slice(0, 9); const dv = v => { let s = 0; for (let i = 0; i < v.length; i++) s += Number(v[i]) * (v.length + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; }; const d1 = dv(b); return `${b}${d1}${dv(`${b}${d1}`)}`; }
const documento = cnpj(String(Date.now()).slice(-12));
const documentoPf = cpf(String(Date.now()).slice(-9));
/** "Pix copia e cola" (BR Code EMV) com CRC-16 válido, para conferir o que o sync entrega ao app. */
function pixValido() {
  const tlv = (id, v) => `${id}${String(v.length).padStart(2, "0")}${v}`;
  const corpo = `000201${tlv("26", tlv("00", "br.gov.bcb.pix") + tlv("01", "teste@nkway.com.br"))}${tlv("52", "0000")}${tlv("53", "986")}${tlv("54", "10.00")}${tlv("58", "BR")}${tlv("59", "NKWAY TESTE")}${tlv("60", "SAO PAULO")}${tlv("62", tlv("05", "E7TESTE"))}6304`;
  let crc = 0xffff;
  for (let i = 0; i < corpo.length; i++) { crc ^= corpo.charCodeAt(i) << 8; for (let b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return `${corpo}${crc.toString(16).toUpperCase().padStart(4, "0")}`;
}
async function req(path, body, bearer) { const r = await fetch(`${base}${path}`, { method: body === undefined ? "GET" : "POST", headers: { "X-Forwarded-For": randomIP(), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }); const json = await r.json().catch(() => ({})); return { status: r.status, json }; }
async function caso(nome, fn) { await fn(); pass++; console.log(`  ok ${nome}`); }
try {
  await caso("health 200", async () => assert.equal((await req("/api/health")).status, 200));
  await caso("versão expõe preço vigente", async () => { const r=await req("/api/versao"); assert.equal(r.status,200); assert.equal(r.json.precificacao.vigente.planoId,"app"); assert.ok(r.json.precificacao.vigente.valor>0); precoId=r.json.precificacao.vigente.precoId; });
  await caso("área técnica pública mostra login", async () => assert.equal((await fetch(`${base}/tecnica`)).status,200));
  await caso("área técnica sem cookie é 401", async () => assert.equal((await req("/api/tecnica/precos")).status,401));
  await caso("cadastro JSON inválido", async () => { const r=await fetch(`${base}/api/mobile/cadastro`,{method:"POST",headers:{ "X-Forwarded-For": randomIP(),"Content-Type":"application/json"},body:"{"}); assert.equal(r.status,400); assert.equal((await r.json()).ok,false); });
  await caso("CNPJ inválido recusado", async () => assert.equal((await req("/api/mobile/cadastro",{empresa:"Loja Teste",nome:"Teste",email,senha,cnpj:"11111111111111"})).status,400));
  await caso("e-mail inválido recusado", async () => assert.equal((await req("/api/mobile/cadastro",{empresa:"Loja Teste",nome:"Teste",email:"invalido",senha,cnpj:documento})).status,400));
  await caso("telefone inválido recusado", async () => assert.equal((await req("/api/mobile/cadastro",{empresa:"Loja Teste",nome:"Teste",email,senha,cnpj:documento,telefone:"123"})).status,400));
  await caso("cadastro cria empresa e usuário", async () => { const r=await req("/api/mobile/cadastro",{empresa:"Loja E7 Teste",nome:"Teste E7",email,senha,cnpj:documento,telefone:"69999991234",uf:"RO"}); assert.equal(r.status,201); empresaId=r.json.empresa.id; token=r.json.token; assert.ok(token); });
  await caso("cadastro devolve bearer de 12h", async () => { const r=await req("/api/mobile/sessao",undefined,token); assert.equal(r.status,200); assert.equal(r.json.usuario.email,email); });
  await caso("sessão expõe trial D1", async () => { const r=await req("/api/mobile/sessao",undefined,token); assert.equal(r.json.acesso.nivel,"trial"); assert.ok(r.json.acesso.diasRestantes>=13); });
  await caso("login scrypt funciona", async () => { const r=await req("/api/mobile/entrar",{email,senha}); assert.equal(r.status,200); assert.ok(r.json.token); });
  await caso("e-mail duplicado é 400", async () => assert.equal((await req("/api/mobile/cadastro",{empresa:"Outra Loja",nome:"Teste",email,senha,cnpj:cnpj(String(Date.now()-1).slice(-12))})).status,400));
  await caso("CNPJ duplicado é 400", async () => assert.equal((await req("/api/mobile/cadastro",{empresa:"Outra Loja",nome:"Teste",email:`outro-${email}`,senha,cnpj:documento})).status,400));
  await caso("cadastro aceita empresa de São Paulo (27 UFs)", async () => { const r=await req("/api/mobile/cadastro",{empresa:"Loja SP Teste",nome:"Teste SP",email:`sp-${email}`,senha,cnpj:cnpj(String(Date.now()+777).slice(-12)),telefone:"11999991234",uf:"SP"}); assert.equal(r.status,201,JSON.stringify(r.json)); empresaSpId=r.json.empresa.id; assert.equal(r.json.empresa.uf,"SP"); const invalida=await req("/api/mobile/cadastro",{empresa:"Loja UF Errada",nome:"Teste",email:`xx-${email}`,senha,cnpj:cnpj(String(Date.now()+999).slice(-12)),telefone:"11999991234",uf:"XX"}); assert.equal(invalida.status,400); assert.equal(invalida.json.campo,"uf"); });
  await caso("CPF inválido recusado", async () => {
    assert.equal((await req("/api/mobile/cadastro",{empresa:"Bar Teste",nome:"Teste",email:`cpf-${email}`,senha,cnpj:"11111111111"})).status,400);
    const errado = `${documentoPf.slice(0,9)}${(Number(documentoPf[9])+1)%10}${documentoPf[10]}`;
    assert.equal((await req("/api/mobile/cadastro",{empresa:"Bar Teste",nome:"Teste",email:`cpf2-${email}`,senha,cnpj:errado})).status,400);
    assert.equal((await req("/api/mobile/cadastro",{empresa:"Bar Teste",nome:"Teste",email:`cpf3-${email}`,senha,cnpj:"1234567890"})).status,400);
  });
  await caso("cadastro com CPF cria pessoa física (201) e grava fiscal.tipoPessoa = F", async () => {
    const r=await req("/api/mobile/cadastro",{empresa:"Bar do Zé",nome:"Zé da Silva",email:`pf-${email}`,senha,cnpj:documentoPf,telefone:"69999991234",uf:"RO"});
    assert.equal(r.status,201,JSON.stringify(r.json)); empresaPfId=r.json.empresa.id; tokenPf=r.json.token; assert.ok(tokenPf);
    assert.equal(r.json.empresa.cnpj,`${documentoPf.slice(0,3)}.${documentoPf.slice(3,6)}.${documentoPf.slice(6,9)}-${documentoPf.slice(9)}`);
    assert.equal(Object.hasOwn(r.json.empresa,"fiscal"),false);
    const d=await db.execute(sql`select fiscal->>'tipoPessoa' as tipo from nk_empresa where id=${empresaPfId}::uuid`);
    assert.equal(d.rows[0].tipo,"F");
  });
  await caso("assinatura com CPF grava documento de 11 dígitos", async () => {
    const r=await req("/api/mobile/assinatura",{planoId:"app",formaPagamento:"pix",precoId},tokenPf);
    assert.equal(r.status,200,JSON.stringify(r.json));
    const d=await db.execute(sql`select cnpj, valor_ciclo from nk_assinatura where id=${r.json.assinaturaId}::uuid`);
    assert.equal(d.rows[0].cnpj,documentoPf);
    assert.equal(Number(d.rows[0].valor_ciclo),59.9);
  });
  await caso("sync entrega config.pixEstatico sanitizado (válido passa, inválido vira vazio)", async () => {
    const payload = pixValido();
    await db.execute(sql`insert into nk_pdv_config (empresa_id, dados) values (${empresaId}::uuid, ${JSON.stringify({ pixEstatico: payload })}::jsonb) on conflict (empresa_id) do update set dados = excluded.dados`);
    const y1 = await req("/api/mobile/sync?full=1", undefined, token);
    assert.equal(y1.status, 200);
    assert.equal(y1.json.config.pixEstatico, payload);
    await db.execute(sql`update nk_pdv_config set dados = ${JSON.stringify({ pixEstatico: "000201lixo" })}::jsonb where empresa_id = ${empresaId}::uuid`);
    const y2 = await req("/api/mobile/sync?full=1", undefined, token);
    assert.equal(y2.json.config.pixEstatico, "");
  });
  await caso("ponte de sessão: páginas do site abertas pelo app entram com o cookie do app (token só no corpo)", async () => {
    const getEntrarWeb = await fetch(`${base}/api/mobile/entrar-web`);
    assert.equal(getEntrarWeb.status, 405);
    const formulario = new FormData(); formulario.set("token", token); formulario.set("para", "/produtos");
    const r = await fetch(`${base}/api/mobile/entrar-web`, { method: "POST", body: formulario, redirect: "manual" });
    assert.equal(r.status, 303, JSON.stringify(await r.json().catch(() => ({}))));
    assert.equal(r.headers.get("location"), "/produtos");
    const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
    assert.match(cookie, /nkway\.sessao=/);
    const pagina = await fetch(`${base}/produtos`, { headers: { "X-Forwarded-For": randomIP(), cookie }, redirect: "manual" });
    assert.equal(pagina.status, 200, "a página abre logada, sem pedir login de novo");
    const semToken = new FormData(); semToken.set("para", "/produtos");
    assert.equal((await fetch(`${base}/api/mobile/entrar-web`, { method: "POST", body: semToken, redirect: "manual" })).status, 401);
    const tokenErrado = new FormData(); tokenErrado.set("token", "token.mentira"); tokenErrado.set("para", "/produtos");
    assert.equal((await fetch(`${base}/api/mobile/entrar-web`, { method: "POST", body: tokenErrado, redirect: "manual" })).status, 401);
    const foraDaLista = new FormData(); foraDaLista.set("token", token); foraDaLista.set("para", "/api/tecnica/precos");
    assert.equal((await fetch(`${base}/api/mobile/entrar-web`, { method: "POST", body: foraDaLista, redirect: "manual" })).status, 400);
  });
  await caso("assinatura mobile sem bearer é 401", async () => assert.equal((await req("/api/mobile/assinatura")).status,401));
  await caso("assinatura mobile expõe plano Android", async () => { const r=await req("/api/mobile/assinatura",undefined,token); assert.equal(r.status,200); assert.equal(r.json.plano.id,"app"); assert.equal(r.json.plano.valor,59.9); });
  await caso("contratação PIX grava preço travado", async () => { const r=await req("/api/mobile/assinatura",{planoId:"app",formaPagamento:"pix",precoId},token); assert.equal(r.status,200); assert.equal(r.json.valor,59.9); assinaturaId=r.json.assinaturaId; const repetida=await req("/api/mobile/assinatura",{planoId:"app",formaPagamento:"pix",precoId},token); assert.equal(repetida.json.assinaturaId,assinaturaId); assert.equal(repetida.json.duplicada,true); const d=await db.execute(sql`select valor_ciclo, preco_id, origem_valor from nk_assinatura where id=${assinaturaId}::uuid`); assert.equal(Number(d.rows[0].valor_ciclo),59.9); assert.equal(d.rows[0].preco_id,precoId); assert.equal(d.rows[0].origem_valor,"catalogo"); });
  await caso("plano inválido é 400", async () => assert.equal((await req("/api/mobile/assinatura",{planoId:"invalido"},token)).status,400));
  await caso("forma inválida é 400", async () => assert.equal((await req("/api/mobile/assinatura",{planoId:"app",formaPagamento:"dinheiro"},token)).status,400));
  await caso("preço obsoleto é 409", async () => assert.equal((await req("/api/mobile/assinatura",{planoId:"app",precoId:randomUUID()},token)).status,409));
  await caso("schema E8 tem três colunas", async () => { const r=await db.execute(sql`select count(*)::int as n from information_schema.columns where table_name='nk_assinatura' and column_name in ('preco_id','origem_valor','observacao_valor')`); assert.equal(r.rows[0].n,3); });
  await caso("catálogo E8 tem versão app", async () => { const r=await db.execute(sql`select id from nk_assinatura_preco where plano_id='app' and status='vigente'`); assert.equal(r.rows.length,1); assert.equal(r.rows[0].id,precoId); });
  await caso("correção de tabela preserva contrato", async () => { const antes=await db.execute(sql`select valor_ciclo from nk_assinatura where id=${assinaturaId}::uuid`); await assert.rejects(db.transaction(async tx => { await tx.execute(sql`update nk_assinatura_preco set status='expirado', vigencia_fim=now() where id=${precoId}::uuid`); await tx.execute(sql`insert into nk_assinatura_preco(plano_id,preco_mensal,desconto_anual_pct,status,motivo,autor) values ('app',69.90,20,'vigente','Teste de correção','suite-e7-e8')`); const depois=await tx.execute(sql`select valor_ciclo from nk_assinatura where id=${assinaturaId}::uuid`); assert.equal(Number(depois.rows[0].valor_ciclo),Number(antes.rows[0].valor_ciclo)); throw new Error("rollback-teste"); }), /rollback-teste/); const atual=await db.execute(sql`select preco_mensal from nk_assinatura_preco where id=${precoId}::uuid`); assert.equal(Number(atual.rows[0].preco_mensal),59.9); });
  await caso("D1 carência após trial", async () => { await db.execute(sql`update nk_empresa set trial_until=now()-interval '1 day' where id=${empresaId}::uuid`); const r=await req("/api/mobile/sessao",undefined,token); assert.equal(r.json.acesso.nivel,"carencia"); });
  await caso("D1 leitura após carência", async () => { await db.execute(sql`update nk_empresa set trial_until=now()-interval '4 days' where id=${empresaId}::uuid`); const r=await req("/api/mobile/sessao",undefined,token); assert.equal(r.json.acesso.nivel,"leitura"); assert.equal(r.json.somenteLeitura,true); });
  await caso("D1 bloqueio após 30 dias de leitura", async () => { await db.execute(sql`update nk_empresa set trial_until=now()-interval '34 days' where id=${empresaId}::uuid`); const r=await req("/api/mobile/sessao",undefined,token); assert.equal(r.json.acesso.nivel,"bloqueado"); assert.equal(r.json.bloqueada,true); });
  console.log(`NKWAY E7+E8: ${pass}/32 aprovados.`);
} finally { if (empresaId) await db.execute(sql`delete from nk_empresa where id=${empresaId}::uuid`); if (empresaSpId) await db.execute(sql`delete from nk_empresa where id=${empresaSpId}::uuid`); if (empresaPfId) await db.execute(sql`delete from nk_empresa where id=${empresaPfId}::uuid`); await pegarPool().end(); }
