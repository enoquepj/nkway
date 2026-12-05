/**
 * NKWAY — resumo da loja para a Home do app (GET /api/mobile/resumo).
 *
 * Totais de vendas FATURADAS da empresa do token: hoje, mês e ticket médio do mês.
 * DAV em aberto, orçamento e venda cancelada não entram. O dia e o mês seguem o fuso da loja
 * (America/Sao_Paulo), não o do servidor. Nunca devolve valor esperado de caixa: o fechamento
 * continua cego — o bloco `caixa` só diz se a sessão do operador está aberta.
 */
import { and, eq, gte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { vendas } from "@/db/schema";
import { obterEstadoGavetaSessao } from "@/server/caixaCore";
import type { ContextoMobile } from "@/server/mobileCore";

const round2 = (v: number) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;

/** Meia-noite de hoje e dia 1º do mês no fuso America/Sao_Paulo, como timestamptz. */
const INICIO_DIA = sql`(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')`;
const INICIO_MES = sql`(date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')`;

async function totais(empresaId: string, desde: SQL) {
  const [linha] = await db
    .select({
      n: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${vendas.total}), 0)::float8`,
    })
    .from(vendas)
    .where(and(eq(vendas.empresaId, empresaId), eq(vendas.status, "faturado"), gte(vendas.data, desde)));
  return { vendas: Number(linha?.n ?? 0), total: round2(Number(linha?.total ?? 0)) };
}

export async function resumoMobile(c: ContextoMobile) {
  const [hoje, mes, sessao] = await Promise.all([
    totais(c.empresaId, INICIO_DIA),
    totais(c.empresaId, INICIO_MES),
    obterEstadoGavetaSessao(c.empresaId, c.usuario.id),
  ]);
  return {
    ok: true,
    hoje,
    mes,
    ticketMedio: mes.vendas > 0 ? round2(mes.total / mes.vendas) : 0,
    caixa: sessao
      ? { aberto: true, numero: sessao.numero, terminal: sessao.terminal, operador: sessao.operadorNome }
      : { aberto: false },
    servidorEm: new Date().toISOString(),
  };
}
