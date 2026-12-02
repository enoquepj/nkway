/** Leitura interna da negociação individual de reajustes para /plataforma. */
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assinaturaReajustes, assinaturas, empresas } from "@/db/schema";
import { calcularPrecoAssinaturaComCatalogo, type CicloAssinatura } from "@/lib/assinatura";
import { listarPrecosAssinaturaVigentes } from "@/server/assinaturaPrecos";

export type AssinaturaReajustePainel = {
  id: string;
  empresaId: string;
  empresaNome: string;
  cnpj: string;
  planoId: string;
  ciclo: CicloAssinatura;
  status: string;
  gateway: string;
  valorCicloContratado: number;
  precoId: string | null;
  origemValor: string;
  observacaoValor: string | null;
  valorCatalogoSugerido: number | null;
  precoIdSugerido: string | null;
  propostaAberta: boolean;
  podeAplicarAutomaticamente: boolean;
};

export type ReajustePainelDto = {
  id: string;
  assinaturaId: string;
  empresaId: string;
  empresaNome: string;
  cnpj: string;
  planoId: string;
  ciclo: CicloAssinatura;
  gateway: string;
  valorAtual: number;
  valorProposto: number;
  motivo: string;
  status: string;
  propostoPor: string;
  propostaEm: string;
  canalDecisao: string | null;
  decididoPor: string | null;
  decisaoRegistradaPor: string | null;
  decididoEm: string | null;
  evidenciaAceite: string | null;
  aplicadoEm: string | null;
  erroGateway: string | null;
};

export type PainelNegociacaoAssinaturas = {
  assinaturas: AssinaturaReajustePainel[];
  reajustes: ReajustePainelDto[];
};

export async function carregarPainelNegociacaoAssinaturas(): Promise<PainelNegociacaoAssinaturas> {
  const [catalogo, contratos, reajustesRows] = await Promise.all([
    listarPrecosAssinaturaVigentes(),
    db
      .select({
        id: assinaturas.id,
        empresaId: assinaturas.empresaId,
        empresaNome: empresas.nome,
        cnpj: assinaturas.cnpj,
        planoId: assinaturas.planoId,
        ciclo: assinaturas.ciclo,
        status: assinaturas.status,
        gateway: assinaturas.gateway,
        gatewaySubscriptionId: assinaturas.gatewaySubscriptionId,
        valorCiclo: assinaturas.valorCiclo,
        precoId: assinaturas.precoId,
        origemValor: assinaturas.origemValor,
        observacaoValor: assinaturas.observacaoValor,
      })
      .from(assinaturas)
      .innerJoin(empresas, eq(empresas.id, assinaturas.empresaId))
      .where(inArray(assinaturas.status, ["ativa", "aguardando_pagamento", "inadimplente"]))
      .orderBy(desc(assinaturas.createdAt))
      .limit(250),
    db
      .select({
        reajuste: assinaturaReajustes,
        empresaNome: empresas.nome,
        cnpj: assinaturas.cnpj,
        planoId: assinaturas.planoId,
        ciclo: assinaturas.ciclo,
        gateway: assinaturas.gateway,
      })
      .from(assinaturaReajustes)
      .innerJoin(assinaturas, eq(assinaturas.id, assinaturaReajustes.assinaturaId))
      .innerJoin(empresas, eq(empresas.id, assinaturaReajustes.empresaId))
      .orderBy(desc(assinaturaReajustes.propostaEm))
      .limit(250),
  ]);

  const reajustes: ReajustePainelDto[] = reajustesRows.map(({ reajuste, empresaNome, cnpj, planoId, ciclo, gateway }) => ({
    id: reajuste.id,
    assinaturaId: reajuste.assinaturaId,
    empresaId: reajuste.empresaId,
    empresaNome,
    cnpj,
    planoId,
    ciclo: (ciclo === "anual" ? "anual" : "mensal") as CicloAssinatura,
    gateway,
    valorAtual: Number(reajuste.valorAtual),
    valorProposto: Number(reajuste.valorProposto),
    motivo: reajuste.motivo,
    status: reajuste.status,
    propostoPor: reajuste.propostoPor,
    propostaEm: reajuste.propostaEm.toISOString(),
    canalDecisao: reajuste.canalDecisao,
    decididoPor: reajuste.decididoPor,
    decisaoRegistradaPor: reajuste.decisaoRegistradaPor,
    decididoEm: reajuste.decididoEm?.toISOString() ?? null,
    evidenciaAceite: reajuste.evidenciaAceite,
    aplicadoEm: reajuste.aplicadoEm?.toISOString() ?? null,
    erroGateway: reajuste.erroGateway,
  }));

  const abertas = new Set(
    reajustes
      .filter((item) => item.status === "proposta" || item.status === "aceita_pendente_gateway")
      .map((item) => item.assinaturaId),
  );

  const lista = contratos.map((contrato): AssinaturaReajustePainel => {
    const preco = catalogo[contrato.planoId];
    const ciclo = (contrato.ciclo === "anual" ? "anual" : "mensal") as CicloAssinatura;
    const valorCatalogoSugerido = preco
      ? calcularPrecoAssinaturaComCatalogo(contrato.planoId, ciclo, preco.precoMensal, preco.descontoAnualPct).valorCiclo
      : null;
    return {
      id: contrato.id,
      empresaId: contrato.empresaId,
      empresaNome: contrato.empresaNome,
      cnpj: contrato.cnpj,
      planoId: contrato.planoId,
      ciclo,
      status: contrato.status,
      gateway: contrato.gateway,
      valorCicloContratado: Number(contrato.valorCiclo),
      precoId: contrato.precoId,
      origemValor: contrato.origemValor || "catalogo",
      observacaoValor: contrato.observacaoValor,
      valorCatalogoSugerido,
      precoIdSugerido: preco?.id ?? null,
      propostaAberta: abertas.has(contrato.id),
      podeAplicarAutomaticamente:
        contrato.gateway === "sandbox" || Boolean(contrato.gateway === "asaas" && contrato.gatewaySubscriptionId),
    };
  });

  return { assinaturas: lista, reajustes };
}
