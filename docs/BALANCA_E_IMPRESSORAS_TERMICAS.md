# Balança e impressoras térmicas — o que já é possível hoje e o que falta

Pedido: habilitar no PDV a leitura de peso e a impressão direta nas impressoras mais usadas aqui (Elgin i9, Bematech MP4200 TH). Esta nota responde os itens 2 e 3 da fila de melhorias.

## 2 · Balança — configuração / integração necessária

**Situação atual do ERP:** o decodificador de etiqueta EAN-13 do PDV já entende etiquetas começando com `2` (peso em gramas OU valor em centavos, conforme a etiqueta) — ver `src/lib/balcaoPdv.ts` e a documentação de ajuda F1. Isso cobre **balança com etiquetadora** sem nenhuma integração: basta a loja imprimir a etiqueta (peso ou valor) e bipá-la.

**Para leitura ao vivo (sem etiqueta):** o PDV é web e os navegadores **não conseguem abrir portas COM/USB HID/RS-232 nem sockets TCP** diretamente. A lacuna de configuração era essa e as opções são:

| Caminho | O que requer | Recomendado para |
|---|---|---|
| A. Etiqueta EAN-13 (já pronto) | Produto pesável + PLU na balança etiquetadora | Produção hoje |
| B. Agente local NKway (protofácil) | rodar `scripts/balanca-agente.mjs` no balcão (Node 18+; `npm i serialport` só para serial) | Balanças seriais USB/RS-232 e TCP |
| C. Web Serial / WebUSB direto | Chrome/Edge, HTTPS, permissão por sessão, sem Kiosk — fora do escopo do PDV em produção | Não recomendado |
| D. Bridge Ethernet (TCP) | Agente falando TCP direto com a balança (Filizola/Platina TCP 8899) | Balanças de rede |

**Protocolos mais comuns (o agente fala "ENQ Genérico"):**
- **Toledo Prix 3 Fit/Plus / Mongibel:** Host→Balança `ENQ` (0x05); Balança→Host `STX PPPPP ETX` — PPPPP = peso em gramas (estável), `IIIII` instável, `NNNNN` negativo, `SSSSS` sobrecarga. Configuração da balança: chave para protocolo "Prt2/filas ou ENQ" (ver manual "3 Fit" da Toledo, C14/C15), 8N1, baud 9600 (padrão).
- **Mondial:** `[ENQ]` → peso em ASCII com 5 casas; automação similar à Toledo.
- **Filizola Platina / Urano Digital:** variantes; algumas Ethernet direto em **TCP 8899** ou **8090** (Toledo), mantendo o mesmo envelope STX…ETX.
- **URANO Balanças preço-peso com etiquetadora:** só etiqueta EAN-13; não é necessário o agente; ERP já lê.

**Config incluída nesta entrega** (`Config → PDV e impressão → 13 · Balança e impressora térmica`):
`balanca = { habilitada: false, protocolo: "toledo-enq" | "generico-enq-stx", porta: "COM3", baud: 9600, host: "", portaTcp: 8899, timeoutMs: 1500 }` —
o agente usa esses valores; quando `habilitada` = false o PDV ignora (nenhuma chamada extra).

**Integração futura no PDV (não inclusa neste pacote):** hook `usePesoBalanca()` ligado a `balanca.habilitada`, polling `http://127.0.0.1:9901/peso` a cada 500 ms somente quando o item selecionado é `pesavel` e a configuração assim mandar; preenche peso no multiplicador de quantidade. O protótipo do agente já está incluído e testado em modo `--simular`.

**Rodar:** `node scripts/balanca-agente.mjs --simular` → `GET http://127.0.0.1:9901/peso` retorna JSON.
`--serial COM3 9600` (USB/RS-232) · `--tcp 192.168.0.50 8899` (Ethernet). Se a balança não responde, confira: cabo cross/null-modem, baud da balança, protocolo (ENQ vs. contínuo), porta marcada como "ENQ" na chave da balança, apenas uma conexão RS-232 por vez.

## 3 · Impressoras térmicas (Elgin i9 / Bematech MP4200 TH) — o que falta

**Bematech MP4200 TH** — 80/58/76/82,5 mm, 203 dpi (8 pts/mm), 250 mm/s. USB (padrão), RS-232 opcional (DB-9/DB-25), Ethernet opcional (10/100). **Dois conjuntos de comandos:** ESC/Bematech (nativo) e **ESC/POS** (ativável). Drivers Windows (32/64 bits, POS Ready 2009/7, Win10) + Spooler Bematech; Linux CUPS, OPOS, Java POS.
→ Para o ERP: use o **driver do Windows** como impressora de sistema (ponto ideal), papel 80 mm, e na aba **Paper Cut → Partial cut** para a guilhotina cortar automaticamente ao fim do documento. Isso não exige nenhuma alteração de software: basta manter a impressão por `window.print()` (já implementada neste projeto: BOBINA 80 mm com `@page size: 80mm`).

**Elgin i9 / Epson i9** — térmica 80 mm com USB e serial opcional; comando **ESC/POS** suportado universalmente. Drivers nativos disponíveis para Windows; no modo ESC/POS funciona com drivers genéricos "Generic/Text Only" ou spooler do fabricante. Recomendação: driver do fabricante com corte parcial ("Partial cut") na fila do Windows.

**O que o NKway já tem em impressão:**
- Cupom de 80 mm desenhado no servidor (`imprimirCupomTermico` via `window.print()`), formato `bobina térmica 80 mm` com `@page size: 80mm`, 42/48 colunas, códigos IBS/CBS e Lei 12.741 — entrega pronta para impressora térmica via spooler do Windows.
- Um `@media print` com `.print-area` limita a impressão ao cupom (não imprime a tela inteira).
- Vias múltiplas, confissão de dívida, layout 80 mm/A4 configuráveis por empresa.

**Gaps reais para imprimir direto (sem diálogo de impressão) — decisões de projeto, não bug:**
1. **Diálogo vs. automático:** `window.print()` mostra o diálogo do sistema. Impressão 100% automática (sem diálogo) pelo navegador não existe; requer `kiosk-printing` (Chrome `--kiosk-printing`) + driver nomeado no sistema, ou agente local recebe bytes ESC/POS (`ESC @`, `ESC E`… `GS V 1`).
2. **Corte de guilhotina:** configurar no driver "Partial cut" (recomendado; cut full pode jam). Se preferir sem driver: `ESC m`/`ESC E m` parcial, `ESC w` total, `ESC i` corte total — enviados por agente local (Node + `serialport`/USB a RH-Taxual).
3. **Codepage:** texto com acentos exige **PC860/CP850/ISO-8859-1** configurados — no driver Windows, definir "Codepage: PC860 (com acentos)". Caso contrário, "ç"/"ã" saem quebrados (removido o texto se via raw bytes).
4. **USB virtual COM:** muitas i9/4200 com cabo USB-serial CH340/PL2303 aparecem como COMx; a fila Windows pode apontar para essa porta; caracteres de controle vão raw.
5. **Gaveta de dinheiro:** normalmente ligada à impressora (DKL pin 2 **ou pino 2 → drawer**). O acionamento é um pulso (`ESC p 0 25 250` ou equivalente), que pode ser enviado a partir do agente; hoje o PDV abre a gaveta via hardware no spooler — confirmar cabeamento da gaveta na impressora.

**Configuração incluída nesta entrega** (`Config → PDV → 13 · Balança e impressora térmica`):
`impressora = { modelo: "bematech-mp4200th" | "elgin-i9" | "generica-58mm" | "generica-80mm", via: "windows-spool" | "escpos-agente", host: "", porta: "USB001", corte: "parcial" | "total" | "serrilha" }`.

**Checklist de homologação (Loja piloto):**
1. Driver do fabricante instalado (bem64/Elgin i9), papel 80 mm, Paper Cut = Partial.
2. Teste de página do driver OK (grades, acentos, QR se aplicável).
3. Imprimir um DANFE 80 mm e uma via de DAV; conferir corte e acentos.
4. Se a impressora não corta, verificar no driver "Paper Cut" e na bobina o sensor de fim de papel.
5. Gaveta de dinheiro abre com `ESC p 0 25 250` (via agente) ou via porta DKL da impressora.

## Resumo das respostas

- **Balança:** BK(****Já funciona) via etiqueta EAN-13; leitura ao vivo requer agente local (protótipo entregue e simulado OK) — o PDV não consegue abrir serial diretamente; configuração incluída na aba 13 do PDV.
- **Impressoras Elgin i9 / Bematech MP4200 TH:** driver do fabricante + Paper Cut Partial + codepage PC860; a impressão atual do ERP já sai em 80 mm — não precisa de software novo para funcionar com o spooler; corte automático exige só a configuração do driver (ou agente ESC/POS para controle total).
