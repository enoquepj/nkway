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

## Referência NKWAY

O `CONTINUAR_NKWAY.txt` descreve `scripts/APLICAR_PACOTE.cmd` e `scripts/aplicar-pacote-mobile.mjs` como aplicadores locais opcionais. Eles ajudam a copiar um pacote já baixado, mas não resolvem o 403 nem substituem este procedimento de exportação.
