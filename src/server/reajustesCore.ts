import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { assinaturaAuditoriaPrecos, assinaturaReajustes, assinaturas } from "@/db/schema";
import { atualizarValorAssinaturaNoGateway } from "@/server/assinaturaGateway";
import { obterPrecoAssinaturaVigente } from "@/server/assinaturaPrecos";
import { comoErro, corpo, texto } from "@/server/tenant";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CANAIS = ["whatsapp", "email", "telefone", "presencial", "outro"] as const;

function numero(valor: unknown): number {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : NaN;
  const bruto = String(valor ?? "").trim();
  if (!bruto) return NaN;
  const normalizado = bruto.includes(",") ? bruto.replace(/\./g, "").replace(",", ".") : bruto;
  const resultado = Number(normalizado);
  return Number.isFinite(resultado) ? resultado : NaN;
}

/** Abre uma proposta individual. O valor contratado/gateway permanece intacto. */
export async function proporReajusteCore(autorEntrada: string, bruto: {
  assinaturaId?: string;
  valorProposto?: number | string;
  motivo?: string;
}) {
  try {
    const contexto = { usuario: { nome: autorEntrada, email: autorEntrada } };
    const input = corpo<{ assinaturaId?: unknown; valorProposto?: unknown; motivo?: unknown }>(bruto);
    const assinaturaId = texto(input.assinaturaId);
    if (!UUID.test(assinaturaId)) return { ok: false as const, erro: "Assinatura inválida." };

    const [assinatura] = await db.select().from(assinaturas).where(eq(assinaturas.id, assinaturaId)).limit(1);
    if (!assinatura) return { ok: false as const, erro: "Assinatura não encontrada." };
    if (!["ativa", "aguardando_pagamento", "inadimplente"].includes(assinatura.status)) {
      return { ok: false as const, erro: "Somente contratos ativos ou em cobrança podem receber proposta." };
    }
    if (assinatura.gateway !== "asaas" && assinatura.gateway !== "sandbox") {
      return { ok: false as const, erro: "Reajuste automatizado está habilitado apenas para Asaas e Sandbox nesta etapa." };
    }
    if (assinatura.gateway === "asaas" && !assinatura.gatewaySubscriptionId) {
      return { ok: false as const, erro: "ID de recorrência Asaas ausente; não abra uma proposta automática para este contrato." };
    }

    const valorAtual = Number(assinatura.valorCiclo);
    const valorProposto = numero(input.valorProposto);
    if (!Number.isFinite(valorAtual) || valorAtual <= 0) {
      return { ok: false as const, erro: "O contrato não tem um valor_ciclo válido; revise o histórico antes da negociação." };
    }
    if (!Number.isFinite(valorProposto) || valorProposto <= 0 || valorProposto > 1000000) {
      return { ok: false as const, erro: "Informe um valor proposto válido, maior que zero." };
    }
    if (Math.round(valorAtual * 100) === Math.round(valorProposto * 100)) {
      return { ok: false as const, erro: "O valor proposto é igual ao valor contratado." };
    }
    const motivo = texto(input.motivo).slice(0, 400);
    if (motivo.length < 5) return { ok: false as const, erro: "Informe o motivo da negociação (mínimo 5 caracteres)." };

    const [aberto] = await db
      .select({ id: assinaturaReajustes.id })
      .from(assinaturaReajustes)
      .where(
        and(
          eq(assinaturaReajustes.assinaturaId, assinatura.id),
          inArray(assinaturaReajustes.status, ["proposta", "aceita_pendente_gateway"]),
        ),
      )
      .limit(1);
    if (aberto) return { ok: false as const, erro: "Já existe uma proposta em aberto para este contrato." };

    const precoReferencia = await obterPrecoAssinaturaVigente(assinatura.planoId);
    const reajuste = await db.transaction(async (tx) => {
      const [linha] = await tx.insert(assinaturaReajustes).values({ assinaturaId: assinatura.id, empresaId: assinatura.empresaId, precoReferenciaId: precoReferencia.id, valorAtual, valorProposto: Math.round(valorProposto * 100) / 100, motivo, status: "proposta", propostoPor: contexto.usuario.nome || contexto.usuario.email }).returning();
      await tx.insert(assinaturaAuditoriaPrecos).values({ empresaId: assinatura.empresaId, assinaturaId: assinatura.id, precoId: precoReferencia.id, acao: "reajuste.proposta", autor: autorEntrada, antes: { valor: valorAtual }, depois: { valorProposto, motivo, status: "proposta" } });
      return linha;
    });
    revalidatePath("/plataforma");
    return {
      ok: true as const,
      reajusteId: reajuste.id,
      valorAtual,
      valorProposto: Number(reajuste.valorProposto),
      valorAlterado: false,
      aviso: "Proposta registrada. O contrato e o Asaas permanecem no valor atual até aceite explícito.",
    };
  } catch (erro) {
    return comoErro(erro);
  }
}

/** Aplica um aceite já registrado; retries repetem PUT idempotente e não mexem em faturas antigas. */
async function aplicarAceiteRegistrado(reajusteId: string, autor = "Área técnica") {
  const [reajuste] = await db.select().from(assinaturaReajustes).where(eq(assinaturaReajustes.id, reajusteId)).limit(1);
  if (!reajuste || reajuste.status !== "aceita_pendente_gateway") {
    return { ok: false as const, erro: "Não existe aceite pendente de aplicação para esta proposta." };
  }

  const [assinatura] = await db.select().from(assinaturas).where(eq(assinaturas.id, reajuste.assinaturaId)).limit(1);
  if (!assinatura || assinatura.status === "cancelada") {
    const erro = "O contrato foi cancelado ou removido depois do aceite; nenhuma alteração foi aplicada.";
    await db.update(assinaturaReajustes).set({ erroGateway: erro, atualizadoEm: new Date() }).where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "aceita_pendente_gateway")));
    return { ok: false as const, erro };
  }
  if (Math.round(Number(assinatura.valorCiclo) * 100) !== Math.round(Number(reajuste.valorAtual) * 100)) {
    const erro = "O valor do contrato mudou desde a proposta; a aplicação foi bloqueada para revisão manual.";
    await db.update(assinaturaReajustes).set({ erroGateway: erro, atualizadoEm: new Date() }).where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "aceita_pendente_gateway")));
    return { ok: false as const, erro };
  }

  try {
    await atualizarValorAssinaturaNoGateway({
      gateway: assinatura.gateway,
      gatewaySubscriptionId: assinatura.gatewaySubscriptionId ?? "",
      valor: Number(reajuste.valorProposto),
    });
  } catch (erro) {
    const mensagem = (erro instanceof Error ? erro.message : "Falha desconhecida no gateway.").slice(0, 1000);
    await db.update(assinaturaReajustes).set({ erroGateway: mensagem, atualizadoEm: new Date() }).where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "aceita_pendente_gateway")));
    return {
      ok: true as const,
      pendenteGateway: true,
      erroGateway: mensagem,
      aviso: "O aceite foi registrado, mas o gateway não confirmou. O valor do contrato permanece inalterado; tente sincronizar novamente.",
    };
  }

  const agora = new Date();
  try {
    await db.transaction(async (tx) => {
      const [atualizada] = await tx
        .update(assinaturas)
        .set({ valorCiclo: Number(reajuste.valorProposto), origemValor: "negociado", observacaoValor: reajuste.evidenciaAceite, atualizadoEm: agora })
        .where(and(eq(assinaturas.id, assinatura.id), eq(assinaturas.valorCiclo, Number(reajuste.valorAtual))))
        .returning({ id: assinaturas.id });
      if (!atualizada) throw new Error("O snapshot do contrato mudou; revise manualmente antes de concluir o reajuste.");

      const [aplicada] = await tx
        .update(assinaturaReajustes)
        .set({ status: "aplicada", aplicadoEm: agora, erroGateway: null, atualizadoEm: agora })
        .where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "aceita_pendente_gateway")))
        .returning({ id: assinaturaReajustes.id });
      if (!aplicada) throw new Error("O estado da proposta mudou; revise manualmente a sincronização.");
      await tx.insert(assinaturaAuditoriaPrecos).values({ empresaId: assinatura.empresaId, assinaturaId: assinatura.id, acao: "reajuste.aplicada", autor, antes: { valor: Number(reajuste.valorAtual) }, depois: { valor: Number(reajuste.valorProposto), status: "aplicada" } });
    });
  } catch (erro) {
    const mensagem = (erro instanceof Error ? erro.message : "Falha ao gravar o novo snapshot.").slice(0, 1000);
    await db.update(assinaturaReajustes).set({ erroGateway: mensagem, atualizadoEm: new Date() }).where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "aceita_pendente_gateway")));
    return {
      ok: true as const,
      pendenteGateway: true,
      erroGateway: mensagem,
      aviso: "O gateway confirmou, mas o banco não concluiu o snapshot local. A proposta foi preservada para retry idempotente.",
    };
  }

  revalidatePath("/plataforma");
  revalidatePath("/assinatura");
  return {
    ok: true as const,
    pendenteGateway: false,
    valorAplicado: Number(reajuste.valorProposto),
    assinaturaId: assinatura.id,
    aviso: "Reajuste aplicado após aceite. Faturas já geradas permaneceram inalteradas; só ciclos futuros usam o novo valor.",
  };
}

/** Registra aceite/recusa; decisão exige evidência do contato direto com o assinante. */
export async function decidirReajusteCore(autorEntrada: string, bruto: {
  reajusteId?: string;
  decisao?: string;
  canal?: string;
  decididoPor?: string;
  evidencia?: string;
}) {
  try {
    const contexto = { usuario: { nome: autorEntrada, email: autorEntrada } };
    const input = corpo<{ reajusteId?: unknown; decisao?: unknown; canal?: unknown; decididoPor?: unknown; evidencia?: unknown }>(bruto);
    const id = texto(input.reajusteId);
    if (!UUID.test(id)) return { ok: false as const, erro: "Proposta inválida." };
    const decisao = texto(input.decisao);
    if (decisao !== "aceita" && decisao !== "recusada") return { ok: false as const, erro: "Decisão inválida." };

    const [reajuste] = await db.select().from(assinaturaReajustes).where(eq(assinaturaReajustes.id, id)).limit(1);
    if (!reajuste || reajuste.status !== "proposta") return { ok: false as const, erro: "A proposta não está aberta para decisão." };

    const canal = texto(input.canal).toLowerCase();
    if (!(CANAIS as readonly string[]).includes(canal)) return { ok: false as const, erro: "Selecione o canal em que a negociação ocorreu." };
    const decididoPor = texto(input.decididoPor).slice(0, 120);
    if (decididoPor.length < 2) return { ok: false as const, erro: "Informe o nome do assinante ou responsável que decidiu." };
    const evidencia = texto(input.evidencia).slice(0, 1000);
    if (evidencia.length < 8) return { ok: false as const, erro: "Registre a evidência do aceite/recusa (mínimo 8 caracteres)." };

    const agora = new Date();
    if (decisao === "recusada") {
      const recusada = await db.transaction(async (tx) => {
        const [linha] = await tx.update(assinaturaReajustes)
        .set({
          status: "recusada",
          canalDecisao: canal,
          decididoPor,
          decisaoRegistradaPor: contexto.usuario.nome || contexto.usuario.email,
          decididoEm: agora,
          evidenciaAceite: evidencia,
          atualizadoEm: agora,
        })
        .where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "proposta")))
        .returning({ id: assinaturaReajustes.id });
        if (linha) await tx.insert(assinaturaAuditoriaPrecos).values({ empresaId: reajuste.empresaId, assinaturaId: reajuste.assinaturaId, acao: "reajuste.recusada", autor: autorEntrada, antes: { status: "proposta", valor: reajuste.valorAtual }, depois: { status: "recusada", evidencia, decididoPor } });
        return linha;
      });
      if (!recusada) return { ok: false as const, erro: "A proposta foi decidida em outra sessão; atualize a tela." };
      revalidatePath("/plataforma");
      return { ok: true as const, status: "recusada", valorContratoAlterado: false, aviso: "Recusa registrada; o valor contratado não mudou." };
    }

    const aceita = await db.transaction(async (tx) => {
      const [linha] = await tx.update(assinaturaReajustes)
      .set({
        status: "aceita_pendente_gateway",
        canalDecisao: canal,
        decididoPor,
        decisaoRegistradaPor: contexto.usuario.nome || contexto.usuario.email,
        decididoEm: agora,
        evidenciaAceite: evidencia,
        erroGateway: null,
        atualizadoEm: agora,
      })
      .where(and(eq(assinaturaReajustes.id, reajuste.id), eq(assinaturaReajustes.status, "proposta")))
      .returning({ id: assinaturaReajustes.id });
      if (linha) await tx.insert(assinaturaAuditoriaPrecos).values({ empresaId: reajuste.empresaId, assinaturaId: reajuste.assinaturaId, acao: "reajuste.aceita", autor: autorEntrada, antes: { status: "proposta", valor: reajuste.valorAtual }, depois: { status: "aceita_pendente_gateway", evidencia, decididoPor } });
      return linha;
    });
    if (!aceita) return { ok: false as const, erro: "A proposta foi decidida em outra sessão; atualize a tela." };

    const resultado = await aplicarAceiteRegistrado(reajuste.id, autorEntrada);
    revalidatePath("/plataforma");
    if (!resultado.ok) return resultado;
    return { ...resultado, status: resultado.pendenteGateway ? "aceita_pendente_gateway" : "aplicada" };
  } catch (erro) {
    return comoErro(erro);
  }
}

/** Retry seguro para um aceite já registrado cujo gateway ficou pendente. */
export async function tentarAplicarReajusteCore(autorEntrada: string, bruto: { reajusteId?: string }) {
  try {
    
    const input = corpo<{ reajusteId?: unknown }>(bruto);
    const id = texto(input.reajusteId);
    if (!UUID.test(id)) return { ok: false as const, erro: "Proposta inválida." };
    const resultado = await aplicarAceiteRegistrado(id, autorEntrada);
    revalidatePath("/plataforma");
    return resultado;
  } catch (erro) {
    return comoErro(erro);
  }
}

