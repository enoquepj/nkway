/**
 * NKWAY — Contrato assinado digitalmente (área técnica): armazenamento, integridade e auditoria.
 *
 * O CONTEÚDO é cifrado pela aplicação (AES-256-GCM, chave derivada de `PLATAFORMA_CRYPTO_KEY`, senão `DFE_SECRET`, senão
 * `AUTH_SECRET`) e amarrado ao id do contrato e à empresa (AAD): um blob copiado para outra linha não decifra.
 * Nada é apagado: um novo contrato ARQUIVA o vigente. Todo envio, download e arquivamento vai para a auditoria da plataforma.
 * ATENÇÃO: estas funções NÃO checam permissão — quem chama usa `exigirPlataforma("plataforma.contratos")`.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { empresas, plataformaContratos, plataformaEventos } from "@/db/schema";
import { inspecionarContrato, situacaoContrato, validarMetadadosContrato, type SituacaoContrato } from "@/lib/contratoDigital";
import { hojeISO, validarMotivoBloqueio } from "@/lib/plataforma";
import { registrarAuditoria } from "@/server/auditoria";

export type AutorContrato = { id: string; nome: string; papel: string; empresaId: string };

export type ContratoDto = {
  id: string;
  nomeArquivo: string;
  formato: string;
  tamanho: number;
  sha256: string;
  assinaturaDetectada: boolean;
  qtdAssinaturas: number;
  padrao: string;
  tipoAssinatura: string;
  assinadoEm: string | null;
  signatarios: string;
  vigenciaInicio: string | null;
  vigenciaFim: string | null;
  observacao: string;
  status: string;
  enviadoPorNome: string;
  enviadoEm: string | null;
  arquivadoEm: string | null;
  arquivadoPor: string;
  arquivadoMotivo: string;
};

export type ResultadoContrato = { ok: true; aviso: string; contrato: ContratoDto; avisos: string[] } | { ok: false; erro: string };

const VERSAO_CIFRA = 1;
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

const SEGREDO_CONTRATO_PADRAO_DEV = "nkway-plataforma-segredo-local-dev-troque-em-producao";

/**
 * Segredos possíveis para a cifra dos contratos, do atual para o mais antigo.
 * O PRIMEIRO cifra; TODOS servem para decifrar. Assim, criar `PLATAFORMA_CRYPTO_KEY`, `DFE_SECRET` ou
 * `AUTH_SECRET` depois (ou trocar `AUTH_SECRET`, listando o antigo em `AUTH_SECRET_ANTERIOR`) não torna
 * ilegível o contrato que já foi cifrado com o segredo que valia antes.
 */
function segredosDoContrato(): string[] {
  const anteriores = (process.env.AUTH_SECRET_ANTERIOR || "").split(",").map((s) => s.trim());
  const todos = [
    process.env.PLATAFORMA_CRYPTO_KEY,
    process.env.DFE_SECRET,
    process.env.AUTH_SECRET,
    ...anteriores,
    SEGREDO_CONTRATO_PADRAO_DEV,
  ];
  return Array.from(new Set(todos.filter((s): s is string => Boolean(s))));
}

const chavesDerivadasDoContrato = new Map<string, Buffer>();

function derivarChaveDoContrato(segredo: string): Buffer {
  let derivada = chavesDerivadasDoContrato.get(segredo);
  if (!derivada) {
    derivada = scryptSync(segredo, "nkway.plataforma.contrato.v1", 32);
    chavesDerivadasDoContrato.set(segredo, derivada);
  }
  return derivada;
}

function chave(): Buffer {
  return derivarChaveDoContrato(segredosDoContrato()[0]);
}

/** [versão(1)] [iv(12)] [tag(16)] [conteúdo cifrado]. O AAD amarra o blob à empresa e ao contrato. */
export function cifrarContrato(conteudo: Buffer, empresaId: string, contratoId: string): Buffer {
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chave(), iv);
  cifra.setAAD(Buffer.from(`${empresaId}:${contratoId}`));
  const enc = Buffer.concat([cifra.update(conteudo), cifra.final()]);
  return Buffer.concat([Buffer.from([VERSAO_CIFRA]), iv, cifra.getAuthTag(), enc]);
}

export function decifrarContrato(blob: Buffer, empresaId: string, contratoId: string): Buffer {
  if (blob.length < 30 || blob[0] !== VERSAO_CIFRA) throw new Error("Contrato em formato desconhecido.");
  // Tenta o segredo atual e, se a autenticação falhar, os anteriores (ver segredosDoContrato).
  for (const segredo of segredosDoContrato()) {
    try {
      const dec = createDecipheriv("aes-256-gcm", derivarChaveDoContrato(segredo), blob.subarray(1, 13));
      dec.setAAD(Buffer.from(`${empresaId}:${contratoId}`));
      dec.setAuthTag(blob.subarray(13, 29));
      return Buffer.concat([dec.update(blob.subarray(29)), dec.final()]);
    } catch {
      /* tenta o próximo segredo */
    }
  }
  throw new Error("Não foi possível decifrar o contrato (chave diferente ou arquivo adulterado).");
}

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function paraDto(l: typeof plataformaContratos.$inferSelect | Omit<typeof plataformaContratos.$inferSelect, "conteudoCifrado">): ContratoDto {
  return {
    id: l.id,
    nomeArquivo: l.nomeArquivo,
    formato: l.formato,
    tamanho: l.tamanho,
    sha256: l.sha256,
    assinaturaDetectada: l.assinaturaDetectada,
    qtdAssinaturas: l.qtdAssinaturas,
    padrao: l.padrao,
    tipoAssinatura: l.tipoAssinatura,
    assinadoEm: l.assinadoEm ?? null,
    signatarios: l.signatarios,
    vigenciaInicio: l.vigenciaInicio ?? null,
    vigenciaFim: l.vigenciaFim ?? null,
    observacao: l.observacao,
    status: l.status,
    enviadoPorNome: l.enviadoPorNome,
    enviadoEm: iso(l.createdAt),
    arquivadoEm: iso(l.arquivadoEm),
    arquivadoPor: l.arquivadoPor,
    arquivadoMotivo: l.arquivadoMotivo,
  };
}

/** Lista os contratos da empresa (vigente primeiro, depois arquivados). Nunca devolve o conteúdo. */
export async function listarContratosEmpresa(empresaId: string): Promise<ContratoDto[]> {
  const linhas = await db
    .select({
      id: plataformaContratos.id, empresaId: plataformaContratos.empresaId, nomeArquivo: plataformaContratos.nomeArquivo, formato: plataformaContratos.formato, mime: plataformaContratos.mime,
      tamanho: plataformaContratos.tamanho, sha256: plataformaContratos.sha256, assinaturaDetectada: plataformaContratos.assinaturaDetectada, qtdAssinaturas: plataformaContratos.qtdAssinaturas,
      padrao: plataformaContratos.padrao, tipoAssinatura: plataformaContratos.tipoAssinatura, assinadoEm: plataformaContratos.assinadoEm, signatarios: plataformaContratos.signatarios,
      vigenciaInicio: plataformaContratos.vigenciaInicio, vigenciaFim: plataformaContratos.vigenciaFim, observacao: plataformaContratos.observacao, status: plataformaContratos.status,
      enviadoPorId: plataformaContratos.enviadoPorId, enviadoPorNome: plataformaContratos.enviadoPorNome, createdAt: plataformaContratos.createdAt, arquivadoEm: plataformaContratos.arquivadoEm,
      arquivadoPor: plataformaContratos.arquivadoPor, arquivadoMotivo: plataformaContratos.arquivadoMotivo,
    })
    .from(plataformaContratos)
    .where(eq(plataformaContratos.empresaId, empresaId))
    .orderBy(desc(plataformaContratos.createdAt))
    .limit(30);
  const dtos = linhas.map(paraDto);
  return [...dtos.filter((c) => c.status === "vigente"), ...dtos.filter((c) => c.status !== "vigente")];
}

/** Situação do contrato vigente de TODAS as empresas (painel), sem ler conteúdo. */
export async function carregarSituacaoContratosPainel(hoje: string): Promise<Map<string, { situacao: SituacaoContrato; dias: number | null }>> {
  const linhas = await db
    .select({ empresaId: plataformaContratos.empresaId, assinaturaDetectada: plataformaContratos.assinaturaDetectada, vigenciaFim: plataformaContratos.vigenciaFim })
    .from(plataformaContratos)
    .where(eq(plataformaContratos.status, "vigente"));
  return new Map(linhas.map((l) => { const s = situacaoContrato(l, hoje); return [l.empresaId, { situacao: s.situacao, dias: s.diasParaVencer }]; }));
}

/** Anexa um contrato: confere o arquivo, cifra, arquiva o vigente anterior e grava tudo em uma transação (com linha do tempo e auditoria). */
export async function anexarContratoEmpresa(
  autor: AutorContrato,
  empresaId: string,
  arquivo: { nome: string; bytes: Buffer },
  metaBruta: unknown,
  hoje = hojeISO(),
): Promise<ResultadoContrato> {
  const insp = inspecionarContrato(arquivo.nome, arquivo.bytes);
  if (!insp.ok) return insp;
  const meta = validarMetadadosContrato(metaBruta, hoje);
  if (!meta.ok) return meta;
  if (!insp.assinaturaDetectada && !meta.meta.permitirSemAssinatura) {
    return { ok: false, erro: "Não foi detectada assinatura digital neste arquivo. Marque “Anexar mesmo sem assinatura detectada” se quiser guardá-lo assim." };
  }
  const id = randomUUID();
  const hash = sha256(arquivo.bytes);
  const blob = cifrarContrato(arquivo.bytes, empresaId, id);

  return db.transaction(async (tx): Promise<ResultadoContrato> => {
    const [alvo] = await tx.select({ id: empresas.id, nome: empresas.nome, fantasia: empresas.nomeFantasia }).from(empresas).where(eq(empresas.id, empresaId)).for("update").limit(1);
    if (!alvo) return { ok: false, erro: "Empresa não encontrada." };
    const nomeEmpresa = alvo.fantasia || alvo.nome;
    const anteriores = await tx.update(plataformaContratos)
      .set({ status: "arquivado", arquivadoEm: new Date(), arquivadoPor: "sistema", arquivadoMotivo: "Substituído por novo contrato" })
      .where(and(eq(plataformaContratos.empresaId, empresaId), eq(plataformaContratos.status, "vigente")))
      .returning({ id: plataformaContratos.id });
    const [linha] = await tx.insert(plataformaContratos).values({
      id, empresaId, nomeArquivo: insp.nome, formato: insp.formato, mime: insp.mime, tamanho: arquivo.bytes.length, sha256: hash, conteudoCifrado: blob,
      assinaturaDetectada: insp.assinaturaDetectada, qtdAssinaturas: insp.qtdAssinaturas, padrao: insp.padrao ?? "", tipoAssinatura: meta.meta.tipoAssinatura,
      assinadoEm: meta.meta.assinadoEm, signatarios: meta.meta.signatarios, vigenciaInicio: meta.meta.vigenciaInicio, vigenciaFim: meta.meta.vigenciaFim,
      observacao: meta.meta.observacao, status: "vigente", enviadoPorId: autor.id, enviadoPorNome: autor.nome.slice(0, 120),
    }).returning();
    await tx.insert(plataformaEventos).values({
      empresaId, tipo: "contrato", autorId: autor.id, autorNome: autor.nome.slice(0, 120),
      texto: `Contrato anexado: ${insp.nome} (${insp.assinaturaDetectada ? `assinatura detectada${insp.padrao ? ` · ${insp.padrao}` : ""}` : "SEM assinatura detectada"})${anteriores.length ? " — substituiu o anterior" : ""}`.slice(0, 400),
      dados: { contratoId: id, sha256: hash, assinaturaDetectada: insp.assinaturaDetectada, substituiu: anteriores.map((a) => a.id) },
    });
    await registrarAuditoria({
      empresaId: autor.empresaId,
      usuario: { id: autor.id, nome: autor.nome, papel: autor.papel },
      acao: "plataforma.contrato_anexar", entidade: "empresa", registroId: empresaId,
      resumo: `Anexou contrato a ${nomeEmpresa}: ${insp.nome} (${insp.assinaturaDetectada ? "assinatura detectada" : "sem assinatura detectada"})`.slice(0, 400),
      alteracoes: { empresaAlvoId: empresaId, empresaAlvo: nomeEmpresa, contratoId: id, arquivo: insp.nome, sha256: hash, tamanho: arquivo.bytes.length, assinaturaDetectada: insp.assinaturaDetectada, padrao: insp.padrao, substituiu: anteriores.length },
    }, tx);
    return { ok: true, aviso: insp.assinaturaDetectada ? `Contrato anexado a ${nomeEmpresa}. Assinatura digital detectada — confira no verificador oficial.` : `Contrato anexado a ${nomeEmpresa} SEM assinatura detectada.`, contrato: paraDto(linha), avisos: insp.avisos };
  });
}

export type ArquivoContrato = { empresaId: string; nome: string; mime: string; bytes: Buffer };

/** Entrega o arquivo decifrado, conferindo a integridade (SHA-256) e registrando o download na auditoria. */
export async function baixarContratoPorId(autor: AutorContrato, contratoId: string): Promise<{ ok: true; arquivo: ArquivoContrato } | { ok: false; erro: string }> {
  const [l] = await db.select().from(plataformaContratos).where(eq(plataformaContratos.id, contratoId)).limit(1);
  if (!l) return { ok: false, erro: "Contrato não encontrado." };
  let bytes: Buffer;
  try {
    bytes = decifrarContrato(l.conteudoCifrado, l.empresaId, l.id);
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Falha ao decifrar." };
  }
  if (sha256(bytes) !== l.sha256) return { ok: false, erro: "A integridade do contrato não confere (SHA-256 diferente do registrado)." };
  const [e] = await db.select({ nome: empresas.nome, fantasia: empresas.nomeFantasia }).from(empresas).where(eq(empresas.id, l.empresaId)).limit(1);
  const nomeEmpresa = e ? e.fantasia || e.nome : "";
  await registrarAuditoria({
    empresaId: autor.empresaId,
    usuario: { id: autor.id, nome: autor.nome, papel: autor.papel },
    acao: "plataforma.contrato_baixar", entidade: "empresa", registroId: l.empresaId,
    resumo: `Baixou o contrato ${l.nomeArquivo} de ${nomeEmpresa}`.slice(0, 400),
    alteracoes: { empresaAlvoId: l.empresaId, empresaAlvo: nomeEmpresa, contratoId: l.id, arquivo: l.nomeArquivo, sha256: l.sha256 },
  });
  return { ok: true, arquivo: { empresaId: l.empresaId, nome: l.nomeArquivo, mime: l.mime, bytes } };
}

/** Arquiva (não apaga) um contrato, com motivo obrigatório. */
export async function arquivarContratoPorId(autor: AutorContrato, contratoId: string, motivoBruto: unknown): Promise<{ ok: true; aviso: string } | { ok: false; erro: string }> {
  const motivo = validarMotivoBloqueio(motivoBruto);
  if (!motivo.ok) return motivo;
  return db.transaction(async (tx) => {
    const [l] = await tx.select({ id: plataformaContratos.id, empresaId: plataformaContratos.empresaId, nome: plataformaContratos.nomeArquivo, status: plataformaContratos.status }).from(plataformaContratos).where(eq(plataformaContratos.id, contratoId)).for("update").limit(1);
    if (!l) return { ok: false as const, erro: "Contrato não encontrado." };
    if (l.status !== "vigente") return { ok: false as const, erro: "Este contrato já está arquivado." };
    await tx.update(plataformaContratos).set({ status: "arquivado", arquivadoEm: new Date(), arquivadoPor: autor.nome.slice(0, 120), arquivadoMotivo: motivo.motivo }).where(eq(plataformaContratos.id, contratoId));
    const [e] = await tx.select({ nome: empresas.nome, fantasia: empresas.nomeFantasia }).from(empresas).where(eq(empresas.id, l.empresaId)).limit(1);
    const nomeEmpresa = e ? e.fantasia || e.nome : "";
    await tx.insert(plataformaEventos).values({ empresaId: l.empresaId, tipo: "contrato", autorId: autor.id, autorNome: autor.nome.slice(0, 120), texto: `Contrato arquivado: ${l.nome} — ${motivo.motivo}`.slice(0, 400), dados: { contratoId: l.id, arquivado: true } });
    await registrarAuditoria({
      empresaId: autor.empresaId, usuario: { id: autor.id, nome: autor.nome, papel: autor.papel },
      acao: "plataforma.contrato_arquivar", entidade: "empresa", registroId: l.empresaId,
      resumo: `Arquivou o contrato ${l.nome} de ${nomeEmpresa} — ${motivo.motivo}`.slice(0, 400),
      alteracoes: { empresaAlvoId: l.empresaId, empresaAlvo: nomeEmpresa, contratoId: l.id, arquivo: l.nome, motivo: motivo.motivo },
    }, tx);
    return { ok: true as const, aviso: "Contrato arquivado. Nada foi apagado." };
  });
}
