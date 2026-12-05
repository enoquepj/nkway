## Pix estático na venda (2026-12-04)

A empresa cola o "Pix copia e cola" em Configurações → PDV e impressão. O site confere o código (`validarPayloadPixEmv`, CRC-16 do BR Code) e só guarda o que é válido; o sync entrega o valor em `config.pixEstatico` (vazio = sem código). O app mostra o código na tela Cobrar → Pix (texto grande + Compartilhar), sem montar QR nem recalcular nada.

## E7 — pessoa física no cadastro (2026-12-04)

`POST /api/mobile/cadastro` aceita **CPF (11 dígitos com DV) ou CNPJ (14 dígitos com DV)**; o campo continua sendo `cnpj` (o app envia nele os dígitos do CPF) e também aceita `cpf`/`documento`. O tipo de pessoa fica em `nk_empresa.fiscal.tipoPessoa` ("F" ou "J") e não sai no contrato. `POST /api/mobile/assinatura` cobra no CPF ou no CNPJ (campo `cpfCnpj` do Asaas); contratar com um CNPJ regulariza a conta para "J". Conta de pessoa física não emite NF-e/NFC-e: o emissor exige CNPJ válido e recusa com rejeição da SEFAZ. O cadastro do site (web) continua só CNPJ.

## E7 — integração com o ERP (2026-12-01)

O ERP recebeu `POST /api/mobile/cadastro` e `POST /api/mobile/assinatura`; o app separado pode consumir essas rotas sem criar outro backend. A E7 estava pendente por ausência dessas rotas no main, não por infraestrutura. Suíte local E7/E8: 26/26.

## Atualização de retomada — 2026-12-01

Validação local do ERP nesta sessão: typegen, TypeScript, build, `build_and_start`, smoke 65/65, diagnóstico 240/240 e ações 172/0. O app separado passou com 9 testes e bundles Expo web/Android.
Base web conferida: `3e6edd1b3c44165f877653c765cf4af3a5b3dd9a` (`3e6edd1`). Fase 1 publicada no código atual. Fase 2 criada em `/tmp/nkway-app`, separada do ERP, e entregue em `downloads/nkway-app/`. Inclui login por token, SecureStore, SQLite, sync delta/full periódico e WorkManager (mínimo 15 min), outbox FIFO com UUID, catálogo, câmera GTIN/balança, carrinho, pagamento dividido, recibo e caixa completo pela API. Validação: TypeScript, 9 testes e bundles Expo web/Android. Repositório remoto `nkway-app` não encontrado publicamente; publicação e teste em aparelho físico ficam para a próxima etapa operacional.

# ETAPA 4 — APP ANDROID DE VENDAS (roteiro e contratos)

> **Status (2026-11-17):** **Fase 1 — piloto PWA/TWA: PRONTA no web**, sobre a base `7e8c148` + Etapa 3 (caixa mobile).
> **Fase 2 — app React Native/Expo em repositório SEPARADO (`nkway-app`): planejada**, ainda não criada.
> Um caminho por vez: primeiro validar o piloto em loja/rua; só depois abrir o repo do app nativo.
> Nada de Vercel/Supabase novo, nada de `DATABASE_URL` no celular, nada de `@supabase/supabase-js`, nada de `package.json` do web.

---

## 1. Fase 1 — piloto PWA/TWA (FEITA no repo web)

| Arquivo | O que mudou |
|---|---|
| `public/manifest.webmanifest` | `id`, `scope`, `display_override` (fullscreen/standalone), `categories`, `prefer_related_applications: false`, 3 ícones (SVG `any`, PNG `any`, PNG `maskable`) e 2 atalhos (PDV, Auditoria de Caixa). Campos originais preservados. |
| `public/icons/icon.svg`, `icon.png`, `icon-maskable.png` | Ícones 512×512 (PNG) + vetor, fundo navy e detalhe ciano. |
| `src/app/layout.tsx` | `metadata.manifest`, `applicationName`, `appleWebApp`, `icons` e `viewport` com `themeColor`/`viewportFit`. |
| `src/components/InstalarApp.tsx` + `src/app/instalar-app/page.tsx` | Registro do SW existente, botão `beforeinstallprompt`, estado online/offline,estado e limites do piloto. Página pública, sem dados nem segredos. |

**Pacote auto-contido:** como o zip do botão Download da plataforma pode não trazer os binários `public/icons/icon*.png`, o pacote inclui `scripts/gerar-icones.mjs` (Node puro, sem dependência) e o `PUBLICAR_ETAPA4.bat` recria os dois PNG 512×512 antes de copiar — com fallback de download de `https://nkway.vercel.app/icons/` se o Node não existir. Nenhum ícone depende de binário no zip.

**Não mexido:** `public/sw.js`, `src/components/RegistroOfflinePdv.tsx`, `src/views/Pdv.tsx`, actions, núcleos, schema e `package.json`. O SW continua cacheando só shell/assets e nunca `/api/*`.

**Como usar:** no Android, abrir `https://nkway.vercel.app/instalar-app` no Chrome → menu (⋮) → **Adicionar à tela de início**. O atalho abre em tela cheia. Login e permissões são os mesmos do navegador (cookie próprio `nkway.sessao`); **não** foi criado token novo nem ponte de autenticação alternativa.

**Para TWA na Play Store (fora deste repo):** gerar o projeto com Bubblewrap a partir do manifest, apontando `startUrl` para `/pdv`; publicar `/.well-known/assetlinks.json` no domínio com a **impressão digital SHA-256 da assinatura do app**, obtida no computador no momento do build. Essa impressão e a keystore **nunca** vão para o GitHub, para o chat ou para este documento. Sem `assetlinks.json` válido, a TWA abre com barra de endereço (não é falha de conexão).

**Limites do piloto:** sem Bluetooth ESC/POS, sem câmera como leitor, sem sync em segundo plano e sem cache SQLite do catálogo. São exatamente os motivos da Fase 2.

---

## 2. Fase 2 — repositório separado `nkway-app`

**Regra:** pasta/repo **fora** de `nkway`. O app tem `package.json` próprio; o manifesto/lock do web ficam intocados. O app fala **somente** por HTTPS com o Next no Vercel.

```text
nkway-app/
  app.json                 # Expo: nome, slug, android.package, permissões
  src/
    api/cliente.ts         # fetch + Authorization: Bearer, no-store, timeout, backoff
    auth/token.ts          # login + guardar token no Keystore (expo-secure-store)
    db/sqlite.ts           # produtos, clientes, config, sessao, outbox
    sync/sincronizar.ts    # delta por cursor + full periódico
    telas/                 # Login, Catálogo, Carrinho, Pagamento, Caixa, Recibo
  eas.json                 # builds Android
```

Modelo de `app.json` (somente referência — criar no repo do app, **não** aqui):

```json
{
  "expo": {
    "name": "NKWAY Vendas",
    "slug": "nkway-vendas",
    "android": { "package": "br.com.nkway.vendas", "permissions": ["CAMERA"] },
    "plugins": ["expo-secure-store", "expo-camera", "expo-sqlite"],
    "extra": { "apiBase": "https://nkway.vercel.app" }
  }
}
```

Variável do app: `EXPO_PUBLIC_API_BASE` (URL pública, **não é segredo**). Nenhuma `DATABASE_URL`, `AUTH_SECRET`, CSC, A1, `DFE_SECRET` ou chave de gateway no celular.

## 3. Contratos da API (Etapas 1, 2 e 3 — todos prontos no web)

| Método | Rota | Permissão | Corpo / retorno |
|---|---|---|---|
| POST | `/api/mobile/entrar` | — | `{ email, senha }` → `{ token, tokenType: "Bearer", expiresIn: 43200, usuario, empresa }`. Token HMAC 12 h. |
| GET | `/api/mobile/sessao` | — | usuário, empresa, `permissoes[]`, `bloqueada`, `somenteLeitura`. |
| GET | `/api/mobile/sync?cursor=&full=1` | — | produtos com delta por `atualizado_em`, clientes completos, config do cupom sanitizada (inclui `pixEstatico`: o "Pix copia e cola" da empresa, já conferido pelo site; vazio = sem código), `cursor`. |
| GET | `/api/mobile/resumo` | — | totais de vendas **faturadas** da loja: `hoje { vendas, total }`, `mes { vendas, total }`, `ticketMedio` (do mês), `caixa { aberto, numero?, terminal?, operador? }` (situação da sessão do operador, **sem** valor esperado), `servidorEm`. Dia e mês no fuso America/Sao_Paulo; DAV em aberto, cancelada e mês anterior ficam de fora. 401 sem token; 403 empresa bloqueada. |
| POST | `/api/mobile/vendas` | `dav.criar` ou `pdv.vender` | `{ tipo, itens[], pagamentos[], clienteId?, desconto?, frete?, idFila? }` → mesmo `ResultadoVenda` do web; reenvio → `duplicada:true`. Formas aceitas em `pagamentos[].forma`: `dinheiro`, `pix`, `credito`, `debito`, `boleto`, `prazo` — o app pergunta **crédito ou débito** na hora de cobrar e envia `credito` ou `debito`. |
| GET | `/api/mobile/caixa/estado` | leitura | `sessao` (sem esperados), `operadores` ativos, `formas`, `limiteDinheiroGaveta`, `quebrasPendentes` (só `caixa.homologar`). |
| POST | `/api/mobile/caixa/abrir` | `caixa.abrir` | `{ saldoInicial?, terminal?, operadorNome?, observacao?, idFila? }` → `{ id, numero, aviso }`. |
| POST | `/api/mobile/caixa/movimentar` | `caixa.movimentar` | `{ tipo: "suprimento"\|"sangria", valor: "1.500,50", forma?, motivo, sessaoId?, idFila? }`. |
| POST | `/api/mobile/caixa/fechar` | `caixa.fechar` | `{ valoresInformados: { dinheiro: "1.601,00", ... }, justificativa?, gerenteEmail?, gerenteSenha?, sessaoId?, idFila? }` → `{ diverge, pendenteHomologacao }` — **nunca** esperados. |
| POST | `/api/mobile/caixa/homologar` | `caixa.homologar` | `{ quebraId, senha }` — PIN do próprio usuário do token. |
| POST | `/api/mobile/entrar-web` | token no corpo do formulário | **Ponte de sessão para as páginas do site abertas na WebView do app** (o app continua em modo anônimo). Formulário `{ token, para: "/produtos" }` → **303** para a página com o cookie httpOnly do login do site; **401** token ausente/inválido; **400** página fora da lista (`/`, `/produtos`, `/clientes`, `/pdv`, `/caixa`, `/estoque`, `/financeiro`, `/relatorios`, `/config`, `/usuarios`); **405** em GET. O token nunca vai na URL. |

| POST | `/api/mobile/cadastro` | — | `{ empresa, cnpj (CPF de 11 ou CNPJ de 14 dígitos), nome, email, senha (6–128), telefone?, uf, municipio?, regime?, porte? }` → **201** `{ token, tokenType, expiresIn, usuario, empresa, acesso }`; **400** com `campo` (`cnpj` para documento inválido). A empresa nasce com `fiscal.tipoPessoa` "F" ou "J". |
| GET / POST | `/api/mobile/assinatura` | `config.gerenciar` no POST | GET: plano vigente, assinatura e fatura. POST: `{ planoId, ciclo?, formaPagamento: "pix"\|"boleto"\|"cartao", precoId, cnpj? }` → **200**; **409** se o preço mudou; **400** para documento inválido. O documento do faturamento pode ser CPF ou CNPJ. |

**Erros:** 401 (token expirado → login), 403 (permissão ou bloqueio total/somente leitura), 400 (regra de negócio, com `erro` em português), 500 genérico. Todas as respostas são `no-store`. O tenant vem **sempre** do token, nunca da URL.

**Regras que o app não pode reimplementar:** esperados de caixa (cegos, só no servidor), numeração fiscal, chave/protocolo, estoque, troco (só dinheiro), limite de gaveta, permissões e bloqueio da empresa. O app mostra o estado que o servidor devolve.

## 4. Offline-first no app

1. **SQLite local:** `produto`, `cliente`, `config`, `sessao_caixa`, `outbox`.
2. **Sync:** `GET /api/mobile/sync?cursor=...` ao abrir, ao reconectar e periodicamente; `full=1` de tempos em tempos (o delta não rastreia exclusões).
3. **Outbox:** cada venda e cada operação de caixa ganha `idFila` (UUID) gerado no aparelho. Reenvio devolve `duplicada:true`; o app marca o item como enviado e **não** cria outro registro.
4. **Conflito:** servidor decide preço/estoque/saldo; o cache é só referência.
5. **Fiscal:** NFC-e é emitida pelo servidor; sem SEFAZ live o status volta `pendente_transmissao`, com `chave` e `protocolo` nulos. O app **nunca** inventa chave, protocolo ou DANFE.
6. **Token:** `expo-secure-store` (Keystore/EncryptedSharedPreferences), apagado no logout; nunca em `AsyncStorage` em texto puro nem em log.

## 5. Telas mínimas da Fase 2

Login → Catálogo/busca (câmera para GTIN) → Carrinho (desconto, multiplicador, balança `2…`) → Pagamento dividido (troco só em dinheiro) → Recibo → **Caixa** (abrir, estado da gaveta, suprimento/sangria, fechamento cego com contagem por forma, justificativa, PIN de gerente e fila de homologação) → Sync/status.

Relatórios pesados, parametrização fiscal, usuários e assinatura **ficam no web** (padrão Bling).

## 6. O que NÃO fazer

- Não criar `src/` de app dentro de `nkway`; não editar `package.json`, lock, `.env` ou infraestrutura do web.
- Não conectar direto no PostgreSQL, não instalar SDK Supabase, não usar Supabase Auth.
- Não levar A1/CSC/DFE_SECRET/certificado para o celular nem para o repo do app.
- Não exibir URL, senha, token ou campo Valor em print/chat; não versionar `assetlinks.json` com impressão inventada.
- Não presumir que health ok autoriza mexer na conexão. Primeiro diagnóstico de produção é sempre `/api/health`.

## 7. Aceite e validação

- Web (já validado aqui): typegen, tsc, build, `build_and_start`, smoke (inclui as 3 suítes mobile), diagnóstico 240/240, ações sem 500.
- Piloto: abrir `/instalar-app` no Chrome Android, instalar, abrir em tela cheia, vender com e sem internet, conferir `idFila` sem duplicar, fechar caixa às cegas.
- Fase 2: login, sync delta, venda offline + reenvio, caixa completo pelo app, e nenhum segredo no bundle. Cada item é **uma tarefa por vez**, com publicação pelos 3 cliques do GitHub Desktop no repo do app e conferência de `/api/health` + `/api/versao` no web.
