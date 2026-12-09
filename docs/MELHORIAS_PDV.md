# Melhorias do PDV — o que mudou e o que ainda falta

Base: `nkway-app@e46c66f` + este pacote (não publicado). Aplicar com `APLICAR_ERP.bat` e validar antes de publicar.
Telas novas/alteradas: **PDV** (`/pdv`), **Configurações → PDV e impressão**, **Cadastro de produtos**.

## 1 · Cores, logomarca e slide de promoções no PDV

- **Config → PDV e impressão → 11 · Cores, logomarca e slide de promoções** (novo):
  - `corPrimaria` / `corFundo`: cores do PDV e da tela Consulta preço (aplicadas via CSS variables escopadas em `.pdv-tema` — não afetam o histórico, cupom ou relatórios).
  - `logomarcaUrl`: data URL PNG/JPEG (máx. 48 KB), exibida no cabeçalho da frente de caixa e propagável para o cupom no futuro sem mudança de fluxo.
  - `slidePromocoes` / `usarPrecoPromocional`: liga/desliga o slide rotativo (5 s) ao lado esquerdo do PDV (quando o carrinho está vazio e após limpar a busca) e na **tela Consulta de preço (F7)**; `usarPrecoPromocional` faz o item entrar no estoque com o preço de oferta (sem alterar o cadastro).
- **Cadastro de produtos → aba 1 · Venda e Preços**: preencher `Preço Promocional`, `Início/Fim da Promoção` e marcar `Destacar no PDV / Frente de Caixa`. Só produtos com promoção vigente e destaque aparecem no slide (máx. 6, destaque primeiro).
- **PDV**: clicar na oferta inclui a unidade no carrinho (respeita o saldo e o preço promocional quando ligado).
- **Consulta de preço (F7)**: mesmo slide acima da lista; a oferta tocada lista o item.

## 4 · Descontos: regras e travas

- **Config → PDV e impressão → 12 · Descontos** (novo):
  - `habilitarDesconto` (**mestre**, padrão ligado): com o mestre desligado **nenhum desconto entra** — F4, item, % ou R$, mesmo digitado por atalho.
  - `habilitarDescontoItem`: habilita o botão `Desc. item %` em cada linha do carrinho (padrão ligado).
  - `habilitarDescontoFechamento`: habilita o F4 / "Desconto (Aplicar)" (padrão ligado).
  - `validarDescontoMaxItem`: o desconto do item fica limitado ao `Desconto máximo` (%) do **cadastro do produto**.
  - `validarDescontoMaxGeral` + `descontoMaxGeralPct` (padrão 10): o desconto no fechamento não passa do % configurado **sobre o subtotal líquido** (após descontos de item).
  - Tudo é reforçado no servidor em `src/server/pdvCore.ts`: venda sem desconto habilitado é recusada; limite % truncado no fechamento é recusado.
- **Item (novo):** no carrinho, ao lado do preço, aparece `Desc. item %` quando o mestre e o flag de item estão ligados. O desconto do item é aplicado antes do fechamento e detalhado no cupom (`Desconto aplicado`).
- O desconto inclui os itens no total enviado ao servidor — o servidor já soma; o painel de fechamento exibe o desmontado `Itens (desc.)` quando aplicável.

## 5 · Layout do cadastro de produtos

A janela de cadastro foi reorganizada em **abas** conforme as imagens enviadas:

- **Bloco superior fixo:** breadcrumb `Produtos › Cadastro de Produto`, selo **Novo Produto**, foto (clique para anexar; reduzida no upload), `Nome`, `Código de Barras (GTIN/EAN)` com botão **Gerar Código** (EAN-13 interno com DV), `SKU` (numérico apenas leitura), `Status: Ativo` (switch).
- **Aba 1 · Venda e Preços:** Unidade, Categoria, Marca; **Calculadora de Margem e Preço** (Custo, Margem de Lucro %, Preço de Venda "Sugerido" com cálculo sobre o custo); **Preço Promocional** (oferta + início/fim + `Destacar no PDV`); **Acesso Rápido Fiscal** (Grupo Tributário / NCM / CEST).
- **Aba 2 · Estoque e Grade:** Estoque atual (UN), Mínimo, Máximo (informativo), Localização, `Controlar estoque deste produto`; **Gerador Rápido de Grade** (cores/tamanhos, geração automática de variações, estoque/preço editáveis na grade, criação em lote com herança de ficha fiscal).
- **Aba 3 · Fiscal e Tributação:** regime do emitente, grupo tributário, origem da mercadoria, NCM, CEST, Tipo do item (Bloco K), ICMS (CSOSN + MVA + isenção), PIS/COFINS (alíquotas), IPI (CST + alíquota), **Informações fiscais adicionais** (NF-e + isenção de ICMS).
- **Aba 4 · PDV e Balança:** `Vendido por peso`, `Cardápio`, `Código na balança (PLU)` + instruções de etiqueta EAN-13 / agente local.
- **Rodapé fixo:** `Cancelar` · `Salvar e Cadastrar Novo (F3)` · **`Salvar Produto (F2)`** (atalhos F2/F3 ativos no modal).

Novos campos no cadastro → `precoPromo`, `promocaoInicio`, `promocaoFim`, `destacarPromo`, `descontoMaximo`, `controlaEstoque`, `codigoBalanca`, `origemMercadoria`, `ipiCst`, `ipiAliq`, `mva`, `infoNfe`, `isentoIcms` — todos persistidos em `nk_produto` via migração aditiva (`2026-12-09-pdv-2`).

## 2 · Balança (resposta técnica)

Ver documento dedicado: **`docs/BALANCA_E_IMPRESSORAS_TERMICAS.md`**. Resumo: etiqueta EAN-13 já funciona hoje para etiquetadores; leitura ao vivo exige agente local — protótipo incluído (`scripts/balanca-agente.mjs`, testado em modo simulador); o PDV web não abre serial diretamente.

## 3 · Impressoras Elgin i9 / Bematech MP4200 TH (resposta técnica)

Idem — ver `docs/BALANCA_E_IMPRESSORAS_TERMICAS.md`. Resumo: driver do fabricante + **Paper Cut = Partial** + codepage PC860; a impressão atual em 80 mm já funciona via spooler do Windows; guilhotina exige apenas a configuração do driver (ou agente ESC/POS local).

## Verificação nesta entrega

- Sintaxe de todos os arquivos `.ts/.tsx` passada via esbuild (modo `--outdir`);
- Testes puros (`scripts/testar-pdv-complemento2.mjs`) incluem desconto/grade promoção;
- `node scripts/balanca-agente.mjs --simular` responde em `http://127.0.0.1:9901/peso`;
- Miguição aditiva em `src/db/migracao.ts` (`VERSAO_MIGRACOES = "2026-12-09-pdv-2"`) — só adiciona colunas; **não recria `nk_produto`**;
- **Integração com banco e aceite no celular/computador local: não executados aqui.** Validar em `localhost` com o banco local antes de produção.
