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
import { and, desc, eq, gte, inArray, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { assinaturaFaturas, assinaturas, auditorias, empresas, eventosFiscais, usuarios } from "@/db/schema";
import { planoById } from "@/lib/dominio";
import {
  calcularAging,
  calcularFinanceiro,
  classificarDemonstracao,
  diasAte,
  diasDeAtraso,
  distribuicaoPorPlano,
  faturaAVencer,
  faturaEmAtraso,
  bloqueioVigente,
  hojeISO,
  lerBloqueio,
  listarAtrasos,
  montarAgendamento,
  montarBloqueio,
  montarFila,
  novasPorMes,
  parseDataFlex,
  podeBloquear,
  podeDesbloquear,
  receitaPorMes,
  validarAgendamento,
  situacaoEmpresa,
  type RetratoMrr,
  valorMensal,
  type AssinaturaFin,
  type BloqueioEmpresa,
  type EventoBloqueio,
  type ModoBloqueio,
  type FaixaAging,
  type FaturaFin,
  type ItemFila,
  type ResumoFinanceiro,
  type SituacaoEmpresa,
} from "@/lib/plataforma";
import { ehPerfilInterno } from "@/lib/permissoes";
import { registrarAuditoria } from "@/server/auditoria";
import { carregarSituacaoContratosPainel, listarContratosEmpresa, type ContratoDto } from "@/server/plataformaContratos";
import type { SituacaoContrato } from "@/lib/contratoDigital";
import { ATRIBUTOS_VAZIOS, carregarGestaoDoPainel, listarEventosEmpresa, listarHistoricoMrr, obterAtributos, registrarRetratoMrr, type AtributosComerciais, type EventoDto } from "@/server/plataformaGestaoCore";

export type BloqueioDto = {
  /** bloqueio em vigor AGORA (manual ou agendado que já chegou) */
  ativo: boolean;
  modo: ModoBloqueio;
  origem: "manual" | "agendado" | null;
  motivo: string;
  desde: string | null;
  porNome: string;
  desbloqueadoEm: string | null;
  historico: EventoBloqueio[];
  /** bloqueio programado ainda no futuro */
  agendado: { modo: ModoBloqueio; em: string; motivo: string; porNome: string } | null;
};

export type EmpresaPlataformaDto = {
  id: string;
  nome: string;
  razaoSocial: string;
  cnpj: string;
  uf: string;
  municipio: string;
  regime: string;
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
  telefone: string;
  email: string;
  emailCobranca: string;
  ultimaAtividade: string | null;
  vendas30d: number;
  docs30d: number;
  ambiente: string | null;
  certificadoValidade: string | null;
  certificadoDias: number | null;
  valorMensal: number;
  proximoVencimento: string | null;
  diasAtraso: number;
  valorEmAberto: number;
  proximaFatura: { vencimento: string; valor: number } | null;
  /** gestão interna (Etapa B) */
  responsavel: string;
  etiquetas: string[];
  cortesiaAte: string | null;
  cortesiaVigente: boolean;
  promessaAte: string | null;
  ultimoContato: string | null;
  /** contrato vigente (Etapa C); nulo quando quem consulta não tem `plataforma.contratos` */
  contrato: SituacaoContrato | null;
  contratoDias: number | null;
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

export type AuditoriaPlataformaDto = {
  id: string;
  quando: string | null;
  usuarioNome: string;
  usuarioPapel: string;
  acao: string;
  resumo: string;
  alvo: string;
  motivo: string;
};

export type PainelPlataformaDto = {
  geradoEm: string;
  hoje: string;
  resumo: ResumoFinanceiro;
  totais: { empresas: number; bloqueadas: number; demonstracao: number; emAtraso: number };
  aging: FaixaAging[];
  fila: ItemFila[];
  series: {
    receita: { mes: string; valor: number; qtd: number }[];
    novas: { mes: string; qtd: number }[];
    planos: { planoId: string; planoNome: string; qtd: number }[];
  };
  atrasos: AtrasoDto[];
  demonstracao: DemonstracaoDto[];
  empresas: EmpresaPlataformaDto[];
  auditoria: AuditoriaPlataformaDto[];
  /** retrato diário do MRR (últimos 90 dias) e etiquetas em uso */
  mrrHistorico: RetratoMrr[];
  etiquetasEmUso: string[];
};

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const maisRecente = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : a ?? b);

function bloqueioDto(fiscalBloqueio: unknown, agora: Date = new Date()): BloqueioDto {
  const b = lerBloqueio({ bloqueio: fiscalBloqueio });
  const v = bloqueioVigente(b, agora);
  const doAgendamento = v.origem === "agendado" && b.agendado;
  const pendente = b.agendado && !(v.origem === "agendado") && !(b.ativo && agora && hojeISO(agora) >= b.agendado.em) ? b.agendado : null;
  return {
    ativo: v.ativo,
    modo: v.modo,
    origem: v.origem,
    motivo: doAgendamento ? b.agendado!.motivo : b.motivo,
    desde: doAgendamento ? b.agendado!.em : b.desde,
    porNome: doAgendamento ? b.agendado!.porNome : b.porNome,
    desbloqueadoEm: b.desbloqueadoEm,
    historico: b.historico.slice(0, 5),
    agendado: pendente ? { modo: pendente.modo, em: pendente.em, motivo: pendente.motivo, porNome: pendente.porNome } : null,
  };
}

type UsoLinha = { empresa_id: string; vendas30: number; docs30: number; ultima: Date | string | null };
type LoginLinha = { empresa_id: string; ultimo: Date | string | null };

/** Auditoria das ações da plataforma (bloquear, desbloquear, exportar...). Cruza empresas de propósito: é a visão da equipe. */
export async function listarAuditoriaPlataforma(limite = 100): Promise<AuditoriaPlataformaDto[]> {
  const linhas = await db
    .select({
      id: auditorias.id,
      quando: auditorias.createdAt,
      usuarioNome: auditorias.usuarioNome,
      usuarioPapel: auditorias.usuarioPapel,
      acao: auditorias.acao,
      resumo: auditorias.resumo,
      alteracoes: auditorias.alteracoes,
    })
    .from(auditorias)
    .where(like(auditorias.acao, "plataforma.%"))
    .orderBy(desc(auditorias.createdAt))
    .limit(Math.min(Math.max(limite, 1), 300));
  return linhas.map((l) => {
    const alt = (l.alteracoes ?? {}) as Record<string, unknown>;
    return {
      id: l.id,
      quando: iso(l.quando),
      usuarioNome: l.usuarioNome,
      usuarioPapel: l.usuarioPapel,
      acao: l.acao,
      resumo: l.resumo,
      alvo: String(alt.empresaAlvo ?? ""),
      motivo: String(alt.motivo ?? ""),
    };
  });
}

/** Painel completo da plataforma (todas as empresas). Sem checagem de permissão — ver aviso do módulo. */
export async function carregarPainelPlataforma(empresaIdAtual: string, agora: Date = new Date(), opcoes: { contratos?: boolean } = {}): Promise<PainelPlataformaDto> {
  const hoje = hojeISO(agora);

  const [linhasEmpresas, linhasUsuarios, linhasAssinaturas, linhasFaturas, uso, logins, pagas, auditoria, gestao, contratos] = await Promise.all([
    db
      .select({
        id: empresas.id,
        nome: empresas.nome,
        nomeFantasia: empresas.nomeFantasia,
        cnpj: empresas.cnpj,
        uf: empresas.uf,
        municipio: empresas.municipio,
        regime: empresas.regime,
        telefone: empresas.telefone,
        email: empresas.email,
        plano: empresas.plano,
        trialUntil: empresas.trialUntil,
        createdAt: empresas.createdAt,
        // somente chaves pontuais do JSON fiscal: CSC, certificado e DF-e nunca saem do banco para esta tela
        bloqueio: sql<unknown>`${empresas.fiscal} -> 'bloqueio'`,
        ambiente: sql<string | null>`${empresas.fiscal} ->> 'ambiente'`,
        certificadoValidade: sql<string | null>`${empresas.fiscal} ->> 'certificadoValidade'`,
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
        emailCobranca: assinaturas.emailCobranca,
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
    // uso dos últimos 90 dias (limita o custo da varredura em bases grandes)
    db.execute<UsoLinha>(sql`
      select empresa_id,
             (count(*) filter (where data >= now() - interval '30 days'))::int as vendas30,
             (count(*) filter (where data >= now() - interval '30 days' and tipo = 'fiscal' and status = 'faturado'))::int as docs30,
             max(data) as ultima
      from nk_venda
      where data >= now() - interval '90 days'
      group by empresa_id`),
    db.execute<LoginLinha>(sql`
      select empresa_id, max(created_at) as ultimo
      from nk_auditoria
      where acao = 'auth.login'
      group by empresa_id`),
    db
      .select({ valor: assinaturaFaturas.valor, pagoEm: assinaturaFaturas.pagoEm })
      .from(assinaturaFaturas)
      .where(and(eq(assinaturaFaturas.status, "paga"), gte(assinaturaFaturas.pagoEm, sql`now() - interval '13 months'`))),
    listarAuditoriaPlataforma(100),
    carregarGestaoDoPainel(hoje),
    opcoes.contratos ? carregarSituacaoContratosPainel(hoje) : Promise.resolve(new Map<string, { situacao: SituacaoContrato; dias: number | null }>()),
  ]);

  const assin: AssinaturaFin[] = linhasAssinaturas.map((a) => ({
    id: a.id,
    empresaId: a.empresaId,
    status: a.status,
    ciclo: a.ciclo,
    valorCiclo: Number(a.valorCiclo) || 0,
    planoId: a.planoId,
    proximoVencimento: a.proximoVencimento,
  }));
  const faturas: FaturaFin[] = linhasFaturas.map((f) => ({ ...f, valor: Number(f.valor) || 0 }));
  const qtdUsuarios = new Map(linhasUsuarios.map((u) => [u.empresaId, Number(u.n) || 0]));
  const usoPorEmpresa = new Map(uso.rows.map((u) => [u.empresa_id, u]));
  const loginPorEmpresa = new Map(logins.rows.map((l) => [l.empresa_id, iso(l.ultimo)]));

  const resumo = calcularFinanceiro(assin, faturas, hoje);
  const atrasosPuros = listarAtrasos(faturas, hoje);
  const aging = calcularAging(faturas, hoje);
  const emCortesia = new Set([...gestao.atributos.entries()].filter(([, a]) => a.cortesiaVigente).map(([id]) => id));
  const demoPuras = classificarDemonstracao(
    linhasEmpresas.map((e) => ({ id: e.id, plano: e.plano, trialUntil: iso(e.trialUntil) })),
    assin,
    emCortesia,
  );

  const ultimoStatus = new Map<string, string>();
  const ativaDaEmpresa = new Map<string, AssinaturaFin>();
  const emailCobranca = new Map<string, string>();
  for (const a of linhasAssinaturas) {
    if (!ultimoStatus.has(a.empresaId)) ultimoStatus.set(a.empresaId, a.status);
    if (!emailCobranca.has(a.empresaId) && a.emailCobranca) emailCobranca.set(a.empresaId, a.emailCobranca);
  }
  for (const a of assin) if (a.status === "ativa" && !ativaDaEmpresa.has(a.empresaId)) ativaDaEmpresa.set(a.empresaId, a);
  const atrasoPorEmpresa = new Map<string, { dias: number; valor: number }>();
  for (const a of atrasosPuros) {
    const atual = atrasoPorEmpresa.get(a.empresaId) ?? { dias: 0, valor: 0 };
    atual.dias = Math.max(atual.dias, a.diasAtraso);
    atual.valor += a.valorEmAberto;
    atrasoPorEmpresa.set(a.empresaId, atual);
  }
  const proximaPorEmpresa = new Map<string, { vencimento: string; valor: number }>();
  for (const f of faturas) {
    if (!faturaAVencer(f, hoje)) continue;
    const atual = proximaPorEmpresa.get(f.empresaId);
    if (!atual || f.vencimento < atual.vencimento) proximaPorEmpresa.set(f.empresaId, { vencimento: f.vencimento, valor: f.valor });
  }
  const emDemo = new Set(demoPuras.map((d) => d.empresaId));
  const comAtiva = new Set(ativaDaEmpresa.keys());

  const listaEmpresas: EmpresaPlataformaDto[] = linhasEmpresas.map((e) => {
    const cfg = planoById(e.plano);
    const bloqueio = bloqueioDto(e.bloqueio, agora);
    const u = usoPorEmpresa.get(e.id);
    const atraso = atrasoPorEmpresa.get(e.id);
    const ativa = ativaDaEmpresa.get(e.id);
    const certValidade = parseDataFlex(e.certificadoValidade);
    const proxima = proximaPorEmpresa.get(e.id) ?? null;
    const attr = gestao.atributos.get(e.id) ?? ATRIBUTOS_VAZIOS;
    const ctr = opcoes.contratos ? contratos.get(e.id) ?? { situacao: "nenhum" as SituacaoContrato, dias: null } : null;
    return {
      id: e.id,
      nome: e.nomeFantasia || e.nome,
      razaoSocial: e.nome,
      cnpj: e.cnpj,
      uf: e.uf,
      municipio: e.municipio ?? "",
      regime: e.regime,
      planoId: cfg.id,
      planoNome: cfg.nome,
      preco: cfg.preco,
      criadoEm: iso(e.createdAt),
      trialAte: iso(e.trialUntil),
      usuarios: qtdUsuarios.get(e.id) ?? 0,
      assinaturaStatus: ultimoStatus.get(e.id) ?? "nenhuma",
      situacao: situacaoEmpresa({
        bloqueada: bloqueio.ativo,
        emAtraso: atrasoPorEmpresa.has(e.id),
        demonstracao: emDemo.has(e.id),
        temAssinaturaAtiva: comAtiva.has(e.id),
        cortesia: attr.cortesiaVigente,
      }),
      bloqueio,
      propria: e.id === empresaIdAtual,
      telefone: e.telefone ?? "",
      email: e.email ?? "",
      emailCobranca: emailCobranca.get(e.id) ?? "",
      ultimaAtividade: maisRecente(iso(u?.ultima), loginPorEmpresa.get(e.id) ?? null),
      vendas30d: Number(u?.vendas30) || 0,
      docs30d: Number(u?.docs30) || 0,
      ambiente: e.ambiente === "1" || e.ambiente === "2" ? e.ambiente : null,
      certificadoValidade: certValidade,
      certificadoDias: diasAte(certValidade, hoje),
      valorMensal: ativa ? valorMensal(ativa.valorCiclo, ativa.ciclo) : 0,
      proximoVencimento: ativa?.proximoVencimento ?? null,
      diasAtraso: atraso?.dias ?? 0,
      valorEmAberto: r2(atraso?.valor ?? 0),
      proximaFatura: proxima,
      responsavel: attr.responsavel,
      etiquetas: attr.etiquetas,
      cortesiaAte: attr.cortesiaAte,
      cortesiaVigente: attr.cortesiaVigente,
      promessaAte: gestao.promessa.get(e.id) ?? null,
      ultimoContato: gestao.ultimoContato.get(e.id) ?? null,
      contrato: ctr ? ctr.situacao : null,
      contratoDias: ctr ? ctr.dias : null,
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
      empresaNome: e?.nome ?? "Empresa",
      cnpj: e?.cnpj ?? "",
      planoNome: d.planoNome,
      preco: d.preco,
      trialAte: d.trialUntil,
      assinaturaStatus: d.assinaturaStatus,
      bloqueada: e?.bloqueio.ativo ?? false,
    };
  });

  const fila = montarFila(
    listaEmpresas.map((e) => ({
      id: e.id,
      nome: e.nome,
      propria: e.propria,
      bloqueada: e.bloqueio.ativo,
      bloqueadaDesde: e.bloqueio.desde,
      diasAtraso: e.diasAtraso,
      valorEmAberto: e.valorEmAberto,
      promessaAte: e.promessaAte,
      cortesiaAte: e.cortesiaVigente ? e.cortesiaAte : null,
      ultimoContato: e.ultimoContato,
      contratoSituacao: e.contrato,
      contratoDias: e.contratoDias,
      trialAte: e.trialAte,
      planoPago: e.preco > 0,
      temAssinaturaAtiva: comAtiva.has(e.id),
      proximaFatura: e.proximaFatura,
      certificadoValidade: e.certificadoValidade,
      ultimaAtividade: e.ultimaAtividade,
      criadaEm: e.criadoEm,
    })),
    hoje,
    agora,
  );

  // retrato diário do MRR (idempotente); falha aqui nunca derruba o painel
  await registrarRetratoMrr({ mrr: resumo.mrr, ativas: resumo.assinaturasAtivas, empresas: listaEmpresas.length, vencido: resumo.valorVencido, faturasVencidas: resumo.faturasVencidas }, hoje).catch(() => undefined);
  const mrrHistorico = await listarHistoricoMrr(90, hoje).catch(() => [] as RetratoMrr[]);

  return {
    geradoEm: agora.toISOString(),
    hoje,
    resumo,
    totais: {
      empresas: listaEmpresas.length,
      bloqueadas: listaEmpresas.filter((e) => e.bloqueio.ativo).length,
      demonstracao: demonstracao.length,
      emAtraso: atrasoPorEmpresa.size,
    },
    aging,
    fila,
    series: {
      receita: receitaPorMes(
        pagas.filter((p) => p.pagoEm).map((p) => ({ valor: Number(p.valor) || 0, pagoEm: new Date(p.pagoEm as Date).toISOString() })),
        hoje,
        12,
      ),
      novas: novasPorMes(listaEmpresas.map((e) => e.criadoEm), hoje, 12),
      planos: distribuicaoPorPlano(listaEmpresas.map((e) => ({ planoId: e.planoId, planoNome: e.planoNome }))),
    },
    atrasos,
    demonstracao,
    empresas: listaEmpresas,
    auditoria,
    mrrHistorico,
    etiquetasEmUso: [...new Set(listaEmpresas.flatMap((e) => e.etiquetas))].sort(),
  };
}

/* ------------------------------------------------------------------ ficha da empresa */

export type FichaFaturaDto = {
  id: string;
  numero: number;
  competencia: string;
  valor: number;
  status: string;
  vencimento: string;
  pagoEm: string | null;
  formaPagamento: string;
  diasAtraso: number;
  emAtraso: boolean;
  checkoutUrl: string;
  pixPayload: string;
  linhaDigitavel: string;
};

export type FichaUsuarioDto = { id: string; nome: string; email: string; papel: string; ativo: boolean; ultimoAcesso: string | null };

export type FichaEmpresaDto = {
  empresa: EmpresaPlataformaDto;
  assinaturas: { id: string; planoId: string; ciclo: string; formaPagamento: string; valorCiclo: number; status: string; gateway: string; proximoVencimento: string; cancelarAoFimDoCiclo: boolean; emailCobranca: string }[];
  faturas: FichaFaturaDto[];
  usuarios: FichaUsuarioDto[];
  uso: { produtos: number; vendas30d: number; docs30d: number; ultimaVenda: string | null; ultimoLogin: string | null };
  saude: {
    ambiente: string | null;
    certificadoNome: string;
    certificadoValidade: string | null;
    certificadoDias: number | null;
    dfeAtivo: boolean;
    dfeUltimaConsultaEm: string | null;
    eventosFiscais: { tipo: string; descricao: string; quando: string | null }[];
  };
  /** gestão interna (Etapa B) */
  atributos: AtributosComerciais;
  linhaDoTempo: EventoDto[];
  /** contratos da empresa (Etapa C); nulo quando quem consulta não tem `plataforma.contratos` */
  contratos: ContratoDto[] | null;
};

/** Ficha de UMA empresa para a equipe da plataforma. Lê só campos pontuais do JSON fiscal. Sem senha, CSC ou certificado. */
export async function carregarFichaEmpresa(empresaId: string, empresaIdAtual: string, agora: Date = new Date(), opcoes: { contratos?: boolean } = {}): Promise<FichaEmpresaDto | null> {
  const painel = await carregarPainelPlataforma(empresaIdAtual, agora, opcoes);
  const empresa = painel.empresas.find((e) => e.id === empresaId);
  if (!empresa) return null;
  const hoje = painel.hoje;

  const [dadosFiscais, listaAssin, listaFat, listaUsu, acessos, usoRow, produtosRow, eventos, atributos, linhaDoTempo, contratosEmpresa] = await Promise.all([
    db
      .select({
        certificadoNome: sql<string | null>`${empresas.fiscal} ->> 'certificadoNome'`,
        dfeAtivo: sql<string | null>`${empresas.fiscal} ->> 'dfeAtivo'`,
        dfeUltimaConsultaEm: sql<string | null>`${empresas.fiscal} ->> 'dfeUltimaConsultaEm'`,
      })
      .from(empresas)
      .where(eq(empresas.id, empresaId))
      .limit(1),
    db
      .select({
        id: assinaturas.id,
        planoId: assinaturas.planoId,
        ciclo: assinaturas.ciclo,
        formaPagamento: assinaturas.formaPagamento,
        valorCiclo: assinaturas.valorCiclo,
        status: assinaturas.status,
        gateway: assinaturas.gateway,
        proximoVencimento: assinaturas.proximoVencimento,
        cancelarAoFimDoCiclo: assinaturas.cancelarAoFimDoCiclo,
        emailCobranca: assinaturas.emailCobranca,
      })
      .from(assinaturas)
      .where(eq(assinaturas.empresaId, empresaId))
      .orderBy(desc(assinaturas.createdAt))
      .limit(5),
    db
      .select({
        id: assinaturaFaturas.id,
        numero: assinaturaFaturas.numero,
        competencia: assinaturaFaturas.competencia,
        valor: assinaturaFaturas.valor,
        status: assinaturaFaturas.status,
        vencimento: assinaturaFaturas.vencimento,
        pagoEm: assinaturaFaturas.pagoEm,
        formaPagamento: assinaturaFaturas.formaPagamento,
        checkoutUrl: assinaturaFaturas.checkoutUrl,
        pixPayload: assinaturaFaturas.pixPayload,
        linhaDigitavel: assinaturaFaturas.linhaDigitavel,
      })
      .from(assinaturaFaturas)
      .where(eq(assinaturaFaturas.empresaId, empresaId))
      .orderBy(desc(assinaturaFaturas.vencimento))
      .limit(24),
    db
      .select({ id: usuarios.id, nome: usuarios.nome, email: usuarios.email, papel: usuarios.papel, ativo: usuarios.ativo })
      .from(usuarios)
      .where(eq(usuarios.empresaId, empresaId))
      .orderBy(usuarios.nome),
    db.execute<{ usuario_id: string; ultimo: Date | string | null }>(sql`
      select usuario_id, max(created_at) as ultimo
      from nk_auditoria
      where empresa_id = ${empresaId} and acao = 'auth.login' and usuario_id is not null
      group by usuario_id`),
    db.execute<{ vendas30: number; docs30: number; ultima: Date | string | null }>(sql`
      select (count(*) filter (where data >= now() - interval '30 days'))::int as vendas30,
             (count(*) filter (where data >= now() - interval '30 days' and tipo = 'fiscal' and status = 'faturado'))::int as docs30,
             max(data) as ultima
      from nk_venda
      where empresa_id = ${empresaId} and data >= now() - interval '90 days'`),
    db.execute<{ n: number }>(sql`select count(*)::int as n from nk_produto where empresa_id = ${empresaId}`),
    db
      .select({ tipo: eventosFiscais.tipo, descricao: eventosFiscais.descricao, quando: eventosFiscais.createdAt })
      .from(eventosFiscais)
      .where(eq(eventosFiscais.empresaId, empresaId))
      .orderBy(desc(eventosFiscais.createdAt))
      .limit(6),
    obterAtributos(empresaId, hoje),
    listarEventosEmpresa(empresaId, 60),
    opcoes.contratos ? listarContratosEmpresa(empresaId) : Promise.resolve(null),
  ]);

  const acessoPorUsuario = new Map(acessos.rows.map((a) => [a.usuario_id, iso(a.ultimo)]));
  const fiscal = dadosFiscais[0];
  const uso = usoRow.rows[0];
  const ultimoLogin = [...acessoPorUsuario.values()].reduce<string | null>((m, v) => maisRecente(m, v), null);

  return {
    empresa,
    assinaturas: listaAssin.map((a) => ({ ...a, valorCiclo: Number(a.valorCiclo) || 0, gateway: a.gateway })),
    faturas: listaFat.map((f) => {
      const dias = diasDeAtraso(f.vencimento, hoje);
      const emAtraso = faturaEmAtraso(f, hoje);
      const aberta = f.status === "pendente" || f.status === "vencida";
      return {
        id: f.id,
        numero: f.numero,
        competencia: f.competencia,
        valor: Number(f.valor) || 0,
        status: f.status,
        vencimento: f.vencimento,
        pagoEm: iso(f.pagoEm),
        formaPagamento: f.formaPagamento,
        diasAtraso: emAtraso ? Math.max(1, dias) : 0,
        emAtraso,
        checkoutUrl: aberta && /^https:\/\//i.test(String(f.checkoutUrl ?? "")) ? String(f.checkoutUrl) : "",
        pixPayload: aberta ? String(f.pixPayload ?? "") : "",
        linhaDigitavel: aberta ? String(f.linhaDigitavel ?? "") : "",
      };
    }),
    usuarios: listaUsu.map((u) => ({
      id: u.id,
      nome: u.nome,
      email: u.email,
      papel: u.papel,
      ativo: u.ativo !== false,
      ultimoAcesso: acessoPorUsuario.get(u.id) ?? null,
    })),
    uso: {
      produtos: Number(produtosRow.rows[0]?.n) || 0,
      vendas30d: Number(uso?.vendas30) || 0,
      docs30d: Number(uso?.docs30) || 0,
      ultimaVenda: iso(uso?.ultima),
      ultimoLogin,
    },
    saude: {
      ambiente: empresa.ambiente,
      certificadoNome: fiscal?.certificadoNome ?? "",
      certificadoValidade: empresa.certificadoValidade,
      certificadoDias: empresa.certificadoDias,
      dfeAtivo: fiscal?.dfeAtivo !== "false" && fiscal?.dfeAtivo !== null,
      dfeUltimaConsultaEm: fiscal?.dfeUltimaConsultaEm ?? null,
      eventosFiscais: eventos.map((e) => ({ tipo: e.tipo, descricao: String(e.descricao ?? "").slice(0, 200), quando: iso(e.quando) })),
    },
    atributos,
    linhaDoTempo,
    contratos: contratosEmpresa,
  };
}

export type AutorPlataforma = { id: string; nome: string; papel: string; empresaId: string };
export type AcaoBloqueio = "bloquear" | "desbloquear" | "agendar" | "cancelar_agendamento";
export type ResultadoBloqueio =
  | { ok: true; bloqueado: boolean; agendado: boolean; modo: ModoBloqueio; empresaNome: string }
  | { ok: false; erro: string };

const ACAO_AUDITORIA: Record<AcaoBloqueio, string> = {
  bloquear: "plataforma.bloquear",
  desbloquear: "plataforma.desbloquear",
  agendar: "plataforma.agendar_bloqueio",
  cancelar_agendamento: "plataforma.cancelar_agendamento",
};
const VERBO: Record<AcaoBloqueio, string> = { bloquear: "Bloqueou", desbloquear: "Desbloqueou", agendar: "Agendou o bloqueio de", cancelar_agendamento: "Cancelou o agendamento de bloqueio de" };

/**
 * Bloqueia/desbloqueia/agenda uma empresa por falta de pagamento, em UMA transação: lock da linha, `jsonb_set` só em
 * `fiscal.bloqueio` e auditoria. Modo `total` fecha painel e PDV; `leitura` mantém consulta e exportação. A auditoria vai
 * para a empresa-sede do autor (invisível ao contratante), com o motivo, a empresa-alvo e o autor. Motivo já validado.
 */
export async function alterarBloqueioEmpresa(params: {
  autor: AutorPlataforma;
  empresaAlvoId: string;
  acao: AcaoBloqueio;
  motivo: string;
  modo?: ModoBloqueio;
  agendarPara?: string;
}): Promise<ResultadoBloqueio> {
  const { autor, empresaAlvoId, acao, motivo } = params;
  const modo: ModoBloqueio = params.modo === "leitura" ? "leitura" : "total";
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

    const agora = new Date();
    const atual = lerBloqueio({ bloqueio: alvo.bloqueio });
    const mudanca = { motivo, porNome: autor.nome, porUsuarioId: autor.id, agora };
    let novo: BloqueioEmpresa;
    if (acao === "bloquear") {
      if (!podeBloquear(atual, modo)) return { ok: false, erro: "Esta empresa já está bloqueada." };
      novo = montarBloqueio(atual, "bloquear", { ...mudanca, modo });
    } else if (acao === "desbloquear") {
      if (!podeDesbloquear(atual, agora)) return { ok: false, erro: "Esta empresa não está bloqueada." };
      novo = montarBloqueio(atual, "desbloquear", mudanca);
    } else if (acao === "agendar") {
      if (atual.ativo && atual.modo === "total") return { ok: false, erro: "Esta empresa já está com bloqueio total." };
      const v = validarAgendamento(params.agendarPara, hojeISO(agora));
      if (!v.ok) return v;
      novo = montarAgendamento(atual, "agendar", { ...mudanca, modo, em: v.em });
    } else {
      if (!atual.agendado) return { ok: false, erro: "Não há bloqueio agendado para esta empresa." };
      novo = montarAgendamento(atual, "cancelar", mudanca);
    }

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
        acao: ACAO_AUDITORIA[acao],
        entidade: "empresa",
        registroId: alvo.id,
        resumo: `${VERBO[acao]} ${nomeEmpresa} (${alvo.cnpj})${acao === "bloquear" || acao === "agendar" ? ` em modo ${modo === "leitura" ? "somente leitura" : "total"}` : ""}${acao === "agendar" ? ` a partir de ${params.agendarPara}` : ""} — ${motivo}`.slice(0, 400),
        alteracoes: {
          empresaAlvoId: alvo.id,
          empresaAlvo: nomeEmpresa,
          cnpj: alvo.cnpj,
          motivo,
          modo,
          agendarPara: acao === "agendar" ? novo.agendado?.em ?? null : null,
          antes: { ativo: atual.ativo, modo: atual.modo, agendado: atual.agendado?.em ?? null },
          depois: { ativo: novo.ativo, modo: novo.modo, agendado: novo.agendado?.em ?? null },
        },
      },
      tx,
    );
    return { ok: true, bloqueado: novo.ativo, agendado: Boolean(novo.agendado), modo: novo.modo, empresaNome: nomeEmpresa };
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
