#!/usr/bin/env node
/** NKWAY — aplicador genérico de entregas. Não instala dependências nem faz commit/push. */
import fs from 'node:fs/promises';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const NOME_MANIFESTO = 'E7-E8-arquivos.txt';
const NOME_HASHES = 'E7-E8-SHA256.txt';
const BLOQUEADOS = new Set(['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'tsconfig.json']);
const DIRETORIOS_BLOQUEADOS = new Set(['.git', '.next', 'node_modules', 'downloads', 'entrega_github', 'arquivos_para_github', 'entrega_atual', 'dist', 'build', 'out']);
const DOCS_RAIZ = new Set(['APP_ANDROID_ETAPA4.md', 'APP_ANDROID_VENDAS.md', 'CONTEXTO_ARENA.md', 'CONTINUAR_ETAPA4.txt', 'CONTINUAR_NKWAY.txt', 'MEMORANDO.md', 'VERCEL_SUPABASE.md', 'ENTREGA-ARQUIVOS-PLATAFORMA.md', 'README.md', 'LEIA-ME.md']);

function ajuda() {
  console.log(`NKWAY — aplicar pacote atual\n\nUso: node aplicar-pacote-mobile.mjs [opções]\n\n  --dest <pasta>       Repositório nkway (ou variável NKWAY_DIR)\n  --origem <pasta>     Pasta da entrega, com manifesto e fontes\n  --manifesto <arq>    Manifesto explícito (opcional)\n  --simular            Conferir tudo sem copiar (também: --dry-run)\n  --sim                Aceitar a cópia sem pergunta (também: --yes)\n  --sem-backup         Não guardar backup em %TEMP% (não recomendado)\n  --sem-git            Não consultar git status\n  --exigir-main        Recusar uma branch diferente de main\n  --ajuda              Mostrar esta ajuda\n\nNunca copia .env*, package.json, lock, tsconfig.json do sandbox ou pastas históricas.\nNão faz commit, push, npm install nem alteração no Supabase/Vercel.`);
}

function opcoes(argv) {
  const o = { simular: false, sim: false, git: true, backup: true, exigirMain: false, ajuda: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dest' || a === '--origem' || a === '--manifesto') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Informe um valor depois de ${a}.`);
      o[a.slice(2)] = argv[++i];
    } else if (a === '--simular' || a === '--dry-run') o.simular = true;
    else if (a === '--sim' || a === '--yes') o.sim = true;
    else if (a === '--sem-backup') o.backup = false;
    else if (a === '--sem-git') o.git = false;
    else if (a === '--exigir-main') o.exigirMain = true;
    else if (a === '--ajuda' || a === '--help' || a === '-h') o.ajuda = true;
    else throw new Error(`Opção desconhecida: ${a}. Use --ajuda.`);
  }
  return o;
}

function normalizarRelativo(valor) {
  const original = String(valor ?? '').replace(/^\uFEFF/, '').trim();
  if (!original || original.startsWith('#') || original.startsWith(';')) return null;
  const rel = original.replace(/\\/g, '/');
  if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel) || rel.includes('\0') || /[\x00-\x1f\x7f<>:"|?*]/.test(rel)) throw new Error(`Caminho inválido no manifesto: ${original}`);
  const partes = rel.split('/');
  if (partes.some(p => !p || p === '.' || p === '..' || /[. ]$/.test(p))) throw new Error(`Caminho inseguro no manifesto: ${original}`);
  const primeira = partes[0].toLowerCase();
  const ultima = partes.at(-1).toLowerCase();
  if (DIRETORIOS_BLOQUEADOS.has(primeira) || partes.some(p => DIRETORIOS_BLOQUEADOS.has(p.toLowerCase())) || ultima.startsWith('.env') || BLOQUEADOS.has(ultima)) throw new Error(`Arquivo protegido, não será copiado: ${original}`);
  if (partes.length === 1) {
    if (!DOCS_RAIZ.has(partes[0]) && !/\.(md|txt)$/i.test(partes[0])) throw new Error(`Arquivo raiz não permitido no manifesto: ${original}`);
  } else if (!['src', 'docs', 'scripts', 'public', 'supabase'].includes(primeira)) throw new Error(`Diretório não permitido no manifesto: ${original}`);
  if (primeira === 'supabase' && partes[1]?.toLowerCase() !== 'migrations') throw new Error(`Só migrações aditivas de supabase são permitidas: ${original}`);
  if (primeira === 'public' && partes[1]?.toLowerCase() === 'downloads') throw new Error(`Artefatos de entrega não podem ir para public/downloads: ${original}`);
  return rel;
}

async function regular(arquivo) { try { return (await fs.lstat(arquivo)).isFile(); } catch { return false; } }
async function dir(arquivo) { try { return (await fs.lstat(arquivo)).isDirectory(); } catch { return false; } }
async function sha(arquivo) { return crypto.createHash('sha256').update(await fs.readFile(arquivo)).digest('hex'); }

async function lerManifesto(arquivo) {
  const texto = await fs.readFile(arquivo, 'utf8');
  const linhas = texto.split(/\r?\n/);
  const lista = []; const vistos = new Set();
  for (const linha of linhas) {
    const rel = normalizarRelativo(linha);
    if (!rel) continue;
    const chave = rel.toLowerCase();
    if (vistos.has(chave)) throw new Error(`Arquivo duplicado no manifesto: ${rel}`);
    vistos.add(chave); lista.push(rel);
  }
  if (!lista.length) throw new Error('O manifesto está vazio. Nada será copiado.');
  return lista;
}

async function detectarPacote(origem, manifestoExplicito) {
  const base = path.resolve(origem || SCRIPT_DIR);
  const candidatos = manifestoExplicito ? [path.resolve(base, manifestoExplicito)] : [
    path.join(base, NOME_MANIFESTO), path.join(base, 'e7-e8', NOME_MANIFESTO), path.join(base, 'e7-e8', 'docs', NOME_MANIFESTO), path.join(base, 'docs', NOME_MANIFESTO),
    path.join(base, 'downloads', NOME_MANIFESTO), path.join(base, 'downloads', 'e7-e8', NOME_MANIFESTO), path.join(base, '..', 'downloads', NOME_MANIFESTO), path.join(base, '..', 'downloads', 'e7-e8', NOME_MANIFESTO),
    path.join(base, 'ARQUIVOS.txt'), path.join(base, 'e7-e8', 'ARQUIVOS.txt'), path.join(base, 'E7', 'ARQUIVOS.txt'),
  ];
  for (const manifesto of [...new Set(candidatos)]) {
    if (!await regular(manifesto)) continue;
    const lista = await lerManifesto(manifesto);
    const bases = [...new Set([path.dirname(manifesto), path.join(path.dirname(manifesto), 'e7-e8'), path.join(base, 'e7-e8'), path.dirname(path.dirname(manifesto)), path.dirname(path.dirname(path.dirname(manifesto))), base])];
    for (const raiz of bases) {
      const ausentes = [];
      for (const rel of lista) if (!await regular(path.join(raiz, ...rel.split('/')))) ausentes.push(rel);
      if (ausentes.length) continue;
      const hashes = [path.join(path.dirname(manifesto), NOME_HASHES), path.join(raiz, NOME_HASHES), path.join(base, NOME_HASHES)].find(existsSync);
      return { manifesto, raiz, lista, hashes: hashes || null };
    }
    if (manifestoExplicito) throw new Error('O manifesto explícito foi encontrado, mas faltam fontes na pasta indicada.');
  }
  throw new Error(`Não encontrei o manifesto e as fontes completos. Use --origem <pasta da entrega> ou --manifesto <arquivo>. Procure por ${NOME_MANIFESTO}.`);
}

async function hashesDoPacote(arquivo) {
  if (!arquivo) return new Map();
  const mapa = new Map();
  for (const linha of (await fs.readFile(arquivo, 'utf8')).split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s{2}(.+)$/.exec(linha.trim());
    if (!m) continue;
    mapa.set(m[2].replace(/\\/g, '/'), m[1].toLowerCase());
  }
  if (arquivo && !mapa.size) throw new Error('O arquivo de hashes está vazio ou inválido.');
  return mapa;
}

async function repoValido(destino) {
  if (!await regular(path.join(destino, 'package.json')) || !await dir(path.join(destino, 'src', 'app'))) return false;
  try { const p = await fs.lstat(path.join(destino, '.git')); return p.isDirectory() || p.isFile(); } catch { return false; }
}

async function detectarDestino(destino) {
  if (destino) return path.resolve(destino.replace(/^"|"$/g, ''));
  if (process.env.NKWAY_DIR) return path.resolve(process.env.NKWAY_DIR.replace(/^"|"$/g, ''));
  const home = os.homedir();
  const candidatos = [process.cwd(), path.resolve(SCRIPT_DIR, '..', 'nkway'), path.resolve(SCRIPT_DIR, '..', '..', 'nkway'), path.resolve(SCRIPT_DIR, '..', 'nkway-main'), path.join(home, 'Documents', 'Sistema way', 'nkway'), path.join(home, 'Documents', 'GitHub', 'nkway'), path.join(home, 'nkway')];
  for (const d of [...new Set(candidatos)]) if (await repoValido(d)) return d;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { const resposta = await rl.question('Arraste a pasta nkway para esta janela e pressione Enter: '); return path.resolve(resposta.trim().replace(/^"|"$/g, '')); } finally { rl.close(); }
}

async function confirmar(mensagem) {
  if (!process.stdin.isTTY) throw new Error('Confirmação interativa indisponível. Use --sim para confirmar a cópia.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { const r = await rl.question(`${mensagem} (S/N): `); return /^s(im)?$/i.test(r.trim()); } finally { rl.close(); }
}

async function garantirSemLinks(raiz, relativo, criar = false) {
  const partes = relativo.split('/'); let atual = raiz;
  for (const parte of partes.slice(0, -1)) {
    atual = path.join(atual, parte);
    try { const st = await fs.lstat(atual); if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`Caminho contém link simbólico ou não é pasta: ${atual}`); }
    catch (e) { if (e.code !== 'ENOENT') throw e; if (!criar) continue; await fs.mkdir(atual); }
  }
  const alvo = path.join(raiz, ...partes);
  try { const st = await fs.lstat(alvo); if (st.isSymbolicLink()) throw new Error(`Caminho é link simbólico: ${alvo}`); if (!st.isFile()) throw new Error(`Destino não é arquivo regular: ${alvo}`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return alvo;
}

function gitBinario() {
  const candidatos = ['git', process.env.GIT_BIN, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd', 'git.exe'), process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Git', 'cmd', 'git.exe')].filter(Boolean);
  if (process.env.LOCALAPPDATA) { const base = path.join(process.env.LOCALAPPDATA, 'GitHubDesktop'); try { for (const p of readdirSync(base).filter(n => n.startsWith('app-')).sort().reverse()) candidatos.push(path.join(base, p, 'resources', 'app', 'lib', 'git', 'bin', 'git.exe')); } catch { /* opcional */ } }
  for (const bin of candidatos) { const r = spawnSync(bin, ['--version'], { encoding: 'utf8', windowsHide: true }); if (!r.error && r.status === 0) return bin; }
  return null;
}
function git(bin, destino, args) { const r = spawnSync(bin, ['-C', destino, ...args], { encoding: 'utf8', windowsHide: true }); return r.status === 0 ? r.stdout.trim() : ''; }

async function main() {
  const o = opcoes(process.argv.slice(2));
  if (o.ajuda) { ajuda(); return; }
  const pacote = await detectarPacote(o.origem, o.manifesto);
  const hashes = await hashesDoPacote(pacote.hashes);
  const destino = await detectarDestino(o.dest);
  if (!await repoValido(destino)) throw new Error(`Destino inválido: ${destino}. Use a pasta nkway com package.json, src/app e .git.`);
  const destinoReal = await fs.realpath(destino); const origemReal = await fs.realpath(pacote.raiz);
  if (destinoReal === origemReal) throw new Error('Origem e destino são a mesma pasta. Selecione a pasta nkway, não a pasta da entrega.');
  const bin = o.git ? gitBinario() : null;
  const branch = bin ? git(bin, destinoReal, ['rev-parse', '--abbrev-ref', 'HEAD']) : '';
  if (o.exigirMain && branch !== 'main') throw new Error(`Branch atual: ${branch || 'não identificada'}. Use main ou retire --exigir-main.`);

  console.log(`\nNKWAY — aplicar entrega atual\nOrigem: ${origemReal}\nDestino: ${destinoReal}\nManifesto: ${pacote.manifesto}\nArquivos: ${pacote.lista.length}${branch ? `\nBranch: ${branch}` : ''}`);
  if (branch && branch !== 'main') console.log('AVISO: branch diferente de main. Revise a branch no GitHub Desktop antes de publicar.');
  if (pacote.hashes) console.log(`Hashes: ${pacote.hashes}`);

  const plano = [];
  for (const rel of pacote.lista) {
    const fonte = path.join(origemReal, ...rel.split('/'));
    await garantirSemLinks(origemReal, rel);
    if (!await regular(fonte)) throw new Error(`Fonte ausente: ${rel}`);
    if ((await fs.lstat(fonte)).isSymbolicLink()) throw new Error(`Fonte é link simbólico: ${rel}`);
    const hash = await sha(fonte);
    const manifestoProprio = rel === 'docs/E7-E8-arquivos.txt' || rel === NOME_MANIFESTO || rel === 'ARQUIVOS.txt';
    if (pacote.hashes && hashes.size && !manifestoProprio && !hashes.has(rel)) throw new Error(`SHA-256 ausente no pacote: ${rel}. Não copie este pacote.`);
    if (pacote.hashes && hashes.has(rel) && hashes.get(rel) !== hash) throw new Error(`SHA-256 divergente: ${rel}. Não copie este pacote.`);
    const alvo = await garantirSemLinks(destinoReal, rel);
    const existe = await regular(alvo);
    const igual = existe && await sha(alvo) === hash;
    plano.push({ rel, fonte, alvo, hash, existe, igual });
  }
  const mudar = plano.filter(p => !p.igual);
  console.log(`Conferência: ${plano.length} arquivo(s) válidos; ${mudar.length} a copiar; ${plano.length - mudar.length} já iguais.`);
  if (o.simular) { for (const p of plano) console.log(`[${p.igual ? 'IGUAL' : p.existe ? 'ATUALIZAR' : 'NOVO'}] ${p.rel}`); console.log('Simulação concluída. Nenhum arquivo foi alterado.'); return; }
  if (!mudar.length) { console.log('Nada a copiar: todos os arquivos já estão iguais.'); return; }
  if (!o.sim && !await confirmar('Confirmar a cópia dos arquivos listados?')) { console.log('Cancelado. Nenhum arquivo foi alterado.'); return; }

  const backup = o.backup ? path.join(os.tmpdir(), `nkway-backup-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`) : null;
  const alterados = []; const pastas = [];
  try {
    for (const p of mudar) {
      const partes = p.rel.split('/'); let atual = destinoReal;
      for (const parte of partes.slice(0, -1)) { atual = path.join(atual, parte); if (!existsSync(atual)) { await fs.mkdir(atual); pastas.push(atual); } }
      await garantirSemLinks(destinoReal, p.rel);
      if (p.existe && backup) { const b = path.join(backup, ...partes); await fs.mkdir(path.dirname(b), { recursive: true }); await fs.copyFile(p.alvo, b); }
      const temp = `${p.alvo}.nkway-tmp-${crypto.randomUUID()}`;
      try { await fs.copyFile(p.fonte, temp); await fs.rename(temp, p.alvo); } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
      alterados.push(p);
      if (await sha(p.alvo) !== p.hash) throw new Error(`Conferência após cópia falhou: ${p.rel}`);
      console.log(`[OK] ${p.rel}${p.existe ? ' (atualizado)' : ' (novo)'}`);
    }
  } catch (e) {
    for (const p of alterados.reverse()) { if (p.existe && backup) await fs.copyFile(path.join(backup, ...p.rel.split('/')), p.alvo).catch(() => {}); else if (!p.existe) await fs.rm(p.alvo, { force: true }).catch(() => {}); }
    for (const pasta of pastas.reverse()) await fs.rmdir(pasta).catch(() => {});
    throw new Error(`Falha na cópia${!backup && alterados.some(p => p.existe) ? '; backup desativado, arquivos já substituídos não foram revertidos' : '; rollback tentado'}: ${e.message}`);
  }
  console.log(`\nConcluído: ${mudar.length} arquivo(s) copiado(s) e conferido(s); ${plano.length - mudar.length} já iguais.`);
  if (backup && mudar.some(p => p.existe)) console.log(`Backup dos arquivos substituídos: ${backup}`);
  if (bin) { const status = git(bin, destinoReal, ['status', '--short', '--branch']); if (status) console.log(`\nGitHub Desktop — estado atual:\n${status}`); }
  console.log('\nPróximo passo: GitHub Desktop → marcar os arquivos → Commit to main → Push origin.');
  console.log('O aplicador não faz commit, push, migração de banco nem deploy.');
}

main().catch(e => { console.error(`\n[ERRO] ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
