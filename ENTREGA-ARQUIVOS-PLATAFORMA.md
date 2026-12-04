# Entrega de arquivos pelo sandbox da plataforma

Procedimento confirmado em 2026-12-01 durante a entrega da Etapa 1 NKWAY.

## Caminho correto

1. Guardar arquivos para transferência em `downloads/` na raiz do projeto do sandbox.
2. Incluir o ZIP e, como fallback obrigatório, os arquivos-fonte com extensões nativas (`.ts`, `.mjs`, `.md`, `.txt`) em subpastas de `downloads/`. O exportador do projeto pode omitir ZIPs binários.
3. Após editar `downloads/`, usar novamente o botão **Download** do topo: ele exporta um snapshot, não atualiza um ZIP baixado antes.
4. Depois de extrair o export no PC, abrir `downloads/LEIA-ME-ETAPA-1.md` e copiar somente os arquivos listados para os caminhos do repo real. Não levar todo o workspace ao GitHub.

## Erros conhecidos

- `/mnt/data` não está montada e `mkdir /mnt/data` retorna `Permission denied`.
- Abrir diretamente uma URL `*.e2b.app` fora do Preview autenticado pode retornar HTTP 403 por falta de `e2b-traffic-access-token`; o ZIP pode continuar íntegro. Use Preview pelo ícone de olho.
- Não coloque pacotes em `public/`: isso publicaria os arquivos como assets estáticos. A rota `/api/download/etapa-1` deve ser somente de preview e ser desligada em Vercel production.
- Arquivos `.ts` na pasta `downloads/` são incluídos por `**/*.ts` no typecheck deste sandbox. `downloads/**/*.ts` pode ser excluído do `tsconfig.json` **do sandbox apenas**; nunca copiar essa alteração ao ERP real.
- Nunca compartilhar a exportação completa sem verificar/remover `.env*`, tokens e credenciais.
- **Gravar cada arquivo de `downloads/` pela ferramenta de arquivos da plataforma (criar/editar arquivo), não por cópia via comando (`cp`, `tar`, script).** Em 2026-12-02 um pacote copiado por comando existia no sandbox e a usuária não encontrou os arquivos no Download; só o arquivo gravado pela ferramenta apareceu. A causa dentro do exportador não foi comprovada; a regra vale como precaução obrigatória. Para arquivo grande já existente: copiar, marcar a primeira linha por comando, desfazer a marca pela ferramenta e conferir com `cmp`/SHA-256 que o conteúdo ficou idêntico ao validado.
- **Conferir a base antes de entregar e antes de aplicar:** todo pacote declara o commit em que foi feito. Se `/api/versao` mostrar outro commit, o pacote está desatualizado e deve ser refeito sobre o `main` atual — nunca aplicado por cima.

## Aplicador atual (Windows)

O pacote E7/E8 inclui `downloads/APLICAR_ENTREGA.cmd`, `downloads/APLICAR_PACOTE.cmd` e `downloads/aplicar-pacote-mobile.mjs`. O `.cmd` encontra o repositório `nkway`, lê o manifesto, cria as pastas necessárias, copia todos os arquivos listados e confere os hashes. Não toca `.env*`, `package.json`, locks ou `tsconfig.json` do sandbox. Para simular sem copiar, use `node aplicar-pacote-mobile.mjs --simular` na pasta `downloads/`.

O aplicador histórico `ENTREGA_GITHUB/APLICAR_ENTREGA.cmd` permanece bloqueado quando não há manifesto atual; ele só delega ao novo aplicador quando encontra a entrega válida. O aplicador não faz commit/push nem substitui o botão Download do sandbox.
