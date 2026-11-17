/**
 * NKWAY — Contrato assinado digitalmente (área técnica): inspeção PURA do arquivo.
 *
 * Aceita PDF (PAdES), P7S/P7M (CMS/PKCS#7) e XML (XMLDSig/XAdES). Confere o formato REAL (não só a extensão) e
 * DETECTA a presença de assinatura digital. Isto NÃO valida a cadeia de certificação, a data nem a validade
 * jurídica: para efeito legal, valide no verificador oficial (ITI / gov.br) antes de arquivar.
 */

export const CONTRATO_MAX_BYTES = 4_000_000; // cabe no limite de corpo das funções da Vercel (4,5 MB)
export type FormatoContrato = "pdf" | "p7s" | "p7m" | "xml";
export const MIME_CONTRATO: Record<FormatoContrato, string> = {
  pdf: "application/pdf",
  p7s: "application/pkcs7-signature",
  p7m: "application/pkcs7-mime",
  xml: "application/xml",
};
export const TIPOS_ASSINATURA = ["icp_brasil", "govbr", "outro"] as const;
export const ROTULO_TIPO_ASSINATURA: Record<string, string> = { icp_brasil: "ICP-Brasil (A1/A3)", govbr: "gov.br", outro: "Outro" };

export const AVISO_VALIDACAO =
  "A tela detecta se o arquivo traz assinatura digital, mas não valida a cadeia nem a validade jurídica. Confira no verificador oficial (ITI ou gov.br) antes de arquivar.";
export const AVISO_SEM_ASSINATURA = "Não foi detectada assinatura digital neste arquivo.";

/** Nome seguro para guardar e devolver: sem caminho, sem caracteres de controle ou reservados, até 120 caracteres. */
export function nomeArquivoSeguro(nome: unknown): string {
  const base = String(nome ?? "").split(/[\\/]/).pop() ?? "";
  const limpo = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .trim();
  if (!limpo) return "contrato";
  if (limpo.length <= 120) return limpo;
  const ponto = limpo.lastIndexOf(".");
  const ext = ponto > 0 && limpo.length - ponto <= 8 ? limpo.slice(ponto) : "";
  return limpo.slice(0, 120 - ext.length) + ext;
}

export function formatoPorNome(nome: string): FormatoContrato | null {
  const m = /\.([a-z0-9]+)$/i.exec(nome.trim());
  const ext = (m?.[1] ?? "").toLowerCase();
  return ext === "pdf" || ext === "p7s" || ext === "p7m" || ext === "xml" ? ext : null;
}

export type InspecaoContrato =
  | { ok: true; nome: string; formato: FormatoContrato; mime: string; assinaturaDetectada: boolean; qtdAssinaturas: number; padrao: string | null; avisos: string[] }
  | { ok: false; erro: string };

const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
// OID 1.2.840.113549.1.7.2 (signedData) em DER
const OID_SIGNED_DATA = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02];

function contemSequencia(b: Uint8Array, seq: number[], ate: number): boolean {
  const limite = Math.min(b.length, ate) - seq.length;
  for (let i = 0; i <= limite; i++) {
    let ok = true;
    for (let k = 0; k < seq.length; k++) if (b[i + k] !== seq[k]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

function derDoP7(bytes: Uint8Array): Uint8Array {
  const inicio = latin1(bytes.slice(0, 40)).trimStart();
  if (!inicio.startsWith("-----BEGIN")) return bytes;
  const texto = latin1(bytes);
  const m = /-----BEGIN (?:PKCS7|CMS)-----([\s\S]*?)-----END (?:PKCS7|CMS)-----/.exec(texto);
  if (!m) return bytes;
  try {
    const bin = atob(m[1].replace(/\s+/g, ""));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return bytes;
  }
}

/** Confere tamanho, extensão, formato real e presença de assinatura. Nunca lança. */
export function inspecionarContrato(nomeBruto: unknown, bytes: Uint8Array): InspecaoContrato {
  const nome = nomeArquivoSeguro(nomeBruto);
  const formato = formatoPorNome(nome);
  if (!formato) return { ok: false, erro: "Formato não aceito. Envie PDF, P7S, P7M ou XML assinado." };
  if (bytes.length === 0) return { ok: false, erro: "O arquivo está vazio." };
  if (bytes.length > CONTRATO_MAX_BYTES) return { ok: false, erro: `O arquivo passa de ${(CONTRATO_MAX_BYTES / 1_000_000).toFixed(0)} MB.` };

  let detectada = false;
  let qtd = 0;
  let padrao: string | null = null;

  if (formato === "pdf") {
    if (!latin1(bytes.slice(0, 1024)).includes("%PDF-")) return { ok: false, erro: "O arquivo não é um PDF válido (cabeçalho %PDF- ausente)." };
    const texto = latin1(bytes);
    const byteRanges = (texto.match(/\/ByteRange\s*\[/g) ?? []).length;
    const timestamps = (texto.match(/\/SubFilter\s*\/ETSI\.RFC3161/g) ?? []).length;
    const subfiltros = [...texto.matchAll(/\/SubFilter\s*\/([A-Za-z0-9_.]+)/g)].map((m) => m[1]).filter((s) => /pkcs7|cades/i.test(s));
    const temSig = /\/Type\s*\/Sig\b/.test(texto);
    qtd = Math.max(0, byteRanges - timestamps);
    detectada = qtd >= 1 && (temSig || subfiltros.length > 0);
    if (!detectada) qtd = 0;
    padrao = detectada ? (subfiltros.some((s) => /cades/i.test(s)) ? "PAdES (ETSI.CAdES.detached)" : "PDF assinado (adbe.pkcs7)") : null;
  } else if (formato === "p7s" || formato === "p7m") {
    const der = derDoP7(bytes);
    if (der[0] !== 0x30) return { ok: false, erro: "O arquivo não parece uma assinatura PKCS#7 (P7S/P7M)." };
    if (!contemSequencia(der, OID_SIGNED_DATA, 80)) return { ok: false, erro: "O arquivo é PKCS#7, mas não é uma assinatura (não contém dados assinados)." };
    detectada = true;
    qtd = 1;
    padrao = "CMS/PKCS#7 (signedData)";
  } else {
    const texto = new TextDecoder("utf-8").decode(bytes.slice(0, Math.min(bytes.length, 2_000_000))).replace(/^\uFEFF/, "").trimStart();
    if (!texto.startsWith("<")) return { ok: false, erro: "O arquivo não é um XML válido." };
    detectada = /<(?:[A-Za-z0-9_]+:)?Signature[\s>]/.test(texto) && /xmldsig#/.test(texto);
    qtd = detectada ? (texto.match(/<(?:[A-Za-z0-9_]+:)?Signature[\s>]/g) ?? []).length : 0;
    padrao = detectada ? (/xades/i.test(texto) ? "XAdES" : "XMLDSig") : null;
  }

  return {
    ok: true,
    nome,
    formato,
    mime: MIME_CONTRATO[formato],
    assinaturaDetectada: detectada,
    qtdAssinaturas: qtd,
    padrao,
    avisos: detectada ? [AVISO_VALIDACAO] : [AVISO_SEM_ASSINATURA, AVISO_VALIDACAO],
  };
}

/* ------------------------------------------------------------------ metadados informados pela equipe */

export type MetadadosContrato = {
  tipoAssinatura: string;
  assinadoEm: string | null;
  signatarios: string;
  vigenciaInicio: string | null;
  vigenciaFim: string | null;
  observacao: string;
  permitirSemAssinatura: boolean;
};

const texto = (v: unknown, max: number) =>
  String(v ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

function dataIso(v: unknown): string | null | "invalida" {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return "invalida";
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Valida e normaliza os campos opcionais. `assinadoEm` não pode estar no futuro; a vigência não pode terminar antes de começar. */
export function validarMetadadosContrato(bruto: unknown, hoje: string): { ok: true; meta: MetadadosContrato } | { ok: false; erro: string } {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const tipo = String(o.tipoAssinatura ?? "");
  if (tipo && !(TIPOS_ASSINATURA as readonly string[]).includes(tipo)) return { ok: false, erro: "Tipo de assinatura inválido." };
  const assinadoEm = dataIso(o.assinadoEm);
  const ini = dataIso(o.vigenciaInicio);
  const fim = dataIso(o.vigenciaFim);
  if (assinadoEm === "invalida") return { ok: false, erro: "Data de assinatura inválida." };
  if (ini === "invalida") return { ok: false, erro: "Início da vigência inválido." };
  if (fim === "invalida") return { ok: false, erro: "Fim da vigência inválido." };
  if (assinadoEm && assinadoEm > hoje) return { ok: false, erro: "A data de assinatura não pode estar no futuro." };
  if (ini && fim && fim < ini) return { ok: false, erro: "A vigência não pode terminar antes de começar." };
  return {
    ok: true,
    meta: {
      tipoAssinatura: tipo,
      assinadoEm,
      signatarios: texto(o.signatarios, 300),
      vigenciaInicio: ini,
      vigenciaFim: fim,
      observacao: texto(o.observacao, 400),
      permitirSemAssinatura: o.permitirSemAssinatura === true || o.permitirSemAssinatura === "true" || o.permitirSemAssinatura === "1" || o.permitirSemAssinatura === "on",
    },
  };
}

/* ------------------------------------------------------------------ situação para o painel */

export type SituacaoContrato = "nenhum" | "ok" | "sem_assinatura" | "vencido";

const MS_DIA = 86_400_000;
const diaUtc = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
};

/** Situação do contrato VIGENTE da empresa (nulo = nenhum anexado). Vencido vence sobre "sem assinatura". */
export function situacaoContrato(vigente: { assinaturaDetectada: boolean; vigenciaFim: string | null } | null, hoje: string): { situacao: SituacaoContrato; diasParaVencer: number | null } {
  if (!vigente) return { situacao: "nenhum", diasParaVencer: null };
  const d = vigente.vigenciaFim ? Math.round((diaUtc(vigente.vigenciaFim) - diaUtc(hoje)) / MS_DIA) : null;
  const dias = d !== null && Number.isFinite(d) ? d : null;
  if (dias !== null && dias < 0) return { situacao: "vencido", diasParaVencer: dias };
  if (!vigente.assinaturaDetectada) return { situacao: "sem_assinatura", diasParaVencer: dias };
  return { situacao: "ok", diasParaVencer: dias };
}
