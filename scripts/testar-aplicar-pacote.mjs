#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(raiz, 'scripts/aplicar-pacote-mobile.mjs');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'nkway-aplicador-test-'));
let pass = 0;
const caso = async (nome, fn) => { await fn(); pass++; console.log(`  ok ${nome}`); };
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
async function gravar(arquivo, conteudo) { await fs.mkdir(path.dirname(arquivo), { recursive: true }); await fs.writeFile(arquivo, conteudo); }
async function fixture(nome) {
  const base = path.join(temp, nome); const origem = path.join(base, 'pacote'); const destino = path.join(base, 'nkway');
  await gravar(path.join(destino, 'package.json'), '{"name":"nkway"}'); await fs.mkdir(path.join(destino, '.git')); await fs.mkdir(path.join(destino, 'src/app'), { recursive: true });
  return { base, origem, destino };
}
function executar(origem, destino, args = []) { return spawnSync(process.execPath, [script, '--origem', origem, '--dest', destino, '--sem-git', ...args], { encoding: 'utf8', timeout: 30000 }); }
async function pacote(origem, arquivos, hashes = true) {
  await gravar(path.join(origem, 'E7-E8-arquivos.txt'), arquivos.map(x => x[0]).join('\n') + '\n');
  for (const [rel, conteudo] of arquivos) await gravar(path.join(origem, rel), conteudo);
  if (hashes) await gravar(path.join(origem, 'E7-E8-SHA256.txt'), arquivos.map(([rel, conteudo]) => `${hash(conteudo)}  ${rel}`).join('\n') + '\n');
}
try {
  await caso('cria diretórios e copia todos os arquivos do manifesto', async () => {
    const f = await fixture('copiar'); await pacote(f.origem, [['src/app/api/mobile/cadastro/route.ts', 'cadastro'], ['src/app/api/mobile/assinatura/route.ts', 'assinatura'], ['docs/E8-publicacao.md', 'guia']]);
    const r = executar(f.origem, f.destino, ['--sim']); assert.equal(r.status, 0, r.stderr); assert.equal(await fs.readFile(path.join(f.destino, 'src/app/api/mobile/cadastro/route.ts'), 'utf8'), 'cadastro'); assert.equal(await fs.readFile(path.join(f.destino, 'src/app/api/mobile/assinatura/route.ts'), 'utf8'), 'assinatura'); assert.equal(await fs.readFile(path.join(f.destino, 'docs/E8-publicacao.md'), 'utf8'), 'guia');
  });
  await caso('simulação não cria pastas nem altera arquivos', async () => {
    const f = await fixture('simular'); await pacote(f.origem, [['src/app/api/mobile/cadastro/route.ts', 'novo']]); const r = executar(f.origem, f.destino, ['--simular']); assert.equal(r.status, 0, r.stderr); assert.equal(existsSync(path.join(f.destino, 'src/app/api')), false);
  });
  await caso('arquivos iguais são ignorados', async () => {
    const f = await fixture('iguais'); await pacote(f.origem, [['src/lib/exemplo.ts', 'igual']]); await gravar(path.join(f.destino, 'src/lib/exemplo.ts'), 'igual'); const r = executar(f.origem, f.destino, ['--sim']); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /já iguais/);
  });
  await caso('hash divergente aborta antes de qualquer cópia', async () => {
    const f = await fixture('hash'); await pacote(f.origem, [['src/lib/primeiro.ts', 'primeiro'], ['src/lib/segundo.ts', 'segundo']]); await gravar(path.join(f.origem, 'E7-E8-SHA256.txt'), `${hash('primeiro')}  src/lib/primeiro.ts\n${'0'.repeat(64)}  src/lib/segundo.ts\n`); const r = executar(f.origem, f.destino, ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /SHA-256 divergente/); assert.equal(existsSync(path.join(f.destino, 'src/lib/primeiro.ts')), false);
  });
  await caso('manifesto com path traversal é recusado', async () => {
    const f = await fixture('traversal'); await gravar(path.join(f.origem, 'E7-E8-arquivos.txt'), '../segredo.txt\n'); const r = executar(f.origem, f.destino, ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /inseguro/);
  });
  await caso('package.json, lock e .env são protegidos', async () => {
    for (const rel of ['package.json', 'package-lock.json', '.env', '.env.local', 'tsconfig.json']) { const f = await fixture(`protegido-${rel.replace(/[^a-z]/gi, '')}`); await gravar(path.join(f.origem, 'E7-E8-arquivos.txt'), `${rel}\n`); const r = executar(f.origem, f.destino, ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /protegido/); }
  });
  await caso('fonte ausente impede a cópia completa', async () => {
    const f = await fixture('ausente'); await gravar(path.join(f.origem, 'E7-E8-arquivos.txt'), 'src/lib/ausente.ts\n'); const r = executar(f.origem, f.destino, ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /fontes completos|ausente/);
  });
  await caso('hash ausente aborta quando o pacote anuncia hashes', async () => {
    const f = await fixture('hash-ausente'); await pacote(f.origem, [['src/lib/primeiro.ts', 'primeiro'], ['src/lib/segundo.ts', 'segundo']]); await gravar(path.join(f.origem, 'E7-E8-SHA256.txt'), `${hash('primeiro')}  src/lib/primeiro.ts\n`); const r = executar(f.origem, f.destino, ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /SHA-256 ausente/); assert.equal(existsSync(path.join(f.destino, 'src/lib/primeiro.ts')), false);
  });
  await caso('backup preserva o arquivo substituído', async () => {
    const f = await fixture('backup'); await pacote(f.origem, [['src/lib/exemplo.ts', 'novo']]); await gravar(path.join(f.destino, 'src/lib/exemplo.ts'), 'antigo'); const r = executar(f.origem, f.destino, ['--sim']); assert.equal(r.status, 0, r.stderr); const match = /Backup dos arquivos substituídos: (.+)/.exec(r.stdout); assert.ok(match); assert.equal(await fs.readFile(path.join(match[1].trim(), 'src/lib/exemplo.ts'), 'utf8'), 'antigo'); await fs.rm(match[1].trim(), { recursive: true, force: true });
  });
  await caso('link simbólico no destino é recusado', async () => {
    if (process.platform === 'win32') return;
    const f = await fixture('symlink'); await pacote(f.origem, [['src/lib/link/segredo.ts', 'novo']]); await fs.mkdir(path.join(f.destino, 'src/lib'), { recursive: true }); await fs.mkdir(path.join(f.base, 'fora')); await fs.symlink(path.join(f.base, 'fora'), path.join(f.destino, 'src/lib/link'), 'dir'); const r = executar(f.origem, f.destino, ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /link simbólico/); assert.equal(existsSync(path.join(f.base, 'fora/segredo.ts')), false);
  });
  await caso('arquivo com nome de Windows especial é preservado', async () => {
    const f = await fixture('nomes'); await pacote(f.origem, [['src/app/(painel)/caixa/page.tsx', 'caixa'], ['src/app/api/tecnica/reajustes/[id]/decisao/route.ts', 'decisao']]); const r = executar(f.origem, f.destino, ['--sim']); assert.equal(r.status, 0, r.stderr); assert.equal(await fs.readFile(path.join(f.destino, 'src/app/(painel)/caixa/page.tsx'), 'utf8'), 'caixa');
  });
  await caso('destino inválido é recusado', async () => {
    const f = await fixture('destino'); await pacote(f.origem, [['src/lib/exemplo.ts', 'teste']]); const r = executar(f.origem, path.join(f.base, 'inexistente'), ['--sim']); assert.notEqual(r.status, 0); assert.match(r.stderr, /Destino inválido/);
  });
  await caso('pacote E7 real é detectado e simulado', async () => {
    const f = await fixture('e7-real'); const origem = existsSync(path.join(raiz, 'downloads/E7-E8-arquivos.txt')) ? path.join(raiz, 'downloads') : raiz; const r = executar(origem, f.destino, ['--simular']); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /src\/app\/api\/mobile\/cadastro\/route\.ts/); assert.match(r.stdout, /src\/app\/api\/mobile\/assinatura\/route\.ts/); assert.match(r.stdout, /Simulação concluída/);
  });
  await caso('pacote E7 real copia todos os caminhos e preserva package.json', async () => {
    const f = await fixture('e7-copia-real'); const origem = existsSync(path.join(raiz, 'downloads/E7-E8-arquivos.txt')) ? path.join(raiz, 'downloads') : raiz; const r = executar(origem, f.destino, ['--sim']); assert.equal(r.status, 0, r.stderr); const lista = (await fs.readFile(path.join(origem, 'E7-E8-arquivos.txt'), 'utf8')).split(/\r?\n/).filter(Boolean); for (const rel of lista) { const fonte = existsSync(path.join(origem, 'e7-e8', rel)) ? path.join(origem, 'e7-e8', rel) : path.join(origem, rel); assert.equal(await fs.readFile(path.join(f.destino, rel), 'utf8'), await fs.readFile(fonte, 'utf8'), rel); } assert.equal(await fs.readFile(path.join(f.destino, 'package.json'), 'utf8'), '{"name":"nkway"}'); assert.equal(existsSync(path.join(f.destino, '.env')), false);
  });
  await caso('wrapper Windows e script existem', async () => { assert.ok(existsSync(path.join(raiz, 'scripts/APLICAR_PACOTE.cmd'))); assert.match(await fs.readFile(path.join(raiz, 'scripts/APLICAR_PACOTE.cmd'), 'utf8'), /aplicar-pacote-mobile\.mjs/); });
  console.log(`Aplicador NKWAY: ${pass}/15 cenários aprovados.`);
} finally { await fs.rm(temp, { recursive: true, force: true }); }
