# NKWAY · Etapa 1 — proteger o valor contratado nas renovações

**Base exata do código:** `main` no commit `46e8f4b5ef28bbead459f0fdfb3826400757ffa6`.

## Arquivos dentro deste pacote

- `src/server/assinaturaGateway.ts` — substitua o arquivo existente pela versão deste pacote.
- `scripts/testar-preco-renovacao.mjs` — coloque o teste novo nessa pasta `scripts/`.

O teste pode ser executado com:

```text
node scripts/testar-preco-renovacao.mjs
```

## O que muda

A função `criarFaturaCicloRenovacao()` passa a usar `nk_assinatura.valor_ciclo`, o snapshot aceito na contratação, em vez de recalcular pelo catálogo atual. O mesmo valor é usado para gerar PIX, boleto e persistir a fatura.

Se `valor_ciclo` estiver ausente, zero ou inválido, o processo falha antes do `INSERT`: nenhuma cobrança é criada e o erro pede revisão manual. Não há atualização automática de assinatura, fatura histórica, gateway ou valor contratado.

## Sem mudanças nesta etapa

- Nenhuma migration/alteração de schema ou escrita no Supabase.
- Nenhuma alteração em `PLANOS_CFG`, `src/lib/assinatura.ts` ou preços dos planos.
- Nenhuma alteração no `package.json`, lockfile, `.env` ou variáveis da Vercel.
- Não faz push nem commit no GitHub.

## Aplicação segura

Confirme que seu checkout é exatamente o commit-base acima antes de substituir o arquivo completo. Se `main` avançou, compare o arquivo/diff e incorpore apenas a mudança em `criarFaturaCicloRenovacao()` — não substitua uma versão mais recente por uma cópia antiga.

Depois, rode `node scripts/testar-preco-renovacao.mjs`, `npm exec tsc -- --noEmit --pretty false` e `npm run build`.

> Registros antigos cujo `valor_ciclo` esteja em zero não serão reajustados nem cobrados com o preço de catálogo: a renovação fica bloqueada para revisão manual. Isso é intencional para não mudar um contrato sem negociação.
