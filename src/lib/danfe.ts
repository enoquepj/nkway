/**
 * NKWAY — montagem dos dados de impressão dos documentos fiscais.
 * Layouts: DANFE NFC-e em bobina de 80 mm, DANFE NF-e simplificado em A4
 * e DAMDFE em A4. Tudo é só cálculo e texto — a renderização fica em Impressao.tsx.
 */
import { FORMAS_PAGAMENTO, round2, soDigitos, tributosEstimados } from "@/lib/dominio";
import { crtSugeridoParaRegime } from "@/lib/tributacao";
import type { ProdutoRow } from "@/db/schema";

export type Emitente = {
  nome: string;
  fantasia: string;
  cnpj: string;
  ie: string;
  regime: string;
  endereco: string;
  municipio: string;
  uf: string;
  codMunicipio: string;
};

export type ItemDanfe = {
  nome: string;
  qtd: number;
  unidade: string | null;
  precoUnit: number;
  total: number;
  ncm?: string;
  cfop?: string;
  csosn?: string;
  icmsAliq?: number;
  /** Alíquotas do produto (vêm do cadastro) para os tributos do item no cupom e no DANFE. */
  pisAliq?: number;
  cofinsAliq?: number;
  ibsAliq?: number;
  cbsAliq?: number;
  /** Etapa 1 PDV/impressão: desconto/acréscimo do item (opcional, só exibe se > 0). */
  desconto?: number;
  acrescimo?: number;
};

export type DocFiscal = {
  modelo: "NFC-e" | "NF-e" | "SAT" | string;
  serie: string | null;
  numero: number;
  numeroInterno: number;
  chave: string | null;
  protocolo: string | null;
  autorizadaEm: string | null;
  status: string;
  ambiente: 1 | 2;
  data: string;
  operador: string | null;
  cliente: string;
  itens: ItemDanfe[];
  subtotal: number;
  desconto: number;
  frete: number;
  total: number;
  pagamentos: { forma: string; valor: number }[];
  forma: string;
  troco: number;
  observacao: string | null;
};

export const rotuloFormaImpresso = (f: string) =>
  FORMAS_PAGAMENTO.find((x) => x.id === f)?.label ?? (f === "a vista" ? "À vista" : f || "—");

/** chave formatada em blocos de 4 (leitura humana) */
export const chaveBlocos = (c: string | null | undefined) => (soDigitos(c ?? "").replace(/(.{4})/g, "$1 ").trim());

/** texto do QR Code no padrão de consulta pública da NFC-e (2.0 simplificado) */
export function payloadQrNfce(doc: DocFiscal, emit: Emitente, cscId: string): string {
  const chave = soDigitos(doc.chave ?? "");
  if (!chave) return "";
  const totais = doc.total.toFixed(2);
  const digest = Buffer.from(`${chave}|${totais}|${emit.cnpj}`, "utf8")
    .toString("base64")
    .replace(/=+$/, "")
    .slice(0, 56);
  const pedacos = [
    chave,
    "2",
    String(doc.ambiente),
    soDigitos(emit.ie) || "ISENTO",
    totais,
    digest,
    "1",
    cscId || "00000000",
  ];
  const url = `https://dfe-nkway.com.br/consulta?p=${pedacos.join("|")}`;
  return url.length <= 134 ? url : `${url.slice(0, 131)}...`;
}

/**
 * Carga tributária aproximada (Lei 12.741) a partir das alíquotas do item — e, quando o item não
 * trouxer alíquota, do produto cadastrado. Antes, sem o produto no mapa, o documento saía zerado.
 */
export function tributosDoDoc(itens: ItemDanfe[], porNome: Map<string, ProdutoRow | undefined>) {
  const soma = itens.reduce(
    (acc, i) => {
      const p = porNome.get(i.nome);
      const aliq = (doItem: number | undefined, doProduto: unknown) => (doItem !== undefined ? Number(doItem) : Number(doProduto ?? 0));
      return {
        icms: acc.icms + (i.total * aliq(i.icmsAliq, p?.icmsAliq)) / 100,
        pis: acc.pis + (i.total * aliq(i.pisAliq, p?.pisAliq)) / 100,
        cofins: acc.cofins + (i.total * aliq(i.cofinsAliq, p?.cofinsAliq)) / 100,
        ibs: acc.ibs + (i.total * aliq(i.ibsAliq, p?.ibsAliq)) / 100,
        cbs: acc.cbs + (i.total * aliq(i.cbsAliq, p?.cbsAliq)) / 100,
      };
    },
    { icms: 0, pis: 0, cofins: 0, ibs: 0, cbs: 0 },
  );
  // Valores já somados por tributo. (Passar valores para `tributosEstimados`, que espera alíquotas,
  // aplicava o percentual duas vezes e inflava o total impresso.)
  const lista = [
    { label: "ICMS", valor: round2(soma.icms) },
    { label: "PIS", valor: round2(soma.pis) },
    { label: "COFINS", valor: round2(soma.cofins) },
    { label: "IBS (teste 2026)", valor: round2(soma.ibs) },
    { label: "CBS (teste 2026)", valor: round2(soma.cbs) },
  ];
  return { itens: lista, total: round2(lista.reduce((s, i) => s + i.valor, 0)) };
}

/** CRT (Código do Regime Tributário) do emitente, impresso no quadro de identificação do DANFE (NT 2026.010). */
export function crtDoEmitente(emit: Emitente): number | null {
  return crtSugeridoParaRegime(emit.regime);
}

export const ROTULO_CRT: Record<number, string> = {
  1: "Simples Nacional",
  2: "Simples Nacional (excesso de sublimite)",
  3: "Regime Normal",
  4: "MEI",
};

/**
 * Bloco "Total do IBS/CBS/IS" do DANFE (NT 2026.010).
 * Só sai preenchido o que o ERP tem: CBS e IBS UF (fase de teste de 2026, alíquota estadual).
 * IBS Município, Imposto Seletivo e os monofásicos ficam sem valor — a NT determina não preencher
 * o que não existe na operação. A divisão do IBS e o IS entram quando o cadastro fiscal tiver esses campos.
 */
export type TotalIbsCbsIs = {
  vCBS: number | null;
  vIBSUF: number | null;
  vIBSMun: number | null;
  vIS: number | null;
  vIBSMono: number | null;
  vCBSMono: number | null;
  vIBSMonoReten: number | null;
  vCBSMonoReten: number | null;
};

export function totalIbsCbsIs(itens: ItemDanfe[], porNome: Map<string, ProdutoRow | undefined> = new Map()): TotalIbsCbsIs {
  const soma = itens.reduce(
    (acc, i) => {
      const p = porNome.get(i.nome);
      const ibs = i.ibsAliq !== undefined ? Number(i.ibsAliq) : Number(p?.ibsAliq ?? 0);
      const cbs = i.cbsAliq !== undefined ? Number(i.cbsAliq) : Number(p?.cbsAliq ?? 0);
      return { ibs: acc.ibs + (i.total * ibs) / 100, cbs: acc.cbs + (i.total * cbs) / 100 };
    },
    { ibs: 0, cbs: 0 },
  );
  return { vCBS: round2(soma.cbs), vIBSUF: round2(soma.ibs), vIBSMun: null, vIS: null, vIBSMono: null, vCBSMono: null, vIBSMonoReten: null, vCBSMonoReten: null };
}

export type MdfeImpresso = {
  numero: number;
  serie: string;
  chave: string;
  protocolo: string | null;
  status: string;
  ufInicio: string;
  ufFim: string;
  municipioCarregamento: string | null;
  municipioDescarregamento: string | null;
  placa: string;
  rntrc: string | null;
  condutor: string | null;
  cpfCondutor: string | null;
  documentos: { chave: string; tipo: string; valor: number }[];
  pesoBruto: number;
  valorCarga: number;
  emitidoEm: string;
  encerradoEm: string | null;
  kmRodado?: number | null;
};
