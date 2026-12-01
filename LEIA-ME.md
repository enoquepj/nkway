# NKWAY · Etapa 4 — gestão de preços em `/plataforma`

**Base exata:** `enoquepj/nkway` · `main` · commit `bafc55f82f6183f9f503afe2431ac78dcd258034`.

## Arquivos para integrar no repo real

Copie para a raiz do clone `nkway-main`:

- **Substituir** `src/app/(painel)/plataforma/page.tsx`;
- **Substituir** `src/views/Plataforma.tsx`;
- **Adicionar** `src/views/PlataformaPrecos.tsx`;
- **Adicionar** `src/server/acoes/plataformaPrecos.ts`;
- **Substituir** `src/server/assinaturaPrecos.ts`;
- **Adicionar** `scripts/testar-plataforma-precos.mjs`.

## O que esta etapa faz

- Acrescenta a aba **Preços** dentro da área existente `/plataforma`.
- Usa a permissão interna existente `plataforma.comercial` no servidor; desenvolvedor e financeiro podem usar; suporte e contratantes não recebem a aba nem a ação.
- Cria uma nova versão com preço mensal, desconto anual, vigência, motivo e autor; encerra a versão anterior e preserva o histórico.
- Limita a edição aos planos pagos `me` e `loja_mais`; `start` permanece gratuito/read-only.
- Informa o número de contratos preservados e garante no código `contratosAtualizados: 0`.
- Não altera `nk_assinatura.valor_ciclo`, faturas, `preco_id`, nem o valor recorrente no Asaas. Só novas contratações usam o catálogo atualizado.
- Nenhuma migration ou dependência nova nesta etapa.

## Teste e segurança

Execute `node scripts/testar-plataforma-precos.mjs`. A suíte verifica permissão, validação, histórico, e ausência de atualização em assinaturas/faturas/gateway.

Esta etapa ainda não implementa proposta/aceite de reajuste individual; isso é a Etapa 5. Não copie `downloads/`, páginas/rotas de preview, `.env*` ou o `tsconfig.json` do sandbox para o ERP. Confirme que seu checkout está no commit-base acima ou compare as alterações antes de substituir arquivos completos.
