#!/usr/bin/env node
/** Regressão E8 · catálogo versionado não altera contratos existentes. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [schema, runner, migration] = await Promise.all([
  readFile(path.join(root, "src/db/schema.ts"), "utf8"),
  readFile(path.join(root, "src/db/migracao.ts"), "utf8"),
  readFile(path.join(root, "supabase/migrations/20261201_assinatura_precos_versionados.sql"), "utf8"),
]);

assert.equal((schema.match(/export const assinaturaPrecos = pgTable\(/g) ?? []).length, 1);
assert.equal((schema.match(/precoId: uuid\("preco_id"\)/g) ?? []).length, 3);
assert.match(schema, /nk_assinatura_auditoria_preco/);
assert.match(schema, /uniqueIndex\("nk_ass_preco_vigente_plano_uidx"\)/);
assert.match(runner, /create table if not exists nk_assinatura_preco/);
assert.match(runner, /on conflict \(plano_id\) where status = 'vigente' do nothing/i);
assert.match(migration, /create table if not exists public\.nk_assinatura_preco/i);
assert.match(migration, /on conflict \(plano_id\) where status = 'vigente' do nothing/i);
assert.match(migration, /'me',\s*49\.90,\s*20\.00/);
assert.match(migration, /'loja_mais',\s*99\.90,\s*20\.00/);
assert.match(migration, /'start',\s*0\.00,\s*20\.00/);
assert.doesNotMatch(migration, /update\s+public\.nk_assinatura\s+set\s+valor_ciclo/i);
assert.doesNotMatch(migration, /update\s+public\.nk_assinatura_fatura\s+set\s+valor/i);
assert.doesNotMatch(migration, /app_android|59\.90/);

console.log("Catálogo versionado sem reajuste automático: 12 verificações passaram.");
