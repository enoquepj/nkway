#!/usr/bin/env node
/** Regressão Etapa 4 · preço de catálogo altera apenas o catálogo ERP. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (p) => readFile(path.join(root, p), "utf8");
const [action, nucleo, page, view, component, service, schema] = await Promise.all([
  ler("src/server/acoes/plataformaPrecos.ts"),
  ler("src/server/precificacao.ts"),
  ler("src/app/(painel)/plataforma/page.tsx"),
  ler("src/views/Plataforma.tsx"),
  ler("src/views/PlataformaPrecos.tsx"),
  ler("src/server/assinaturaPrecos.ts"),
  ler("src/db/schema.ts"),
]);

assert.match(action, /exigirPlataforma\("plataforma\.comercial"\)/, "Server Action exige permissão interna comercial");
assert.match(nucleo, /PLANOS_EDITAVEIS = \["me", "loja_mais", "app"\]/, "plano gratuito não pode ser monetizado por esta tela");
assert.match(nucleo, /motivo.length < 5/, "motivo de correção é obrigatório");
assert.match(nucleo, /\.update\(assinaturaPrecos\)/, "encerra versão anterior do catálogo");
assert.match(nucleo, /\.insert\(assinaturaPrecos\)/, "cria nova versão do catálogo");
assert.doesNotMatch(nucleo, /\.update\(assinaturas\)|\.update\(assinaturaFaturas\)|gatewaySubscriptionId|atualizarValorAsaas/, "não altera contrato, fatura ou gateway existente");
assert.match(nucleo, /contratosAtualizados: 0/, "resposta confirma zero contratos alterados");
assert.match(page, /podeComercial \? listarHistoricoPrecosAssinatura\(\)/, "histórico é consultado só para quem tem permissão comercial");
assert.match(view, /aba === "precos" && permissoes\.comercial/, "aba só renderiza para permissão comercial");
assert.match(component, /novas contratações/, "UI informa escopo da correção");
assert.match(component, /nk_assinatura\.valor_ciclo/, "UI declara proteção do snapshot contratado");
assert.match(component, /confirmarEscopo/, "o operador confirma explicitamente que só novos contratos serão afetados");
assert.match(component, /vigenciaFim/, "histórico mostra o encerramento de versões expiradas");
assert.match(service, /export async function listarHistoricoPrecosAssinatura/, "histórico de versões disponível");
assert.match(schema, /uniqueIndex\("nk_ass_preco_vigente_plano_uidx"\)/, "um preço vigente por plano");

console.log("Área técnica de preços sem reajuste automático: 15 verificações passaram.");
