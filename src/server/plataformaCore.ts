/**
 * NKWAY — Núcleo server-side da área técnica da plataforma.
 *
 * ATENÇÃO: estas funções leem TODAS as empresas (visão da equipe da plataforma) e NÃO checam permissão.
 * Quem chama é responsável por `exigirPlataforma()` / `contexto().plataforma` — páginas e ações de
 * `/plataforma` já fazem isso. Nunca importe este módulo de rotas do contratante.
 *
 * Bloqueio: gravado em `nk_empresa.fiscal.bloqueio` (JSONB existente) com `jsonb_set` — só essa chave é
 * tocada, sem migração e sem DDL. Nenhum dado do cliente é apagado.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { assinaturaFaturas, assinaturas, empresas, usuarios } from "@/db/schema";
import { planoById } from "@/lib/dominio";
import {
  calcularFinanceiro,
  classificarDemonstracao,
  hojeISO,
  lerBloqueio,
  listarAtrasos,
  montarBloqueio,
  podeBloquear,
  podeDesbloquear,
  situacaoEmpresa,
  type AssinaturaFin,
  type EventoBloqueio,
  type FaturaFin,
  type ResumoFinanceiro,
  type SituacaoEmpresa,
} from "@/lib/plataforma";
import { ehPerfilInterno } from "@/lib/permissoes";
import { registrarAuditoria } from "@/server/auditoria";

export type BloqueioDto = {
  ativo: boolean;
  motivo: string;
  desde: string | null;
  porNome: string;
  desbloqueadoEm: string | null;
  historico: EventoBloqueio[];
};

export type EmpresaPlataformaDto = {
  id: string;
  nome: string;
  cnpj: string;
  uf: string;
  planoId: string;
  planoNome: string;
  preco: number;
  criadoEm: string | null;
  trialAte: string | null;
  usuarios: number;
  assinaturaStatus: string;
  situacao: SituacaoEmpresa;
  bloqueio: BloqueioDto;
  /** empresa-sede de quem está logado: não pode ser bloqueada */
  propria: boolean;
};

export type AtrasoDto = {
  empresaId: string;
  empresaNome: string;
  cnpj: string;
  planoNome: string;
  assinaturaStatus: string;
  vencimento: string;
  diasAtraso: number;
  valorEmAberto: number;
  faturas: number;
  bloqueada: boolean;
};

export type DemonstracaoDto = {
  empresaId: string;
  empresaNome: string;
  cnpj: string;
  planoNome: string;
  preco: number;
  trialAte: string | null;
  assinaturaStatus: string;
  bloqueada: boolean;
};

export type PainelPlataformaDto = {
  geradoEm: string;
  hoje: string;
  resumo: ResumoFinanceiro;
  totais: { empresas: number; bloqueadas: number; demonstracao: number; emAtraso: number };
  atrasos: AtrasoDto[];
  demonstracao: DemonstracaoDto[];
  empresas: EmpresaPlataformaDto[];
};

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

function bloqueioDto(fiscalBloqueio: unknown): BloqueioDto {
  const b = lerBloqueio({ bloqueio: fiscalBloqueio });
  return {
    ativo: b.ativo,
    motivo: b.motivo,
    desde: b.desde,
    porNome: b.porNome,
    desbloqueadoEm: b.desbloqueadoEm,
    historico: b.historico.slice(0, 5),
  };
}

/** Painel completo da plataforma (todas as empresas). Sem checagem de permissão — ver aviso do módulo. */
export async function carregarPainelPlataforma(empresaIdAtual: string, agora: Date = new Date()): Promise<PainelPlataformaDto> {
  const hoje = hojeISO(agora);

  const [linhasEmpresas, linhasUsuarios, linhasAssinaturas, linhasFaturas] = await Promise.all([
    db
      .select({
        id: empresas.id,
        nome: empresas.nome,
        nomeFantasia: empresas.nomeFantasia,
        cnpj: empresas.cnpj,
        uf: empresas.uf,
        plano: empresas.plano,
        trialUntil: empresas.trialUntil,
        createdAt: empresas.createdAt,
        // somente a chave `bloqueio`: o JSON fiscal tem CSC/certificado e nunca sai do banco para esta tela
        bloqueio: sql<unknown>`${empresas.fiscal} -> 'bloqueio'`,
      })
      .from(empresas)
      .orderBy(empresas.nome),
    db
      .select({ empresaId: usuarios.empresaId, n: sql<number>`count(*)::int` })
      .from(usuarios)
      .where(eq(usuarios.ativo, true))
      .groupBy(usuarios.empresaId),
    db
      .select({
        id: assinaturas.id,
        empresaId: assinaturas.empresaId,
        status: assinaturas.status,
        ciclo: assinaturas.ciclo,
        valorCiclo: assinaturas.valorCiclo,
        planoId: assinaturas.planoId,
        proximoVencimento: assinaturas.proximoVencimento,
      })
      .from(assinaturas)
      .orderBy(desc(assinaturas.createdAt)),
    db
      .select({
        id: assinaturaFaturas.id,
        empresaId: assinaturaFaturas.empresaId,
        assinaturaId: assinaturaFaturas.assinaturaId,
        numero: assinaturaFaturas.numero,
        competencia: assinaturaFaturas.competencia,
        valor: assinaturaFaturas.valor,
        status: assinaturaFaturas.status,
        vencimento: assinaturaFaturas.vencimento,
      })
      .from(assinaturaFaturas)
      .where(inArray(assinaturaFaturas.status, ["pendente", "vencida"])),
  ]);

  const assin: AssinaturaFin[] = linhasAssinaturas.map((a) => ({ ...a, valorCiclo: Number(a.valorCiclo) || 0 }));
  const faturas: FaturaFin[] = linhasFaturas.map((f) => ({ ...f, valor: Number(f.valor) || 0 }));
  const qtdUsuarios = new Map(linhasUsuarios.map((u) => [u.empresaId, Number(u.n) || 0]));

  const resumo = calcularFinanceiro(assin, faturas, hoje);
  const atrasosPuros = listarAtrasos(faturas, hoje);
  const demoPuras = classificarDemonstracao(
    linhasEmpresas.map((e) => ({ id: e.id, plano: e.plano, trialUntil: iso(e.trialUntil) })),
    assin,
  );

  const porEmpresa = new Map(linhasEmpresas.map((e) => [e.id, e]));
  const ultimoStatus = new Map<string, string>();
  for (const a of assin) if (!ultimoStatus.has(a.empresaId)) ultimoStatus.set(a.empresaId, a.status);
  const comAtiva = new Set(assin.filter((a) => a.status === "ativa").map((a) => a.empresaId));
  const emAtraso = new Set(atrasosPuros.map((a) => a.empresaId));
  const emDemo = new Set(demoPuras.map((d) => d.empresaId));

  const listaEmpresas: EmpresaPlataformaDto[] = linhasEmpresas.map((e) => {
    const cfg = planoById(e.plano);
    const bloqueio = bloqueioDto(e.bloqueio);
    return {
      id: e.id,
      nome: e.nomeFantasia || e.nome,
      cnpj: e.cnpj,
      uf: e.uf,
      planoId: cfg.id,
      planoNome: cfg.nome,
      preco: cfg.preco,
      criadoEm: iso(e.createdAt),
      trialAte: iso(e.trialUntil),
      usuarios: qtdUsuarios.get(e.id) ?? 0,
      assinaturaStatus: ultimoStatus.get(e.id) ?? "nenhuma",
      situacao: situacaoEmpresa({
        bloqueada: bloqueio.ativo,
        emAtraso: emAtraso.has(e.id),
        demonstracao: emDemo.has(e.id),
        temAssinaturaAtiva: comAtiva.has(e.id),
      }),
      bloqueio,
      propria: e.id === empresaIdAtual,
    };
  });
  const dto = new Map(listaEmpresas.map((e) => [e.id, e]));

  const atrasos: AtrasoDto[] = atrasosPuros.map((a) => {
    const e = dto.get(a.empresaId);
    return {
      empresaId: a.empresaId,
      empresaNome: e?.nome ?? "Empresa removida",
      cnpj: e?.cnpj ?? "",
      planoNome: e?.planoNome ?? "—",
      assinaturaStatus: ultimoStatus.get(a.empresaId) ?? "nenhuma",
      vencimento: a.vencimento,
      diasAtraso: a.diasAtraso,
      valorEmAberto: a.valorEmAberto,
      faturas: a.faturas,
      bloqueada: e?.bloqueio.ativo ?? false,
    };
  });

  const demonstracao: DemonstracaoDto[] = demoPuras.map((d) => {
    const e = dto.get(d.empresaId);
    return {
      empresaId: d.empresaId,
      empresaNome: e?.nome ?? porEmpresa.get(d.empresaId)?.nome ?? "Empresa",
      cnpj: e?.cnpj ?? "",
      planoNome: d.planoNome,
      preco: d.preco,
      trialAte: d.trialUntil,
      assinaturaStatus: d.assinaturaStatus,
      bloqueada: e?.bloqueio.ativo ?? false,
    };
  });

  return {
    geradoEm: agora.toISOString(),
    hoje,
    resumo,
    totais: {
      empresas: listaEmpresas.length,
      bloqueadas: listaEmpresas.filter((e) => e.bloqueio.ativo).length,
      demonstracao: demonstracao.length,
      emAtraso: emAtraso.size,
    },
    atrasos,
    demonstracao,
    empresas: listaEmpresas,
  };
}

export type AutorPlataforma = { id: string; nome: string; papel: string; empresaId: string };
export type ResultadoBloqueio = { ok: true; bloqueado: boolean; empresaNome: string } | { ok: false; erro: string };

/**
 * Bloqueia/desbloqueia uma empresa por falta de pagamento, em UMA transação: lock da linha, `jsonb_set` só em
 * `fiscal.bloqueio` e auditoria. A auditoria vai para a empresa-sede do autor (invisível ao contratante), com o
 * motivo, a empresa-alvo e o autor (perfil "desenvolvedor"). Motivo já deve vir validado por `validarMotivoBloqueio`.
 */
export async function alterarBloqueioEmpresa(params: {
  autor: AutorPlataforma;
  empresaAlvoId: string;
  acao: "bloquear" | "desbloquear";
  motivo: string;
}): Promise<ResultadoBloqueio> {
  const { autor, empresaAlvoId, acao, motivo } = params;
  if (!ehPerfilInterno(autor.papel)) return { ok: false, erro: "Acesso negado." };
  if (empresaAlvoId === autor.empresaId) {
    return { ok: false, erro: "A empresa-sede da equipe técnica não pode ser bloqueada." };
  }

  return db.transaction(async (tx): Promise<ResultadoBloqueio> => {
    const [alvo] = await tx
      .select({
        id: empresas.id,
        nome: empresas.nome,
        nomeFantasia: empresas.nomeFantasia,
        cnpj: empresas.cnpj,
        bloqueio: sql<unknown>`${empresas.fiscal} -> 'bloqueio'`,
      })
      .from(empresas)
      .where(eq(empresas.id, empresaAlvoId))
      .for("update")
      .limit(1);
    if (!alvo) return { ok: false, erro: "Empresa não encontrada." };

    const atual = lerBloqueio({ bloqueio: alvo.bloqueio });
    if (acao === "bloquear" && !podeBloquear(atual)) return { ok: false, erro: "Esta empresa já está bloqueada." };
    if (acao === "desbloquear" && !podeDesbloquear(atual)) return { ok: false, erro: "Esta empresa não está bloqueada." };

    const novo = montarBloqueio(atual, acao, { motivo, porNome: autor.nome, porUsuarioId: autor.id, agora: new Date() });
    await tx.execute(
      sql`update nk_empresa
          set fiscal = jsonb_set(coalesce(fiscal, '{}'::jsonb), '{bloqueio}', ${JSON.stringify(novo)}::jsonb, true)
          where id = ${alvo.id}`,
    );

    const nomeEmpresa = alvo.nomeFantasia || alvo.nome;
    await registrarAuditoria(
      {
        empresaId: autor.empresaId,
        usuario: { id: autor.id, nome: autor.nome, papel: autor.papel },
        acao: acao === "bloquear" ? "plataforma.bloquear" : "plataforma.desbloquear",
        entidade: "empresa",
        registroId: alvo.id,
        resumo: `${acao === "bloquear" ? "Bloqueou" : "Desbloqueou"} ${nomeEmpresa} (${alvo.cnpj}) — ${motivo}`.slice(0, 400),
        alteracoes: {
          empresaAlvoId: alvo.id,
          empresaAlvo: nomeEmpresa,
          cnpj: alvo.cnpj,
          motivo,
          antes: { ativo: atual.ativo },
          depois: { ativo: novo.ativo },
        },
      },
      tx,
    );
    return { ok: true, bloqueado: novo.ativo, empresaNome: nomeEmpresa };
  });
}

/** Faturas em aberto da PRÓPRIA empresa (tela de bloqueio: o cliente precisa conseguir pagar). Sempre filtrado por empresa. */
export async function listarFaturasAbertasDaEmpresa(empresaId: string) {
  const linhas = await db
    .select({
      numero: assinaturaFaturas.numero,
      competencia: assinaturaFaturas.competencia,
      valor: assinaturaFaturas.valor,
      status: assinaturaFaturas.status,
      vencimento: assinaturaFaturas.vencimento,
      formaPagamento: assinaturaFaturas.formaPagamento,
      checkoutUrl: assinaturaFaturas.checkoutUrl,
      pixPayload: assinaturaFaturas.pixPayload,
      linhaDigitavel: assinaturaFaturas.linhaDigitavel,
    })
    .from(assinaturaFaturas)
    .where(and(eq(assinaturaFaturas.empresaId, empresaId), inArray(assinaturaFaturas.status, ["pendente", "vencida"])))
    .orderBy(assinaturaFaturas.vencimento)
    .limit(12);
  return linhas.map((f) => ({
    ...f,
    valor: Number(f.valor) || 0,
    checkoutUrl: /^https:\/\//i.test(String(f.checkoutUrl ?? "")) ? String(f.checkoutUrl) : "",
    pixPayload: String(f.pixPayload ?? ""),
    linhaDigitavel: String(f.linhaDigitavel ?? ""),
  }));
}
