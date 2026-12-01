# NKWAY · Etapa 2 — catálogo versionado (fundação de dados)

**Base exata:** `enoquepj/nkway` · `main` · `2531162a112301ca83d875aa984afc868d21f91a`.

## Arquivos para integrar no repo real

Copie estes arquivos para a raiz do clone `nkway-main`:

- `src/db/schema.ts` — **substituir** pela versão desta base;
- `src/db/migracao.ts` — **substituir** pela versão desta base;
- `supabase/migrations/20261201_assinatura_precos_versionados.sql` — **adicionar**;
- `scripts/testar-catalogo-preco.mjs` — **adicionar**.

## O que esta etapa faz

- Cria `nk_assinatura_preco`: versões do catálogo ERP com preço mensal, desconto anual, vigência, status, motivo e autor.
- Adiciona `preco_id` nullable em `nk_assinatura` e `nk_assinatura_fatura` para rastrear versões em novas contratações/faturas.
- Seeda os preços vigentes atuais do ERP: `start` R$ 0, `me` R$ 49,90, `loja_mais` R$ 99,90; desconto anual atual 20%.
- Semeia somente se não houver preço vigente; impede duas versões vigentes do mesmo plano.
- Não backfilla `preco_id` histórico nem atualiza `valor_ciclo`, valores de faturas, Asaas ou licenças existentes.
- Não inclui o produto separado Android app-only (R$ 59,90), nem UI ou ações de reajuste; isso pertence a etapas posteriores.

## Validação feita

- `node scripts/testar-catalogo-preco.mjs` — 12 verificações passaram.
- Migration aplicada duas vezes em banco descartável: idempotente; contrato e fatura existentes permaneceram R$ 49,90, com `preco_id` null; seed criou 3 preços.
- `next typegen`, `tsc` e `npm run build` no clone real passaram. Não foi acessado nem alterado o Supabase de produção.

## Cuidado ao copiar

Use a base `2531162` ou compare o diff se `main` avançou. Não copie o `tsconfig.json`, `downloads/`, páginas/rotas de download nem `.env*` do sandbox. Não rode `drizzle-kit push --force` em produção; a migration incremental é idempotente e a `garantirMigracoesNk()` do app também cria o delta no boot.
