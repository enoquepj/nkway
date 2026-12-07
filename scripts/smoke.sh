#!/usr/bin/env bash
# NKWAY · verificação rápida de integridade (typegen + tipos + build + rotas vivas)
# Uso:  bash scripts/smoke.sh [--sem-build]
set -uo pipefail
cd "$(dirname "$0")/.."

SEM_BUILD=0
[[ "${1:-}" == "--sem-build" ]] && SEM_BUILD=1
PASS=0; FAIL=0
marca() { if [[ $1 -eq 0 ]]; then echo "  ok    $2"; PASS=$((PASS+1)); else echo "  FALHA $2"; FAIL=$((FAIL+1)); fi; }

if [[ $SEM_BUILD -eq 0 ]]; then
  echo "→ typegen"
  npx next typegen > /tmp/nk-typegen.log 2>&1; marca $? "next typegen"
  echo "→ tipos"
  npm exec tsc -- --noEmit --pretty false > /tmp/nk-tsc.log 2>&1; marca $? "tsc --noEmit"
  [[ $FAIL -gt 0 ]] && { echo; echo "--- /tmp/nk-tsc.log ---"; tail -30 /tmp/nk-tsc.log; exit 1; }
  echo "→ build"
  npm run build > /tmp/nk-build.log 2>&1; marca $? "npm run build"
  [[ $FAIL -gt 0 ]] && { echo; echo "--- /tmp/nk-build.log ---"; tail -30 /tmp/nk-build.log; exit 1; }
fi

echo "→ lock de pacotes e isolamento dos espelhos"
node scripts/testar-tsconfig-entrega.mjs > /tmp/nk-tsconfig-entrega.log 2>&1
ESPELHO=$?
marca $ESPELHO "lock sincronizado e arquivos reais verificados sem espelhos"
if [[ $ESPELHO -ne 0 ]]; then cat /tmp/nk-tsconfig-entrega.log; exit 1; fi

PORTA="${PORTA:-3000}"
BASE="http://127.0.0.1:${PORTA}"
if ! curl -fsS "$BASE/api/health" >/dev/null 2>&1; then
  echo "→ servidor de prévia não está escutando em $BASE"
  echo "  rode a ferramenta build_and_start da plataforma e depois: bash scripts/smoke.sh --sem-build"
  echo "  (atenção: 'npm run build' com a prévia no ar derruba o processo — para checar só as rotas use --sem-build)"
  echo
  echo "NKWAY smoke: checagens de código ok · HTTP pulado"
  exit 0
fi
echo "→ API $BASE/api/health"
curl -fsS "$BASE/api/health" >/dev/null 2>&1; marca $? "health 200"

echo "→ identificação segura do deploy"
node scripts/testar-versao-deploy.mjs --http > /tmp/nk-versao-deploy.log 2>&1
VERSAO=$?
marca $VERSAO "identificação do deploy, contrato do health e HTTP local"
if [[ $VERSAO -ne 0 ]]; then cat /tmp/nk-versao-deploy.log; exit 1; fi

echo "→ rota sem sessão (espera 307 para /login)"

echo "→ banco (contagens do seed)"
BASE_URL=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2-)
psql "$BASE_URL" -tA -F' ' -c "
select 'empresas='|| (select count(*) from nk_empresa)
     ,' produtos='||(select count(*) from nk_produto)
     ,' vendas='  ||(select count(*) from nk_venda)
     ,' movimentos='||(select count(*) from nk_movimento)
     ,' entradas='||(select count(*) from nk_entrada)
     ,' inutilizacoes='||(select count(*) from nk_inutilizacao)
     ,' eventos='||(select count(*) from nk_evento_fiscal)" 2>/dev/null
marca $? "consulta Drizzle/Postgres"

echo "→ rota sem sessão (espera 307 para /login)"
LOC=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/")
[[ "$LOC" == "307" || "$LOC" == "200" ]]; marca $? "GET / = $LOC"
PDV_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/pdv")
[[ "$PDV_ANON" == "307" ]]; marca $? "GET /pdv sem sessão = $PDV_ANON"
IMPRESSAO_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/dashboard/relatorios/pdv/imprimir")
[[ "$IMPRESSAO_ANON" == "307" ]]; marca $? "GET impressão PDV sem sessão = $IMPRESSAO_ANON"
TRIBUTACAO_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/config/fiscal/produtos")
[[ "$TRIBUTACAO_ANON" == "307" ]]; marca $? "GET parametrização fiscal sem sessão = $TRIBUTACAO_ANON"
AUDITORIA_ANTIGA=$(curl -s -o /dev/null -w "%{http_code}|%{redirect_url}" "$BASE/dashboard/auditoria-caixa")
[[ "$AUDITORIA_ANTIGA" == "307|"*"/login" ]]; marca $? "rota antiga /dashboard/auditoria-caixa sem sessão vai ao login (logado, redireciona a /caixa — ver suíte) = $AUDITORIA_ANTIGA"
PLATAFORMA_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/plataforma")
[[ "$PLATAFORMA_ANON" == "307" ]]; marca $? "GET /plataforma sem sessão = $PLATAFORMA_ANON"
BLOQUEIO_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/bloqueio")
[[ "$BLOQUEIO_ANON" == "307" ]]; marca $? "GET /bloqueio sem sessão = $BLOQUEIO_ANON"

echo "→ rotas autenticadas"
COOKIE=$(node -e '
const {createHmac}=require("node:crypto"), fs=require("fs");
const {Client}=require("pg");
const url=(fs.readFileSync(".env","utf8").match(/^DATABASE_URL=(.*)$/m)||[])[1];
(async()=>{const c=new Client({connectionString:url});await c.connect();
const r=await c.query("select u.id uid, e.id eid from nk_usuario u join nk_empresa e on e.id=u.empresa_id limit 1");
if(!r.rows.length){console.log("");process.exit(0);}
const p=Buffer.from(JSON.stringify({empresaId:r.rows[0].eid,usuarioId:r.rows[0].uid,iat:Date.now()})).toString("base64url");
const s=createHmac("sha256",process.env.AUTH_SECRET||"nkway-segredo-local-dev-troque-em-producao").update(p).digest("base64url");
console.log("nkway.sessao="+p+"."+s);await c.end();})();' 2>/dev/null)

if [[ -z "$COOKIE" ]]; then
  echo "  aviso: sem usuário no banco — rode build_and_start (ou npm run build + start) para o seed criar a empresa demo"
else
  for p in / /pdv /caixa /documentos /emissor /dfe /entradas /devolucoes /estoque /produtos /clientes /financeiro /relatorios /transporte /usuarios /assinatura /migracao /prontidao /dashboard/relatorios/pdv /dashboard/relatorios/pdv/imprimir /config /config/fiscal/produtos; do
    code=$(curl -s -o /dev/null -w "%{http_code}" -H "Cookie: $COOKIE" "$BASE$p")
    [[ "$code" == "200" ]]; marca $? "GET $p = $code"
  done

  PDV_HTML=$(curl -s -H "Cookie: $COOKIE" "$BASE/pdv")
  if echo "$PDV_HTML" | grep -qE "ERP · PDV · Fiscal|Abrir PDV|Monitor Emissor SEFAZ"; then
    marca 1 "/pdv sem Shell (sidebar/topbar/footer ausentes)"
  else
    marca 0 "/pdv sem Shell (sidebar/topbar/footer ausentes)"
  fi

  IMPRESSAO_HTML=$(curl -s -H "Cookie: $COOKIE" "$BASE/dashboard/relatorios/pdv/imprimir?aba=visao")
  if echo "$IMPRESSAO_HTML" | grep -q "relatorio-pdv-documento" && ! echo "$IMPRESSAO_HTML" | grep -q "ERP · PDV · Fiscal"; then
    marca 0 "impressão PDV em área própria, sem Shell"
  else
    marca 1 "impressão PDV em área própria, sem Shell"
  fi

  DOC_HTML=$(curl -s -H "Cookie: $COOKIE" "$BASE/documentos")
  if echo "$DOC_HTML" | grep -q "ERP · PDV · Fiscal" && echo "$DOC_HTML" | grep -q "Abrir PDV"; then
    marca 0 "/documentos continua com Shell"
  else
    marca 1 "/documentos continua com Shell"
  fi

  ROOT_HTML=$(curl -s -H "Cookie: $COOKIE" "$BASE/")
  if echo "$ROOT_HTML" | grep -q "Starter template"; then
    marca 1 "/ mostra o Dashboard (não o template inicial)"
  else
    marca 0 "/ mostra o Dashboard (não o template inicial)"
  fi

  CRON_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/dfe/dist")
  [[ "$CRON_CODE" == "401" ]]; marca $? "GET /api/dfe/dist sem segredo = $CRON_CODE"
  CRON_ERRADO=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/dfe/dist" -H "x-dfe-cron-secret: segredo-errado" -H "Authorization: Bearer segredo-errado" -H "Content-Type: application/json" --data '{"origem":"smoke"}')
  [[ "$CRON_ERRADO" == "401" ]]; marca $? "POST /api/dfe/dist com segredo errado = $CRON_ERRADO"

  REL_PDV_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/relatorios/pdv")
  [[ "$REL_PDV_ANON" == "401" ]]; marca $? "GET /api/relatorios/pdv sem sessão = $REL_PDV_ANON"

  PRON_ANON=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/prontidao")
  [[ "$PRON_ANON" == "401" ]]; marca $? "GET /api/prontidao sem sessão = $PRON_ANON"

  PRON_JSON=$(curl -s -H "Cookie: $COOKIE" "$BASE/api/prontidao" 2>/dev/null)
  VERSAO_JSON=$(curl -s "$BASE/api/versao" 2>/dev/null)
  PRON_OK=$(node -e '
    const j=JSON.parse(process.argv[1]||"{}");
    const versao=JSON.parse(process.argv[2]||"null");
    const mesmaVersao=!!versao && require("node:util").isDeepStrictEqual(j.versao,versao);
    const blocos=Array.isArray(j.blocos)?j.blocos.length:0;
    const chavesProibidas=/DATABASE_URL|ASAAS_API_KEY|STRIPE_SECRET_KEY|pfx|senha|token/i.test(JSON.stringify(j));
    console.log(j.ok===true && blocos>=5 && j.resumo?.total>0 && mesmaVersao && !chavesProibidas ? "ok" : "falha");
  ' "$PRON_JSON" "$VERSAO_JSON" 2>/dev/null)
  [[ "$PRON_OK" == "ok" ]]; marca $? "GET /api/prontidao com sessão (mesma versão + blocos + sem segredos)"

  PRON_HTML=$(curl -s -H "Cookie: $COOKIE" "$BASE/prontidao")
  if grep -q "Versão em execução" <<< "$PRON_HTML" && grep -q "Conferir publicação" <<< "$PRON_HTML" && grep -q "Identificação não é homologação" <<< "$PRON_HTML"; then
    marca 0 "prontidão mostra identificação, conferência e limite fiscal"
  else
    marca 1 "prontidão mostra identificação, conferência e limite fiscal"
  fi

  XML_ANON=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/documentos/xml" -H "Content-Type: application/json" --data '{"ids":[]}')
  [[ "$XML_ANON" == "401" ]]; marca $? "POST /api/documentos/xml sem sessão = $XML_ANON"

  WH_ANON=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/assinatura/webhook" -H "Content-Type: application/json" --data '{"event":"PAYMENT_CONFIRMED"}')
  [[ "$WH_ANON" == "401" ]]; marca $? "POST /api/assinatura/webhook sem token = $WH_ANON"

  FIS_ANON=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/fiscal/webhook" -H "Content-Type: application/json" --data '{"status":"autorizado"}')
  [[ "$FIS_ANON" == "401" ]]; marca $? "POST /api/fiscal/webhook sem token = $FIS_ANON"

  echo "→ console do dev (/api/diagnostico)"
  DIAG=$(curl -s -H "Cookie: $COOKIE" "$BASE/api/diagnostico" 2>/dev/null)
  if [[ -z "$DIAG" ]]; then
    marca 1 "diagnostico respondeu"
  else
    TOTAL=$(node -e 'const j=JSON.parse(process.argv[1]);console.log(j.resumo?.total??0)' "$DIAG")
    if [[ "$TOTAL" -gt 0 ]]; then marca 0 "bateria devolvida ($TOTAL verificações)"; else marca 1 "bateria vazia"; fi
    node -e '
      const j=JSON.parse(process.argv[1]);
      const r=j.resumo??{};
      console.log(`         resumo: ${r.passou}/${r.total} ok · ${r.falhou} reprovado(s) · ${r.criticos} crítico(s) · ${(j.modulos??[]).length} módulos · ${j.duracaoMs} ms`);
      for(const t of (j.testes??[]).filter(x=>!x.passou))
        console.log(`         ${t.critico?"FALHA":"atenção"} ${t.id} ${t.nome} — ${t.detalhe}`);
    ' "$DIAG"
  fi

  echo "→ motor de caixa unificado (17 cenários)"
  node scripts/testar-caixa-motor.mjs > /tmp/nk-caixa-motor.log 2>&1
  MOTOR=$?
  marca $MOTOR "motor de caixa unificado (17 cenários)"
  if [[ $MOTOR -ne 0 ]]; then tail -25 /tmp/nk-caixa-motor.log; fi

  echo "→ relatórios de PDV (isolamento, caixa e exportação)"
  BASE="$BASE" node scripts/testar-relatorios-pdv.mjs > /tmp/nk-relatorios-pdv.log 2>&1
  RELATORIOS=$?
  marca $RELATORIOS "relatórios de PDV (50 cenários locais)"
  if [[ $RELATORIOS -ne 0 ]]; then tail -35 /tmp/nk-relatorios-pdv.log; fi

  echo "→ fechamento cego (homologação e concorrência)"
  BASE="$BASE" node scripts/testar-fechamento-cego.mjs > /tmp/nk-fechamento-cego.log 2>&1
  FECHAMENTO=$?
  marca $FECHAMENTO "fechamento cego (57 cenários locais)"
  if [[ $FECHAMENTO -ne 0 ]]; then tail -40 /tmp/nk-fechamento-cego.log; fi

  echo "→ parametrização fiscal de produtos"
  BASE="$BASE" node scripts/testar-tributacao-produtos.mjs > /tmp/nk-tributacao-produtos.log 2>&1
  TRIBUTACAO=$?
  marca $TRIBUTACAO "cadastros, regimes, tenant e emissor fiscal"
  if [[ $TRIBUTACAO -ne 0 ]]; then tail -45 /tmp/nk-tributacao-produtos.log; fi

  echo "→ NCM oficial (fixtures, cache, concorrência e HTTP local)"
  PORTA="$PORTA" node scripts/testar-ncm.mjs --http > /tmp/nk-ncm.log 2>&1
  NCM=$?
  marca $NCM "consulta NCM, isolamento, atualização íntegra e auditoria do cadastro"
  if [[ $NCM -ne 0 ]]; then tail -70 /tmp/nk-ncm.log; fi

  echo "→ CEST etapa 2 (referência local, prefixos NCM, isolamento e HTTP local)"
  PORTA="$PORTA" node scripts/testar-cest.mjs --http > /tmp/nk-cest.log 2>&1
  CEST=$?
  marca $CEST "CEST local por empresa, nunca aplicado automaticamente, com auditoria"
  if [[ $CEST -ne 0 ]]; then tail -70 /tmp/nk-cest.log; fi

  echo "→ PDV offline (idempotência da fila, recibo provisório, service worker, auto-sync)"
  node scripts/testar-pdv-offline.mjs > /tmp/nk-pdv-offline.log 2>&1
  OFFLINE=$?
  marca $OFFLINE "PDV offline: reenvio da fila não duplica venda; SW só cacheia shell/assets (11 cenários)"
  if [[ $OFFLINE -ne 0 ]]; then tail -30 /tmp/nk-pdv-offline.log; fi

  echo "→ estoque (giro, cobertura, ABC, reposição, inventário transacional)"
  node scripts/testar-estoque.mjs > /tmp/nk-estoque.log 2>&1
  ESTOQUE=$?
  marca $ESTOQUE "estoque: indicadores puros e inventário/ajuste transacionais (11 cenários)"
  if [[ $ESTOQUE -ne 0 ]]; then tail -30 /tmp/nk-estoque.log; fi

  echo "→ tabelas fiscais de referência embutidas (CST PIS/COFINS/IPI/IBS-CBS, CST ICMS, CSOSN, cClassTrib v1.70)"
  node scripts/testar-tabelas-fiscais.mjs > /tmp/nk-tabelas-fiscais.log 2>&1
  TABREF=$?
  marca $TABREF "instantâneos oficiais com fonte declarada e seletores no formulário; seleção não certifica enquadramento"
  if [[ $TABREF -ne 0 ]]; then tail -30 /tmp/nk-tabelas-fiscais.log; fi
  echo "→ tabelas de domínio oficiais (script por etapas, idempotência e leitura)"
  node scripts/testar-tabelas-dominio.mjs > /tmp/nk-tabelas-dominio.log 2>&1
  TABELAS=$?
  marca $TABELAS "tabelas de domínio oficiais (CFOP/CST/CSOSN/origem/IBS-CBS) como opções selecionáveis"
  if [[ $TABELAS -ne 0 ]]; then tail -40 /tmp/nk-tabelas-dominio.log; fi

  echo "→ Documentos fiscais (cupom e DANFE): tributos por item, Total do IBS/CBS/IS e CRT"
  node scripts/testar-documentos-fiscais.mjs > /tmp/nk-documentos-fiscais.log 2>&1
  DOCFISC=$?
  marca $DOCFISC "documentos fiscais: tributos do item, bloco Total do IBS/CBS/IS (NT 2026.010) e CRT (6 cenários)"
  if [[ $DOCFISC -ne 0 ]]; then tail -40 /tmp/nk-documentos-fiscais.log; fi

  echo "→ Duplicar produto e blindagem de escala (pool, migrações com marca de versão, índices)"
  node scripts/testar-produtos-e-escala.mjs > /tmp/nk-produtos-escala.log 2>&1
  PRODESC=$?
  marca $PRODESC "duplicar produto (ficha e fiscal, sem estoque e sem GTIN) e escala: pool, boot e índices (6 cenários)"
  if [[ $PRODESC -ne 0 ]]; then tail -40 /tmp/nk-produtos-escala.log; fi

  echo "→ PDV e impressão (vias, logo, cancelados, confissão, 80mm/A4 e Pix estático)"
  node scripts/testar-pdv-impressao.mjs > /tmp/nk-pdv-impressao.log 2>&1
  PDVIMP=$?
  marca $PDVIMP "PDV configurável por empresa: confirmação, vias, itens, layout e Pix estático (24 cenários)"
  if [[ $PDVIMP -ne 0 ]]; then tail -40 /tmp/nk-pdv-impressao.log; fi

  echo "→ área técnica da plataforma (perfil interno, financeiro, atrasos, demonstração e bloqueio por falta de pagamento)"
  PORTA="$PORTA" node scripts/testar-plataforma.mjs --http > /tmp/nk-plataforma.log 2>&1
  PLAT=$?
  marca $PLAT "plataforma: perfil interno, MRR/atrasos/demonstração, bloqueio auditado e /bloqueio (28 cenários)"
  if [[ $PLAT -ne 0 ]]; then tail -40 /tmp/nk-plataforma.log; fi

  echo "→ gestão de assinantes (fila, ficha, cobrança, notas, cortesia, contrato assinado, perfis, estágios de bloqueio e lote)"
  PORTA="$PORTA" node scripts/testar-plataforma-gestao.mjs --http > /tmp/nk-plataforma-gestao.log 2>&1
  GESTAO=$?
  marca $GESTAO "gestão de assinantes: etapas A, B e C com HTTP real (62 cenários)"
  if [[ $GESTAO -ne 0 ]]; then tail -40 /tmp/nk-plataforma-gestao.log; fi

  echo "→ Auditoria de Caixa única (/caixa): situação, homologação, sigilo do esperado, menu e rota antiga"
  PORTA="$PORTA" node scripts/testar-auditoria-caixa.mjs --http > /tmp/nk-auditoria-caixa.log 2>&1
  AUDCX=$?
  marca $AUDCX "auditoria de caixa: tela única, homologação, escopo por perfil, menu e redirecionamento (18 cenários)"
  if [[ $AUDCX -ne 0 ]]; then tail -40 /tmp/nk-auditoria-caixa.log; fi

  echo "→ menu lateral × Configurações (Assinatura e Tributação de produtos fora do menu, dentro de Configurações)"
  PORTA="$PORTA" node scripts/testar-menu-config.mjs --http > /tmp/nk-menu-config.log 2>&1
  MENUCFG=$?
  marca $MENUCFG "menu lateral sem Assinatura/Tributação; ambos em Configurações, por perfil (13 cenários)"
  if [[ $MENUCFG -ne 0 ]]; then tail -40 /tmp/nk-menu-config.log; fi

  echo "→ API mobile Etapa 1 (token bearer, login, sessão/permissões e sync do catálogo)"
  PORTA="$PORTA" node scripts/testar-mobile-api.mjs --http > /tmp/nk-mobile-api.log 2>&1
  MOBAPI=$?
  marca $MOBAPI "API mobile: token, login sem enumeração, sync delta e privilégio mínimo (17 cenários)"
  if [[ $MOBAPI -ne 0 ]]; then tail -40 /tmp/nk-mobile-api.log; fi

  echo "→ API mobile Etapa 2 (venda DAV/sem nota/fiscal pelo núcleo do PDV, idempotência idFila)"
  PORTA="$PORTA" node scripts/testar-mobile-vendas.mjs --http > /tmp/nk-mobile-vendas.log 2>&1
  MOVENDA=$?
  marca $MOVENDA "venda mobile: mesmo núcleo do web, idFila, troco, crédito/débito, fiscal sem SEFAZ, permissões (13 cenários)"
  if [[ $MOVENDA -ne 0 ]]; then tail -40 /tmp/nk-mobile-vendas.log; fi

  echo "→ API mobile: resumo da loja para a Home (hoje, mês, ticket médio, sem valor esperado)"
  PORTA="$PORTA" node scripts/testar-mobile-resumo.mjs --http > /tmp/nk-mobile-resumo.log 2>&1
  MOBRESUMO=$?
  marca $MOBRESUMO "resumo mobile: totais da loja, ticket médio, isolamento e caixa sem valor esperado (5 cenários)"
  if [[ $MOBRESUMO -ne 0 ]]; then tail -40 /tmp/nk-mobile-resumo.log; fi

  echo "→ API mobile Etapa 3 (caixa: abrir, suprimento/sangria, fechamento cego e homologação)"
  PORTA="$PORTA" node scripts/testar-mobile-caixa.mjs --http > /tmp/nk-mobile-caixa.log 2>&1
  MOBCX=$?
  marca $MOBCX "caixa mobile: núcleo do web, valores em texto, DIVERGE, PIN de gerente e gaveta (21 cenários)"
  if [[ $MOBCX -ne 0 ]]; then tail -40 /tmp/nk-mobile-caixa.log; fi

  echo "→ E7 + E8 (cadastro e assinatura pelo app, preço travado, régua D1, as 27 UFs e CPF)"
  node --experimental-strip-types scripts/testar-e7-e8.mjs "$BASE" > /tmp/nk-e7-e8.log 2>&1
  E7E8=$?
  marca $E7E8 "E7+E8: cadastro/assinatura mobile, trava de preço, D1, empresa de SP, pessoa física e Pix estático no sync (32 verificações)"
  if [[ $E7E8 -ne 0 ]]; then tail -40 /tmp/nk-e7-e8.log; fi

  echo "→ Pessoa física (CPF no cadastro, tipo de pessoa e assinatura no CPF)"
  node --experimental-strip-types scripts/testar-pessoa-fisica.mjs "$BASE" > /tmp/nk-pessoa-fisica.log 2>&1
  PF=$?
  marca $PF "pessoa física: cadastro com CPF, fiscal.tipoPessoa e assinatura no CPF (14 verificações)"
  if [[ $PF -ne 0 ]]; then tail -40 /tmp/nk-pessoa-fisica.log; fi
fi

echo
echo "NKWAY smoke: $PASS ok · $FAIL falha"
[[ $FAIL -eq 0 ]]
