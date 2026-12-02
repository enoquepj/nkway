## E7 — pendência confirmada e implementação compatível (2026-12-01)

A E7 estava pendente porque o ERP `main` `3e6edd1` não tinha `POST /api/mobile/cadastro` nem `POST /api/mobile/assinatura`; ambas retornavam 404. O app separado não era a causa. Foram implementadas no ERP, reutilizando `nk_empresa`, `nk_usuario`, token HMAC mobile, núcleo de assinatura/Asaas e catálogo E8 existente. Cadastro retorna 201/400 JSON, trial D1 de 14 dias, carência 3, leitura 30 e bloqueio; senha nova usa scrypt com compatibilidade HMAC. O plano Android é separado (`app`, R$ 59,90).

E8 foi adaptado ao schema real: `nk_assinatura_preco`, `nk_assinatura_reajuste`, `nk_assinatura_auditoria_preco`, `preco_id` existente e colunas aditivas `origem_valor`/`observacao_valor`. `/tecnica` e APIs técnicas reutilizam os núcleos de `/plataforma`; token técnico exige `NKWAY_TECH_TOKEN` (sem fallback hardcoded). Migração local aplicada duas vezes sem erro; suíte E7/E8 26/26, incluindo contratação PIX sandbox e proteção do contrato após correção simulada de tabela. Nenhuma migração ou deploy foi feito no Supabase/Vercel de produção nesta sessão.

## Atualização de retomada — 2026-12-01

Validação local do ERP nesta sessão: typegen, TypeScript, build, `build_and_start`, smoke 65/65, diagnóstico 240/240 e ações 172/0. O app separado passou com 9 testes e bundles Expo web/Android.
Produção e `main`: `3e6edd1b3c44165f877653c765cf4af3a5b3dd9a` (`3e6edd1`). Etapa 3 mobile e Fase 1 PWA presentes no código publicado; `/instalar-app` e manifest 200, rotas autenticadas 401 sem bearer. A Fase 2 foi criada em `/tmp/nkway-app` (repo/pasta separado), com fontes em `downloads/nkway-app/`. TypeScript, 9 testes puros e bundles Expo web/Android passaram. Não houve publicação remota do app nem teste em aparelho físico.

O commit atual também contém E8 Etapa 5 de assinatura; isso não altera o roadmap Android e não foi modificado nesta sessão. Não presumir migração aplicada no Supabase apenas pelo health.

# APP ANDROID DE VENDAS — NKWAY (estudo de mercado + arquitetura)

> **Status: ETAPAS 1 e 2 PUBLICADAS (2026-11-17, `main` `7e8c148`); ETAPA 3 (CAIXA) e ETAPA 4 · FASE 1 (piloto PWA/TWA) implementadas localmente sobre a mesma base, aguardando publicação. Próxima: Etapa 4 · Fase 2 (app React Native/Expo em repo separado).**
> Etapa 1 = token, núcleo de leitura, 3 rotas, suíte 17. Etapa 2 = venda mobile reutilizando o núcleo do PDV web, extraído para `src/server/pdvCore.ts` (padrão `caixaCore`; lógica inalterada, provada por smoke + ações). Etapa 3 = caixa mobile reutilizando `src/server/caixaCore.ts` + `src/lib/caixa.ts`, com as operações de abertura/movimentação/homologação extraídas das actions web para o mesmo núcleo; suíte 21 cenários.
> Base: `main` `7e8c148` (etapas 49 A4 + 50 mobile leitura + 51 mobile vendas publicadas). Produção: https://nkway.vercel.app no mesmo SHA (health ok).
> Validação local da Etapa 3: typegen, tsc, build, `build_and_start`, mobile API 17/17, mobile vendas 12/12, mobile caixa 21/21, smoke 65/65, diagnóstico 240/240, ações 172/0. Sem schema, migração, RLS, segredo, `package.json` ou infraestrutura.
> Sem mudança de infraestrutura, banco, schema, RLS, segredo ou `package.json`. Cada etapa: "uma tarefa por vez" + validação obrigatória completa (seção 1 de `CONTEXTO_ARENA.md`).

---

## 1. O que o mercado faz (pesquisa de 2026-11-17)

| App | Modelo | Offline | Fiscal no celular | Impressão | Lição para o NKWAY |
|---|---|---|---|---|---|
| **MarketUp PDV** ("Venda Balcão", Android 6+) | ERP grátis; PDV grátis no 1º ano, depois taxa simbólica | Sim — vende offline e sincroniza ao voltar | NFC-e com **certificado A1 configurado no site, pelo computador**; SAT exige servidor local na mesma rede Wi-Fi | E-mail, impressora wireless; câmera como leitor de código de barras | O certificado **nunca mora no celular**; integração com maquininha por **redirecionamento ao app da adquirente** (parceria SumUp) |
| **Omie.PDV Varejo Mobile** (só Android, grátis p/ cliente Omie) | PDV móvel 100% integrado ao ERP Omie | Sim — mantém a última sincronização; vendas offline sobem ao reconectar | Emissão, reimpressão e cancelamento de NFC-e; pedido vai p/ faturar NF-e com DANFE no ERP | Cupom por e-mail; roda até no mini PDV Elgin M10 | Sincronização **venda a venda** em tempo real; contas a receber já nascem com previsão (débito D+1, crédito D+30) e valor líquido de taxas; caixa completo (abertura, fechamento, suprimento, sangria) |
| **Tiny ERP** | ERP com PDV online/offline | Sim — modo contingência, sincroniza ao voltar | NFC-e com contingência; TEF, PIX, carteira digital, balança e leitor | App complementar é de consulta (estoque/pedidos) | Contingência fiscal é requisito, não luxo; o app de gestão pode ser separado do PDV |
| **Bling** | ERP web-first | PDV enxuto | Simples Nacional básico | App complementar focado em finanças (Conta Digital) | Nem tudo precisa ir ao app: gestão pesada fica no navegador |
| **Kyte** (Android/iOS) | Mobile-first, freemium | Sim — a maioria das funções offline, sincroniza depois | Sem NFC-e nativa no fluxo grátis (foco em recibo) | **Térmica Bluetooth**; recibo digital por WhatsApp; catálogo/loja online | UX de vendedor de rua: vender em 3 toques, troco calculado, link/QR de pagamento, fiado (caderneta) |
| **Loyverse POS** (Android/iOS, grátis) | POS grátis + dashboard web | Sim — vendas offline com sync automático | Sem fiscal brasileiro nativo | Impressoras térmicas, leitor, gaveta; lista de hardware compatível | Ecossistema de hardware homologado e multi-dispositivo por loja; funcionários e fidelidade |
| **PagVendas / PagSeguro** (Android, grátis) | PDV grátis atrelado à conta PagBank | Sim na Moderninha Smart (sincroniza ao voltar; NFC-e em contingência) | NF-e/NFC-e/SAT nos modelos Smart; CSC + A1 configurados no painel | Direto na maquininha ou **Bluetooth**; múltiplos pagamentos na mesma venda, fiado, comissões e permissões por vendedor | O **pagamento integrado** é o gancho do app; permissões por vendedor espelham a matriz do NKWAY |

Fontes no fim do documento.

## 2. Padrões comuns dos apps líderes

1. **Nuvem é a fonte de verdade; app é a frente de operação.** Estoque, financeiro e fiscal vivem no ERP; cada venda atualiza tudo automaticamente (MarketUp, Omie, PagVendas).
2. **Offline-first com fila de sincronização.** Vende sem internet, guarda local, envia ao reconectar — com idempotência para não duplicar (todos).
3. **Fiscal delegado à nuvem.** NFC-e emitida pelo servidor com A1/CSC configurados no painel web; o celular só dispara e mostra o status (MarketUp é explícito: A1 configura-se no computador).
4. **Câmera como leitor de código de barras** e busca rápida por nome/código (MarketUp, Omie, Kyte).
5. **Pagamento dividido + troco + fiado/crediário** no próprio app (PagVendas, Kyte, NKWAY web já tem).
6. **Caixa no app:** abertura, suprimento/sangria, fechamento (MarketUp, Omie, PagVendas) — o NKWAY já tem até o fechamento cego com homologação, que é diferencial.
7. **Recibo além do papel:** WhatsApp/e-mail/link, além da térmica Bluetooth 80 mm (Kyte, PagVendas, Omie).
8. **Integração com maquininha por redirecionamento** ao app da adquirente (MarketUp → SumUp) ou TEF embarcado no Smart POS (PagVendas, Tiny).

## 2b. O melhor de cada app — o que o NKWAY adota

| App | Melhor prática | Como o NKWAY aproveita |
|---|---|---|
| **MarketUp PDV** | A1/CSC no servidor (nunca no celular); maquininha por redirecionamento (SumUp); câmera como leitor | Fiscal já é server-side (`emissorFiscalCore` + cofre A1); Etapa 6 adota o redirecionamento à adquirente; Etapas 4/5 usam a câmera |
| **Omie.PDV** | Sync venda a venda em tempo real; contas a receber com previsão (débito D+1, crédito D+30) e líquido de taxas; roda em mini PDV Android | Etapa 2 grava venda a venda na mesma transação; o financeiro já cria títulos (previsão/líquido de taxas é refinamento futuro); o app mira também POS Android |
| **Tiny** | Contingência fiscal offline obrigatória; balança e TEF | Contingência já existe no emissor; balança já existe (etiqueta `2…` de `balcaoPdv`); TEF fica para depois |
| **Bling** | Gestão pesada no navegador; app enxuto | Etapa 7: app é só a frente de operação; relatórios gerenciais ficam no web |
| **Kyte** | Recibo digital (WhatsApp/link), fiado/caderneta, UX de poucos toques com troco | Etapa 5 traz o recibo digital; fiado/crediário já existe (limite/condição do cliente já vão no sync); a UX guia o app |
| **Loyverse** | Offline com sync automático, multi-aparelho por loja, hardware homologado, funcionários | Offline idempotente (Etapas 2/4); token por usuário = multi-aparelho; lista de impressoras (Etapa 5); permissões por perfil já existem |
| **PagVendas** | Pagamento dividido, comissão/permissão por vendedor, NFC-e na maquininha Smart com contingência, Bluetooth | Pagamento dividido + troco já existem; matriz de permissões já existe; Bluetooth na Etapa 5; Smart POS na Etapa 6 |

**Síntese:** o NKWAY já tem os diferenciais mais difíceis — fechamento cego com homologação, pagamento dividido, contingência fiscal, balança, fiado, permissões por perfil e A4 não fiscal. O app agrega o que falta para o balcão móvel (offline idempotente, câmera, Bluetooth, recibo digital e adquirente) **sem reescrever o núcleo**.

## 3. Como funcionaria no NKWAY (arquitetura proposta)

### 3.1 Regra de ouro

**O app Android NUNCA conecta direto no PostgreSQL.** O `DATABASE_URL` (Supabase, pooler 6543, usuário `nkway_app`) continua existindo só no servidor. O app fala por HTTPS com o **mesmo Next.js no Vercel**, em rotas novas `/api/mobile/*` que chamam os **mesmos núcleos server-side** já existentes (Drizzle + `caixaCore`, `dados.ts`, `emissorFiscalCore`, ações blindadas). Nada de `@supabase/supabase-js`, nada de novo Supabase, nada de RLS nova: o tenant continua filtrado por `empresa_id` no servidor.

```text
App Android (Kotlin / React Native)
  → HTTPS + token assinado
  → Vercel / Next.js  (/api/mobile/*)
  → mesmos núcleos: session.ts, permissoes.ts, caixaCore.ts, dados.ts, emissorFiscalCore.ts
  → Drizzle + node-postgres
  → DATABASE_URL secreta (só no servidor)
  → Supabase PostgreSQL existente / tabelas nk_* por empresa_id
```

### 3.2 Login e permissões

- `POST /api/mobile/entrar` com e-mail + senha → valida em `nk_usuario` com o mesmo `confereSenha` de `src/lib/session.ts`.
- Devolve **token assinado HMAC** (mesmo esquema do cookie, com validade) + perfil, matriz de permissões e dados da empresa. No app, o token fica no **Android Keystore / EncryptedSharedPreferences** — nunca em texto puro.
- Cada requisição resolve o tenant (`empresa_id`) e o usuário **no servidor**, como o cookie faz hoje. `exigirPermissao()` continua valendo: o app nunca "se autoautoriza".
- Auditoria (`nk_auditoria`) registra a origem `app_android` junto do usuário/empresa.

### 3.3 Mapa: função de vendas → o que já existe no banco/código

| Função no app | Tabelas existentes | Núcleo/módulo a reutilizar |
|---|---|---|
| Catálogo, preço, estoque, código de barras | `nk_produto`, `nk_produto_tributacao`, `nk_catalogo_ncm`, `nk_catalogo_cest` | `dados.ts` + sync delta por `atualizado_em` |
| Cliente rápido / fiado | `nk_cliente`, `nk_conta` | ações de clientes/financeiro já blindadas |
| Venda (carrinho, desconto, multiplicador) | `nk_venda`, `nk_venda_item`, `nk_movimento` (kardex) | mesmo fluxo transacional do PDV web; `multiplicadorPdv.ts`, `balcaoPdv.ts` (etiqueta de balança `2…`) são **libs TS puras** |
| Pagamento dividido + troco | `nk_venda` (pagamentos jsonb) | `pagamentoPdv.ts` (puro) — troco **só em dinheiro**, calculado no servidor |
| DAV / pré-venda e venda sem nota | `nk_venda.status_comercial` | `operacoesPdv.ts` + `DavA4Pdv.tsx` (A4 não fiscal da etapa 49) |
| NFC-e / contingência | `nk_venda` (xml_fiscal, status_sefaz, situacao_fiscal) | `emissorFiscalCore.ts` + webhook existente; **A1/CSC ficam no servidor** (cofre AES-256-GCM), nunca no app |
| Caixa: abrir, suprimento, sangria | `nk_caixa_sessao`, `nk_caixa_movimento` | `caixaCore.ts`; operador escolhido entre usuários ativos (etapa 4) |
| Fechamento cego + homologação | `nk_caixa_sessao`, `nk_caixa_quebra_log` | `fecharTurnoCego` — esperados **só no servidor**; app envia valores contados como texto (`lerValorDinheiro`), justificativa e PIN de gerente quando exigido; divergência vira DIVERGE pendente |
| Limite de dinheiro em gaveta | `nk_caixa_sessao` | `LIMITE_DINHEIRO_GAVETA` / bloqueio em 120% já no motor |
| Config do cupom (vias, logo, rodapé, A4/80mm) | `nk_pdv_config` | `pdvImpressao.ts` (puro) — o app recebe a config sanitizada |
| Relatórios do turno | `nk_venda`, `nk_caixa_*` | `relatoriosPdv.ts` + permissão `caixa.auditoria` |

### 3.4 Offline-first (o coração do app)

- **Cache local** (SQLite/Room no nativo; WatermelonDB/expo-sqlite no React Native) de produtos, clientes, config e sessão de caixa aberta.
- **Sync delta:** `GET /api/mobile/sync?cursor=…` devolve só o que mudou desde o último cursor (`atualizado_em`), por empresa.
- **Fila de vendas (outbox):** cada venda ganha um `idFila` (UUID) gerado no aparelho — **o mesmo contrato de idempotência do PDV web** (`[fila:id]` na observação, reenvio devolve `duplicada:true` sem gravar de novo). A origem seria `app_android` em vez de `pdv_offline`.
- **Numeração fiscal nunca é decided no app:** `proximoNumeroFiscal()` fica no servidor (pula faixas inutilizadas). Offline, o app mostra comprovante provisório (como o PDV web já faz) e a nota sai na sincronização, com contingência se preciso.
- **Estoque é validado no servidor** ao gravar (FOR UPDATE); o app mostra o saldo do cache como referência, não como promessa.
- Sync automático ao voltar online + periódico (WorkManager), espelhando o auto-sync de 60 s do PDV web.

### 3.5 Impressão e recibo

- **Térmica Bluetooth 80 mm (ESC/POS):** o servidor devolve o recibo pronto (`montarReciboDeFechamentoPdv`) e o app renderiza os comandos ESC/POS. **Esse é o principal motivo para ter camada nativa** — navegador Android não fala Bluetooth SPP com impressoras térmicas.
- **A4:** PDF gerado do mesmo layout não fiscal (DAV/venda sem nota) ou DANFE, via Android Print Framework.
- **Recibo digital:** compartilhar por WhatsApp/e-mail/link (padrão Kyte/PagVendas), com o texto não fiscal correto ("Não é documento fiscal" no DAV/sem nota).

### 3.6 Pagamento com maquininha (fase futura)

- Caminho simples e comprovado pelo MarketUp: **redirecionar ao app da adquirente** (SumUp, PagBank, Mercado Pago, Stone/Ton) com o valor, e registrar a forma/valor na venda ao voltar.
- Caminho avançado: TEF/Smart POS (Omie roda no Elgin M10; PagVendas na Moderninha Smart) — exige homologação por adquirente, fica para depois.

## 4. Caminhos técnicos (3 opções, um caminho por vez)

| Opção | O que é | Prós | Contras |
|---|---|---|---|
| **A — PWA / TWA** | Instalar o PDV web atual como app (Trusted Web Activity na Play Store) | Já está ~80% pronto: `manifest.webmanifest`, `sw.js`, fila offline idempotente, tela cheia, pagamento dividido, fechamento cego. Custo quase zero, mesmo código do web | Sem Bluetooth térmico SPP; sync em segundo plano limitado; câmera/leitor via web é possível mas restrito |
| **B — React Native (Expo)** | App próprio consumindo `/api/mobile/*` | Compartilha as **libs TS puras** (`pagamentoPdv`, `caixa`, `multiplicadorPdv`, `balcaoPdv`, `dominio`, `pdvImpressao`, `operacoesPdv`) e o conhecimento React/TS do time; Bluetooth ESC/POS, câmera (expo-camera), SQLite, notificações | Projeto novo (pasta/repo separado), build Play Store, mais manutenção que a opção A |
| **C — Kotlin nativo** | App 100% nativo | Máximo controle de hardware (Smart POS, balança, gaveta), performance | Maior custo; não reaproveita as libs TS; só se a escala justificar |

**Recomendação:** Fase 1 = opção A (piloto TWA com login por token) para validar o uso em loja/rua com custo mínimo; Fase 2 = opção B (React Native) quando a impressão Bluetooth e o offline robusto virarem requisito. A opção C fica descartada por ora.

## 5. O que NÃO muda (em nenhuma fase)

- Vercel e Supabase existentes; sem novo projeto, sem Neon, sem redefinir senha.
- `DATABASE_URL` só no servidor; sem `@supabase/supabase-js` no app; sem Supabase Auth (login segue `nk_usuario` + token próprio).
- Tabelas legadas sem prefixo intactas; `nk_*` sem RLS por enquanto, tenant server-side.
- `package.json`/lock do web intocados pelo app (app vive em pasta/repo próprio).
- Variáveis `VITE_*` continuam legado ignorado.
- Segredos (A1, CSC, `AUTH_SECRET`, `DFE_SECRET`, chaves de gateway) nunca vão ao app nem ao repositório do app.

## 6. Roteiro por etapas (uma tarefa por vez)

### 6.0 Separação limpa — "sem poluir o projeto"

- **Projeto web (este repo):** recebe a camada de API isolada (`src/lib/mobileToken.ts`, `src/server/mobileCore.ts`, `src/server/mobileVendas.ts`, `src/app/api/mobile/*`). Na Etapa 2, o núcleo de venda foi extraído de `acoes/pdv.ts` para `src/server/pdvCore.ts` (mesmo padrão de `caixaCore`/`emissorFiscalCore`): a lógica NÃO mudou, as actions web seguem idênticas e as suítes mobile entraram no `smoke.sh`. Schema, `package.json`, lock, RLS e infraestrutura permanecem intocados.
- **App Android:** vive em **repo/pasta SEPARADO** (sugestão: `nkway-app`, fora deste projeto). Tem `package.json` próprio (Expo/React Native) e nunca encosta no manifesto do web. Não entra em `src/` do web.
- **Compartilhamento de lógica:** o servidor é a fonte de verdade. As libs TS puras (`pagamentoPdv`, `caixa`, `multiplicadorPdv`, `balcaoPdv`, `dominio`) podem ser compartilhadas com o app no futuro via pacote/workspace — decisão separada, sem acoplar agora.
- **Banco:** nenhuma tabela nova nesta etapa. Se uma etapa futura precisar rastrear aparelho/sync, serão tabelas **aditivas** (`nk_dispositivo`, `nk_sync_cursor`) com migração idempotente, sem tocar no legado — só com a tarefa aprovada.

### 6.1 ETAPA 1 — Fundação da API mobile (SOMENTE LEITURA) ✔ FEITA e PUBLICADA em `7e8c148` (2026-11-17)

**Arquivos novos (6):** `src/lib/mobileToken.ts` · `src/server/mobileCore.ts` · `src/app/api/mobile/entrar/route.ts` · `src/app/api/mobile/sessao/route.ts` · `src/app/api/mobile/sync/route.ts` · `scripts/testar-mobile-api.mjs`.

**O que entrega:**
- `POST /api/mobile/entrar` — login com e-mail/senha (mesma validação do web), devolve **token bearer de 12 h** + usuário/empresa seguros (sem `senhaHash`, sem o JSONB `fiscal`). Auditoria `auth.login_mobile`.
- `GET /api/mobile/sessao` — valida o token e devolve usuário, empresa, **permissões** e situação de bloqueio (o app confirma ao abrir).
- `GET /api/mobile/sync?cursor=&full=1` — catálogo da empresa: **produtos ativos com delta** por `atualizado_em`, **clientes completos** e **config do PDV sanitizada**. Catálogo sem custo/margem/lucro/alíquotas (privilégio mínimo). Empresa bloqueada (total) → 403.

**Segurança:** token HMAC espelhando `session.ts` (mesmo `AUTH_SECRET`), com marca `mob` e validade `exp`; cookie web não vale como bearer; tenant sempre do token; autorização revalidada a cada chamada; erros genéricos sem enumeração; `no-store`.

**Limites declarados:** `nk_cliente` não tem coluna de atualização → clientes vêm completos (delta cobre só produtos); sync não rastreia exclusões → o app deve fazer `full=1` periódico; logout é stateless (descartar o token); revogação por aparelho fica para etapa futura (`nk_dispositivo`).

**Validação:** typegen, tsc, build, `build_and_start`, suíte mobile **17/17** (HTTP real por perfil), smoke **62/62**, diagnóstico **240/240**, ações **172/0**. Sem regressão.

### 6.2 ETAPA 2 — Vendas no app (escrita, idempotente) ✔ FEITA e PUBLICADA em `7e8c148` (2026-11-17)

**Arquivos:** novo `src/server/pdvCore.ts` (núcleo de venda extraído de `acoes/pdv.ts`, lógica inalterada); `acoes/pdv.ts` passa a importar do núcleo (actions web idênticas, tipos públicos reexportados); novos `src/server/mobileVendas.ts` e `src/app/api/mobile/vendas/route.ts`; suíte `scripts/testar-mobile-vendas.mjs` (12 cenários); as duas suítes mobile integradas ao `smoke.sh`.

**O que entrega:** `POST /api/mobile/vendas` com `idFila` — **o mesmo contrato de idempotência do PDV web** (`[fila:id]`, reenvio devolve `duplicada:true` sem duplicar venda/estoque). Modos DAV / sem nota / emitir NFC-e; pagamento dividido + troco só em dinheiro (não-dinheiro acima do total é recusado); fiscal pelo `emissorFiscalCore` (sem SEFAZ live → `pendente_transmissao`, nunca inventa chave/protocolo); baixa estoque/kardex/financeiro na **mesma transação** do web; crédito a prazo exige cliente cadastrado e respeita o limite. Devolve o mesmo `ResultadoVenda` do web — o recibo é montado no app pela lib pura `montarReciboDeFechamentoPdv` (como o PDV web faz no cliente).

**Autorização:** tenant do token; `dav.criar` para DAV, `pdv.vender` para sem nota/fiscal; bloqueio total e somente leitura recusam escrita (403); venda sem nota/fiscal exige caixa aberto do operador (como no web — abrir caixa pelo app vem na Etapa 3). Origem app na auditoria (`venda.mobile`, `origem: app_android`).

**Validação:** typegen, tsc, build, `build_and_start`, vendas mobile 12/12, smoke 64/64 (com as duas suítes mobile), diagnóstico 240/240, ações 172/0 — a extração do núcleo não regrediu o PDV web. Sem schema novo.

### 6.3 ETAPA 3 — Caixa no app ✔ FEITA localmente sobre `7e8c148` (publicação pendente)

**Arquivos:** `src/server/mobileCaixa.ts` (autorização + envelope HTTP), 5 rotas novas em `src/app/api/mobile/caixa/{abrir,movimentar,fechar,homologar,estado}/route.ts`, `scripts/testar-mobile-caixa.mjs` (21 cenários com HTTP real) e `scripts/smoke.sh` (suíte integrada). **Reaproveitamento:** `src/server/caixaCore.ts` ganhou `abrirSessaoCaixa()`, `movimentarSessaoCaixa()` e `homologarQuebra()` — a MESMA lógica que estava em `src/server/acoes/caixa.ts`, que agora só resolve tenant/permissão pelo cookie, chama o núcleo e revalida as telas. `fecharSessaoCaixaTransacional()` aceita `origem: "mobile"` (só muda a trilha de auditoria). Valores em dinheiro usam `lerValorDinheiro()` de `src/lib/caixa.ts` (aceita `"1.500,50"` e `"150.50"`).

| Rota | Permissão | O que faz |
|---|---|---|
| `POST /api/mobile/caixa/abrir` | `caixa.abrir` | Abre turno; `operadorNome` validado entre usuários **ativos da empresa**; fundo de troco herdado do último turno; `idFila` opcional |
| `POST /api/mobile/caixa/movimentar` | `caixa.movimentar` | Suprimento/sangria na mesma transação `FOR UPDATE` do web, com saldo insuficiente recusado; `idFila` opcional |
| `POST /api/mobile/caixa/fechar` | `caixa.fechar` | **Fechamento cego**: `valoresInformados` como texto por forma, justificativa e `gerenteEmail`+`gerenteSenha` opcionais; `sessaoId` ausente resolve a sessão aberta do operador; `idFila` opcional |
| `POST /api/mobile/caixa/homologar` | `caixa.homologar` | Homologa quebra DIVERGE pendente com o PIN do **próprio** usuário do token (`confereSenha`) |
| `GET /api/mobile/caixa/estado` | leitura | Sessão aberta (sem esperados), usuários ativos, formas para contagem, limite lógico da gaveta e quebras pendentes só para quem pode homologar |

**Segurança (blind balance):** esperados, apuração, conferência, saldo em espécie e diferenças **nunca** descem ao app antes nem depois do fechamento; a resposta traz só `diverge` e `pendenteHomologacao`. Divergência sem gerente → turno **DIVERGE** com `status_aprovacao = pendente` e log de quebra; com PIN válido → homologado na hora. Bloqueio total e somente leitura recusam escrita (403); tenant sempre do token bearer; auditoria com `origem: app_android` (`caixa.*_mobile`, `caixa.fechamento_cego_mobile`). **Limite de gaveta:** `estado` devolve `estadoGaveta`/`bloquearVendaDinheiro` (R$ 800 / bloqueio em 120%) e `src/server/mobileVendas.ts` recusa, no servidor, venda em dinheiro quando a gaveta está bloqueada — o app nunca decide isso sozinho.

**Sem schema, tabela, coluna, migração, RLS, variável, segredo, `package.json` ou mudança de Vercel/Supabase.** As ações web (`abrirCaixa`, `registrarMovimentoCaixa`, `homologarQuebraCaixa`, `fecharTurnoCego`) seguem com as mesmas assinaturas e mensagens.

### 6.4 ETAPA 4 — App Android (React Native/Expo) em repo separado · **Fase 1 piloto FEITA; Fase 2 planejada**

**Fase 1 (piloto PWA/TWA, FEITA no web):** manifest completo com ícones/atalhos, metadata/viewport, `InstalarApp.tsx` e `/instalar-app`; `sw.js` e PDV intactos. Detalhes, contratos das 9 rotas mobile e o roteiro da Fase 2 em `APP_ANDROID_ETAPA4.md`; script de retomada em `CONTINUAR_ETAPA4.txt`.


Login, cache SQLite do catálogo, carrinho, **outbox offline** com `idFila`, sync delta automático (WorkManager) e ao reconectar. Câmera para código de barras. **Piloto opcional anterior:** PWA/TWA do PDV web atual (já tem manifest + sw.js + fila offline) para validar o uso com custo quase zero — sem Bluetooth.

### 6.5 ETAPA 5 — Impressão e recibo digital

Térmica **Bluetooth 80 mm (ESC/POS)** a partir do recibo do servidor; **A4/PDF** (DAV não fiscal da etapa 49 e DANFE); recibo digital por **WhatsApp/e-mail/link** (padrão Kyte/PagVendas). Lista de impressoras homologadas (padrão Loyverse).

### 6.6 ETAPA 6 — Pagamento com adquirente

Redirecionamento ao app da adquirente (padrão MarketUp → SumUp; também PagBank, Mercado Pago, Stone/Ton) com o valor, registrando forma/valor ao voltar. Depois avaliar TEF/Smart POS (Omie roda no Elgin M10; PagVendas na Moderninha Smart).

### 6.7 ETAPA 7 — Gestão leve no app

Resumo do turno, situação do caixa e sugestão de reposição. **Relatórios gerenciais pesados ficam no web** (padrão Bling) — o app é a frente de operação.

**Cada etapa:** validação obrigatória completa (typegen, tsc, build, `build_and_start`, smoke, ações quando houver server actions) + publicação pelos 3 cliques do GitHub Desktop + conferência do SHA novo em `/api/versao`.

## 7. Riscos e cuidados

- **Idempotência obrigatória** na fila (já resolvida no web — reaproveitar o contrato, não inventar outro).
- **Conflito de estoque/preço:** servidor decide; app mostra cache como referência.
- **Fiscal:** nunca inventar chave/protocolo no app; status vem do emissor (autorizada/pendente/rejeitada); contingência segue a régua da UF.
- **LGPD:** cache mínimo de clientes, apagamento no logout, token no Keystore, HTTPS obrigatório, rate limit nas rotas mobile, auditoria de origem.
- **Fechamento cego:** esperados nunca descem ao app antes do fechamento (mesma regra do web).
- **Bateria/segundo plano:** sync via WorkManager com janela e carga útil pequena (delta, não full).

## 8. Fontes consultadas (2026-11-17)

- MarketUp PDV / Venda Balcão: https://marketup.com/blog/marketup-lanca-aplicativo-venda-balcao/ · https://befreetecnologia.com.br/app-marketup-pdv-no-celular-como-funciona/ · ficha do app `com.marketup.venda_balcao` (Android 6+, modo offline, NFC-e com A1 configurado no site, SAT com servidor local na mesma rede)
- Omie.PDV Varejo Mobile: https://store.omie.com.br/apps/pdv-mobile (Android, grátis p/ clientes, offline com última sincronização, NFC-e/reimpressão/cancelamento, caixa completo, Elgin M10, contas a receber com previsão e líquido de taxas)
- Tiny/Bling (PDV e apps complementares): https://guiadasferramentas.com.br/blog/melhores-ferramentas-de-erp-para-varejo-guia-completo-2025 · https://superfrete.com/blog/aplicativo-de-vendas
- Kyte: https://appsource.microsoft.com/pt-br/product/web-apps/kytetecnologiadesoftware1677682894875.kyte (offline, Bluetooth, catálogo/WhatsApp, fiado)
- Loyverse: https://loyverse.com/en-us/download-loyverse (offline com sync automático, hardware compatível, multi-dispositivo)
- PagVendas/PagSeguro: https://pagvendas.pagseguro.uol.com.br/app/onlinesaleswebstore · https://www.shopify.com/br/blog/sistema-de-pdv-para-pequenas-empresas (PDV grátis, múltiplos pagamentos, fiado, comissões, NFC-e na Moderninha Smart, Bluetooth, contingência)

## 9. A sua parte a executar

### Agora — Etapas 3 (caixa) e 4/Fase 1 (piloto PWA/TWA) prontas para publicar sobre `7e8c148`
1. **GitHub Desktop:** as etapas 49–51 já estão no main e em produção. Marque **somente os arquivos da Etapa 3** (código, 5 rotas, suíte, `smoke.sh` e os documentos atualizados), deixando `package.json`/lock/.env desmarcados → **Commit to main** → **Push origin**. Depois confira `/api/health` e `/api/versao`.
2. **Conferir o deploy:** aguardar a Vercel e abrir `https://nkway.vercel.app/api/health` (deve seguir `{"ok":true}`) e `/api/versao` (deve mostrar o SHA do **novo** commit).
3. **(Opcional, somente leitura) Testar a API em produção** com o login demo, no prompt de comando:
   - `curl -s -X POST https://nkway.vercel.app/api/mobile/entrar -H "content-type: application/json" -d "{\"email\":\"demo@nkway.com.br\",\"senha\":\"nkway123\"}"` → devolve um `token`.
   - `curl -s https://nkway.vercel.app/api/mobile/sync -H "authorization: Bearer SEU_TOKEN"` → devolve o catálogo da empresa demo.
   - Não compartilhar o token: ele dá acesso à empresa.

### Para as próximas etapas (quando autorizar)
- **Etapa 3 (caixa):** FEITA no web (rotas, núcleo, suíte e documentos); falta só publicar pelos 3 cliques e conferir o SHA. O ciclo “abrir caixa → vender sem nota → fechar às cegas → homologar quebra” fica completo no app.
- **Etapa 4 (app):** criar o repo separado `nkway-app` (React Native/Expo) consumindo estas rotas; relatórios pesados continuam no web.
- **Etapa 4 (app):** criar uma conta no **Google Play Console** (taxa única de US$ 25) e informar 1–2 aparelhos Android de teste (e, se tiver, um mini PDV tipo Elgin M10).
- **Etapa 5 (impressão):** providenciar uma **impressora térmica Bluetooth 80 mm** (ESC/POS) para homologar a lista de hardware.
- **Etapa 6 (pagamento):** escolher a **adquirente** (SumUp, PagBank/PagSeguro, Mercado Pago ou Stone/Ton) e ter uma conta/maquininha dela para o redirecionamento.

### O que você NÃO precisa fazer
Nenhum SQL à mão, nenhuma mudança de Vercel/Supabase, nenhuma senha/segredo novo, nenhum `package.json` do web. Banco e infraestrutura continuam exatamente como estão.
