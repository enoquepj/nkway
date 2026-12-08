## Documentos fiscais: tributos por item, Total do IBS/CBS/IS e CRT (NT 2026.010) — 2026-12-04

**Base publicada:** site `89efffa` ("Duplicar_prondutos_Escala"); app `298d826` ("qrcodpix").

**Feito no site (pacote `downloads/documentos-fiscais/`, base `89efffa`, 11 arquivos):** tributos corretos no cupom e no DANFE (antes zerados), bloco "Total do IBS/CBS/IS", CRT do emitente e linha de IBS e CBS por item.

**Sem mudança de infraestrutura:** nada em Vercel, Supabase, `DATABASE_URL`, variáveis de ambiente, schema ou migração. É só a montagem e a impressão dos documentos.

**Pendente:** divisão do IBS em UF e Município, Imposto Seletivo, grupo de redução, `cClassTrib` por item e o XML com os grupos de impostos e o IBSCBSTot — a emissão real depende de um provedor (Nuvem Fiscal ou Focus NFe), com certificado e ambiente de homologação/produção.

**Validação no sandbox (base `e2e2cb9`):** typegen, tsc, build, `build_and_start`, smoke 70/70, E7+E8 32/32, pessoa física 14/14, documentos fiscais 6/6, ações 174 chamadas/0 erro 500.

## Duplicar produto + blindagem de escala para vários assinantes (2026-12-04)

**Base publicada:** site `e2e2cb9` ("decisões"); app `298d826` ("qrcodpix").

**1) Duplicar produto (novo):** botão na lista de Produtos e ação `duplicarProduto`; a cópia herda a ficha e os parâmetros fiscais e nasce sem estoque, sem código de barras e com SKU próprio.

**2) Blindagem de escala (o que muda no banco e na conexão):**
- `src/db/index.ts`: pool com `max` 5 por instância (variável opcional `NKWAY_POOL_MAX`), `idleTimeoutMillis` 10 s, `connectionTimeoutMillis` 8 s e `statement_timeout` 20 s. Com o pooler do Supabase (6543), isso evita estourar o limite de conexões quando muitas instâncias sobem ao mesmo tempo.
- `src/db/migracao.ts`: nova tabela `nk_manutencao` com a marca de versão das migrações; os 65 comandos de DDL do boot só rodam quando a versão muda. **Ao acrescentar qualquer comando em `migracao.ts`, aumente `VERSAO_MIGRACOES`**, senão ele não será aplicado em produção.
- Dois índices novos, aditivos: `nk_produto (empresa_id, atualizado_em)` e `nk_venda (empresa_id, data)`.
- Nada muda em `DATABASE_URL`, Supabase, Vercel, variáveis obrigatórias ou segredos. Nenhuma migração destrutiva.

**Observado e ainda não tratado:** sync completo carrega todos os produtos e clientes; painel do Dashboard com 7 consultas por carga; sem limite de tentativas por IP em login/cadastro.

**Validação no sandbox (base `e2e2cb9`):** typegen, tsc, build, `build_and_start`, smoke 69/69, E7+E8 32/32, pessoa física 14/14, produtos e escala 6/6, ações 174 chamadas/0 erro 500.

## Ponto 4 dos pendentes — protótipo Next retirado do app + decisões dos pontos 3, 5 e 6 (2026-12-04)

**Bases publicadas e conferidas:** site `1cda60e` ("home_site"); app `8b4910e` ("home_app").

**Feito no app (pacote `downloads/nkway-app-sem-prototipo/`, base `8b4910e`):** retiradas as pastas e configurações do protótipo Next que viviam dentro do repositório do app; atualizados `README.md`, `CONTINUAR_APP.txt` e `tsconfig.json`. `package.json` e `package-lock.json` não mudam.

**Sem mudança de infraestrutura:** nada em Vercel, Supabase, `DATABASE_URL`, variáveis de ambiente, schema ou migração. O protótipo nunca esteve ligado à Vercel e nunca foi usado pelo app em produção.

**Decisões registradas:** (3) catálogo inicial continua VAZIO; (5) Etapa 6 do protótipo ABANDONADA; (6) `NKWAY_TECH_TOKEN` fica como está.

**Validação:** clone sem o protótipo com `npx tsc --noEmit` sem erros e teste do contrato 25/25; site (sandbox, base `1cda60e`) com smoke 68/68, E7+E8 32/32, pessoa física 14/14, resumo 5/5, venda mobile 13/13 e ações 172/0.

**Falta:** aceite no celular e o "PDV no celular com menos botões". O `nkway-app` deve voltar a privado.

## Ponto 2 dos pendentes — totais da Home do app (2026-12-04)

**Bases publicadas e conferidas:** site `f3421ec` ("credito_debito"); app `0ac98ad` ("credito_debito").

**Feito no site (pacote `downloads/resumo-home/`, base `f3421ec`, 9 arquivos):** nova rota `GET /api/mobile/resumo` com os totais de vendas faturadas da loja (hoje, mês, ticket médio) e a situação do caixa do operador, sem valor esperado. Dia e mês no fuso America/Sao_Paulo; 401 sem token, 403 para empresa bloqueada. Suíte `scripts/testar-mobile-resumo.mjs` (5 cenários) no smoke.

**Sem mudança de infraestrutura:** nada em Vercel, Supabase, `DATABASE_URL`, variáveis de ambiente, schema ou migração. A rota é somente leitura e usa o índice `nk_venda_data_idx` que já existe.

**Validação no sandbox (base `f3421ec`):** typegen, tsc, build, `build_and_start`, smoke 68/68, E7+E8 32/32, pessoa física 14/14, resumo 5/5, venda mobile 13/13, ações 172 chamadas/0 erro 500.

**Depois:** app (Home com os totais). Em seguida: os 4 pontos restantes e o aceite no celular. O `nkway-app` deve voltar a privado.

## Ponto 1 dos pendentes — crédito ou débito na cobrança (2026-12-04)

**Bases publicadas e conferidas:** site `ff62e61` ("Pix_estatico"); app `443b83e` ("pix_estatico_app").

**Feito no site (pacote `downloads/credito-debito/`, base `ff62e61`, 7 arquivos):** a forma `debito` já era aceita (lista de formas, motor de caixa e estado do caixa); o pacote prova isso no caminho mobile (`scripts/testar-mobile-vendas.mjs`, 13 cenários) e documenta no contrato que o app pergunta crédito ou débito.

**Sem mudança de infraestrutura:** nada em Vercel, Supabase, `DATABASE_URL`, variáveis de ambiente, schema ou migração.

**Validação no sandbox (base `ff62e61`):** typegen, tsc, build, `build_and_start`, smoke 67/67, E7+E8 32/32, pessoa física 14/14, venda mobile 13/13, ações 172 chamadas/0 erro 500.

**Depois:** app (perguntar crédito ou débito na tela Cobrar). Em seguida: aceite no celular e os outros 5 pontos pendentes. O `nkway-app` deve voltar a privado.

## Pix estático na venda — site (2026-12-04)

**Bases publicadas e conferidas:** site `c5fee31` ("pessoa_fisica"); app `53b776a` ("pessoafisica_imple"). Produção: `/api/health` `{"ok":true}` e `/api/versao` = `c5fee31`.

**Feito no site (pacote `downloads/pix-estatico/`, base `c5fee31`, 11 arquivos):** campo `pixEstatico` na configuração do PDV (`src/lib/pdvImpressao.ts`) com o "Pix copia e cola" da empresa, validado por `validarPayloadPixEmv` (CRC-16 do BR Code); `salvarConfigPdv` recusa código inválido sem alterar o salvo; tela em Configurações → PDV e impressão; o sync entrega `config.pixEstatico` ao app.

**Sem mudança de infraestrutura:** nada em Vercel, Supabase, `DATABASE_URL`, variáveis de ambiente, schema ou migração. O código fica no JSONB `dados` de `nk_pdv_config`, que já existe. Não é segredo: é o código público de pagamento da empresa.

**Validação no sandbox (base `c5fee31`):** typegen, tsc, build, `build_and_start`, smoke 67/67, E7+E8 32/32, pessoa física 14/14, ações 172 chamadas/0 erro 500.

**Depois:** app (mostrar o código na tela Cobrar → Pix). Em seguida: aceite no celular e os 6 pontos pendentes. O `nkway-app` deve voltar a privado.

## Pessoa física no cadastro pelo app (CPF) — 2026-12-04

**Base publicada e conferida antes de mexer:** site `96aa6d5` ("ultimas-alterações": UF SP + `POST /api/mobile/entrar-web`); app `772ee5c` ("ajuste_app", 10 arquivos do pacote de ajustes). Produção: `/api/health` `{"ok":true}` e `/api/versao` = `96aa6d5`.

**Feito no site (pacote `downloads/pessoa-fisica/`, base `96aa6d5`, 14 arquivos):** o cadastro pelo app aceita CPF (11 dígitos com DV) ou CNPJ (14); o campo continua sendo `cnpj` (o app manda os dígitos do CPF nele) e também aceita `cpf`/`documento`. `nk_empresa.fiscal.tipoPessoa` guarda "F" ou "J" e o JSONB `fiscal` não sai no contrato. A assinatura cobra no CPF ou no CNPJ (`validarDocumentoAssinatura`; o Asaas recebe `cpfCnpj`); `nk_assinatura.cnpj` e `nk_assinatura_fatura.cnpj` guardam o documento; contratar com um CNPJ regulariza a conta para "J"; o webhook aceita 11 ou 14 dígitos. O emissor fiscal continua exigindo CNPJ válido: conta de pessoa física não emite NF-e/NFC-e. O cadastro do site (web) continua só CNPJ.

**Sem mudança de infraestrutura:** nada em Vercel, Supabase, `DATABASE_URL`, variáveis de ambiente, schema ou migração. Nenhuma coluna nova: o tipo de pessoa usa o JSONB `fiscal` que já existe em `nk_empresa`. O Asaas continua em sandbox até a usuária gravar a chave de produção como Secret.

**Validação no sandbox (base `96aa6d5`):** typegen, tsc, build, `build_and_start`, smoke 67/67, E7+E8 31/31, pessoa física 14/14, ações 172 chamadas/0 erro 500.

**Depois:** app (campo "CPF ou CNPJ" e validação em `src/contrato.ts`, pacote próprio, depois deste publicado); Pix estático na venda (site, depois app); os 6 pontos pendentes. O `nkway-app` deve voltar a privado.

## Publicação E7/E8 conferida + correção da UF SP (2026-12-02)

**Publicado e conferido:** `main` e produção = `d68a89484f91ecec7b5f7a77be712bde63fe24f8` (`ETAPA_E7_ASSINATURA`), health `{"ok":true}`. Em produção, só leitura: `POST /api/mobile/cadastro` com `{}` → 400 em JSON; `/api/mobile/assinatura` sem token → 401; `/tecnica` → 200; `/api/tecnica/precos` sem sessão → 401; `/api/versao` mostra o preço vigente do plano `app` (R$ 59,90), sinal de que a migração aditiva do boot rodou. O mesmo commit passou no sandbox: typegen, tsc, build, `build_and_start`, smoke 65/65, ações 172/0 e suíte E7+E8 26/26. Conferido também que conta criada pelo app (senha scrypt, plano `app`) entra pelo login do site e abre as telas do ERP sem erro.

**Defeito encontrado na versão publicada e corrigido localmente (publicação pendente):** `UFS` e `UF_NUMERO` em `src/lib/dominio.ts` não tinham **SP**. Efeito em produção: cadastro pelo app com UF SP devolve 400 (`campo: "uf"`); no site, SP não aparece em Cadastro, Configurações, Clientes e MDF-e, e o emissor recusa emitente de SP. Correção aditiva: SP (São Paulo, código 35) nas duas tabelas — 27 UFs. A suíte `scripts/testar-e7-e8.mjs` ganhou o cenário de empresa de SP (27 verificações) e passou a rodar dentro do `scripts/smoke.sh`. Validação com a correção: typegen, tsc, build, `build_and_start`, smoke 66/66 (a suíte E7+E8 entrou no smoke, 27/27) e ações 172 chamadas/0 erro 500. Pacote em `downloads/` no formato do aplicador oficial (`APLICAR_PACOTE.cmd`, manifesto `E7-E8-arquivos.txt`, 9 arquivos). Sem schema, migração, variável ou `package.json`.

**Pendências que dependem da usuária:** (1) publicar a correção da UF SP; (2) `NKWAY_TECH_TOKEN` **não está configurado** na Vercel (`GET /api/tecnica/sessao` responde `configurado:false`): o login por token da `/tecnica` fica indisponível (503) — não existe senha padrão — e quem tem perfil de plataforma continua entrando pela sessão normal. Configurar só se quiser o login por token: gerar um valor forte, gravar como Secret na Vercel, nunca mostrar em chat/print; (3) aceite do app em um celular Android: criar conta (201/400), entrar, sincronizar, vender, ver a assinatura e gerar o Pix em sandbox.

**Observações para decidir depois (não são defeito):** conta criada pelo app nasce sem produtos e sem clientes (o cadastro do site cria catálogo de exemplo; o do app não) — os produtos são cadastrados no site com a mesma conta; `POST /api/mobile/assinatura` aceita cartão, então os dados do cartão passam pelo app — avaliar oferecer só Pix/boleto no app; o auto-cadastro (site e app) não limita tentativas por IP. Um pacote alternativo de cadastro (`cadastroCore.ts`), preparado em outra conversa antes desta publicação, **não foi publicado e foi descartado** para não sobrescrever a versão em produção.

## E7 — pendência confirmada e implementação compatível (2026-12-01)

A E7 estava pendente porque o ERP `main` `3e6edd1` não tinha `POST /api/mobile/cadastro` nem `POST /api/mobile/assinatura`; ambas retornavam 404. O app separado não era a causa. Foram implementadas no ERP, reutilizando `nk_empresa`, `nk_usuario`, token HMAC mobile, núcleo de assinatura/Asaas e catálogo E8 existente. Cadastro retorna 201/400 JSON, trial D1 de 14 dias, carência 3, leitura 30 e bloqueio; senha nova usa scrypt com compatibilidade HMAC. O plano Android é separado (`app`, R$ 59,90).

E8 foi adaptado ao schema real: `nk_assinatura_preco`, `nk_assinatura_reajuste`, `nk_assinatura_auditoria_preco`, `preco_id` existente e colunas aditivas `origem_valor`/`observacao_valor`. `/tecnica` e APIs técnicas reutilizam os núcleos de `/plataforma`; token técnico exige `NKWAY_TECH_TOKEN` (sem fallback hardcoded). Migração local aplicada duas vezes sem erro; suíte E7/E8 26/26, incluindo contratação PIX sandbox e proteção do contrato após correção simulada de tabela. Nenhuma migração ou deploy foi feito no Supabase/Vercel de produção nesta sessão.

## Atualização de produção — 2026-12-01 (somente leitura)

Validação local do ERP nesta sessão: typegen, TypeScript, build, `build_and_start`, smoke 65/65, diagnóstico 240/240 e ações 172/0. O app separado passou com 9 testes e bundles Expo web/Android.
- `main` e production: `3e6edd1b3c44165f877653c765cf4af3a5b3dd9a` (`3e6edd1`, `etapa5_assinatura`). `GET /api/health` → HTTP 200 `{"ok":true}`; `/api/versao` identifica o mesmo SHA em `nkway.vercel.app` e `nkway.com.br`.
- Etapa 3 mobile e piloto PWA/Fase 1 presentes no código publicado. `/instalar-app` e manifest: 200; sessão/estado de caixa mobile: 401 sem bearer, como esperado.
- E8 Etapa 5: arquivos presentes no commit atual. Esta sessão não alterou E8, não executou migração no Supabase e não presume aplicação de DDL pelo health.
- Fase 2 Android: projeto separado, sem alteração de Vercel, Supabase, `DATABASE_URL`, RLS, schema ou segredos. Nenhum SDK Supabase no app; ele usa somente `/api/mobile/*` por HTTPS.

# NKWAY — estado oficial Vercel + Supabase

**Base desta retomada:** `main` `7e8c148` (`App_Androide_vendas`, 17/11/2026; conferido por clone em 2026-11-17)  
**Produção:** https://nkway.vercel.app  
**Produção reconferida em 2026-11-17 (leitura):** `GET /api/health` → HTTP 200 `{"ok":true}`; `GET /api/versao` → HTTP 200 `{"identificado":true,"commit":"7e8c148f7ab7bfa65473edee077d4b0ffb41f187","commitCurto":"7e8c148","ambiente":"production","origem":"vercel"}`. Após publicar a Etapa 3, conferir de novo o SHA do **novo** commit (health primeiro).

O `main` `086d2cd` contém o Menu × Configurações (item 48), a Auditoria de Caixa única em `/caixa`, a área técnica `/plataforma` e a gestão de assinantes (etapas A, B e C), além de tudo da base anterior (`a16fe24`, impressão, DAV, login sem SQL e logout por `/api/sair`). Pendente local sobre `086d2cd`: a conclusão do A4 não fiscal do DAV e da venda sem nota (item 49 de `CONTEXTO_ARENA.md`), que zera a única falha do baseline (`pdv-62`). O baseline passou em prévia e banco **locais**: typegen, tsc, build, `build_and_start`, smoke 62/62, diagnóstico 240/240 (25 módulos, 0 críticos), suíte PDV/impressão 20 cenários (4 novos do A4), menu × configurações 13 (com HTTP real por perfil), auditoria de caixa 18, fechamento cego 57, ações 172/0. Não houve teste autenticado em produção; o aceite contábil/SEFAZ continua pendente. Nenhuma alteração de Vercel, Supabase, conexão ou segredos.

## 1. Estado pronto — não refazer

- Next.js 16 App Router publicado no Vercel.
- Build, TypeScript e deploy aprovados.
- PostgreSQL hospedado no projeto Supabase **já existente**.
- Vercel conectado ao Supabase por variável secreta `DATABASE_URL` (pooler, porta 6543).
- Usuário PostgreSQL dedicado `nkway_app` criado para a aplicação; a senha nunca deve ir ao GitHub, docs, prints ou chat.
- Tabelas Next `nk_*` criadas no schema `public`, sem RLS por enquanto, porque o acesso é server-side e o tenant é filtrado por `empresa_id`.
- Tabelas legadas sem prefixo permanecem preservadas no mesmo Supabase para migração futura.
- Login e cadastro da empresa funcionam em produção.

**Regra para nova conversa:** não criar outro Supabase, não recomendar Neon, não redefinir senha, não recriar tabelas e não alterar Vercel/Supabase sem uma tarefa explícita ou falha comprovada no health.

## 2. Arquitetura atual

```text
Navegador
  → Vercel / Next.js (Server Components + Server Actions)
  → Drizzle ORM + node-postgres
  → DATABASE_URL secreta
  → Supabase PostgreSQL existente / pooler 6543
  → tabelas nk_* por empresa_id
```

- Login do Next: `nk_usuario` + cookie assinado em `src/lib/session.ts`.
- `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` são do protótipo antigo; podem existir no Vercel, mas a versão Next não as lê e elas não interferem.
- A versão Next não usa `@supabase/supabase-js` nem Supabase Auth no fluxo principal.

## 3. Dois conjuntos de tabelas

### Legado preservado

`empresas`, `usuarios`, `produtos`, `clientes`, `vendas`, `lancamentos`, `nfe_entrada`, `config_fiscal`, `empresas_config`, `erp_estados` e views.

### Next/Drizzle em produção

Definidas em `src/db/schema.ts`: `nk_empresa`, `nk_usuario`, `nk_produto`, `nk_cliente`, `nk_fornecedor`, `nk_venda`, `nk_venda_item`, `nk_movimento`, `nk_entrada`, `nk_conta`, `nk_mdfe`, `nk_devolucao`, `nk_inutilizacao`, `nk_evento_fiscal`, `nk_auditoria`, `nk_caixa_sessao`, `nk_caixa_movimento`, `nk_assinatura`, `nk_assinatura_fatura` (migrações SQL aditivas em `supabase/migrations/2026110*.sql` e auto-aplicação idempotente em `src/db/migracao.ts`).

Regras:

1. Nunca apagar tabelas legadas.
2. Não executar `supabase/schema.sql` novamente para a versão Next.
3. Não rodar `drizzle-kit push --force` sem o filtro `--tablesFilter="nk_*"` no Supabase existente.
4. Alterações futuras de schema exigem backup, revisão e preservação do legado.
5. Migração planejada dos dados legados para `nk_*` disponível em `/migracao` (somente leitura `SELECT` nas tabelas antigas + simulação Dry-Run + importação idempotente auditada, preservando 100% do legado).
6. **Coluna aditiva do motor de caixa:** `nk_venda.status_comercial text` (`supabase/migrations/20261105_caixa_operacao_economica.sql`), anulável e sem default. Aplicada automaticamente por `src/db/migracao.ts` (`add column if not exists`), sem `UPDATE`, sem converter DAV legado, sem nova tabela, sem RLS e sem tocar em `DATABASE_URL`. Confirmado no boot: coluna presente, registros antigos com NULL.

## 4. Vercel

Configuração versionada:

- `vercel.json`: framework `nextjs`, build `npm run build`, output `.next`.
- `tsconfig.json`: exclui sobras Vite que quebram o build.
- `src/db/index.ts`: conexão PostgreSQL preguiçosa para não derrubar a coleta de páginas.

Variáveis:

- `DATABASE_URL`: Secret Production; URI do pooler Supabase na porta 6543 com usuário da aplicação.
- `AUTH_SECRET`: deve ser Secret forte antes de operação comercial.
- `NKWAY_SEED`: ausente/on habilita demo; `off` desliga.
- `NKWAY_DEV_EMAILS` (opcional, Secret): e-mails que podem entrar na área técnica `/plataforma`, separados por vírgula. Ausente = vale só o perfil `desenvolvedor`; definida = só esses e-mails; definida sem nenhum e-mail válido = ninguém. Nunca mostrar o valor.
- `PLATAFORMA_CRYPTO_KEY` (opcional, Secret): chave que cifra os contratos assinados anexados na área técnica (AES-256-GCM). Ausente = usa `DFE_SECRET`, senão `AUTH_SECRET`. **Defina uma chave própria e estável ANTES de anexar contratos reais e não a troque depois**: trocar a chave (ou o `AUTH_SECRET`, se for ele a fonte) deixa os contratos já guardados ilegíveis. Nunca mostrar o valor.
- Variáveis `VITE_*`: legado, ignoradas pelo Next.

Nunca mostrar o campo Valor. Se uma senha aparecer em print/chat, rotacioná-la e atualizar o Vercel.

## 5. Aceite rápido

Antes de investigar qualquer problema de infraestrutura:

1. Abrir `https://nkway.vercel.app/api/health`.
2. Esperado: HTTP 200 e `{"ok":true}` com `X-NKWAY-Commit` e `X-NKWAY-Ambiente`.
3. Abrir `/api/versao` e comparar o SHA completo com o commit publicado (em 2026-11-17: `086d2cdb2b6478d99ab75030d142919cd1c2a628`, `production`). O JSON do health permanece igual. API ausente ou commit não identificado não são falhas da conexão.
4. Abrir `/login` e confirmar acesso; em `/prontidao`, usar **Conferir publicação** com o SHA completo. A conferência checa primeiro o health e não homologa regras fiscais nem substitui o teste das rotas autenticadas.
5. Só se health falhar: olhar Vercel Runtime Logs, sem refazer projeto/banco.

Login demo (enquanto seed estiver ativo): `demo@nkway.com.br` / `nkway123`.

## 6. Próximos trabalhos

- **Etapa 4 · Fase 1 — piloto PWA/TWA (2026-11-17, FEITA localmente, publicação pendente):** o web passa a ser instalável em tela cheia no Android (`/instalar-app`, `manifest.webmanifest` completo com 3 ícones e 2 atalhos, metadata/viewport no layout). Não houve mudança em `sw.js`, PDV, actions, schema, `DATABASE_URL`, segredo, variável, `package.json`, Vercel ou Supabase; o piloto usa o mesmo login por cookie. Para TWA/Play Store, `assetlinks.json` exige a impressão digital real da assinatura, gerada fora do repositório. Roteiro da Fase 2 (app em repo separado) em `APP_ANDROID_ETAPA4.md`. Depois do deploy: health → `/api/versao` → comparar SHA.

- **Etapa 3 — caixa mobile (2026-11-17, FEITA localmente sobre `7e8c148`, publicação pendente):** 5 rotas `/api/mobile/caixa/*` (abrir, movimentar, fechar às cegas, homologar, estado) reaproveitando `src/server/caixaCore.ts` + `src/lib/caixa.ts`; as operações de abertura/movimentação/homologação foram extraídas de `src/server/acoes/caixa.ts` para o núcleo, sem mudar o web. Esperados só no servidor, valores contados em texto (`lerValorDinheiro`), DIVERGE pendente, PIN de gerente, `idFila` e limite de gaveta recusando venda em dinheiro no servidor. Suíte 21 cenários integrada ao smoke (65/65). **Nenhuma mudança de Vercel, Supabase, `DATABASE_URL`, schema, RLS, segredo, variável ou `package.json`.** Depois do deploy: health → `/api/versao` → comparar com o SHA do novo commit. Detalhes no item 52 de `CONTEXTO_ARENA.md` e no §6.3 de `APP_ANDROID_VENDAS.md`.

- **Área técnica da plataforma (2026-11-16, publicada em `a84c388`):** `/plataforma` com financeiro, atrasos, modo demonstração e bloqueio por falta de pagamento, perfil interno `desenvolvedor` e tela `/bloqueio`. **Sem migração e sem DDL:** o bloqueio vive em `nk_empresa.fiscal.bloqueio` (JSONB existente). Nenhum dado de cliente é apagado. Primeiro desenvolvedor: seção 8 abaixo. Não inclui o A4 da venda sem nota (incompleto no `main`; `pdv-62` falha lá). Detalhes no item 45 de `CONTEXTO_ARENA.md`.
- **Auditoria de Caixa única (2026-11-17, publicada em `8d9cb5f`):** a tela `/caixa` passa a ser a Auditoria de Caixa (histórico, conferência e homologação); o menu e a rota antigos de auditoria viram redirecionamento; abrir/fechar caixa fica só no PDV e a ação `fecharCaixa` foi removida (via única `fecharTurnoCego`). **Sem migração e sem variável nova.** Detalhes e limites no item 47 de `CONTEXTO_ARENA.md`.
- **Menu lateral × Configurações (2026-11-17, publicada em `086d2cd`):** “Assinatura e plano” e “Tributação de produtos” saem do menu lateral e ficam só em Configurações (aba Assinatura; aba Fiscal e certificado). O selo do plano e o aviso de teste abrem `/config?aba=plano`. As rotas antigas continuam. **Sem migração e sem variável nova.** Efeito: para operador e vendedor o grupo Financeiro deixa de aparecer. Detalhes no item 48 de `CONTEXTO_ARENA.md`.
- **A4 do DAV e da venda sem nota (2026-11-17, local sobre `086d2cd`, ainda não publicado):** conclusão do layout não fiscal (`DavA4Pdv.tsx` diferencia orçamento × comprovante com pagamentos/troco/confissão; classe `dav-a4-impressao` no PDV; CSS pagina repetindo o cabeçalho da tabela). O `pdv-62` passa e o smoke fica 62/62, diagnóstico 240/240. **Sem migração e sem variável nova.** Detalhes no item 49 de `CONTEXTO_ARENA.md`.
- **Lock do Next (2026-11-09):** o `main` `6e64928` pede `next ^16.4.5` no manifesto, mas o `package-lock.json` publicado ainda resolve 16.2.6 (`npm ci` falha por dessincronia). Este pacote sincroniza o lock e alinha `eslint-config-next`/`postcss`. Sem mudança de variáveis, Vercel ou Supabase.

- **Consolidação a16fe24 (2026-11-12):** o `main` atual já contém as etapas 1 (NCM, `8186ae1`), 2 (CEST) e 3 (perfil no cadastro, ambas em `bf2931d`), seletores/CFOP, DIVERGE, menu, estoque, PDV offline e carga das tabelas. Produção comprovada no mesmo commit via `/api/health` + `/api/versao`. Baseline local verde (smoke 55/55, diagnóstico 228/228, ações 210/0). Próxima tarefa é a etapa 4 geral (aceite contábil + homologação SEFAZ/provedor + chaves live); não reabrir etapas sem falha comprovada.
- **NCM oficial — etapa 1 (código no `main` `8186ae1`, produção `a16fe24` comprovada):** consulta em Produtos e `/api/fiscal/ncm` autenticada; fonte oficial da Receita validada separadamente por download real. Só a seleção explícita muda o NCM do rascunho. Cache persistente por empresa em `nk_catalogo_ncm` (aditiva, idempotente), limite/paginação, datas distintas, timeout e proteção de concorrência; preenchimento manual auditável sem declarar código oficialmente validado. Em falha, mantém última cópia íntegra. Rollback lógico mantém tabela/auditorias. Detalhes: `FISCAL_PRODUTOS.md` e item 27 de `CONTEXTO_ARENA.md`.
- **CEST etapa 2 + perfil etapa 3 (código no `main` `bf2931d`, produção `a16fe24` comprovada):** CEST é referência **local por empresa** (`nk_catalogo_cest`, aditiva) com proveniência declarada — CONFAZ publica só em PDF, sem fonte estruturada adotada, sem seleção automática. Perfil no cadastro com seleção ≠ aplicação, prévia antes/depois no servidor e NCM/CEST preservados por padrão. Detalhes em `FISCAL_PRODUTOS.md` e item 41 de `CONTEXTO_ARENA.md`.
- **Identificação segura de deploy (código no `main`, produção `a16fe24` comprovada):** API pública `/api/versao`, cabeçalhos `X-NKWAY-Commit`/`X-NKWAY-Ambiente` no health (JSON e status preservados), DTO em `/api/prontidao` e conferência em `/prontidao`. Somente SHA completo e ambiente de sistema da Vercel, sem cache, sem banco na nova API e sem valores de segredos. Identificar o commit não comprova homologação fiscal. Referência oficial: https://vercel.com/docs/environment-variables/system-environment-variables.
- **Parametrização fiscal de produtos (código desde `cf0200d`, produção `a16fe24` comprovada no commit):** rota `/config/fiscal/produtos` com códigos e perfis por empresa. Migração aditiva (`nk_fiscal_parametro`, `nk_produto_tributacao`); sem atualização automática de produtos antigos. Emissão recebe parâmetros no contrato canônico, mas cálculos e mapeamento do provedor exigem homologação. IBS/CBS parcial; sem apuração integral de IRPJ/CSLL. Detalhes em `FISCAL_PRODUTOS.md` e item 25 de `CONTEXTO_ARENA.md`.
- **Central e impressão de relatórios:** código no `main` `e78d44c`; health isolado não identifica o commit ativo em produção. Uma entrada `/relatorios` reúne gerais/documentos e PDV, preservando visões distintas; `/dashboard/relatorios/pdv/imprimir` revalida sessão, permissão e tenant, imprime a tabela filtrada em A4 e limita a 10.000 linhas. Sem mudança de banco, RLS ou variáveis. Detalhes no item 24 de `CONTEXTO_ARENA.md`.
- **Reparo de build versionado no main:** o deploy do `main` `43a8e4b` falhou por incluir a cópia antiga `ENTREGA_GITHUB` na verificação TypeScript. A correção no `main` `dd9f0cd` exclui os diretórios de entrega no `tsconfig.json`, sem desativar a verificação da aplicação. O aplicador histórico foi bloqueado para evitar sobrescrever o caixa atual. O `package-lock.json` também foi sincronizado com as dependências já declaradas, pois uma instalação limpa falhava; o manifesto não foi alterado nesta correção. O clone completo passou em instalação limpa, geração de tipos, TypeScript e build com o espelho presente. O health do deploy anterior continua `ok:true`; não houve alteração de conexão, banco, RLS ou segredos. Detalhes no item 23 de `CONTEXTO_ARENA.md`.
- **Relatórios gerenciais de PDV:** código no `main` `dd9f0cd` em `/dashboard/relatorios/pdv` e `GET /api/relatorios/pdv`; health isolado não identifica o commit ativo. Gerente/administrador verificados no servidor, consulta da empresa da sessão, paginação Drizzle e CSV seguro. Não há nova tabela, RLS, SDK Supabase, variável de ambiente ou alteração da conexão. Dados não registrados aparecem como indisponíveis; detalhes em `CONTEXTO_ARENA.md` item 21.
- **Correção de segurança do fechamento cego:** código no `main` `dd9f0cd`, testado localmente; health não identifica o commit ativo. A homologação é exigida por modalidade, inclusive com total líquido zero; `/caixa` não envia esperados de turnos abertos ao navegador. Snapshot, homologação, logs, recolhimento e auditoria são gravados juntos. Turnos antigos não foram modificados. Até publicar e validar o deploy, não presumir que a produção está corrigida. Detalhes e limites no item 22 de `CONTEXTO_ARENA.md`.
- **Dependências:** o `npm audit` identificou alertas na base existente, incluindo um crítico no Next; avaliar correção e compatibilidade em tarefa separada. Nenhuma atualização automática da stack foi aplicada nesta entrega.
- Produto: todas as pendências funcionais da seção 6 de `CONTEXTO_ARENA.md` estão concluídas (incluindo DF-e em `/dfe`, Assinatura com Gateway por CNPJ em `/assinatura` e Migração planejada em `/migracao`). A tela `/prontidao` (`GET /api/prontidao` para checagem por máquina) consolida o que está pronto e o que depende só de chaves externas; mostra apenas nomes de variáveis, booleanos e contagens — nenhum valor de Secret sai do servidor.
- **Não confundir:** DF-e real (A1 + worker mTLS + bucket privado/cofre), assinatura com gateway e migração do legado são código **já entregue**. O que resta é configurar as chaves abaixo quando a operação live começar; health ok não autoriza mexer na conexão.
- Reparo de baseline: a rota de cron `GET|POST /api/dfe/dist` estava documentada, mas ausente no `main`; foi restaurada com autenticação por `DFE_CRON_SECRET`/`CRON_SECRET` (401 sem segredo) e está coberta pelo `smoke.sh`.
- **Etapa 0 (alinhamento sem retrocesso):** a Arena foi alinhada ao `main` `ffa115c` — núcleo único em `src/server/caixaCore.ts` + `src/lib/caixa.ts`, suíte `scripts/testar-caixa-motor.mjs` e diagnóstico com 219 verificações (`cx-1..cx-26`). Aposentados somente `src/lib/operacaoCaixa.ts` e `scripts/testar-motor-caixa.mjs`, sem perda de lógica ou testes. Preservados a Central de prontidão, `/api/dfe/dist`, a coluna aditiva `status_comercial`, os espelhos de entrega e os documentos. **Nenhuma alteração de Vercel, Supabase, `DATABASE_URL`, RLS ou segredos.**
- **Etapa 1 (produto, sem infraestrutura):** perfil `gerente` com `caixa.homologar` / `caixa.auditoria` em `src/lib/permissoes.ts` (checagem server-side por `exigirPermissao()`, sem RLS/JWT client-side). Migração **aditiva** `supabase/migrations/20261106_caixa_quebra_aprovacao.sql`: tabela `nk_caixa_quebra_log` e colunas `status_aprovacao`, `homologado_por_usuario_id`, `fundo_troco` em `nk_caixa_sessao`, auto-aplicadas por `src/db/migracao.ts` com `IF NOT EXISTS`. Nenhum `UPDATE` em dados existentes, nenhuma tabela legada tocada, `DATABASE_URL` intacta.
- **Etapa 2 (produto, sem infraestrutura):** constantes de gaveta (R$ 800 / bloqueio em 120% / fundo de troco R$ 100) no motor puro; `obterEstadoGavetaSessao()` devolve só estado/boolean ao PDV; `fecharTurnoCego()` e `homologarQuebraCaixa()` com `exigirPermissao()`, `confereSenha()` e log auditado; blind balance sem valores esperados no cliente. **Etapa 2b (2026), FEITO — correção do ajuste de fechamento.** `ajustarCaixaFechado()` em `src/server/acoes/caixa.ts` **não sobrescreve mais `valoresEsperados` nem `totalEsperado`** (snapshot imutável do fechamento). Apenas `valoresInformados`, `diferencas`, `totalInformado`, `diferencaTotal` e `justificativaFechamento` são atualizados. Nenhuma variável de ambiente nova, nenhuma alteração de Vercel, Supabase, `DATABASE_URL` ou segredos.
- **Etapa 3 (produto, sem infraestrutura):** Modal de Fechamento Cego em React/Tailwind dentro do `/pdv` (inputs vazios, justificativa e PIN de gerente revelados só após o servidor detectar quebra) e nova rota `/dashboard/auditoria-caixa` restrita a `caixa.auditoria`, com esperado × declarado e homologação remota. `/caixa` foi mantido. Nenhuma variável de ambiente, Vercel, Supabase, `DATABASE_URL` ou segredo alterado.
- **Produto:** motor de apuração/fechamento de caixa corrigido (somente backend). A fonte de verdade é `caixa_sessao_id` + `empresa_id`; todas as vendas comerciais válidas entram, DAV orçamento fica fora, DAV concreto entra uma vez e `DAV + nota` é deduplicado por identidade econômica. Pagamentos divididos e troco exclusivo em dinheiro, cancelamentos com estorno único, fechamento em transação e snapshot imutável. Regras e roteiro manual em `CONTEXTO_ARENA.md` → seção 6c. **Nenhuma alteração de Vercel, Supabase, conexão, RLS ou segredos.**
- Infraestrutura: criar/confirmar `AUTH_SECRET` forte; para migrar dados do protótipo antigo, usar o assistente `/migracao` (lê tabelas legadas por CNPJ/e-mail ou arquivo `.json` de backup com simulação Dry-Run antes de gravar).
- Variáveis opcionais de Assinatura (servidor Vercel, quando ativar cobrança `live`): `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`, `ASAAS_AMBIENTE` (`producao` ou `sandbox`) ou `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` / `BILLING_WEBHOOK_SECRET` (webhook em `/api/assinatura/webhook`; sem elas opera em Sandbox Homologação seguro).
- Variáveis opcionais do Emissor Fiscal de Saída (`/emissor`, servidor Vercel quando ativar SEFAZ `live`): `EMISSOR_FISCAL_PROVIDER` (`focusnfe` | `nuvemfiscal` | `webhook_custom`), `EMISSOR_FISCAL_URL`, `EMISSOR_FISCAL_TOKEN`, `EMISSOR_WEBHOOK_SECRET` (webhook em `/api/fiscal/webhook`) e opcionalmente `EMISSOR_FISCAL_XML_URL`.
- Variáveis opcionais do módulo `/dfe` (servidor Vercel, quando ativar SEFAZ `live`): `DFE_SECRET`, `DFE_SEFAZ_MODE` (`demo` ou `live`), `DFE_MTLS_WORKER_URL`, `DFE_MTLS_WORKER_SECRET`, `DFE_CRON_SECRET` (para `/api/dfe/dist`), e opcionalmente `DFE_STORAGE_URL` + `DFE_STORAGE_SERVICE_KEY` (bucket privado `certificados-a1`; sem eles o `.pfx` usa o cofre AES-256-GCM integrado). Nenhuma altera `DATABASE_URL`.

## 7. Atualização de segurança do Next.js (avaliada em 2026-11-09)

- `npm audit` marcava `next@16.2.6` como **crítico** (faixa afetada `9.3.4-canary.0 - 16.4.0`, incluindo RCEs não autenticados: GHSA-p293-qw3h-jr36, GHSA-2xp9-vwfh-vxw4, GHSA-vcvr-r3jv-pc5j, GHSA-673q-mjm6-r5xr etc.).
- Versão corrigida mais próxima segundo o próprio npm: `fixAvailable = next@16.4.5, isSemVerMajor: false` (`latest` = 16.4.5; 16.5.x é canary e não foi usado). Peer `react ^19.0.0` atendido pelo react 19.2.6; `node >=20.9.0` atendido.
- Compatibilidade: mesma major 16; `next.config.ts` vazio e sem flag `cacheComponents`, portanto o 16.4 não ativa Cache Components neste app (padrão só para create-next-app; vira padrão no Next 17). Sem mudança de API usada (`next typegen`, App Router, server actions, instrumentation).
- Aplicado via ferramenta de instalação de pacotes (sem editar `package.json` à mão): `next` 16.2.6 → 16.4.5, manifesto e `package-lock.json` sincronizados. Após a troca, `npm audit` não reporta mais `next` e há **0 críticos** (restam 21 não críticos preexistentes, majoritariamente dev/transitivos).
- Validação completa após a troca: `next typegen`, `tsc --noEmit`, `npm run build`, `build_and_start`, `smoke.sh --sem-build` 51/51 (diagnóstico 226/226) e `acoes.sh` 206 chamadas sem erro 500 — tudo verde.
- Pendências de dependência (não urgentes, avaliar separadamente, sem `audit fix --force`): `eslint-config-next@16.2.6` (moderado, correção só em outra major segundo o audit) e transitivos de dev (postcss, sharp, js-yaml, nanoid, brace-expansion, browserslist, source-map-js, zod).
- Nenhuma alteração de Vercel, Supabase, conexão, banco, RLS ou segredos. Publicação no Vercel ocorre ao publicar o commit (ver `/api/versao` após o deploy).


## 8. Primeiro usuário desenvolvedor (operacional, depois do deploy)

Nenhuma tela atribui o perfil `desenvolvedor` (é interno). Faça uma vez, no SQL Editor do Supabase **existente** (nada de schema, só uma linha de `nk_usuario`):

```sql
-- 1) conferir que a linha certa será alterada (deve voltar exatamente 1 linha)
select id, email, papel from nk_usuario where lower(email) = lower('SEU_EMAIL');
-- 2) aplicar o perfil interno
update nk_usuario set papel = 'desenvolvedor' where lower(email) = lower('SEU_EMAIL');
-- desfazer, se precisar
update nk_usuario set papel = 'administrador' where lower(email) = lower('SEU_EMAIL');
```

- **Ordem importa: aplique o SQL só DEPOIS de publicar e de o deploy estar no ar** (confira o SHA novo em `/api/versao`). O código antigo não conhece o perfil e trata qualquer papel desconhecido como `operador`: quem recebesse `desenvolvedor` antes do deploy perderia, por algumas horas, as permissões de administrador.
- Vale na próxima página aberta (o perfil é lido a cada requisição). Entre com esse usuário e abra `/plataforma` (o menu mostra o grupo **Plataforma**).
- Quem não tem o perfil recebe 404 em `/plataforma`; administrador de empresa não herda nada disso.
- Recomendado: criar `NKWAY_DEV_EMAILS` na Vercel (Secret, e-mails separados por vírgula) e fazer **Redeploy**. Com ela, só esses e-mails entram, mesmo com o perfil aplicado. Nunca exibir o valor.
- A empresa-sede do desenvolvedor não pode ser bloqueada, e o desenvolvedor nunca fica trancado para fora.
- Bloquear **não apaga nada**. Pagar a fatura **não desbloqueia sozinho**: desbloqueie em `/plataforma` com um motivo.
- Não rode `supabase/schema.sql`, `drizzle-kit push --force` nem nada com `DATABASE_URL` para isso.

## 9. Gestão de assinantes (etapas A, B e C) — o que fazer depois do deploy

- **Tabelas novas, sem ação sua:** `nk_plataforma_evento`, `nk_plataforma_empresa`, `nk_plataforma_mrr_dia` e `nk_plataforma_contrato` são criadas sozinhas no boot do servidor por `src/db/migracao.ts` (aditivas e idempotentes). Os arquivos `supabase/migrations/20261116_plataforma_gestao.sql` e `20261117_plataforma_contrato.sql` existem só como referência: **não precisa rodar à mão**. Nenhum dado existente é alterado.
- **Perfis da equipe** (só por SQL, como o desenvolvedor; confira que volta 1 linha antes do `update`; valores exatos em minúsculas):
```sql
update nk_usuario set papel = 'suporte'    where id = 'COLE-AQUI-O-ID';  -- ver e anotar
update nk_usuario set papel = 'financeiro' where id = 'COLE-AQUI-O-ID';  -- ver, notas, cortesia/teste, bloquear e contratos
```
- Os perfis `suporte` e `financeiro` também respeitam `NKWAY_DEV_EMAILS` (se definida, só esses e-mails entram). Na própria empresa o financeiro age como gerente e o suporte como operador. O contratante nunca os vê.
- **Modo somente leitura:** a empresa continua consultando e exportando (documentos, XML, relatórios, auditoria); PDV, vendas e qualquer alteração ficam suspensos. Bloqueio **total** fecha painel e PDV. Em ambos a equipe da plataforma não é afetada.
- **Bloqueio agendado:** vale sozinho a partir da data (não há rotina agendada; vale na primeira requisição do dia, fuso de Rondônia). Dá para cancelar antes ou desbloquear depois.
- **Contrato assinado:** PDF/P7S/P7M/XML até 4 MB. A tela **detecta** assinatura digital, mas **não valida** a cadeia nem a validade jurídica: confira no verificador oficial (ITI ou gov.br) antes de arquivar. O conteúdo é guardado cifrado.
- **Teste rápido após publicar:** abra `/plataforma` com o desenvolvedor → ficha de uma empresa → anexe um PDF assinado → baixe de volta e confira que é o mesmo arquivo.
- Não rode `supabase/schema.sql`, `drizzle-kit push --force` nem nada com `DATABASE_URL` para isto.

## Segurança do login: criar `AUTH_SECRET` sem derrubar senhas (27/11/2026)

Situação encontrada em 27/11/2026: a produção não tinha `AUTH_SECRET`. O cookie de login e o token do app eram assinados com o segredo de desenvolvimento que está no código, e os webhooks de assinatura e fiscal aceitavam esse mesmo valor como credencial.

O que mudou no código (7 arquivos):

- `src/lib/session.ts`: `confereSenha` aceita o segredo atual, os listados em `AUTH_SECRET_ANTERIOR` e o segredo de desenvolvimento (com o qual as senhas foram gravadas até aqui). `hashSenha` grava sempre com o segredo atual. Nova função `senhaPrecisaRegravar`. O formato `v1.<sal>.<hash>` não mudou.
- `src/server/acoes/auth.ts` e `src/server/mobileCore.ts`: no login (web e app), a senha conferida por um segredo antigo é regravada com o atual.
- `src/server/assinaturaGateway.ts` e `src/server/emissorFiscalCore.ts`: o segredo de desenvolvimento só autentica webhook FORA da Vercel. Na Vercel, sem segredo configurado, o webhook recusa tudo (inclusive HMAC com chave vazia).
- `src/server/dfeCore.ts` e `src/server/plataformaContratos.ts`: a decifragem tenta o segredo atual e depois os anteriores da cadeia. Criar `AUTH_SECRET`, `DFE_SECRET` ou `PLATAFORMA_CRYPTO_KEY` depois não torna ilegível o A1 ou o contrato já gravado.

Ordem segura:

1. Publicar estes arquivos (commit + push). Sem `AUTH_SECRET`, nada muda para quem usa; os webhooks já passam a recusar o segredo de desenvolvimento.
2. Só depois, criar `AUTH_SECRET` (Secret, 32 caracteres ou mais) na Vercel e fazer Redeploy. Todos entram de novo uma vez; as senhas continuam valendo.

Regras depois que `AUTH_SECRET` existir:

- Não apagar. As senhas regravadas e o que for cifrado depois dependem dele.
- Para trocar: criar `AUTH_SECRET_ANTERIOR` com o valor antigo (vários, separados por vírgula), trocar `AUTH_SECRET` e fazer Redeploy.
- Nunca criar `AUTH_SECRET` com o código anterior a esta mudança no ar: todas as senhas param de conferir.

O que esta mudança NÃO faz (pendências):

- O hash de senha continua sendo HMAC-SHA256 com sal e segredo; não é scrypt nem argon2.
- Sem `AUTH_SECRET`, cookie e token continuam assinados com o segredo de desenvolvimento (o servidor não se recusa a subir).
- Senhas, A1 e contratos gravados antes continuam protegidos pelo segredo antigo até serem regravados (login, reenvio do A1, novo envio do contrato).

Validação em 27/11/2026, em banco local descartável: typegen, tsc e build; smoke 65/65; fases 100%; mobile 17 + 12 + 21; plataforma 62 + 28; auditoria de caixa 18; fechamento cego 57; NCM 85; CEST 28; diagnóstico 240/240; ações 172/0; e testes específicos de login web e app, cookie e token forjados, webhooks, remoção e rodízio do segredo.

## Assinatura com o Asaas: configuração e correções (28/11/2026)

Configuração conferida em 28/11/2026, com o Asaas de teste:

- Variáveis na Vercel (Produção): `ASAAS_API_KEY`, `ASAAS_AMBIENTE` e `ASAAS_WEBHOOK_TOKEN`.
- `ASAAS_AMBIENTE` aceita só a palavra `sandbox`. Qualquer outro valor, ou a variável ausente, significa produção. Chave e ambiente têm de ser do mesmo lado: chave `$aact_hmlg_` com `sandbox`; chave `$aact_prod_` sem a variável.
- Webhook no Asaas: `https://nkway.com.br/api/assinatura/webhook`, token igual ao `ASAAS_WEBHOOK_TOKEN`, eventos `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`, `PAYMENT_OVERDUE` e `SUBSCRIPTION_DELETED`. Sandbox e produção são contas separadas no Asaas: o webhook precisa existir nas duas.
- Teste de ponta a ponta feito em 28/11/2026 na empresa demo: a contratação por boleto criou a cobrança no Asaas de teste; a confirmação do recebimento no Asaas chegou pelo webhook, quitou a fatura e ativou o contrato.

O que mudou no código (4 arquivos):

- `src/server/acoes/assinatura.ts`, `contratarAssinaturaCnpj`: o gateway é chamado ANTES de encerrar o contrato anterior. O encerramento do anterior e a gravação do novo ficam em uma transação. Se o gateway recusar, nada muda; se o banco falhar depois, o contrato recém-criado no gateway é desfeito. Os contratos substituídos só são excluídos no gateway depois que o novo está gravado.
- `src/server/acoes/assinatura.ts`, `confirmarPagamentoSandbox`: só funciona no modo de homologação (sem chave de gateway). Com gateway real ligado, recusa.
- `src/views/Assinatura.tsx`: o botão "Simular webhook pago" some quando há gateway real.
- `src/server/assinaturaGateway.ts`, `processarEventoWebhookAssinatura`: `SUBSCRIPTION_DELETED` de um contrato que este sistema já encerrou (substituído, cancelado ou com cancelamento agendado para o fim do ciclo) e `PAYMENT_OVERDUE` de contrato cancelado são ignorados. Antes, a exclusão que o próprio sistema fazia no gateway voltava como aviso e rebaixava a empresa para o MEI Start.
- `src/app/api/assinatura/webhook/route.ts`: aviso autêntico que não corresponde a nenhuma assinatura deste sistema responde 200 com `ignorado: true` (antes, 422). Com 15 falhas seguidas o Asaas interrompe a fila.

Pendências conhecidas (não tratadas aqui):

- Renovação: a cobrança do segundo mês em diante é criada pelo Asaas e não vira fatura no sistema; o pagamento dela não prorroga `proximo_vencimento`.
- Não há regra automática para fim do trial, inadimplência ou fim do ciclo: `trial_until`, a situação `inadimplente` e `cancelar_ao_fim_do_ciclo` não bloqueiam nem rebaixam ninguém sozinhos. Com esta mudança, o contrato com cancelamento agendado permanece ativo até existir essa rotina.
- `PAYMENT_CONFIRMED` de um contrato já cancelado ainda reativa esse contrato.
- A empresa demo é pública e pode contratar: impedir antes de usar a chave de produção do Asaas.
- Contratos ativados no modo de homologação (gateway `sandbox`) antes de 28/11/2026 continuam ativos sem cobrança: revisar antes de abrir para clientes.
- Sem `ASAAS_API_KEY`, o sistema volta ao modo de homologação, que aprova cartão na hora: não remover a chave em produção.
- No painel do Asaas Sandbox (`sandbox.asaas.com`), a aba **Configurações → Meu usuário** exibe um CPF, data de nascimento (`01/01/1990`) e renda simulados gerados pelo próprio Asaas para aprovação automática da conta de testes (`docs.asaas.com/docs/approval-of-accounts`). Esses dados são internos do Sandbox e não existem na conta de Produção (`www.asaas.com`).

Validação em 28/11/2026, em banco local descartável: typegen, tsc e build; smoke 65/65; fases 100%; mobile 17 + 12 + 21; plataforma 62 + 28; diagnóstico 240/240; ações 172/0; e 12 verificações específicas da assinatura, executadas no código anterior (defeitos reproduzidos) e no novo (corrigidos). O caminho com o Asaas de verdade não foi executado nesses testes (sem a chave): foi coberto pelo modo de homologação e por uma chave inválida, que faz o Asaas recusar.

## Cadastro de produtos (5 correções) + Conformidade fiscal DANFE/NFC-e e Reforma 2027 (2026-12-08)

- `src/server/acoes/cadastros.ts`, `src/server/acoes/entradas.ts`, `src/views/Produtos.tsx`, `src/components/ConsultaNcm.tsx`, `src/components/ConsultaCest.tsx`, `src/components/CamposTributarios.tsx` e `src/views/TributacaoProdutos.tsx`: (1) código interno (`sku`) gerado automaticamente pelo servidor como número inteiro sequencial único por empresa (`"1"`, `"2"`, `"3"`…) sob trava transacional `pg_advisory_xact_lock`, imutável após criado; (2) margem e markup recalculados automaticamente ao informar custo e preço de venda; (3) duplicar produto abre imediatamente o modal de edição com a cópia carregada; (4) estoque atual editável tanto no cadastro quanto na alteração; (5) NCM, CEST, CFOP, CSOSN/CST, cClassTrib e GTIN restritos ao tipo de caractere e tamanho oficial.
- `src/lib/qrNfce.ts`, `src/lib/qrcode.ts`, `src/lib/reformaTributaria.ts`, `src/lib/emissorFiscal.ts`, `src/lib/danfe.ts`, `src/lib/operacoesPdv.ts`, `src/server/dados.ts`, `src/views/Documentos.tsx` e `src/components/Impressao.tsx`: QR Code oficial v2 da NFC-e (URL das 27 UFs + SHA-1), gerador QR até a versão 9 (230 bytes), propagação de `ncm`, `cfop`, `csosn`, alíquotas e `cClassTrib` para a impressão em `/documentos` e F3, e régua 2026–2033 da LC 214/2025 com alertas na pré-validação. Suítes `testar-produtos-e-escala.mjs` (8/8) e `testar-documentos-fiscais.mjs` (8/8).
- **4 Ajustes do App (`nkway-app` base `fc039ac`) e responsividade móvel em Produtos (`nkway` base `dc0f390`) — 2026-12-08:** Home do app exibindo somente "Nova Venda" (sem dados de venda/financeiro), campo de desconto no fechamento da venda, comprovante pós-venda em formato Cupom 80c com compartilhamento PDF e impressão em impressora instalada, e acesso direto a Editar e Duplicar produto pelo menu Cadastros no celular (`tests/testar-contrato-oficial.mjs` 30/30).
