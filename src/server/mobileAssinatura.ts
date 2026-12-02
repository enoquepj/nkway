import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assinaturaFaturas, assinaturaReajustes, assinaturas } from "@/db/schema";
import { ApiError, texto } from "@/lib/api";
import { calcularPrecoAssinaturaComCatalogo } from "@/lib/assinatura";
import { nivelAcesso } from "@/lib/acesso";
import { planoMobile, planoPagoMobile } from "@/lib/plano";
import { temPermissao } from "@/lib/permissoes";
import { contratarAssinaturaCore } from "@/server/assinaturaContratacao";
import { obterPrecoAssinaturaVigente } from "@/server/assinaturaPrecos";
import type { ContextoMobile } from "@/server/mobileCore";
export async function assinaturaMobile(c: ContextoMobile) {
  const [assinatura] = await db.select().from(assinaturas).where(eq(assinaturas.empresaId, c.empresaId)).orderBy(desc(assinaturas.createdAt)).limit(1);
  const plano = planoMobile(c.empresa.plano === "mei" ? "app" : c.empresa.plano);
  const preco = await obterPrecoAssinaturaVigente(planoPagoMobile(plano) ? plano : "app");
  const propostas = assinatura ? await db.select({ id: assinaturaReajustes.id, valorAtual: assinaturaReajustes.valorAtual, valorProposto: assinaturaReajustes.valorProposto, motivo: assinaturaReajustes.motivo, status: assinaturaReajustes.status, propostaEm: assinaturaReajustes.propostaEm }).from(assinaturaReajustes).where(and(eq(assinaturaReajustes.empresaId, c.empresaId), eq(assinaturaReajustes.assinaturaId, assinatura.id), inArray(assinaturaReajustes.status, ["proposta", "aceita_pendente_gateway"]))).orderBy(desc(assinaturaReajustes.propostaEm)) : [];
  const [fatura] = assinatura ? await db.select({ id: assinaturaFaturas.id, status: assinaturaFaturas.status, valor: assinaturaFaturas.valor, vencimento: assinaturaFaturas.vencimento, checkoutUrl: assinaturaFaturas.checkoutUrl, pixPayload: assinaturaFaturas.pixPayload, linhaDigitavel: assinaturaFaturas.linhaDigitavel }).from(assinaturaFaturas).where(eq(assinaturaFaturas.assinaturaId, assinatura.id)).orderBy(desc(assinaturaFaturas.createdAt)).limit(1) : [];
  return { ok: true, plano: { id: preco.planoId, precoId: preco.id, valor: preco.precoMensal, descontoAnualPct: preco.descontoAnualPct }, acesso: nivelAcesso({ trialUntil: c.empresa.trialUntil, cadastroMobile: Boolean((c.empresa.fiscal as Record<string, unknown> | null)?.mobileCadastro), assinaturaStatus: assinatura?.status }), assinatura: assinatura ? { id: assinatura.id, planoId: assinatura.planoId, ciclo: assinatura.ciclo, status: assinatura.status, valor: assinatura.valorCiclo, precoId: assinatura.precoId, origemValor: assinatura.origemValor || "catalogo", proximoVencimento: assinatura.proximoVencimento } : null, fatura: fatura ?? null, propostas };
}
export async function contratarMobile(c: ContextoMobile, body: Record<string, unknown>) {
  if (!temPermissao(c.usuario.papel, "config.gerenciar")) throw new ApiError("Somente o administrador pode contratar ou alterar a assinatura.", 403);
  const planoId = planoMobile(body.planoId ?? body.plano);
  if (!planoPagoMobile(planoId)) throw new ApiError("Selecione um plano pago válido.", 400, "planoId");
  const preco = await obterPrecoAssinaturaVigente(planoId);
  const enviado = texto(body.precoId);
  if (enviado && enviado !== preco.id) throw new ApiError("O preço mudou. Atualize a oferta antes de contratar.", 409, "precoId");
  const ciclo = texto(body.ciclo) === "anual" ? "anual" : "mensal";
  const forma = texto(body.formaPagamento ?? body.forma ?? body.metodoPagamento) || "pix";
  if (!["pix", "boleto", "cartao"].includes(forma)) throw new ApiError("Forma de pagamento inválida.", 400, "formaPagamento");
  const [existente] = await db.select().from(assinaturas).where(and(eq(assinaturas.empresaId,c.empresaId),eq(assinaturas.planoId,planoId),eq(assinaturas.ciclo,ciclo),eq(assinaturas.formaPagamento,forma),eq(assinaturas.precoId,preco.id),inArray(assinaturas.status,["ativa","aguardando_pagamento"]))).orderBy(desc(assinaturas.createdAt)).limit(1);
  if (existente) { const [fatura] = await db.select({ id: assinaturaFaturas.id, status: assinaturaFaturas.status, checkoutUrl: assinaturaFaturas.checkoutUrl }).from(assinaturaFaturas).where(eq(assinaturaFaturas.assinaturaId,existente.id)).orderBy(desc(assinaturaFaturas.createdAt)).limit(1); return { ok: true, assinaturaId: existente.id, faturaId: fatura?.id, checkoutUrl: fatura?.checkoutUrl || undefined, statusFatura: fatura?.status, aviso: "Já existe uma assinatura com esta oferta; nenhuma cobrança foi duplicada.", precoId: preco.id, valor: existente.valorCiclo, duplicada: true }; }
  const resultado = await contratarAssinaturaCore(c, { planoId, ciclo, formaPagamento: forma, precoId: preco.id, cnpj: texto(body.cnpj) || c.empresa.cnpj, razaoSocial: texto(body.razaoSocial) || c.empresa.nome, emailCobranca: texto(body.emailCobranca ?? body.email) || c.usuario.email, cartaoNumero: texto(body.cartaoNumero), cartaoTitular: texto(body.cartaoTitular), cartaoValidade: texto(body.cartaoValidade), cartaoCvv: texto(body.cartaoCvv) });
  if (!resultado.ok) throw new ApiError(resultado.erro, 400);
  return { ...resultado, precoId: preco.id, valor: calcularPrecoAssinaturaComCatalogo(planoId, ciclo, preco.precoMensal, preco.descontoAnualPct).valorCiclo };
}
