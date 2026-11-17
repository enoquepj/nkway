/**
 * NKWAY — Gestão de assinantes na área técnica: linha do tempo, promessa de pagamento, prorrogar teste,
 * cortesia, etiquetas/responsável e retrato diário do MRR.
 *
 * ATENÇÃO: estas funções NÃO checam permissão (quem chama usa `exigirPlataforma`). Nada aqui é visível ao
 * contratante. Tabelas aditivas: `nk_plataforma_evento`, `nk_plataforma_empresa`, `nk_plataforma_mrr_dia`.
 * Nenhuma delas altera dados do cliente, exceto `nk_empresa.trial_until` na prorrogação de teste (com motivo e auditoria).
 */
import { asc, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { empresas, plataformaEmpresas, plataformaEventos, plataformaMrrDia } from "@/db/schema";
import {
  calcularNovoTeste,
  cortesiaVigente,
  hojeISO,
  sanitizarEtiquetas,
  sanitizarResponsavel,
  validarCortesia,
  validarEvento,
  validarMotivoBloqueio,
  type RetratoMrr,
} from "@/lib/plataforma";
import { registrarAuditoria } from "@/server/auditoria";

export type AutorGestao = { id: string; nome: string; papel: string; empresaId: string };
export type ResultadoGestao = { ok: true; aviso: string } | { ok: false; erro: string };

export type EventoDto = {
  id: string;
  tipo: string;
  canal: string;
  resultado: string;
  texto: string;
  promessaAte: string | null;
  autorNome: string;
  quando: string | null;
  dados: Record<string, unknown>;
};

export type AtributosComerciais = {
  responsavel: string;
  etiquetas: string[];
  cortesiaAte: string | null;
  cortesiaMotivo: string;
  cortesiaVigente: boolean;
};

export const ATRIBUTOS_VAZIOS: AtributosComerciais = { responsavel: "", etiquetas: [], cortesiaAte: null, cortesiaMotivo: "", cortesiaVigente: false };

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

async function nomeDaEmpresa(empresaId: string): Promise<string | null> {
  const [e] = await db.select({ nome: empresas.nome, fantasia: empresas.nomeFantasia }).from(empresas).where(eq(empresas.id, empresaId)).limit(1);
  return e ? e.fantasia || e.nome : null;
}

const auditar = (autor: AutorGestao, acao: string, empresaId: string, nome: string, resumo: string, alteracoes: Record<string, unknown>, executor: Pick<typeof db, "insert"> = db) =>
  registrarAuditoria(
    {
      empresaId: autor.empresaId,
      usuario: { id: autor.id, nome: autor.nome, papel: autor.papel },
      acao,
      entidade: "empresa",
      registroId: empresaId,
      resumo: resumo.slice(0, 400),
      alteracoes: { empresaAlvoId: empresaId, empresaAlvo: nome, ...alteracoes },
    },
    executor,
  );

/* ------------------------------------------------------------------ leitura */

export async function listarEventosEmpresa(empresaId: string, limite = 60): Promise<EventoDto[]> {
  const linhas = await db
    .select()
    .from(plataformaEventos)
    .where(eq(plataformaEventos.empresaId, empresaId))
    .orderBy(desc(plataformaEventos.createdAt))
    .limit(Math.min(Math.max(limite, 1), 200));
  return linhas.map((l) => ({
    id: l.id,
    tipo: l.tipo,
    canal: l.canal,
    resultado: l.resultado,
    texto: l.texto,
    promessaAte: l.promessaAte ?? null,
    autorNome: l.autorNome,
    quando: iso(l.createdAt),
    dados: (l.dados ?? {}) as Record<string, unknown>,
  }));
}

export async function obterAtributos(empresaId: string, hoje: string): Promise<AtributosComerciais> {
  const [l] = await db.select().from(plataformaEmpresas).where(eq(plataformaEmpresas.empresaId, empresaId)).limit(1);
  if (!l) return { ...ATRIBUTOS_VAZIOS };
  return {
    responsavel: l.responsavelNome,
    etiquetas: Array.isArray(l.etiquetas) ? l.etiquetas.map(String) : [],
    cortesiaAte: l.cortesiaAte ?? null,
    cortesiaMotivo: l.cortesiaMotivo,
    cortesiaVigente: cortesiaVigente(l.cortesiaAte, hoje),
  };
}

/** Atributos, último contato e promessa vigente de TODAS as empresas, em 3 consultas (painel). */
export async function carregarGestaoDoPainel(hoje: string) {
  const [attrs, contatos, promessas] = await Promise.all([
    db.select().from(plataformaEmpresas),
    db.execute<{ empresa_id: string; ultimo: Date | string | null }>(sql`
      select empresa_id, max(created_at) as ultimo from nk_plataforma_evento where tipo = 'contato' group by empresa_id`),
    db.execute<{ empresa_id: string; promessa_ate: string | null }>(sql`
      select distinct on (empresa_id) empresa_id, promessa_ate::text as promessa_ate
      from nk_plataforma_evento
      where tipo = 'promessa' and promessa_ate is not null
      order by empresa_id, created_at desc`),
  ]);
  const atributos = new Map<string, AtributosComerciais>(
    attrs.map((l) => [
      l.empresaId,
      {
        responsavel: l.responsavelNome,
        etiquetas: Array.isArray(l.etiquetas) ? l.etiquetas.map(String) : [],
        cortesiaAte: l.cortesiaAte ?? null,
        cortesiaMotivo: l.cortesiaMotivo,
        cortesiaVigente: cortesiaVigente(l.cortesiaAte, hoje),
      },
    ]),
  );
  return {
    atributos,
    ultimoContato: new Map(contatos.rows.map((c) => [c.empresa_id, iso(c.ultimo)])),
    promessa: new Map(promessas.rows.map((p) => [p.empresa_id, p.promessa_ate])),
  };
}

/* ------------------------------------------------------------------ escrita */

/** Nota, contato ou promessa de pagamento na linha do tempo da empresa. */
export async function registrarEventoEmpresa(autor: AutorGestao, empresaId: string, bruto: unknown, hoje = hojeISO()): Promise<ResultadoGestao> {
  const v = validarEvento(bruto, hoje);
  if (!v.ok) return v;
  if (!(await nomeDaEmpresa(empresaId))) return { ok: false, erro: "Empresa não encontrada." };
  const e = v.evento;
  await db.insert(plataformaEventos).values({
    empresaId,
    tipo: e.tipo,
    canal: e.canal,
    resultado: e.resultado,
    texto: e.texto,
    promessaAte: e.promessaAte,
    autorId: autor.id,
    autorNome: autor.nome.slice(0, 120),
    dados: {},
  });
  return { ok: true, aviso: e.tipo === "promessa" ? "Promessa de pagamento registrada." : e.tipo === "contato" ? "Contato registrado." : "Nota registrada." };
}

/** Prorroga o teste (1–30 dias; nunca além de 90 dias a partir de hoje). Motivo obrigatório; auditado. */
export async function prorrogarTesteEmpresa(autor: AutorGestao, empresaId: string, bruto: unknown, agora = new Date()): Promise<ResultadoGestao> {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as { dias?: unknown; motivo?: unknown };
  const motivo = validarMotivoBloqueio(o.motivo);
  if (!motivo.ok) return motivo;
  return db.transaction(async (tx): Promise<ResultadoGestao> => {
    const [alvo] = await tx
      .select({ id: empresas.id, nome: empresas.nome, fantasia: empresas.nomeFantasia, trial: empresas.trialUntil })
      .from(empresas)
      .where(eq(empresas.id, empresaId))
      .for("update")
      .limit(1);
    if (!alvo) return { ok: false, erro: "Empresa não encontrada." };
    const novo = calcularNovoTeste(alvo.trial, o.dias, agora);
    if (!novo.ok) return novo;
    await tx.update(empresas).set({ trialUntil: new Date(novo.para) }).where(eq(empresas.id, empresaId));
    const nome = alvo.fantasia || alvo.nome;
    await tx.insert(plataformaEventos).values({
      empresaId,
      tipo: "prorrogacao",
      texto: motivo.motivo,
      autorId: autor.id,
      autorNome: autor.nome.slice(0, 120),
      dados: { de: novo.de, para: novo.para, dias: novo.dias },
    });
    await auditar(autor, "plataforma.prorrogar_teste", empresaId, nome, `Prorrogou o teste de ${nome} em ${novo.dias} dia(s) — ${motivo.motivo}`, { motivo: motivo.motivo, de: novo.de, para: novo.para, dias: novo.dias }, tx);
    return { ok: true, aviso: `Teste de ${nome} prorrogado em ${novo.dias} dia(s).` };
  });
}

/** Concede (data final) ou remove (ate nulo) a cortesia. Motivo obrigatório; auditado. Cortesia vigente tira a empresa do modo demonstração. */
export async function definirCortesiaEmpresa(autor: AutorGestao, empresaId: string, bruto: unknown, hoje = hojeISO()): Promise<ResultadoGestao> {
  const v = validarCortesia(bruto, hoje);
  if (!v.ok) return v;
  return db.transaction(async (tx): Promise<ResultadoGestao> => {
    const [alvo] = await tx.select({ id: empresas.id, nome: empresas.nome, fantasia: empresas.nomeFantasia }).from(empresas).where(eq(empresas.id, empresaId)).for("update").limit(1);
    if (!alvo) return { ok: false, erro: "Empresa não encontrada." };
    const nome = alvo.fantasia || alvo.nome;
    await tx
      .insert(plataformaEmpresas)
      .values({ empresaId, cortesiaAte: v.ate, cortesiaMotivo: v.ate ? v.motivo : "", atualizadoPor: autor.nome.slice(0, 120) })
      .onConflictDoUpdate({
        target: plataformaEmpresas.empresaId,
        set: { cortesiaAte: v.ate, cortesiaMotivo: v.ate ? v.motivo : "", atualizadoEm: new Date(), atualizadoPor: autor.nome.slice(0, 120) },
      });
    await tx.insert(plataformaEventos).values({
      empresaId,
      tipo: "cortesia",
      texto: v.motivo,
      autorId: autor.id,
      autorNome: autor.nome.slice(0, 120),
      dados: { ate: v.ate },
    });
    await auditar(
      autor,
      v.ate ? "plataforma.cortesia" : "plataforma.cortesia_remover",
      empresaId,
      nome,
      v.ate ? `Concedeu cortesia a ${nome} até ${v.ate} — ${v.motivo}` : `Removeu a cortesia de ${nome} — ${v.motivo}`,
      { motivo: v.motivo, ate: v.ate },
      tx,
    );
    return { ok: true, aviso: v.ate ? `Cortesia concedida a ${nome} até ${v.ate}.` : `Cortesia de ${nome} removida.` };
  });
}

/** Responsável e etiquetas internas. Só registra na linha do tempo quando algo mudou. */
export async function atualizarEtiquetasResponsavel(autor: AutorGestao, empresaId: string, bruto: unknown): Promise<ResultadoGestao> {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as { etiquetas?: unknown; responsavel?: unknown };
  const etiquetas = sanitizarEtiquetas(o.etiquetas);
  const responsavel = sanitizarResponsavel(o.responsavel);
  if (!(await nomeDaEmpresa(empresaId))) return { ok: false, erro: "Empresa não encontrada." };
  return db.transaction(async (tx): Promise<ResultadoGestao> => {
    const [antes] = await tx.select().from(plataformaEmpresas).where(eq(plataformaEmpresas.empresaId, empresaId)).for("update").limit(1);
    const etiquetasAntes = Array.isArray(antes?.etiquetas) ? antes.etiquetas.map(String) : [];
    const responsavelAntes = antes?.responsavelNome ?? "";
    await tx
      .insert(plataformaEmpresas)
      .values({ empresaId, etiquetas, responsavelNome: responsavel, atualizadoPor: autor.nome.slice(0, 120) })
      .onConflictDoUpdate({ target: plataformaEmpresas.empresaId, set: { etiquetas, responsavelNome: responsavel, atualizadoEm: new Date(), atualizadoPor: autor.nome.slice(0, 120) } });
    const mudou = JSON.stringify(etiquetasAntes) !== JSON.stringify(etiquetas) || responsavelAntes !== responsavel;
    if (mudou) {
      await tx.insert(plataformaEventos).values({
        empresaId,
        tipo: "etiqueta",
        texto: `Responsável: ${responsavel || "—"} · Etiquetas: ${etiquetas.join(", ") || "—"}`.slice(0, 400),
        autorId: autor.id,
        autorNome: autor.nome.slice(0, 120),
        dados: { antes: { responsavel: responsavelAntes, etiquetas: etiquetasAntes }, depois: { responsavel, etiquetas } },
      });
    }
    return { ok: true, aviso: mudou ? "Responsável e etiquetas atualizados." : "Nada mudou." };
  });
}

/* ------------------------------------------------------------------ retrato diário do MRR */

export type EntradaRetrato = { mrr: number; ativas: number; empresas: number; vencido: number; faturasVencidas: number };

/** Grava (ou atualiza) o retrato do dia. Idempotente: no máximo uma linha por dia. */
export async function registrarRetratoMrr(r: EntradaRetrato, hoje = hojeISO()): Promise<void> {
  await db
    .insert(plataformaMrrDia)
    .values({ dia: hoje, mrr: r.mrr, assinaturasAtivas: r.ativas, empresas: r.empresas, valorVencido: r.vencido, faturasVencidas: r.faturasVencidas })
    .onConflictDoUpdate({
      target: plataformaMrrDia.dia,
      set: { mrr: r.mrr, assinaturasAtivas: r.ativas, empresas: r.empresas, valorVencido: r.vencido, faturasVencidas: r.faturasVencidas, atualizadoEm: new Date() },
    });
}

export async function listarHistoricoMrr(dias = 90, hoje = hojeISO()): Promise<RetratoMrr[]> {
  const [a, m, d] = hoje.split("-").map(Number);
  const inicio = new Date(Date.UTC(a, m - 1, d - Math.min(Math.max(dias, 1), 730))).toISOString().slice(0, 10);
  const linhas = await db.select().from(plataformaMrrDia).where(gte(plataformaMrrDia.dia, inicio)).orderBy(asc(plataformaMrrDia.dia));
  return linhas.map((l) => ({ dia: l.dia, mrr: Number(l.mrr) || 0, ativas: Number(l.assinaturasAtivas) || 0, vencido: Number(l.valorVencido) || 0 }));
}

