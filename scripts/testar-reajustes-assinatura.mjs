#!/usr/bin/env node
/** Regressão E8 · negociação individual nunca reajusta sem aceite e gateway confirmado. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (p) => readFile(path.join(root, p), "utf8");
const [schema, migration, runner, gateway, actions, nucleo, service, view, page] = await Promise.all([
  ler("src/db/schema.ts"),
  ler("supabase/migrations/20261201_assinatura_reajuste_negociado.sql"),
  ler("src/db/migracao.ts"),
  ler("src/server/assinaturaGateway.ts"),
  ler("src/server/acoes/plataformaReajustes.ts"),
  ler("src/server/reajustesCore.ts"),
  ler("src/server/assinaturaReajustes.ts"),
  ler("src/views/PlataformaReajustes.tsx"),
  ler("src/app/(painel)/plataforma/page.tsx"),
]);

assert.match(schema, /pgTable\(\s*"nk_assinatura_reajuste"/);
assert.match(schema, /nk_ass_reajuste_aberto_ass_uidx/);
assert.match(migration, /evidencia_aceite/);
assert.match(runner, /create table if not exists nk_assinatura_reajuste/);
assert.match(actions, /exigirPlataforma\("plataforma\.comercial"\)/);

const inicioProposta = nucleo.indexOf("export async function proporReajusteCore");
const fimProposta = nucleo.indexOf("async function aplicarAceiteRegistrado", inicioProposta);
const proposta = nucleo.slice(inicioProposta, fimProposta);
assert.match(proposta, /\.insert\(assinaturaReajustes\)/);
assert.doesNotMatch(proposta, /\.update\(assinaturas\)|\.update\(assinaturaFaturas\)|atualizarValorAssinaturaNoGateway/);

const inicioDecisao = nucleo.indexOf("export async function decidirReajusteCore");
const fimDecisao = nucleo.indexOf("export async function tentarAplicarReajusteCore", inicioDecisao);
const decisao = nucleo.slice(inicioDecisao, fimDecisao);
assert.match(decisao, /evidencia\.length < 8/);
assert.match(decisao, /canalDecisao: canal/);
assert.match(decisao, /status: "aceita_pendente_gateway"/);
assert.match(decisao, /status: "recusada"/);
assert.ok(decisao.indexOf("status: \"aceita_pendente_gateway\"") < decisao.indexOf("aplicarAceiteRegistrado"));

const aplicar = nucleo.slice(nucleo.indexOf("async function aplicarAceiteRegistrado"), nucleo.indexOf("export async function decidirReajusteCore"));
assert.ok(aplicar.indexOf("atualizarValorAssinaturaNoGateway") < aplicar.indexOf(".update(assinaturas)"), "gateway deve confirmar antes de alterar o snapshot local");
assert.match(aplicar, /valorCiclo: Number\(reajuste\.valorProposto\)/);
assert.doesNotMatch(aplicar, /\.update\(assinaturaFaturas\)/);
assert.match(gateway, /updatePendingPayments: false/);
assert.match(gateway, /method: "PUT"/);
assert.match(service, /evidenciaAceite/);
assert.match(view, /evidência|Evidência/i);
assert.match(view, /Aceita · sincronização pendente/);
assert.match(page, /carregarPainelNegociacaoAssinaturas/);

console.log("Reajuste negociado sem alteração automática: 17 verificações passaram.");
