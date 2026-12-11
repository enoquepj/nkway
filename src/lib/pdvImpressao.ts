/**
 * NKWAY — Configurações de PDV e impressão do cupom (Etapa 1).
 * Inspirado nos ERPs de varejo mais usados (Bling, Omie, Tiny, ContaAzul, TOTVS/Linx):
 * confirmação, vias, cabeçalho/logo, itens cancelados, desconto por item, modo compacto,
 * confissão de dívida no crediário e layout 80mm/A4 — tudo por empresa, sem quebrar o padrão.
 * Módulo puro: sem banco, sem rede, compartilhado entre Config, PDV, Impressao e testes.
 */

import { validarPayloadPixEmv } from "@/lib/assinatura";
import { lerRegrasDescontoPdv, serializarRegrasDescontoPdv } from "./descontosPdv";
import { normalizarSlidesPdv, SLIDES_PDV_PADRAO, type SlidesPdvConfig } from "./slidesPdvConfig";

/** #RRGGBB válido (aceita maiúsculas/minúsculas); qualquer outra coisa = padrão. */
function corHex(v: unknown, padrao: string): string {
  if (typeof v !== "string") return padrao;
  const t = v.trim();
  return /^#([0-9a-fA-F]{6})$/.test(t) ? t.toLowerCase() : padrao;
}

/** Logomarca: só data URL de imagem (PNG/JPEG) de até ~48 KB depois de decodificada. Nada de http(s) aqui. */
function logomarca(v: unknown): string {
  if (typeof v !== "string") return "";
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if (!m) return "";
  // Não decodificar: estima o tamanho pelo base64 (opera igual no Node e no navegador).
  const bytes = Math.floor((m[2].length * 3) / 4);
  return bytes > 0 && bytes <= 48 * 1024 ? `data:image/${m[1]};base64,${m[2]}` : "";
}

const escolher = <T extends string>(v: unknown, opcoes: readonly T[], padrao: T): T =>
  typeof v === "string" && (opcoes as readonly string[]).includes(v) ? (v as T) : padrao;

const inteiroNoIntervalo = (v: unknown, min: number, max: number, padrao: number): number => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};

export type LayoutCupomPdv = "80mm" | "A4";
export type TamanhoFontePdv = "normal" | "grande";

export type PdvImpressaoConfig = {
  /** 1 — Perguntar "Imprimir agora?" antes de abrir o diálogo de impressão. */
  confirmarAntesImprimir: boolean;
  /** 2 — Mostra bloco de logo (iniciais + fantasia em destaque) no topo do cupom. */
  imprimeLogo: boolean;
  /** 2b — Texto do logo (até 40 chars). Vazio = usa a fantasia da empresa. */
  logoTexto: string;
  /** 3 — Quantas vias saem na impressão (1–3). */
  nroVias: 1 | 2 | 3;
  /** 4 — Mostra cabeçalho completo do emitente (endereço, CNPJ/IE, município). */
  imprimeCabecalho: boolean;
  /** 5 — Lista itens removidos/cancelados no cupom como "CANCELADO" (riscado). */
  imprimirItensCancelados: boolean;
  /** 6 — Mostra desconto/acréscimo por item abaixo da linha do produto. */
  imprimirDescontoAcrescimoItens: boolean;
  /** 7 — Uma linha por item (compacto) em vez do bloco detalhado. */
  imprimirUmaLinha: boolean;
  /** 8 — Imprime bloco de confissão de dívida + assinaturas quando há prazo/boleto. */
  confissaoDivida: boolean;
  /** 8b — Texto da confissão (até 600 chars). */
  confissaoTexto: string;
  /** 9 — Largura padrão do comprovante do PDV. */
  layoutCupom: LayoutCupomPdv;
  /** 10a — Mensagem de rodapé (até 140 chars). */
  mensagemRodape: string;
  /** 10b — Exibe tributos aproximados (Lei 12.741) + IBS/CBS. */
  exibirTributos: boolean;
  /** 10c — Exibe operador e terminal no cupom. */
  exibirOperadorCaixa: boolean;
  /** 10d — Exibe bloco do cliente (nome + documento). */
  exibirCliente: boolean;
  /** 10e — Impressão automática após concluir a venda (respeita a confirmação). */
  impressaoAutomatica: boolean;
  /** 10f — Tamanho da fonte do cupom 80mm. */
  tamanhoFonte: TamanhoFontePdv;
  /** 11 — "Pix copia e cola" estático da empresa (BR Code EMV do banco), mostrado na cobrança por Pix. Vazio = sem código. */
  pixEstatico: string;
  permitirVendaSemEstoque: boolean;
  /** 12 — Cor principal (botões, destaques) e cor do fundo do PDV. Cifras hex válidas. */
  corPrimaria: string;
  corFundo: string;
  /** 12b — Logomarca do PDV (data URL PNG/JPEG leve). Vazio = usa as iniciais da fantasia. */
  logomarcaUrl: string;
  logomarcaNome: string;
  /** 13 — Slide rotativo de promoções na tela inicial do PDV e na consulta de preço. */
  slidePromocoes: boolean;
  slidesPdv: SlidesPdvConfig;
  /** 13b — Usar o preço promocional do produto na venda quando a promoção estiver vigente. */
  usarPrecoPromocional: boolean;
  /** 14 — Regras de desconto (§ Config → PDV e impressão → Descontos). */
  descontos: {
    habilitarDesconto: boolean;
    habilitarDescontoItem: boolean;
    habilitarDescontoFechamento: boolean;
    validarDescontoMaxItem: boolean;
    validarDescontoMaxGeral: boolean;
    descontoMaxGeralPct: number;
  };
  /** 15 — Integração com balança (pesagem na abertura de venda / P4). */
  balanca: {
    habilitada: boolean;
    protocolo: "toledo-enq" | "generico-enq-stx";
    porta: string;
    baud: number;
    host: string;
    portaTcp: number;
    timeoutMs: number;
  };
  /** 16 — Impressora térmica (Windows Spooler ou agente local ESC/POS). */
  impressora: {
    modelo: "bematech-mp4200th" | "elgin-i9" | "generica-58mm" | "generica-80mm";
    via: "windows-spool" | "escpos-agente";
    host: string;
    porta: string;
    corte: "parcial" | "total" | "serrilha";
  };
};

export const PDV_IMPRESSAO_PADRAO: PdvImpressaoConfig = {
  confirmarAntesImprimir: true,
  imprimeLogo: false,
  logoTexto: "",
  nroVias: 1,
  imprimeCabecalho: true,
  imprimirItensCancelados: false,
  imprimirDescontoAcrescimoItens: true,
  imprimirUmaLinha: false,
  confissaoDivida: false,
  confissaoTexto:
    "Confesso-me devedor(a) do valor acima e comprometo-me a pagá-lo no vencimento, autorizando a cobrança e a inclusão nos cadastros de proteção ao crédito em caso de inadimplência.",
  layoutCupom: "80mm",
  mensagemRodape: "Obrigado pela preferência! Volte sempre.",
  exibirTributos: true,
  exibirOperadorCaixa: true,
  exibirCliente: true,
  impressaoAutomatica: false,
  tamanhoFonte: "normal",
  pixEstatico: "",
  permitirVendaSemEstoque: false,
  corPrimaria: "#294B38",
  corFundo: "#eef0f4",
  logomarcaUrl: "",
  logomarcaNome: "",
  slidePromocoes: true,
  slidesPdv: { ...SLIDES_PDV_PADRAO, ordem: [], ocultos: [] },
  usarPrecoPromocional: false,
  descontos: {
    habilitarDesconto: true,
    habilitarDescontoItem: true,
    habilitarDescontoFechamento: true,
    validarDescontoMaxItem: true,
    validarDescontoMaxGeral: true,
    descontoMaxGeralPct: 10,
  },
  balanca: { habilitada: false, protocolo: "toledo-enq", porta: "COM3", baud: 9600, host: "", portaTcp: 8899, timeoutMs: 1500 },
  impressora: { modelo: "bematech-mp4200th", via: "windows-spool", host: "", porta: "USB001", corte: "parcial" },
};

export const ROTULO_VIA_PDV: Record<number, string> = {
  1: "Consumidor",
  2: "Arquivo / Caixa",
  3: "Contabilidade",
};

const MAX_TEXTO = 600;

function bool(v: unknown, padrao: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (v === 1 || v === "1" || v === "sim" || v === "true") return true;
  if (v === 0 || v === "0" || v === "nao" || v === "não" || v === "false") return false;
  return padrao;
}

function texto(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

const MAX_PIX = 1024;

/**
 * Normaliza o "Pix copia e cola" colado sem inventar nada: tira quebras/tabulações (alguns apps de banco
 * quebram a linha) e espaços das pontas. Os espaços de dentro do código são do próprio payload e ficam.
 * Só devolve o que passa na conferência do CRC; qualquer outra coisa vira vazio.
 */
function normalizarPix(v: unknown): string {
  if (typeof v !== "string") return "";
  const semControle = v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_PIX);
  return semControle && validarPayloadPixEmv(semControle) ? semControle : "";
}

function pixEstatico(v: unknown): string {
  return normalizarPix(v);
}

/** Confere o "Pix copia e cola" digitado antes de salvar. Vazio = nada a validar. */
export function validarPixEstaticoInformado(v: unknown): { ok: true; valor: string } | { ok: false; erro: string } {
  const limpo = normalizarPix(v);
  if (limpo) return { ok: true, valor: limpo };
  const haviaTexto = typeof v === "string" && v.replace(/[\u0000-\u001f\u007f]/g, "").trim().length > 0;
  if (!haviaTexto) return { ok: true, valor: "" };
  return { ok: false, erro: "Pix copia e cola inválido: cole o código inteiro gerado pelo banco (começa com 000201 e termina com 4 caracteres de conferência)." };
}

/** Sanitiza qualquer JSON vindo do banco/cliente para um config válido. Nunca lança. */
export function sanitizarConfigPdvImpressao(bruto: unknown): PdvImpressaoConfig {
  const f = bruto && typeof bruto === "object" && !Array.isArray(bruto) ? (bruto as Record<string, unknown>) : {};
  const vias = Number(f.nroVias);
  const layout = String(f.layoutCupom ?? "80mm");
  const fonte = String(f.tamanhoFonte ?? "normal");
  return {
    confirmarAntesImprimir: bool(f.confirmarAntesImprimir, true),
    imprimeLogo: bool(f.imprimeLogo, false),
    logoTexto: texto(f.logoTexto, 40),
    nroVias: vias === 2 ? 2 : vias === 3 ? 3 : 1,
    imprimeCabecalho: bool(f.imprimeCabecalho, true),
    imprimirItensCancelados: bool(f.imprimirItensCancelados, false),
    imprimirDescontoAcrescimoItens: bool(f.imprimirDescontoAcrescimoItens, true),
    imprimirUmaLinha: bool(f.imprimirUmaLinha, false),
    confissaoDivida: bool(f.confissaoDivida, false),
    confissaoTexto: texto(f.confissaoTexto, MAX_TEXTO) || PDV_IMPRESSAO_PADRAO.confissaoTexto,
    layoutCupom: layout === "A4" ? "A4" : "80mm",
    mensagemRodape: texto(f.mensagemRodape, 140),
    exibirTributos: bool(f.exibirTributos, true),
    exibirOperadorCaixa: bool(f.exibirOperadorCaixa, true),
    exibirCliente: bool(f.exibirCliente, true),
    impressaoAutomatica: bool(f.impressaoAutomatica, false),
    tamanhoFonte: fonte === "grande" ? "grande" : "normal",
    pixEstatico: pixEstatico(f.pixEstatico),
    permitirVendaSemEstoque: f.permitirVendaSemEstoque === true,
    corPrimaria: corHex(f.corPrimaria, PDV_IMPRESSAO_PADRAO.corPrimaria),
    corFundo: corHex(f.corFundo, PDV_IMPRESSAO_PADRAO.corFundo),
    logomarcaUrl: logomarca(f.logomarcaUrl),
    logomarcaNome: texto(f.logomarcaNome, 80),
    slidePromocoes: bool(f.slidePromocoes, PDV_IMPRESSAO_PADRAO.slidePromocoes),
    slidesPdv: normalizarSlidesPdv(f.slidesPdv),
    usarPrecoPromocional: bool(f.usarPrecoPromocional, false),
    descontos: serializarRegrasDescontoPdv(lerRegrasDescontoPdv(f)),
    balanca: (() => {
      const b = f.balanca && typeof f.balanca === "object" && !Array.isArray(f.balanca) ? (f.balanca as Record<string, unknown>) : {};
      return {
        habilitada: b.habilitada === true,
        protocolo: escolher(b.protocolo, ["toledo-enq", "generico-enq-stx"], "toledo-enq"),
        porta: texto(b.porta, 24) || "COM3",
        baud: inteiroNoIntervalo(b.baud, 600, 115200, 9600),
        host: texto(b.host, 64),
        portaTcp: inteiroNoIntervalo(b.portaTcp, 1, 65535, 8899),
        timeoutMs: inteiroNoIntervalo(b.timeoutMs, 200, 10_000, 1500),
      };
    })(),
    impressora: (() => {
      const i = f.impressora && typeof f.impressora === "object" && !Array.isArray(f.impressora) ? (f.impressora as Record<string, unknown>) : {};
      return {
        modelo: escolher(i.modelo, ["bematech-mp4200th", "elgin-i9", "generica-58mm", "generica-80mm"], "bematech-mp4200th"),
        via: escolher(i.via, ["windows-spool", "escpos-agente"], "windows-spool"),
        host: texto(i.host, 64),
        porta: texto(i.porta, 24) || "USB001",
        corte: escolher(i.corte, ["parcial", "total", "serrilha"], "parcial"),
      };
    })(),
  };
}

/** Formas que caracterizam crediário (prazo) e pedem confissão de dívida. */
const FORMAS_PRAZO = new Set(["prazo", "boleto", "crediario", "carnê", "carne", "conta_receber"]);

export function vendaTemPrazo(formas: readonly string[]): boolean {
  return formas.some((f) => FORMAS_PRAZO.has(String(f ?? "").trim().toLowerCase()));
}

export function deveImprimirConfissao(cfg: PdvImpressaoConfig, formas: readonly string[], tipoVenda: string): boolean {
  if (!cfg.confissaoDivida) return false;
  if (tipoVenda === "dav") return false;
  return vendaTemPrazo(formas);
}

/** Iniciais para o bloco de logo (ex.: "MS" de "Mercado São José"). */
export function iniciaisLogoPdv(nome: string): string {
  const partes = String(nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "NK";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

/** Rótulos das vias para impressão (1 via = sem sufixo; 2+ = "Via 1 de 2 — Consumidor"). */
export function rotulosViasPdv(nroVias: 1 | 2 | 3): string[] {
  if (nroVias <= 1) return [""];
  return Array.from({ length: nroVias }, (_, i) => `Via ${i + 1} de ${nroVias} — ${ROTULO_VIA_PDV[i + 1] ?? "Adicional"}`);
}
