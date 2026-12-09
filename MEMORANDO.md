## Melhorias do PDV (entrega local, 2026-12-09)

Base conferida no GitHub/produção: `e46c66f`. Pagamento dividido, estoque e Cardápio já publicados e testados. Este pacote acrescenta apenas melhorias de PDV —

- **Config → PDV e impressão → 11 · Cores, logomarca e slide de promoções**: cores do PDV/consulta, logomarca (PNG/JPEG de até 48 KB no cadastro), slide rotativo de ofertas (5 s) na tela inicial e na tela de consulta (F7), opção de usar o preço promocional do produto na venda.
- **Aba 12 · Descontos**: mestre “Habilitar desconto nas vendas” (desligado trava item e fechamento), item ligável/desligável, fechamento ligável/desligável, validação do % máximo do item (cadastro de produto) e do % máximo geral (default 10% sobre o subtotal líquido) — reforçada no servidor em `pdvCore.ts`.
- **Cadastro de produtos reformulado** em 4 abas (Venda e Preços / Estoque e Grade / Fiscal e Tributação / PDV e Balança), conforme imagens enviadas, com F2/F3, calculadora de margem, promocional e gerador de grade (cores/tamanhos) e campos fiscais adicionais.
- Migração aditiva `2026-12-09-pdv-2` (nk_produto): `preco_promo`, `promocao_inicio`, `promocao_fim`, `destacar_promo`, `desconto_maximo`, `controla_estoque`, `codigo_balanca`, `ipi_cst`, `ipi_aliq`, `mva`, `origem_mercadoria`, `info_nfe`, `isento_icms`. Não recria nem altera dados existentes.
- Balança (ao vivo por ENQ/TCP) e Elgin i9 / Bematech MP4200 TH: suporte técnico documentado em `docs/BALANCA_E_IMPRESSORAS_TERMICAS.md` (etiqueta EAN-13 já funciona; leitura ao vivo exige agente local, protótipo incluído).
- **Não publicado. Validar a migração em prévia local com o banco de teste antes de produção.** Sem APK neste pacote (app não alterado).

## Estoque e Cardápio do app (entrega local, 2026-12-08)

Bases conferidas: ERP GitHub/produção `11ec47a`, app `dbaaf14`. Pagamento dividido está publicado no código e foi testado pela usuária. Este pacote não altera a cobrança.

- Configurações → PDV e impressão: `permitirVendaSemEstoque` inicia desligado. Quando marcado, permite venda com saldo zerado ou insuficiente, inclusive saldo negativo. O núcleo usado pelo PDV web e pelo app confere a soma por produto e grava venda, estoque e kardex na mesma transação.
- Produtos: campo de imagem e opção Cardápio. O browser reduz a foto para JPEG de até 512 px; o servidor valida e entrega por rota autenticada da própria empresa. A migração oficial aditiva cria `nk_produto_apresentacao`, sem recriar `nk_produto` nem alterar registros existentes.
- Sync: saldo, Cardápio e versão da foto; sem bytes de imagem. Itens desativados saem do delta e `cardapioIds` reflete a seleção ativa completa. No app, toque no item da Home abre o PDV com uma unidade, sem finalizar automaticamente.
- Aplicar no ERP e validar a migração em prévia com banco local existente antes do app. Sem deploy nem APK nesta entrega local.

## Pagamento dividido no app e no ERP (pacote local, 2026-12-08)

Bases de referência: ERP `3f75bdb`; app `205f001`. O ERP já recebia a lista de formas em `POST /api/mobile/vendas`. A entrega local elimina a tolerância de um centavo, mantém as parcelas líquidas no caixa e preserva o troco no reenvio com o mesmo `idFila` usando `recebido` no JSON já existente. O limite da gaveta continua valendo para novas vendas. Sem migração ou segredo novo.

Aplicar e testar primeiro no ERP local. Os casos sem banco estão em `node scripts/testar-pdv-complemento2.mjs --puro`; a validação HTTP exige prévia e banco locais com `node scripts/testar-mobile-vendas.mjs --http`. O app depende desse comportamento no servidor. Não há publicação ou APK nesta entrega.

## Documentos fiscais: tributos por item, Total do IBS/CBS/IS e CRT (NT 2026.010) — 2026-12-04

**Base publicada:** site `89efffa` ("Duplicar_prondutos_Escala"); app `298d826` ("qrcodpix").

**Feito no site (pacote `downloads/documentos-fiscais/`, base `89efffa`, 11 arquivos):** as alíquotas do produto (ICMS, PIS, Cofins, IBS e CBS) chegam aos itens do cupom e do DANFE — os tributos saíam zerados e com o percentual aplicado duas vezes. DANFE A4 ganhou o bloco "Total do IBS/CBS/IS" (CBS e IBS UF preenchidos; o que não existe na operação fica sem valor), o CRT no quadro do emitente e a linha de IBS e CBS por item. O cupom de 80 mm ganhou a linha de IBS e CBS e a divisão Federal × Municipal/Estadual corrigida.

**Pendente para a conformidade plena:** divisão do IBS em UF e Município, Imposto Seletivo, grupo de redução, `cClassTrib` por item e o XML com os grupos de impostos por item e o IBSCBSTot (a emissão real depende de um provedor como Nuvem Fiscal ou Focus NFe).

**Validação no sandbox (base `e2e2cb9`):** typegen, tsc, build, `build_and_start`, smoke 70/70, E7+E8 32/32, pessoa física 14/14, documentos fiscais 6/6, ações 174 chamadas/0 erro 500.

## Duplicar produto + blindagem de escala para vários assinantes (2026-12-04)

**Base publicada:** site `e2e2cb9` ("decisões"); app `298d826` ("qrcodpix").

**1) Duplicar produto (novo).** Botão "Duplicar produto" na lista de Produtos e ação `duplicarProduto` (`src/server/acoes/cadastros.ts`, permissão `cadastros.produtos`): a cópia herda a ficha e os parâmetros fiscais e nasce sem estoque, sem código de barras e com SKU próprio; audita `produto.duplicar`.

**2) Blindagem de escala.** Pool limitado a 5 conexões por instância (ajustável por `NKWAY_POOL_MAX`), com tempo limite de conexão (8 s) e de consulta (20 s); migrações do boot com marca de versão em `nk_manutencao` (não repetem 65 DDL a cada cold start — **aumente `VERSAO_MIGRACOES` ao acrescentar comandos**); índices `nk_produto (empresa_id, atualizado_em)` e `nk_venda (empresa_id, data)`.

**Observado e ainda não tratado:** sync completo carrega todos os produtos e clientes; painel do Dashboard com 7 consultas por carga; sem limite de tentativas por IP em login/cadastro.

**Validação no sandbox (base `e2e2cb9`):** typegen, tsc, build, `build_and_start`, smoke 69/69, E7+E8 32/32, pessoa física 14/14, produtos e escala 6/6, ações 174 chamadas/0 erro 500.

## Ponto 4 dos pendentes — protótipo Next retirado do app + decisões dos pontos 3, 5 e 6 (2026-12-04)

**Bases publicadas e conferidas:** site `1cda60e` ("home_site"); app `8b4910e` ("home_app").

**Feito no app (pacote `downloads/nkway-app-sem-prototipo/`, base `8b4910e`):** removidos `src/app/`, `src/db/`, `src/lib/`, `next.config.ts`, `drizzle.config.json`, `postcss.config.mjs` e `eslint.config.mjs` (protótipo com contrato diferente do site e gerador de Pix falso); atualizados `README.md`, `CONTINUAR_APP.txt` e `tsconfig.json`. Remoção com backup em %TEMP%, conferência de imports e recusa da pasta do site; `package.json` e `package-lock.json` intactos.

**Decisões registradas:** (3) catálogo inicial continua VAZIO, com o aviso que já existe no app; (5) Etapa 6 do protótipo ABANDONADA; (6) `NKWAY_TECH_TOKEN` fica como está.

**Validação:** clone sem o protótipo com `npx tsc --noEmit` sem erros e teste do contrato 25/25; site (sandbox, base `1cda60e`) com smoke 68/68, E7+E8 32/32, pessoa física 14/14, resumo 5/5, venda mobile 13/13 e ações 172/0.

**Falta:** aceite no celular e o "PDV no celular com menos botões". O `nkway-app` deve voltar a privado; Asaas em produção antes de vender.

## Ponto 2 dos pendentes — totais da Home do app (2026-12-04)

**Bases publicadas e conferidas:** site `f3421ec` ("credito_debito"); app `0ac98ad` ("credito_debito"). Produção: `/api/health` `{"ok":true}` e `/api/versao` = `f3421ec`.

**Feito no site (pacote `downloads/resumo-home/`, base `f3421ec`, 9 arquivos):** nova rota `GET /api/mobile/resumo` (`src/server/mobileResumo.ts` + `src/app/api/mobile/resumo/route.ts`): totais de vendas FATURADAS da empresa do token — `hoje { vendas, total }`, `mes { vendas, total }`, `ticketMedio` do mês e a situação do caixa do operador (`caixa { aberto, numero, terminal, operador }`), nunca o valor esperado (o fechamento continua cego). Dia e mês no fuso America/Sao_Paulo; DAV em aberto, cancelada e mês anterior ficam de fora; 401 sem token e 403 para empresa bloqueada. Suíte nova `scripts/testar-mobile-resumo.mjs` (5 cenários) entrou no smoke.

**Validação no sandbox (base `f3421ec`):** typegen, tsc, build, `build_and_start`, smoke 68/68, E7+E8 32/32, pessoa física 14/14, resumo 5/5, venda mobile 13/13, ações 172 chamadas/0 erro 500. Sem migração, schema, dependência, `package.json` ou segredo.

**Depois:** app — a Home mostra "Vendas da loja: hoje, mês, ticket médio" com o que a rota devolver (pacote próprio, base `0ac98ad`). Em seguida: os 4 pontos restantes e o aceite no celular.

## Ponto 1 dos pendentes — crédito ou débito na cobrança (2026-12-04)

**Bases publicadas e conferidas:** site `ff62e61` ("Pix_estatico"); app `443b83e` ("pix_estatico_app"). Produção: `/api/health` `{"ok":true}` e `/api/versao` = `ff62e61`.

**Feito no site (pacote `downloads/credito-debito/`, base `ff62e61`, 7 arquivos):** o site já aceitava a forma `debito` (está em `FORMAS_PAGAMENTO`, no motor de caixa e nas formas do estado do caixa); agora isso está provado no caminho mobile e documentado no contrato. Novo cenário em `scripts/testar-mobile-vendas.mjs` (13 cenários): venda sem nota no débito grava `forma_pagamento = debito` e a parcela `debito`; no crédito continua `credito`. Nenhuma mudança de regra, schema, migração, dependência, `package.json` ou segredo.

**Validação no sandbox (base `ff62e61`):** typegen, tsc, build, `build_and_start`, smoke 67/67, E7+E8 32/32, pessoa física 14/14, venda mobile 13/13, ações 172 chamadas/0 erro 500.

**Depois:** app — na tela Cobrar, "Cartão" pergunta **Crédito ou Débito** e envia `credito` ou `debito` (pacote próprio, base `443b83e`). Em seguida: aceite no celular e os outros 5 pontos pendentes.

## Pix estático na venda — site (2026-12-04)

**Bases publicadas e conferidas:** site `c5fee31` ("pessoa_fisica"); app `53b776a` ("pessoafisica_imple", os 5 arquivos do pacote da pessoa física). Produção: `/api/health` `{"ok":true}` e `/api/versao` = `c5fee31`.

**Feito no site (pacote `downloads/pix-estatico/`, base `c5fee31`, 11 arquivos):** novo campo `pixEstatico` na configuração do PDV (`src/lib/pdvImpressao.ts`) — o "Pix copia e cola" da empresa, normalizado (quebras de linha e espaços das pontas removidos; os espaços de dentro do código são do próprio payload e ficam) e só aceito se passar em `validarPayloadPixEmv` (CRC-16 do BR Code). Código inválido nunca chega ao app: o sanitizador devolve vazio e `salvarConfigPdv` recusa com mensagem clara sem alterar o que estava salvo. Tela nova em Configurações → PDV e impressão para colar o código. O sync entrega o campo em `config.pixEstatico` (vazio = sem código).

**Arquivos:** `src/lib/pdvImpressao.ts`, `src/server/acoes/config.ts`, `src/views/Config.tsx`, `scripts/testar-pdv-impressao.mjs` (24 cenários), `scripts/testar-e7-e8.mjs` (32 verificações, inclui o sync), `scripts/smoke.sh` e os documentos.

**Validação no sandbox (base `c5fee31`):** typegen, tsc, build, `build_and_start`, smoke 67/67, E7+E8 32/32, pessoa física 14/14, ações 172 chamadas/0 erro 500. Sem migração, schema, dependência, `package.json` ou segredo.

**Depois:** app (guardar `config` no cache e mostrar o código na tela Cobrar → Pix, texto grande + Compartilhar; QR depois, se pedido). Em seguida: aceite no celular e os 6 pontos pendentes. O `nkway-app` deve voltar a privado; Asaas em produção antes de vender.

## Pessoa física no cadastro pelo app (CPF) — 2026-12-04

**Base publicada e conferida antes de mexer:** site `96aa6d5` ("ultimas-alterações": UF SP + `POST /api/mobile/entrar-web`); app `772ee5c` ("ajuste_app", 10 arquivos do pacote de ajustes). Produção: `/api/health` `{"ok":true}` e `/api/versao` = `96aa6d5`.

**Feito no site (pacote `downloads/pessoa-fisica/`, base `96aa6d5`, 14 arquivos):** o cadastro pelo app aceita CPF (11 dígitos com DV) ou CNPJ (14); o campo continua sendo `cnpj` (o app manda os dígitos do CPF nele) e também aceita `cpf`/`documento`. `nk_empresa.fiscal.tipoPessoa` guarda "F" ou "J" e o JSONB `fiscal` não sai no contrato. A assinatura cobra no CPF ou no CNPJ (`validarDocumentoAssinatura`; o Asaas recebe `cpfCnpj`); `nk_assinatura.cnpj` e `nk_assinatura_fatura.cnpj` guardam o documento; contratar com um CNPJ regulariza a conta para "J"; o webhook aceita 11 ou 14 dígitos. O emissor fiscal continua exigindo CNPJ válido: conta de pessoa física não emite NF-e/NFC-e. O cadastro do site (web) continua só CNPJ.

**Arquivos:** `src/lib/validacao.ts`, `src/server/mobileCadastro.ts`, `src/lib/assinatura.ts`, `src/server/assinaturaContratacao.ts`, `src/server/assinaturaGateway.ts`, `src/server/diagnostico.ts`, `scripts/testar-e7-e8.mjs` (31 verificações, inclui CPF), `scripts/testar-pessoa-fisica.mjs` (novo, 14 verificações), `scripts/smoke.sh` (passa a rodar a suíte de pessoa física) e os documentos.

**Validação no sandbox (base `96aa6d5`):** typegen, tsc, build, `build_and_start`, smoke 67/67, E7+E8 31/31, pessoa física 14/14, ações 172 chamadas/0 erro 500. Sem migração, schema, dependência, `package.json` ou segredo.

**Depois:** app (campo "CPF ou CNPJ" e validação em `src/contrato.ts`, pacote próprio, depois deste publicado); Pix estático na venda (site, depois app); os 6 pontos pendentes. O `nkway-app` deve voltar a privado; Asaas em produção antes de vender.

## Publicação E7/E8 conferida + correção da UF SP (2026-12-02)

**Publicado e conferido:** `main` e produção = `d68a89484f91ecec7b5f7a77be712bde63fe24f8` (`ETAPA_E7_ASSINATURA`), health `{"ok":true}`. Em produção, só leitura: `POST /api/mobile/cadastro` com `{}` → 400 em JSON; `/api/mobile/assinatura` sem token → 401; `/tecnica` → 200; `/api/tecnica/precos` sem sessão → 401; `/api/versao` mostra o preço vigente do plano `app` (R$ 59,90), sinal de que a migração aditiva do boot rodou. O mesmo commit passou no sandbox: typegen, tsc, build, `build_and_start`, smoke 65/65, ações 172/0 e suíte E7+E8 26/26. Conferido também que conta criada pelo app (senha scrypt, plano `app`) entra pelo login do site e abre as telas do ERP sem erro.

**Defeito encontrado na versão publicada e corrigido localmente (publicação pendente):** `UFS` e `UF_NUMERO` em `src/lib/dominio.ts` não tinham **SP**. Efeito em produção: cadastro pelo app com UF SP devolve 400 (`campo: "uf"`); no site, SP não aparece em Cadastro, Configurações, Clientes e MDF-e, e o emissor recusa emitente de SP. Correção aditiva: SP (São Paulo, código 35) nas duas tabelas — 27 UFs. A suíte `scripts/testar-e7-e8.mjs` ganhou o cenário de empresa de SP (27 verificações) e passou a rodar dentro do `scripts/smoke.sh`. Validação com a correção: typegen, tsc, build, `build_and_start`, smoke 66/66 (a suíte E7+E8 entrou no smoke, 27/27) e ações 172 chamadas/0 erro 500. Pacote em `downloads/` no formato do aplicador oficial (`APLICAR_PACOTE.cmd`, manifesto `E7-E8-arquivos.txt`, 9 arquivos). Sem schema, migração, variável ou `package.json`.

**Pendências que dependem da usuária:** (1) publicar a correção da UF SP; (2) `NKWAY_TECH_TOKEN` **não está configurado** na Vercel (`GET /api/tecnica/sessao` responde `configurado:false`): o login por token da `/tecnica` fica indisponível (503) — não existe senha padrão — e quem tem perfil de plataforma continua entrando pela sessão normal. Configurar só se quiser o login por token: gerar um valor forte, gravar como Secret na Vercel, nunca mostrar em chat/print; (3) aceite do app em um celular Android: criar conta (201/400), entrar, sincronizar, vender, ver a assinatura e gerar o Pix em sandbox.

**Observações para decidir depois (não são defeito):** conta criada pelo app nasce sem produtos e sem clientes (o cadastro do site cria catálogo de exemplo; o do app não) — os produtos são cadastrados no site com a mesma conta; `POST /api/mobile/assinatura` aceita cartão, então os dados do cartão passam pelo app — avaliar oferecer só Pix/boleto no app; o auto-cadastro (site e app) não limita tentativas por IP. Um pacote alternativo de cadastro (`cadastroCore.ts`), preparado em outra conversa antes desta publicação, **não foi publicado e foi descartado** para não sobrescrever a versão em produção.

## E7 — pendência confirmada e implementação compatível (2026-12-01)

A E7 estava pendente porque o ERP `main` `3e6edd1` não tinha `POST /api/mobile/cadastro` nem `POST /api/mobile/assinatura`; ambas retornavam 404. O app separado não era a causa. Foram implementadas no ERP, reutilizando `nk_empresa`, `nk_usuario`, token HMAC mobile, núcleo de assinatura/Asaas e catálogo E8 existente. Cadastro retorna 201/400 JSON, trial D1 de 14 dias, carência 3, leitura 30 e bloqueio; senha nova usa scrypt com compatibilidade HMAC. O plano Android é separado (`app`, R$ 59,90).

E8 foi adaptado ao schema real: `nk_assinatura_preco`, `nk_assinatura_reajuste`, `nk_assinatura_auditoria_preco`, `preco_id` existente e colunas aditivas `origem_valor`/`observacao_valor`. `/tecnica` e APIs técnicas reutilizam os núcleos de `/plataforma`; token técnico exige `NKWAY_TECH_TOKEN` (sem fallback hardcoded). Migração local aplicada duas vezes sem erro; suíte E7/E8 26/26, incluindo contratação PIX sandbox e proteção do contrato após correção simulada de tabela. Nenhuma migração ou deploy foi feito no Supabase/Vercel de produção nesta sessão.

## Atualização de retomada — 2026-12-01

Validação local do ERP nesta sessão: typegen, TypeScript, build, `build_and_start`, smoke 65/65, diagnóstico 240/240 e ações 172/0. O app separado passou com 9 testes e bundles Expo web/Android.
`main` e produção conferidos em `3e6edd1b3c44165f877653c765cf4af3a5b3dd9a` (`3e6edd1`). Health 200; `/api/versao` igual nos dois domínios. O estado `143a575` da mensagem anterior é histórico. O commit atual contém os arquivos E8 Etapa 5 (`etapa5_assinatura`); esta sessão não alterou E8 nem aplicou migração no Supabase.

Etapa 3 mobile e piloto PWA/Fase 1 estão no `main` atual. A Fase 2 Android foi criada separadamente em `/tmp/nkway-app` e entregue em `downloads/nkway-app/`, sem `package.json` novo no ERP. Login por token, SQLite, sync delta, WorkManager (mínimo 15 min), carrinho, pagamento dividido, outbox, câmera, caixa e recibo estão implementados; validação: TypeScript, 9 testes e bundles web/Android. Não houve publicação do app nem build EAS/APK nesta sessão.

# MEMORANDO — Acesso aos arquivos e configurações futuras (NKWAY)

**Objetivo:** em qualquer momento (você, TI, contador ou um chat novo de IA), saber **onde está** cada instrução e **o que fazer** sem recomeçar do zero.

**Repositório:** https://github.com/enoquepj/nkway · branch `main`

**Estado confirmado em 2026-12-01 (prioritário):** `main` = `2531162a112301ca83d875aa984afc868d21f91a`; `https://nkway.vercel.app` e `https://nkway.com.br` respondem health HTTP 200 e `/api/versao` identifica o mesmo SHA/production. Os estados `7e8c148` e `e762bb4` abaixo são históricos. A proteção do preço contratado da Etapa 1 está publicada. A Etapa 2 (catálogo ERP versionado) está preparada como pacote local, ainda sem merge/deploy ou alteração no Supabase. Para entregas pelo sandbox, veja `ENTREGA-ARQUIVOS-PLATAFORMA.md` na raiz.  
**Base desta retomada:** `main` = `7e8c148` (`App_Androide_vendas`, 17/11/2026), conferido por clone; a produção identifica o mesmo SHA em `/api/versao` (`7e8c148f7ab7bfa65473edee077d4b0ffb41f187`) e o health responde `{"ok":true}`. Publicados: A4 não fiscal (item 49), API mobile Etapas 1 e 2 (itens 50 e 51). **Código local novo sobre essa base, ainda não publicado: Etapa 3 — caixa mobile (item 52 de `CONTEXTO_ARENA.md`).**

Nesta retomada, `GET /api/health` segue HTTP 200 `{"ok":true}` e `/api/versao` identifica `7e8c148`/`production`. O baseline com a Etapa 3 foi validado em prévia e banco **locais**: typegen, tsc, build, `build_and_start`, smoke **65/65** (novas suítes mobile 17 + 12 + caixa 21 integradas), diagnóstico **240/240** (25 módulos), fechamento cego 57, auditoria de caixa 18, motor de caixa 17, ações **172/0**. A Etapa 3 não muda schema, dependências, variáveis ou infraestrutura: só rotas `/api/mobile/caixa/*` e o núcleo único `caixaCore.ts`. Sem teste autenticado fiscal em produção. Depois de publicar pelos 3 cliques do GitHub Desktop, conferir o SHA do novo commit em `/api/versao` (health primeiro).

---

## 0. Estado atual em uma linha

**Produção pronta:** `https://nkway.vercel.app` · health HTTP 200 `{"ok":true}` · login/cadastro funcionando · Vercel conectado ao PostgreSQL do Supabase existente. **Não refazer infraestrutura.**

## 1. Ordem de leitura (recomendada para próxima conversa)

| Prioridade | Arquivo | Para quê |
|---|---|---|
| 1º | **`CONTINUAR_NKWAY.txt`** | bloco pronto para colar na nova conversa |
| 2º | **`VERCEL_SUPABASE.md`** | estado oficial da produção e regras de segurança |
| 3º | **`CONTEXTO_ARENA.md`** | mapa do Next e pendências do produto |
| 4º | **`MEMORANDO.md`** (este) | índice dos documentos e configurações |
| 5º | **`supabase/DFE_ROTEIRO_CONFIG.md`** | ler apenas quando a tarefa for DF-e/A1 |
| 6º | `CONTEXTO.md` e demais `.md` | legado/histórico; abrir só se a tarefa exigir |

---

## 2. Configurações críticas — onde estão

### 2.0 Produção atual — não refazer

| Item | Estado |
|---|---|
| Site | `https://nkway.vercel.app` |
| Health | `GET /api/health` = HTTP 200 `{"ok":true}`; `/api/versao` identifica `7e8c148`/`production` (2026-11-17) |
| A4 do DAV / venda sem nota | **Publicado** em `7e8c148` (item 49 de `CONTEXTO_ARENA.md`): `pdv-62` verde, diagnóstico 240/240 |
| API mobile | Etapas 1 (leitura) e 2 (vendas) **publicadas** em `7e8c148`. **Etapa 3 (caixa) pronta localmente, publicação pendente:** `POST /api/mobile/caixa/{abrir,movimentar,fechar,homologar}` + `GET /api/mobile/caixa/estado`, fechamento cego com esperados só no servidor, `idFila`, PIN de gerente, DIVERGE pendente, limite de gaveta no servidor e suíte 21 cenários. Detalhes no item 52 de `CONTEXTO_ARENA.md` e no §6.3 de `APP_ANDROID_VENDAS.md` |
| Etapa 4 · Fase 1 (piloto PWA/TWA) | **Pronta localmente, publicação pendente:** `/instalar-app`, manifest com ícones/atalhos, metadata/viewport, `InstalarApp.tsx`; `sw.js` e PDV intactos. Roteiro da Fase 2 em `APP_ANDROID_ETAPA4.md` e script para o próximo chat em `CONTINUAR_ETAPA4.txt` |
| Área técnica da plataforma | Itens 45 e 46 de `CONTEXTO_ARENA.md`: `/plataforma` com financeiro, atrasos, demonstração, bloqueio (total, somente leitura, agendado e em lote), fila de ação, ficha, cobrança por WhatsApp/e-mail, notas, promessa, cortesia, teste, MRR diário e contrato assinado digitalmente (cifrado). Perfis internos `desenvolvedor`, `financeiro`, `suporte`. 4 tabelas `nk_plataforma_*` aditivas criadas no boot. Primeiro acesso e variáveis (`NKWAY_DEV_EMAILS`, `PLATAFORMA_CRYPTO_KEY`): `VERCEL_SUPABASE.md` §8 e §9. |
| Identificação de deploy | Código no `main` e comprovado em produção: `GET /api/versao` (200, identificado), cabeçalhos do health e conferência em `/prontidao`. Sem metadados locais, informa não identificado; não altera variáveis. |
| Parametrização fiscal de produtos | Código no `main` desde `cf0200d`; commit de produção comprovado (`a16fe24`); homologação fiscal segue pendente de aceite contábil/SEFAZ. |
| Consulta oficial NCM — etapa 1 | Código no `main` (`8186ae1`): Produtos → Consultar NCM; API `/api/fiscal/ncm`; cache `nk_catalogo_ncm` por empresa, atualização administrativa explícita, integridade preservada em falhas. Sem certificação automática do enquadramento. |
| CEST assistido — etapa 2 | Código no `main` (`bf2931d`): referência local por empresa (`nk_catalogo_cest`, proveniência declarada); sem tabela oficial inventada, sem seleção automática. API `/api/fiscal/cest` + `ConsultaCest.tsx`; `fis-14`. |
| Perfil no cadastro — etapa 3 | Código no `main` (`bf2931d`): `PerfilFiscalProduto.tsx` com seleção ≠ aplicação, prévia antes/depois no servidor e NCM/CEST preservados por padrão. Transacional + auditado. |
| App | Next.js 16.4.5 + Drizzle no Vercel (atualizado de 16.2.6 em 2026-11-09 após avaliação do alerta crítico do `npm audit`; validação completa verde) |
| Seletores fiscais | Correção local 2026-11-09: CSTs e cClassTrib como listas com descrição nos perfis/produtos; dados do banco quando carregados, senão instantâneo oficial embutido. Ver `FISCAL_PRODUTOS.md`. |
| Fechamento de caixa | 2026-11-09: valores com ponto/vírgula equivalentes; divergência real é aceita como **DIVERGE** (justificativa obrigatória, gerente opcional; pendente até homologação em Auditoria de Caixa; auditoria crítica). Ver seção 6 de `CONTEXTO_ARENA.md`. |
| Banco | PostgreSQL do Supabase existente, pooler 6543 |
| Acesso do app | `DATABASE_URL` Secret; usuário PostgreSQL dedicado `nkway_app` |
| Tabelas | legado sem prefixo preservado + Next `nk_*` em produção (assistente somente-leitura em `/migracao`) |
| RLS `nk_*` | desativado por enquanto; tenant server-side por `empresa_id` |
| Guia | `VERCEL_SUPABASE.md` |
| Build Vercel e espelhos | A correção consta no main `dd9f0cd`: `tsconfig.json` exclui diretórios de entrega; `scripts/testar-tsconfig-entrega.mjs` valida configuração e lock. O aplicador histórico está bloqueado para não sobrescrever o caixa atual. |
| Motor de caixa e regras de `compoeCaixa` / `operacaoEconomicaId` | `CONTEXTO_ARENA.md` → seção 6c (matriz, exemplos de troco e roteiro manual) |

Regras: não criar outro Supabase, não recomendar Neon, não redefinir senha, não recriar tabelas e não alterar Vercel/banco se `/api/health` estiver ok. Nunca registrar segredo em documentação ou print.

### 2.1 Supabase (nuvem / DF-e / opcional ERP cloud)
| O quê | Onde |
|---|---|
| URL e chave anônima do front | Arquivo **`.env`** na raiz (não vai ao Git) · modelo em **`.env.example`** |
| Variáveis no host | Painel Netlify/Vercel → Environment variables → rebuild |
| Schema ERP multi-tenant | `supabase/schema.sql` |
| **Migration DF-e** (tabelas, RLS, bucket, cron modelo) | `supabase/migrations/20260322_dfe_distribuicao.sql` |
| **Roteiro DF-e** (fases 1–9, aceite, erros) | `supabase/DFE_ROTEIRO_CONFIG.md` |
| Edge Function captura SEFAZ | `supabase/functions/dfe-dist/index.ts` |
| Worker mTLS (A1 real) | `supabase/functions/dfe-dist/sefaz-mtls-worker.mjs` |
| Secrets da function | Dashboard Supabase → Edge Functions → Secrets: `DFE_CRON_SECRET`, `DFE_SECRET`, `DFE_SEFAZ_MODE`, `DFE_MTLS_WORKER_URL`, `DFE_MTLS_WORKER_SECRET` |
| Telas no app (Next.js em produção) | Menu **Compras e estoque → DF-e e Certificado A1** (`/dfe`) + cron `/api/dfe/dist` · código em `src/views/Dfe.tsx`, `src/server/dfeCore.ts`, `src/server/acoes/dfe.ts` (legado Vite preservado em `src/erp/dfe/`) |

**Front (Vite) — só estas no `.env`:**
```env
VITE_SUPABASE_URL=https://SEU_REF.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
```
Opcional (bridge antigo por chave pontual): `VITE_NFE_BRIDGE_URL=`

**Nunca no front / nunca no GitHub:** `service_role`, senha do A1, arquivo `.pfx`, secrets `DFE_*`.

### 2.2 Módulos operacionais principais (ERP Next.js em produção)
| O quê | Onde |
|---|---|
| PDV Frente de Caixa em Tela Cheia (`100dvh`, sem `<Shell />`, abertura em fullscreen pelo menu via `LinkPdv`/`abrirPdv.ts`, multiplicador `X + Qtd + Enter`, pagamento dividido + troco em dinheiro + crédito em `pagamentoPdv.ts`, consulta `F7` + espera `F9` + etiqueta balança `2…` em `balcaoPdv.ts`, bobina 80 mm `.print-area` + editar/cancelar em `F3` + gaveta `Alt+G` + fila offline em `operacoesPdv.ts`, navegação 100% por setas no `F10` em `navegacaoFinalizarPdv.ts`, `← Voltar`, `ATALHOS_PDV`) | Rota `/pdv` · `src/app/(pdv)/layout.tsx`, `src/app/(pdv)/pdv/page.tsx`, `src/views/Pdv.tsx`, `src/components/LinkPdv.tsx`, `src/lib/abrirPdv.ts`, `src/lib/multiplicadorPdv.ts`, `src/lib/pagamentoPdv.ts`, `src/lib/balcaoPdv.ts`, `src/lib/operacoesPdv.ts`, `src/lib/navegacaoFinalizarPdv.ts`, `src/lib/atalhosPdv.ts`, `src/lib/situacaoFiscal.ts`, `src/server/acoes/pdv.ts` |
| Entrada de mercadoria (XML, chave SEFAZ, manual, tratamento) | Rota `/entradas` · `src/views/Entradas.tsx` + `src/server/acoes/entradas.ts` + `src/lib/xmlNfe.ts` |
| Emissor Fiscal SEFAZ 4.00, contingência e webhook | Rota `/emissor` + `/api/fiscal/webhook` · `src/views/EmissorFiscal.tsx` + `src/server/emissorFiscalCore.ts` |
| PDV e impressão configuráveis (Etapa 1) | Aba “PDV e impressão” em `/config` · `src/lib/pdvImpressao.ts` + `nk_pdv_config` + `obterConfigPdv`/`salvarConfigPdv` · confirmação, vias, logo, cancelados, confissão, 80mm/A4 |
| Produtos e manutenção de preços | Rota `/produtos` · `src/views/Produtos.tsx` + `src/server/acoes/cadastros.ts` |
| Script consolidado aditivo de tabelas/colunas `nk_*` | `ATUALIZAR_SUPABASE_AGORA.sql` + `src/db/migracao.ts` |
| Central de prontidão (o que está pronto e o que falta por chave externa, sem expor valores) | Rota `/prontidao` + `GET /api/prontidao` · `src/lib/prontidao.ts` + `src/server/prontidaoCore.ts` + `src/views/Prontidao.tsx` |
| Captura automática de DF-e por cron (restaurada no baseline; 401 sem segredo) | `GET|POST /api/dfe/dist` · `src/app/api/dfe/dist/route.ts` + `DFE_CRON_SECRET` / `CRON_SECRET` |
| Perfil Gerente e quebra de caixa (Etapa 1) | `src/lib/permissoes.ts` (`gerente`, `caixa.homologar`, `caixa.auditoria`) · `src/db/schema.ts` (`nk_caixa_quebra_log` + 3 colunas em `nk_caixa_sessao`) · `src/db/migracao.ts` · `src/lib/migracaoLegado.ts` · `supabase/migrations/20261106_caixa_quebra_aprovacao.sql` · `usr-6` / `cx-23` no diagnóstico |
| Gaveta, blind balance e fechamento às cegas (Etapa 2) | `src/lib/caixa.ts` (constantes + `estadoGavetaPorSaldo` + `"cofre"`) · `src/server/caixaCore.ts` (`obterEstadoGavetaSessao`, `listarAuditoriaCaixa`) · `src/server/acoes/caixa.ts` (`fecharTurnoCego`, `homologarQuebraCaixa`, fundo automático, `ajustarCaixaFechado` sem sobrescrever `valoresEsperados`) · `src/app/(pdv)/pdv/page.tsx` · `src/views/Pdv.tsx` · `src/views/Caixa.tsx` · `src/lib/operacoesPdv.ts` · `cx-24` / `cx-25` |
| UI de fechamento e Auditoria de Caixa | `src/components/ModalFechamentoCego.tsx` (único ponto de fechar turno, no PDV: Encerrar Turno) · `src/views/Caixa.tsx` + `src/app/(painel)/caixa/page.tsx` = **Auditoria de Caixa** (histórico, conferência, homologação, reabrir e ajustar) · `src/lib/caixaAuditoria.ts` · `/dashboard/auditoria-caixa` só redireciona (item 47 de `CONTEXTO_ARENA.md`) |
| Menu lateral × Configurações | Item 48 de `CONTEXTO_ARENA.md`: “Assinatura e plano” (aba **Assinatura**) e “Tributação de produtos” (aba **Fiscal e certificado** → cartão) ficam só em Configurações; o selo do plano e o aviso de teste abrem `/config?aba=plano` · `src/lib/configAbas.ts` · rotas `/assinatura` e `/config/fiscal/produtos` continuam |
| Relatórios gerenciais de PDV | `/dashboard/relatorios/pdv` + `GET /api/relatorios/pdv` · `src/lib/relatoriosPdv.ts` · `src/server/relatoriosPdv.ts` · `src/views/RelatoriosPdv.tsx` · `scripts/testar-relatorios-pdv.mjs` (50 verificações locais) |
| Central e impressão dos relatórios | Entrada única `/relatorios` · `src/components/MenuRelatorios.tsx` · prévia gerencial `/dashboard/relatorios/pdv/imprimir` · impressão dos gerais com tabela completa. Código incluído no main `e78d44c`; health não identifica o commit ativo. |
| Parametrização fiscal de produtos | `/config/fiscal/produtos` · `src/lib/tributacao.ts` · `src/server/tributacaoCore.ts` · `src/server/acoes/tributacao.ts` · `src/views/TributacaoProdutos.tsx` · migração aditiva `20261105_parametros_fiscais_produtos.sql` · 66 testes locais. IBS/CBS e regimes normais têm parametrização parcial, não apuração integral nem homologação automática. Ver `FISCAL_PRODUTOS.md` antes de operar fiscalmente. |
| Correção de quebra compensada e blind balance | Código no main `dd9f0cd`, testado localmente; health não identifica o commit ativo em produção. Turnos antigos não foram alterados. Ver `CONTEXTO_ARENA.md` → item 22. |
| Motor de apuração/fechamento de caixa (alinhado ao `main` `ffa115c`, sem módulo paralelo) | `src/lib/caixa.ts` (puro: `compoeCaixa`, `classificarVendaCaixa`, `apurarSessaoCaixa`, `idsEquivalentes`, `totalTroco`) + `src/server/caixaCore.ts` (`carregarInsumosSessao`, `apurarSessaoNoBanco`, `fecharSessaoCaixaTransacional`) + `src/server/acoes/caixa.ts` + `src/server/dados.ts` + `src/server/diagnostico.ts` (`cx-1..cx-27`, 220 verificações) + `scripts/testar-caixa-motor.mjs` (16 cenários) |
| Migração aditiva mínima do motor de caixa | `supabase/migrations/20261105_caixa_operacao_economica.sql` + `src/db/migracao.ts` + `src/lib/migracaoLegado.ts` — coluna `nk_venda.status_comercial text` anulável, sem default, legado preservado |

### 2.3 Publicar código no GitHub (seu PC)
| O quê | Onde |
|---|---|
| Preferência: **GitHub Desktop**, cliques, sem prompt de comando | `CONTINUAR_NKWAY.txt` e `CONTEXTO_ARENA.md` → seção 7 |
| Produção oficial Vercel + Supabase | `VERCEL_SUPABASE.md` |
| Guia antigo GitHub / Deploy | `GITHUB.md` / `DEPLOY.md` |

### 2.4 Outros guias
| Arquivo | Conteúdo |
|---|---|
| `FILTROS.md` | Especificação de filtros por módulo |
| `APP_ANDROID_VENDAS.md` | App Android de vendas: pesquisa (MarketUp/Omie/Tiny/Bling/Kyte/Loyverse/PagVendas), o melhor de cada app e roteiro por etapas. **Etapas 1 e 2 implementadas (2026-11-17, local):** API mobile `/api/mobile/entrar|sessao|sync` (token bearer, 17 cenários) e `/api/mobile/vendas` (mesmo núcleo do PDV web extraído para `pdvCore.ts`, idempotência `idFila`, 12 cenários); suítes no smoke (64/64). Etapas 3+ (caixa, app React Native em repo separado, Bluetooth, adquirente) planejadas. App nunca conecta direto no banco |
| `CHECKLIST.md` | QA antes de publicar |
| `DEV.md` | Console do desenvolvedor (`/api/diagnostico` — 195 testes / 25 módulos) |
| `README.md` | Visão geral do produto |

---

## 3. Como um chat novo de IA retoma o trabalho

Copie e cole o conteúdo inteiro do arquivo **`CONTINUAR_NKWAY.txt`** na primeira mensagem da nova conversa (ele já traz as regras de produção Next.js + Vercel + Supabase, segurança, estado atual dos módulos e validações obrigatórias).

Se o repositório estiver **privado**, deixe público temporariamente ou envie token **só de leitura**.

---

## 3.1 MEI / ME / Simples + nuvem
| Arquivo | Uso |
|---|---|
| `supabase/migrations/20260322_mei_simples_cloud.sql` | Porte/regime na empresa + config_fiscal + signup |
| `supabase/CUSTO_SUPABASE_MEI.md` | Custo-benefício Supabase 100% |
| Login do app | Campos porte (MEI/ME), UF, regime |

## 4. Ordem curta — configurar DF-e no futuro

1. Supabase: projeto + Auth + keys  
2. SQL: `20260322_dfe_distribuicao.sql`  
3. Segredo senha A1 (`app.dfe_secret` / Vault + `DFE_SECRET`)  
4. `.env` do NKWAY + **rebuild**  
5. Deploy function `dfe-dist` com `DFE_SEFAZ_MODE=demo`  
6. App: login → **Certificado A1** → salvar `.pfx`  
7. **DF-e → Capturar agora** → Importar no ERP  
8. (Produção) Worker mTLS + `live` + homologação → depois produção  
9. Cron a cada 10 minutos  
10. Detalhes e troubleshooting: **`supabase/DFE_ROTEIRO_CONFIG.md`**

---

## 5. Responsabilidades

| Quem | Faz |
|---|---|
| **Você** | A1, CNPJ, GitHub Desktop, testes na loja, variáveis no painel do site |
| **Contador** | Emitir/renovar A1, orientação fiscal |
| **TI / DevOps** | Supabase secrets, deploy function, worker mTLS, cron |
| **IA (chat)** | Código do ERP, lembrar pelo `CONTEXTO.md` + este memorando; **não** pede `git` no comando prompt |

---

## 6. Segurança — memorando permanente

- [ ] `.pfx` e senhas **fora** do Git  
- [ ] `service_role` só no Supabase/cron  
- [ ] Bucket `certificados-a1` privado  
- [ ] Não colar tokens no chat em repositórios que ficam no histórico  
- [ ] Renovar A1 antes do vencimento  

---

## 7. Manutenção deste memorando

Ao mudar configuração importante (novo secret, nova URL, novo provedor fiscal):
1. Atualize **este arquivo** e/ou `DFE_ROTEIRO_CONFIG.md`  
2. Atualize **`CONTEXTO.md`** (seções 5–6)  
3. Envie ao GitHub (zip + Desktop ou commit)  

Assim a próxima configuração futura parte **sempre** do repositório, não da memória de um chat antigo.

---

*NKWAY · memorando de acesso e configuração · manter na raiz do repositório*

## Retomada do roteiro NCM / CEST / perfil (consolidado em 2026-11-12 sobre `a16fe24`)

1. **Etapa 1 no main (`8186ae1`):** consulta NCM oficial da Receita, fonte/datas separadas, cache persistente com concorrência, preenchimento manual e gravação auditada/transacional. Guia em `FISCAL_PRODUTOS.md`; item 27 de `CONTEXTO_ARENA.md`.
2. **Etapa 2 no main (`bf2931d`):** CEST como referência local por empresa (`nk_catalogo_cest`, proveniência declarada); CONFAZ só publica em PDF, sem fonte estruturada adotada, sem seleção automática. Guia em `FISCAL_PRODUTOS.md`; item 41.
3. **Etapa 3 no main (`bf2931d`):** perfil no cadastro com seleção ≠ aplicação, prévia antes/depois e NCM/CEST preservados por padrão. Históricos não apagados. Guia em `FISCAL_PRODUTOS.md`; item 41.
4. **Etapa 4 geral pendente:** aceite contábil + homologação SEFAZ/provedor + chaves live. As suítes por etapa não são homologação fiscal integral. Produção comprovada no commit (`a16fe24`/`production`); sem teste autenticado fiscal nesta sessão; nenhum segredo alterado.


## 8. Entrega de arquivos do sandbox (2026-12-01)

Procedimento permanente para conversas que gerem arquivos destinados ao PC da usuária:

- O sandbox desta plataforma não monta `/mnt/data` (criar a pasta retorna `Permission denied`). Não insistir nesse caminho.
- Colocar artefatos na pasta raiz `downloads/` do projeto de preview. O botão **Download** no topo exporta um snapshot do workspace; depois de adicionar/atualizar arquivos, clicar Download novamente — um pacote antigo não se atualiza.
- O exportador pode omitir ZIP binário. Além do ZIP, manter uma cópia dos arquivos-fonte com extensão nativa (`.ts`, `.mjs`, `.md`, `.txt`) sob `downloads/`, com caminhos descritos em `downloads/LEIA-ME-ETAPA-1.md`. Assim a usuária consegue copiar o fonte mesmo se o ZIP não vier.
- Como o sandbox inclui `**/*.ts` no typecheck, excluir `downloads/**/*.ts` apenas no `tsconfig.json` do sandbox para evitar compilar os fontes empacotados contra o schema errado. **Nunca copiar essa exclusão para o `tsconfig.json` do ERP real.**
- A rota de download do preview pode responder 403 quando o domínio `*.e2b.app` é aberto fora da prévia: falta o cabeçalho `e2b-traffic-access-token`. Tentar pela aba Preview autenticada (ícone de olho). Não tratar como ZIP corrompido.
- Não usar `public/` para artefatos de entrega (seriam assets publicados). Não compartilhar/publicar o export completo: pode conter `.env*`; extrair localmente e copiar só os arquivos listados.
- O `CONTINUAR_NKWAY.txt` atual cita `scripts/APLICAR_PACOTE.cmd` e `scripts/aplicar-pacote-mobile.mjs` como ferramentas locais opcionais; elas não resolvem o 403 do preview e não substituem a pasta `downloads/`.

## 9. Cadastro de produtos: 5 correções (2026-12-08)

1. **Código interno (`sku`) automático, numérico, chave única e imutável:** gerado exclusivamente pelo servidor (`proximoCodigoInternoProduto` em `src/server/acoes/cadastros.ts`) como inteiro positivo sequencial por empresa (`"1"`, `"2"`, `"3"`…) sob trava `pg_advisory_xact_lock`, no novo cadastro, na duplicação e no lançamento de nota de entrada (`src/server/acoes/entradas.ts`). Na edição, o servidor preserva o `sku` gravado e a tela (`src/views/Produtos.tsx`) mantém o campo bloqueado.
2. **Margem e Markup reativos:** alterar Custo (R$) ou Preço de venda (R$) recalcula imediatamente o Markup (%), a Margem atual (%) e o Lucro unitário (R$) no modal.
3. **Duplicar já abre edição:** clicar em "Duplicar produto" cria a cópia com seu novo código numérico e abre imediatamente o modal **"Editar produto"** com os dados da cópia carregados.
4. **Estoque editável no cadastro e na alteração:** campo "Estoque atual" liberado também na edição (gera movimento de ajuste no kardex).
5. **Códigos fiscais restritos ao padrão oficial:** NCM (8 dígitos), CEST (7 dígitos), CFOP (4 dígitos), CSOSN/CST (2 ou 3 dígitos), cClassTrib (6 dígitos), GTIN (até 14 dígitos) e benefício fiscal (até 16 alfanuméricos) só aceitam o tipo de caractere e a quantidade oficial (`ConsultaNcm.tsx`, `ConsultaCest.tsx`, `CamposTributarios.tsx`, `TributacaoProdutos.tsx`, `Produtos.tsx` e `cadastros.ts`).
6. **Conformidade fiscal DANFE/NFC-e e Reforma 2027:** `src/lib/qrNfce.ts` (QR Code oficial v2 com URL das 27 UFs e SHA-1), `src/lib/qrcode.ts` (versões 1–9, até 230 bytes), propagação de `ncm`, `cfop`, `csosn`, alíquotas e `cClassTrib` para a impressão em `/documentos` e reimpressão F3 (`dados.ts`, `Documentos.tsx`, `operacoesPdv.ts`, `danfe.ts`, `Impressao.tsx`), e régua 2026–2033 da LC 214/2025 em `src/lib/reformaTributaria.ts` + `src/lib/emissorFiscal.ts`.

## 10. 4 Ajustes do App e ações móveis em Produtos (2026-12-08)

- **No App (`nkway-app`, pacote `downloads/nkway-app-ajustes/`):** (1) tela principal (`src/Shell.tsx`) sem informações de vendas ou financeiro, mostrando apenas o botão "Nova Venda"; (2) campo de desconto (R$) no fechamento da venda (`App.tsx`, `src/fila.ts`, `src/contrato.ts`); (3) exibição do comprovante em formato Cupom 80c (80 mm) após finalizar a venda (`src/cupom80c.ts` + `src/CupomVendaModal.tsx`) para compartilhar em PDF ou imprimir em impressora instalada; (4) menu "Cadastros → Produtos" expondo os botões "Editar" e "Duplicar" na tela do celular.
- **No Site (`nkway`, pacote `downloads/e7-e8/`):** `src/components/Tabela.tsx` (`overflow-x-auto`) e `src/views/Produtos.tsx` (botões "Editar" e "Duplicar" visíveis abaixo do nome em telas móveis `md:hidden`).
