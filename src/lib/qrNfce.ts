/**
 * NKWAY — QR Code da NFC-e (modelo 65) conforme o MOC/SVRS (versão 2).
 *
 * Regra oficial:
 *   URL oficial da UF + "?p=" +
 *   chave(44) | versaoQR(2) | tpAmb(1) | diaEmissao(2) | vNF(2 casas, ponto) |
 *   digest(40 hex MAIÚSCULO) | idCSC(1 a 6 dígitos, sem zeros à esquerda)
 *
 * digest = SHA-1 de: chave + versaoQR + tpAmb + diaEmissao + vNF + idCSC + CSC
 *
 * Módulo puro (sem banco, sem rede): roda em Node e nos testes.
 */

const URL_CONSULTA_POR_UF: Record<string, string> = {
  AC: "www.sefaznet.ac.gov.br/nfce/qrcode",
  AL: "www.sefaz.al.gov.br/nfce/qrcode",
  AM: "sistemas.sefaz.am.gov.br/nfceweb/consultarNFCe.jsp",
  AP: "www.sefaz.ap.gov.br/nfce/qrcode",
  BA: "www.sefaz.ba.gov.br/nfce/qrcode",
  CE: "nfce.sefaz.ce.gov.br/pages/consultarNota.jsf",
  DF: "www.fazenda.df.gov.br/nfce/qrcode",
  ES: "app.sefaz.es.gov.br/ConsultaNFCe/qrcode.aspx",
  GO: "www.nfce.go.gov.br/post/ver/214413/consulta-nfc-e",
  MA: "www.sefaz.ma.gov.br/nfce/qrcode",
  MG: "portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml",
  MS: "www.dfe.ms.gov.br/nfce/qrcode",
  MT: "www.sefaz.mt.gov.br/nfce/qrcode",
  PA: "appnfc.sefa.pa.gov.br/portal/view/consultas/nfce/nfceForm.seam",
  PB: "www.sefaz.pb.gov.br/nfce/qrcode",
  PE: "nfce.sefaz.pe.gov.br/nfce/consulta",
  PI: "www.sefaz.pi.gov.br/nfce/qrcode",
  PR: "www.fazenda.pr.gov.br/nfce/qrcode",
  RJ: "www.fazenda.rj.gov.br/nfce/qrcode",
  RN: "nfce.set.rn.gov.br/portalDFE/NFCe/mDadosNFCe.aspx",
  RO: "www.nfce.sefin.ro.gov.br/consultaNFCe/qrcode",
  RR: "www.sefaz.rr.gov.br/nfce/qrcode",
  RS: "www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx",
  SC: "sat.sef.sc.gov.br/nfce/qrcode",
  SE: "www.nfce.se.gov.br/nfce/qrcode",
  SP: "www.nfce.fazenda.sp.gov.br/qrcode",
  TO: "www.sefaz.to.gov.br/nfce/qrcode",
};

export type EntradaQrNfce = {
  chave: string;
  ambiente: 1 | 2;
  emissao: string | Date;
  valorTotal: number;
  cscId: string;
  cscToken: string;
  uf: string;
};

export type ResultadoQrNfce =
  | { ok: true; url: string; digest: string; diaEmissao: string; idCsc: string; versaoQr: "2" }
  | { ok: false; erro: string };

function sha1Hex(texto: string): string {
  const bytes: number[] = [];
  for (const ch of Array.from(texto)) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  const tamanhoBits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const alto = Math.floor(tamanhoBits / 0x100000000);
  const baixo = tamanhoBits >>> 0;
  bytes.push((alto >>> 24) & 0xff, (alto >>> 16) & 0xff, (alto >>> 8) & 0xff, alto & 0xff);
  bytes.push((baixo >>> 24) & 0xff, (baixo >>> 16) & 0xff, (baixo >>> 8) & 0xff, baixo & 0xff);

  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const rot = (v: number, n: number) => ((v << n) | (v >>> (32 - n))) >>> 0;
  for (let bloco = 0; bloco < bytes.length; bloco += 64) {
    const w = new Array<number>(80).fill(0);
    for (let i = 0; i < 16; i++) {
      const p = bloco + i * 4;
      w[i] = ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i++) w[i] = rot(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = (rot(a, 5) + (f >>> 0) + e + k + w[i]) >>> 0;
      e = d; d = c; c = rot(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => h.toString(16).padStart(8, "0")).join("").toUpperCase();
}

function diaDaEmissao(emissao: string | Date): string {
  const data = typeof emissao === "string" ? new Date(emissao) : emissao;
  if (Number.isNaN(data.getTime())) return "";
  return String(data.getDate()).padStart(2, "0");
}

export function urlConsultaNfce(uf: string): string | null {
  const chave = String(uf ?? "").trim().toUpperCase();
  return URL_CONSULTA_POR_UF[chave] ? `https://${URL_CONSULTA_POR_UF[chave]}` : null;
}

export function montarQrNfce(entrada: EntradaQrNfce): ResultadoQrNfce {
  const chave = String(entrada.chave ?? "").replace(/\D/g, "");
  if (chave.length !== 44) return { ok: false, erro: "Chave de acesso ausente ou com tamanho diferente de 44 dígitos." };
  const base = urlConsultaNfce(entrada.uf);
  if (!base) return { ok: false, erro: `UF "${entrada.uf}" sem endereço de consulta do QR Code cadastrado.` };
  const idCsc = String(entrada.cscId ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const csc = String(entrada.cscToken ?? "").trim();
  if (!idCsc) return { ok: false, erro: "CSC id não configurado (Configurações → Fiscal). O QR Code da NFC-e depende dele." };
  if (!csc) return { ok: false, erro: "CSC token não configurado (Configurações → Fiscal). O CSC é obrigatório para o QR Code." };
  const dia = diaDaEmissao(entrada.emissao);
  if (!dia) return { ok: false, erro: "Data de emissão inválida para o QR Code." };
  const valor = Math.abs(Number(entrada.valorTotal));
  if (!Number.isFinite(valor) || valor <= 0) return { ok: false, erro: "Valor total inválido para o QR Code." };

  const versaoQr = "2";
  const ambiente = entrada.ambiente === 1 ? "1" : "2";
  const vNF = valor.toFixed(2);
  const digest = sha1Hex(`${chave}${versaoQr}${ambiente}${dia}${vNF}${idCsc}${csc}`);
  const url = `${base}?p=${[chave, versaoQr, ambiente, dia, vNF, digest, idCsc].join("|")}`;
  return { ok: true, url, digest, diaEmissao: dia, idCsc, versaoQr };
}

export const AVISO_HOMOLOGACAO = "EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO — SEM VALOR FISCAL";
export const sha1 = sha1Hex;
