# E7 + E8 — publicação compatível com o ERP atual

## Ordem segura

1. Conferir `/api/health` antes de qualquer mudança.
2. Aplicar `docs/migracao-e8.sql` somente no Supabase existente, com backup/revisão. É aditiva e idempotente; usa `nk_*`, preserva tabelas legadas e não faz UPDATE em valores contratados.
3. Aplicar os arquivos com `downloads/APLICAR_ENTREGA.cmd` (ou `downloads/APLICAR_PACOTE.cmd`): o aplicador lê o manifesto, cria as pastas e confere os hashes. Depois, publicar os arquivos do ERP pela branch `main` no GitHub Desktop.
4. Configurar `NKWAY_TECH_TOKEN` na Vercel como Secret forte. Não há token padrão hardcoded: sem o segredo, o login técnico fica indisponível; a equipe com perfil de plataforma continua podendo usar sua sessão existente.
5. Conferir health, `/api/versao`, `/tecnica` e `401` em `/api/tecnica/precos` sem cookie.

## Compatibilidade com o main

- E7 adiciona cadastro e assinatura mobile. As rotas existentes de login, sessão, sync, vendas e caixa permanecem intactas.
- Senhas novas do cadastro mobile usam scrypt; senhas HMAC existentes continuam funcionando no web e no app.
- E8 reutiliza `nk_assinatura_preco`, `nk_assinatura_reajuste` e `nk_assinatura.valor_ciclo`. Não cria tabelas sem prefixo nem substitui `/plataforma`.
- `origem_valor` e `observacao_valor` são aditivas; `preco_id` já existia no main. A nova trilha dedicada é `nk_assinatura_auditoria_preco`.
- O plano Android `app` é separado dos planos ERP e começa em R$ 59,90. Uma versão vigente existente nunca é sobrescrita pelo seed.
- Correção de tabela altera apenas `nk_assinatura_preco`. Reajuste individual só altera o contrato após aceite com evidência e confirmação do gateway.

## Validação

- `npx next typegen`
- `npm exec tsc -- --noEmit --pretty false`
- `npm run build`
- `build_and_start`
- `bash scripts/smoke.sh --sem-build`
- `bash scripts/acoes.sh`
- `bash scripts/verificar-e8.sh http://127.0.0.1:3000 --suite` (28 verificações; cria e limpa contas de teste).

A suíte com escrita só aceita localhost por padrão. Para um ambiente remoto, defina explicitamente `NKWAY_PERMITIR_SUITE_REMOTA=1` e use somente um ambiente de homologação. Não rode a suíte contra dados reais.

## Rollback

Reverter o commit do código pelo GitHub Desktop. Não remova tabelas ou colunas com dados dependentes. O bloco de rollback do SQL é comentado e exige revisão. Para corrigir preço, publique outra versão, nunca edite a vigente.
