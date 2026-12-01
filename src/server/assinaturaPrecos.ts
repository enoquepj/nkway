/** Leitura server-side do catálogo vigente de preços dos planos ERP. */
import { and, desc, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { assinaturaPrecos } from "@/db/schema";

export type PrecoCatalogoAssinatura = {
  id: string;
  planoId: string;
  precoMensal: number;
  descontoAnualPct: number;
  vigenciaInicio: string;
  vigenciaFim: string | null;
};

export type HistoricoPrecoAssinatura = PrecoCatalogoAssinatura & {
  status: string;
  motivo: string;
  autor: string;
  criadoEm: string;
};

function paraDto(row: typeof assinaturaPrecos.$inferSelect): PrecoCatalogoAssinatura {
  return {
    id: row.id,
    planoId: row.planoId,
    precoMensal: Number(row.precoMensal),
    descontoAnualPct: Number(row.descontoAnualPct),
    vigenciaInicio: row.vigenciaInicio.toISOString(),
    vigenciaFim: row.vigenciaFim?.toISOString() ?? null,
  };
}

/** Lista preços vigentes agora. Motivo/autor e versões expiradas não vão ao cliente. */
export async function listarPrecosAssinaturaVigentes(agora = new Date()): Promise<Record<string, PrecoCatalogoAssinatura>> {
  const rows = await db
    .select()
    .from(assinaturaPrecos)
    .where(
      and(
        eq(assinaturaPrecos.status, "vigente"),
        lte(assinaturaPrecos.vigenciaInicio, agora),
        or(isNull(assinaturaPrecos.vigenciaFim), gt(assinaturaPrecos.vigenciaFim, agora)),
      ),
    )
    .orderBy(desc(assinaturaPrecos.vigenciaInicio));

  return Object.fromEntries(rows.map((row) => [row.planoId, paraDto(row)]));
}

/** Resolve uma versão válida para uma NOVA contratação; sem catálogo, falha fechado. */
export async function obterPrecoAssinaturaVigente(
  planoId: string,
  agora = new Date(),
): Promise<PrecoCatalogoAssinatura> {
  const [row] = await db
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

  if (!row) {
    throw new Error(`Não há preço vigente configurado para o plano '${planoId}'. A contratação foi interrompida sem cobrança.`);
  }
  return paraDto(row);
}


/** Histórico interno completo do catálogo; use apenas sob exigirPlataforma(plataforma.comercial). */
export async function listarHistoricoPrecosAssinatura(): Promise<HistoricoPrecoAssinatura[]> {
  const rows = await db
    .select()
    .from(assinaturaPrecos)
    .orderBy(desc(assinaturaPrecos.vigenciaInicio), desc(assinaturaPrecos.createdAt));
  return rows.map((row) => ({
    ...paraDto(row),
    status: row.status,
    motivo: row.motivo,
    autor: row.autor,
    criadoEm: row.createdAt?.toISOString() ?? "",
  }));
}
