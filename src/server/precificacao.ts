import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { assinaturaAuditoriaPrecos, assinaturaPrecos, assinaturas } from "@/db/schema";
import { comoErro, corpo, texto } from "@/server/tenant";
const PLANOS_EDITAVEIS = ["me", "loja_mais", "app"] as const;

type EntradaPreco = {
  planoId?: unknown;
  precoMensal?: unknown;
  descontoAnualPct?: unknown;
  motivo?: unknown;
};

function numeroEntrada(valor: unknown): number {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : NaN;
  const bruto = String(valor ?? "").trim();
  if (!bruto) return NaN;
  const normalizado = bruto.includes(",")
    ? bruto.replace(/\./g, "").replace(",", ".")
    : bruto;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : NaN;
}

/** Nova versão do catálogo: efeito somente sobre contratações posteriores. */
export async function criarNovaVersao(autorEntrada: string, bruto: EntradaPreco) {
  try {
    const input = corpo<EntradaPreco>(bruto);
    const planoId = texto(input.planoId);
    if (!(PLANOS_EDITAVEIS as readonly string[]).includes(planoId)) {
      return { ok: false as const, erro: "Plano inválido. Só os planos pagos ME, Loja+ e Android podem ter preço editado." };
    }

    const precoMensal = numeroEntrada(input.precoMensal);
    if (!Number.isFinite(precoMensal) || precoMensal < 0.01 || precoMensal > 100000) {
      return { ok: false as const, erro: "Informe um preço mensal entre R$ 0,01 e R$ 100.000,00." };
    }
    const descontoAnualPct = numeroEntrada(input.descontoAnualPct);
    if (!Number.isFinite(descontoAnualPct) || descontoAnualPct < 0 || descontoAnualPct > 100) {
      return { ok: false as const, erro: "O desconto anual deve ficar entre 0% e 100%." };
    }
    const motivo = texto(input.motivo).slice(0, 300);
    if (motivo.length < 5) {
      return { ok: false as const, erro: "Informe um motivo com pelo menos 5 caracteres para a auditoria." };
    }

    const agora = new Date();
    const [anterior] = await db
      .select()
      .from(assinaturaPrecos)
      .where(
        and(
          eq(assinaturaPrecos.planoId, planoId),
          eq(assinaturaPrecos.status, "vigente"),
          lte(assinaturaPrecos.vigenciaInicio, agora),
          or(isNull(assinaturaPrecos.vigenciaFim), gt(assinaturaPrecos.vigenciaFim, agora)),
        ),
      )
      .orderBy(desc(assinaturaPrecos.vigenciaInicio))
      .limit(1);

    if (!anterior) {
      return { ok: false as const, erro: `Nenhuma versão vigente encontrada para ${planoId}; não foi publicada alteração.` };
    }
    if (
      Math.round(Number(anterior.precoMensal) * 100) === Math.round(precoMensal * 100) &&
      Number(anterior.descontoAnualPct) === descontoAnualPct
    ) {
      return { ok: false as const, erro: "Preço e desconto são iguais à versão vigente; nenhuma nova versão foi criada." };
    }

    const vigenciaInicio = new Date(Math.max(agora.getTime(), anterior.vigenciaInicio.getTime() + 1));
    const autor = autorEntrada || "Área técnica";

    const novaVersao = await db.transaction(async (tx) => {
      const [encerrada] = await tx
        .update(assinaturaPrecos)
        .set({ status: "expirado", vigenciaFim: vigenciaInicio, atualizadoEm: agora })
        .where(and(eq(assinaturaPrecos.id, anterior.id), eq(assinaturaPrecos.status, "vigente")))
        .returning({ id: assinaturaPrecos.id });
      if (!encerrada) throw new Error("A versão vigente mudou durante a operação. Atualize a página e tente novamente.");

      const [criada] = await tx
        .insert(assinaturaPrecos)
        .values({
          planoId,
          precoMensal,
          descontoAnualPct,
          status: "vigente",
          vigenciaInicio,
          motivo,
          autor,
        })
        .returning();
      if (!criada) throw new Error("Não foi possível criar a nova versão de preço.");
      await tx.insert(assinaturaAuditoriaPrecos).values({ precoId: criada.id, acao: "preco.versao", autor, antes: { id: anterior.id, valor: Number(anterior.precoMensal), descontoAnualPct: Number(anterior.descontoAnualPct) }, depois: { id: criada.id, valor: Number(criada.precoMensal), descontoAnualPct: Number(criada.descontoAnualPct), motivo } });
      return criada;
    });

    const [protegidas] = await db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(assinaturas)
      .where(
        and(
          eq(assinaturas.planoId, planoId),
          inArray(assinaturas.status, ["ativa", "aguardando_pagamento", "inadimplente"]),
        ),
      );

    revalidatePath("/plataforma");
    revalidatePath("/assinatura");

    return {
      ok: true as const,
      aviso: "Nova versão publicada somente para novas contratações; contratos e faturas existentes não foram alterados.",
      preco: {
        id: novaVersao.id,
        planoId: novaVersao.planoId,
        precoMensal: Number(novaVersao.precoMensal),
        descontoAnualPct: Number(novaVersao.descontoAnualPct),
        vigenciaInicio: novaVersao.vigenciaInicio.toISOString(),
        autor: novaVersao.autor,
        motivo: novaVersao.motivo,
      },
      contratosPreservados: Number(protegidas?.total ?? 0),
      contratosAtualizados: 0,
      contratosAlteradosAutomaticamente: 0,
      licencasProtegidas: Number(protegidas?.total ?? 0),
    };
  } catch (erro) {
    return comoErro(erro);
  }
}

