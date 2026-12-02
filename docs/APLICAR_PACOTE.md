# NKWAY — aplicar pacote atual (Windows)

## Uso em dois cliques

1. Extraia o snapshot da plataforma no PC.
2. Abra `downloads/APLICAR_ENTREGA.cmd` (ou `downloads/APLICAR_PACOTE.cmd`). Se baixou o ZIP, use o mesmo arquivo na raiz extraída.
3. O aplicador procura o repositório `nkway` automaticamente. Se não encontrar, arraste a pasta do repositório para a janela e pressione Enter.
4. Confira a contagem e responda `S` para copiar. Todos os arquivos do manifesto são conferidos antes da primeira escrita.
5. Abra o GitHub Desktop e marque os arquivos → **Commit to main** → **Push origin**.

## O que o aplicador faz

- Lê `E7-E8-arquivos.txt` e encontra as fontes na pasta da entrega, em `e7-e8/` ou no ZIP extraído.
- Cria automaticamente todos os diretórios necessários, inclusive `src/app/api/mobile/cadastro/` e `src/app/api/mobile/assinatura/`.
- Copia todos os caminhos listados, não uma lista fixa de cinco arquivos.
- Confere SHA-256 quando o arquivo de hashes está presente e compara cada destino após a cópia.
- Ignora arquivos já iguais e mostra quantos foram novos, atualizados ou iguais.
- Guarda backup dos arquivos substituídos em `%TEMP%` e tenta reverter se a cópia falhar.
- Mostra o estado do Git, sem fazer commit, push, instalar dependências ou alterar banco/Vercel.

## Proteções

Nunca copia `.env*`, `package.json`, `package-lock.json`, outros locks, `tsconfig.json` do sandbox, `.git`, `node_modules`, `downloads/`, `ENTREGA_GITHUB/`, `.next/`, `dist/`, `build/` ou `out/`. Caminhos absolutos, `..`, links simbólicos e arquivos fora do manifesto são recusados.

O aplicador histórico `ENTREGA_GITHUB/APLICAR_ENTREGA.cmd` continua bloqueado quando não há um manifesto atual. Ele só delega ao aplicador novo quando encontra a entrega E7/E8 válida. Não use o pacote antigo do caixa.

## Opções no prompt de comando

- `node aplicar-pacote-mobile.mjs --simular` — confere sem copiar.
- `node aplicar-pacote-mobile.mjs --dest "C:\caminho\nkway" --sim` — confirma automaticamente a cópia.
- `node aplicar-pacote-mobile.mjs --origem "C:\caminho\downloads"` — escolhe a pasta da entrega.
- `node aplicar-pacote-mobile.mjs --manifesto "C:\caminho\E7-E8-arquivos.txt"` — escolhe um manifesto explícito.
- `node aplicar-pacote-mobile.mjs --sem-git` — não consulta o Git.
- `node aplicar-pacote-mobile.mjs --exigir-main` — recusa outra branch.

O Node.js LTS precisa estar instalado. O `.cmd` procura `node` no PATH e nas pastas padrão do Windows. Não é necessário instalar pacotes npm para usar o aplicador.
