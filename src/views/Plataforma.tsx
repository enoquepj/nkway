"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Abas, Badge, Button, Campo, Card, CardTitulo, FiltroMulti, FiltroTexto, Input, Kpi, Modal, Select, Vazio, useToast, cn } from "@/components/ui";
import { Tabela, type Coluna } from "@/components/Tabela";
import { dataBR, dataHoraBR, mascaraDocumento, moeda } from "@/lib/dominio";
import {
  FILTROS_VAZIOS,
  MOTIVO_BLOQUEIO_MAX,
  MOTIVO_BLOQUEIO_MIN,
  diasDesde,
  filtrarEmpresas,
  montarCsv,
  variacaoMrr,
  validarMotivoBloqueio,
  type FiltrosEmpresas,
} from "@/lib/plataforma";
import { agendarBloqueio, bloquearEmpresa, cancelarAgendamentoBloqueio, desbloquearEmpresa, registrarExportacaoPlataforma } from "@/server/acoes/plataforma";
import type { AtrasoDto, AuditoriaPlataformaDto, DemonstracaoDto, EmpresaPlataformaDto, PainelPlataformaDto } from "@/server/plataformaCore";
import { PlataformaFicha, type PermissoesPlataforma } from "./PlataformaFicha";
import { PlataformaPrecos } from "./PlataformaPrecos";
import { PlataformaReajustes } from "./PlataformaReajustes";
import type { PainelNegociacaoAssinaturas } from "@/server/assinaturaReajustes";
import type { HistoricoPrecoAssinatura } from "@/server/assinaturaPrecos";
import { PlataformaLote } from "./PlataformaLote";
import { Barras, ROTULO_FILA, SITUACAO, STATUS_ASSINATURA, baixarArquivo, mesCurto } from "./plataformaUi";

type AbaId = "geral" | "empresas" | "atrasos" | "auditoria" | "precos" | "reajustes";
type AcaoAlvo = "bloquear" | "desbloquear" | "cancelar_agendamento";
type Alvo = { id: string; nome: string; acao: AcaoAlvo; empresa: EmpresaPlataformaDto | null };

const TOM_GRAVIDADE = { alta: "erro", media: "alerta", baixa: "info" } as const;

export function PlataformaView({ painel, permissoes, precosAssinatura, negociacaoAssinaturas }: { painel: PainelPlataformaDto; permissoes: PermissoesPlataforma; precosAssinatura: HistoricoPrecoAssinatura[]; negociacaoAssinaturas: PainelNegociacaoAssinaturas }) {
  const router = useRouter();
  const toast = useToast();
  const [aba, setAba] = useState<AbaId>("geral");
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<Alvo | null>(null);
  const [lote, setLote] = useState(false);
  const [modo, setModo] = useState("total");
  const [agendarPara, setAgendarPara] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [filtros, setFiltros] = useState<FiltrosEmpresas>(FILTROS_VAZIOS);

  const porId = useMemo(() => new Map(painel.empresas.map((e) => [e.id, e])), [painel.empresas]);
  const agora = useMemo(() => new Date(painel.geradoEm), [painel.geradoEm]);
  const { resumo, totais } = painel;

  const validacao = validarMotivoBloqueio(motivo);
  const motivoOk = validacao.ok;

  const linhasFiltradas = useMemo(
    () =>
      filtrarEmpresas(
        painel.empresas.map((e) => ({ ...e, planoIdF: e.planoId })),
        filtros,
        agora,
      ),
    [painel.empresas, filtros, agora],
  );

  const opcoes = useMemo(() => {
    const contar = (chave: (e: EmpresaPlataformaDto) => string) => {
      const m = new Map<string, number>();
      for (const e of painel.empresas) m.set(chave(e), (m.get(chave(e)) ?? 0) + 1);
      return m;
    };
    const sit = contar((e) => e.situacao);
    const pl = contar((e) => e.planoId);
    const ufs = contar((e) => e.uf);
    return {
      situacoes: Object.entries(SITUACAO).map(([valor, v]) => ({ valor, rotulo: v.rotulo, contagem: sit.get(valor) ?? 0 })),
      planos: [...pl.keys()].map((valor) => ({ valor, rotulo: porId.size ? painel.empresas.find((e) => e.planoId === valor)?.planoNome ?? valor : valor, contagem: pl.get(valor) ?? 0 })),
      ufs: [...ufs.keys()].sort().map((valor) => ({ valor, rotulo: valor, contagem: ufs.get(valor) ?? 0 })),
      etiquetas: painel.etiquetasEmUso.map((valor) => ({ valor, rotulo: valor })),
      contratos: [
        { valor: "ok", rotulo: "Contrato ok" },
        { valor: "sem_assinatura", rotulo: "Sem assinatura detectada" },
        { valor: "vencido", rotulo: "Vencido" },
        { valor: "nenhum", rotulo: "Sem contrato" },
      ],
      uso: [
        { valor: "ativas7", rotulo: "Ativas nos últimos 7 dias" },
        { valor: "inativas30", rotulo: "Sem atividade há 30+ dias" },
        { valor: "nunca", rotulo: "Nunca usaram" },
      ],
    };
  }, [painel.empresas, porId]);

  const alternar = (campo: "situacoes" | "planos" | "ufs" | "uso" | "etiquetas" | "contratos") => (v: string) =>
    setFiltros((f) => ({ ...f, [campo]: f[campo].includes(v) ? f[campo].filter((x) => x !== v) : [...f[campo], v] }));

  function abrirBloqueio(empresaId: string, nome: string, acao: AcaoAlvo) {
    setMotivo("");
    setModo("total");
    setAgendarPara("");
    setFichaId(null);
    setAlvo({ id: empresaId, nome, acao, empresa: porId.get(empresaId) ?? null });
  }

  async function confirmar() {
    if (!alvo || !motivoOk) return;
    setOcupado(true);
    try {
      const r =
        alvo.acao === "desbloquear"
          ? await desbloquearEmpresa({ empresaId: alvo.id, motivo })
          : alvo.acao === "cancelar_agendamento"
            ? await cancelarAgendamentoBloqueio({ empresaId: alvo.id, motivo })
            : agendarPara
              ? await agendarBloqueio({ empresaId: alvo.id, motivo, modo, agendarPara })
              : await bloquearEmpresa({ empresaId: alvo.id, motivo, modo });
      toast(r.ok ? r.aviso : r.erro, r.ok ? "ok" : "erro");
      if (r.ok) {
        setAlvo(null);
        router.refresh();
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Falha ao enviar a ação.", "erro");
    } finally {
      setOcupado(false);
    }
  }

  /** Exporta CSV só depois de a ação registrar a exportação na auditoria (LGPD). */
  async function exportar(tipo: "empresas" | "atrasos" | "demonstracao" | "auditoria", colunas: string[], linhas: (string | number | null)[][]) {
    try {
      const r = await registrarExportacaoPlataforma({ tipo, linhas: linhas.length });
      if (!r.ok) return toast(r.erro, "erro");
      baixarArquivo(`plataforma-${tipo}-${painel.hoje}.csv`, montarCsv(colunas, linhas));
      toast(`${linhas.length} linha(s) exportada(s).`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Falha ao exportar.", "erro");
    }
  }

  const botaoFicha = (id: string) => (
    <Button tamanho="sm" variante="secundario" onClick={() => setFichaId(id)}>
      Ficha
    </Button>
  );

  const colunasEmpresas: Coluna<EmpresaPlataformaDto>[] = [
    {
      id: "empresa",
      rotulo: "Empresa",
      valor: (l) => l.nome,
      render: (l) => (
        <span>
          <strong className="block text-ink-900">{l.nome} {l.propria && <Badge tom="info">sede</Badge>}</strong>
          <span className="text-[11px] text-ink-400">{mascaraDocumento(l.cnpj)} · {l.uf}</span>
          {l.etiquetas.length > 0 && <span className="mt-0.5 flex flex-wrap gap-1">{l.etiquetas.map((t) => <Badge key={t} tom="neutro">{t}</Badge>)}</span>}
        </span>
      ),
    },
    { id: "plano", rotulo: "Plano", valor: (l) => l.planoNome },
    { id: "responsavel", rotulo: "Responsável", valor: (l) => l.responsavel, render: (l) => l.responsavel || <span className="text-ink-300">—</span> },
    {
      id: "situacao",
      rotulo: "Situação",
      valor: (l) => `${SITUACAO[l.situacao].rotulo}${l.bloqueio.ativo && l.bloqueio.modo === "leitura" ? " (somente leitura)" : ""}${l.bloqueio.agendado ? " (agendado)" : ""}`,
      render: (l) => (
        <span className="flex flex-wrap items-center gap-1">
          <Badge tom={SITUACAO[l.situacao].tom}>{SITUACAO[l.situacao].rotulo}</Badge>
          {l.bloqueio.ativo && l.bloqueio.modo === "leitura" && <Badge tom="alerta">somente leitura</Badge>}
          {l.bloqueio.agendado && <Badge tom="roxo">bloqueio em {dataBR(l.bloqueio.agendado.em)}</Badge>}
        </span>
      ),
    },
    ...(permissoes.contratos
      ? [{ id: "contrato", rotulo: "Contrato", valor: (l: EmpresaPlataformaDto) => l.contrato ?? "", render: (l: EmpresaPlataformaDto) => (l.contrato === "ok" ? <Badge tom="ok">ok</Badge> : l.contrato === "sem_assinatura" ? <Badge tom="alerta">sem assinatura</Badge> : l.contrato === "vencido" ? <Badge tom="erro">vencido</Badge> : <span className="text-ink-300">—</span>) } satisfies Coluna<EmpresaPlataformaDto>]
      : []),
    { id: "mensal", rotulo: "Mensal", alinhar: "direita", valor: (l) => l.valorMensal, render: (l) => (l.valorMensal > 0 ? <span className="tabular">{moeda(l.valorMensal)}</span> : <span className="text-ink-300">—</span>) },
    { id: "venc", rotulo: "Próx. venc.", valor: (l) => l.proximoVencimento ?? "", render: (l) => (l.proximoVencimento ? dataBR(l.proximoVencimento) : <span className="text-ink-300">—</span>) },
    {
      id: "atividade",
      rotulo: "Última atividade",
      valor: (l) => l.ultimaAtividade ?? "",
      render: (l) => {
        const d = diasDesde(l.ultimaAtividade, agora);
        return d === null ? <span className="text-ink-300">nunca</span> : <span className={cn(d >= 30 && "text-amber-700")}>{d === 0 ? "hoje" : `há ${d} d`}</span>;
      },
    },
    { id: "vendas", rotulo: "Vendas 30d", alinhar: "direita", valor: (l) => l.vendas30d },
    { id: "docs", rotulo: "Notas 30d", alinhar: "direita", valor: (l) => l.docs30d },
    { id: "usuarios", rotulo: "Usuários", alinhar: "direita", valor: (l) => l.usuarios },
    {
      id: "fiscal",
      rotulo: "Fiscal",
      valor: (l) => `${l.ambiente ?? ""} ${l.certificadoValidade ?? ""}`,
      render: (l) => (
        <span className="flex flex-wrap items-center gap-1">
          {l.ambiente === "1" ? <Badge tom="ok">Prod.</Badge> : l.ambiente === "2" ? <Badge tom="info">Homol.</Badge> : null}
          {l.certificadoDias !== null && l.certificadoDias <= 15 ? <Badge tom={l.certificadoDias < 0 ? "erro" : "alerta"}>A1 {l.certificadoDias < 0 ? "vencido" : `${l.certificadoDias}d`}</Badge> : null}
        </span>
      ),
    },
    { id: "ficha", rotulo: "", ocultoNoCsv: true, render: (l) => botaoFicha(l.id) },
  ];

  const colunasAtrasos: Coluna<AtrasoDto>[] = [
    { id: "empresa", rotulo: "Empresa", valor: (l) => l.empresaNome, render: (l) => (<span><strong className="block text-ink-900">{l.empresaNome}</strong><span className="text-[11px] text-ink-400">{mascaraDocumento(l.cnpj)}</span></span>) },
    { id: "plano", rotulo: "Plano", valor: (l) => l.planoNome },
    { id: "venc", rotulo: "Vencimento", valor: (l) => l.vencimento, render: (l) => dataBR(l.vencimento) },
    { id: "dias", rotulo: "Dias de atraso", alinhar: "direita", valor: (l) => l.diasAtraso, render: (l) => <Badge tom={l.diasAtraso >= 30 ? "erro" : l.diasAtraso >= 7 ? "alerta" : "info"}>{l.diasAtraso} d</Badge> },
    { id: "valor", rotulo: "Valor em aberto", alinhar: "direita", valor: (l) => l.valorEmAberto, render: (l) => <strong className="tabular">{moeda(l.valorEmAberto)}</strong> },
    { id: "fat", rotulo: "Faturas", alinhar: "direita", valor: (l) => l.faturas },
    { id: "ass", rotulo: "Assinatura", valor: (l) => STATUS_ASSINATURA[l.assinaturaStatus] ?? l.assinaturaStatus },
    { id: "ficha", rotulo: "", ocultoNoCsv: true, render: (l) => botaoFicha(l.empresaId) },
  ];

  const colunasDemo: Coluna<DemonstracaoDto>[] = [
    { id: "empresa", rotulo: "Empresa", valor: (l) => l.empresaNome, render: (l) => (<span><strong className="block text-ink-900">{l.empresaNome}</strong><span className="text-[11px] text-ink-400">{mascaraDocumento(l.cnpj)}</span></span>) },
    { id: "plano", rotulo: "Plano pago", valor: (l) => l.planoNome },
    { id: "preco", rotulo: "Preço/mês", alinhar: "direita", valor: (l) => l.preco, render: (l) => <span className="tabular">{moeda(l.preco)}</span> },
    { id: "teste", rotulo: "Teste até", valor: (l) => l.trialAte ?? "", render: (l) => (l.trialAte ? dataBR(l.trialAte) : "—") },
    { id: "ass", rotulo: "Assinatura", valor: (l) => STATUS_ASSINATURA[l.assinaturaStatus] ?? l.assinaturaStatus },
    { id: "sit", rotulo: "Situação", valor: (l) => (l.bloqueada ? "Bloqueada" : "Em demonstração"), render: (l) => (l.bloqueada ? <Badge tom="erro">Bloqueada</Badge> : <Badge tom="roxo">Em demonstração</Badge>) },
    { id: "ficha", rotulo: "", ocultoNoCsv: true, render: (l) => botaoFicha(l.empresaId) },
  ];

  const colunasAuditoria: Coluna<AuditoriaPlataformaDto>[] = [
    { id: "quando", rotulo: "Quando", valor: (l) => l.quando ?? "", render: (l) => dataHoraBR(l.quando) },
    { id: "quem", rotulo: "Quem", valor: (l) => l.usuarioNome, render: (l) => (<span>{l.usuarioNome} <span className="text-[11px] text-ink-400">({l.usuarioPapel})</span></span>) },
    { id: "acao", rotulo: "Ação", valor: (l) => l.acao, render: (l) => <Badge tom={l.acao.includes("bloquear") && !l.acao.includes("desbloquear") ? "erro" : l.acao.includes("desbloquear") ? "ok" : "neutro"}>{l.acao.replace("plataforma.", "")}</Badge> },
    { id: "alvo", rotulo: "Empresa", valor: (l) => l.alvo },
    { id: "motivo", rotulo: "Motivo", valor: (l) => l.motivo },
    { id: "resumo", rotulo: "Resumo", valor: (l) => l.resumo, ocultoNoCsv: true },
  ];

  const abas = [
    { id: "geral", rotulo: "Visão geral", contagem: painel.fila.length },
    { id: "empresas", rotulo: "Empresas", contagem: totais.empresas },
    { id: "atrasos", rotulo: "Atrasos e demonstração", contagem: painel.atrasos.length + painel.demonstracao.length },
    { id: "auditoria", rotulo: "Auditoria", contagem: painel.auditoria.length },
    ...(permissoes.comercial ? [{ id: "precos", rotulo: "Preços", contagem: precosAssinatura.filter((p) => p.status === "vigente").length }] : []),
    ...(permissoes.comercial ? [{ id: "reajustes", rotulo: "Negociações", contagem: negociacaoAssinaturas.reajustes.filter((r) => r.status === "proposta" || r.status === "aceita_pendente_gateway").length }] : []),
  ];

  const fichaEmpresa = fichaId ? porId.get(fichaId) ?? null : null;
  const bloqueioAtual = alvo?.empresa?.bloqueio;

  return (
    <div className="space-y-4">
      <header>
        <p className="micro text-ink-400">Área técnica · invisível ao contratante</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink-900">Plataforma</h1>
        <p className="mt-1 max-w-3xl text-[13px] text-ink-500">
          Gestão das empresas assinantes: financeiro, atrasos, uso e saúde fiscal. O bloqueio não apaga nenhum dado e pode ser desfeito a qualquer momento. Atualizado em {dataHoraBR(painel.geradoEm)}.
        </p>
      </header>

      <Abas abas={abas} atual={aba} aoTrocar={(id) => setAba(id as AbaId)} />

      {aba === "precos" && permissoes.comercial && <PlataformaPrecos precos={precosAssinatura} />}
      {aba === "reajustes" && permissoes.comercial && <PlataformaReajustes dados={negociacaoAssinaturas} />}

      {aba === "geral" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi rotulo="MRR (receita mensal recorrente)" valor={moeda(resumo.mrr)} tom="ok" icone="carteira" detalhe={`${resumo.assinaturasAtivas} assinatura(s) ativa(s) · ARR ${moeda(resumo.arr)}`} />
            <Kpi rotulo="Vencido em risco" valor={moeda(resumo.valorVencido)} tom={resumo.valorVencido > 0 ? "erro" : "neutro"} icone="cadeado" detalhe={`${totais.emAtraso} empresa(s) em atraso`} />
            <Kpi rotulo="Pendente (no prazo)" valor={moeda(resumo.valorPendente)} tom="info" icone="grafico" detalhe={`${resumo.faturasPendentes} fatura(s) a vencer`} />
            <Kpi rotulo="Faturas vencidas" valor={String(resumo.faturasVencidas)} tom={resumo.faturasVencidas > 0 ? "alerta" : "neutro"} icone="documento" detalhe={`${totais.bloqueadas} bloqueada(s) de ${totais.empresas} · ${totais.demonstracao} em demonstração`} />
          </div>

          <Card>
            <CardTitulo titulo="Aging da inadimplência" descricao="Valor em aberto já vencido, por faixa de atraso." />
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {painel.aging.map((f, i) => (
                <div key={f.id} className={cn("rounded-xl border p-3", f.valor > 0 ? ["border-sky-200 bg-sky-50", "border-amber-200 bg-amber-50", "border-orange-200 bg-orange-50", "border-rose-200 bg-rose-50"][i] : "border-ink-100 bg-white")}>
                  <p className="micro text-ink-500">{f.rotulo}</p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-ink-900">{moeda(f.valor)}</p>
                  <p className="text-[11.5px] text-ink-500">{f.faturas} fatura(s) · {f.empresas} empresa(s)</p>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardTitulo titulo="Para agir hoje" descricao="Fila priorizada: atrasos, vencimentos, testes acabando, certificados e risco de saída." />
            <div className="mt-3">
              {painel.fila.length === 0 ? (
                <Vazio>Nada urgente hoje.</Vazio>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {painel.fila.slice(0, 40).map((i) => (
                    <li key={i.chave} className="flex flex-wrap items-center gap-3 py-2">
                      <Badge tom={TOM_GRAVIDADE[i.gravidade]}>{ROTULO_FILA[i.tipo]}</Badge>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-ink-900">{i.empresaNome} <span className="font-normal text-ink-500">· {i.titulo}</span></p>
                        <p className="truncate text-[11.5px] text-ink-500">{i.detalhe}</p>
                      </div>
                      {botaoFicha(i.empresaId)}
                    </li>
                  ))}
                </ul>
              )}
              {painel.fila.length > 40 && <p className="mt-2 text-[11.5px] text-ink-400">Mostrando 40 de {painel.fila.length}.</p>}
            </div>
          </Card>

          <Card>
            <CardTitulo titulo="MRR — retrato diário" descricao="Um retrato é gravado a cada dia em que alguém abre esta tela. Mostra crescimento e queda reais." />
            <div className="mt-3">
              {painel.mrrHistorico.length < 2 ? (
                <Vazio>O histórico começa hoje: volte amanhã para ver a primeira variação.</Vazio>
              ) : (
                <>
                  <Barras dados={painel.mrrHistorico.slice(-30).map((r) => ({ rotulo: `${r.dia.slice(8, 10)}/${r.dia.slice(5, 7)}`, valor: r.mrr }))} formatar={moeda} cor="bg-emerald-500" />
                  {(() => {
                    const v = variacaoMrr(painel.mrrHistorico);
                    return v ? <p className="mt-2 text-[12px] text-ink-600">Variação desde {dataBR(painel.mrrHistorico[0].dia)}: <strong className={v.absoluta < 0 ? "text-rose-700" : "text-emerald-700"}>{v.absoluta >= 0 ? "+" : ""}{moeda(v.absoluta)}{v.percentual !== null ? ` (${v.percentual >= 0 ? "+" : ""}${v.percentual}%)` : ""}</strong></p> : null;
                  })()}
                </>
              )}
            </div>
          </Card>

          <div className="grid gap-3 lg:grid-cols-3">
            <Card>
              <CardTitulo titulo="Receita recebida por mês" descricao="Faturas pagas (não é MRR histórico)." />
              <div className="mt-3"><Barras dados={painel.series.receita.map((r) => ({ rotulo: mesCurto(r.mes), valor: r.valor }))} formatar={moeda} /></div>
            </Card>
            <Card>
              <CardTitulo titulo="Novas empresas por mês" />
              <div className="mt-3"><Barras dados={painel.series.novas.map((r) => ({ rotulo: mesCurto(r.mes), valor: r.qtd }))} cor="bg-sky-500" /></div>
            </Card>
            <Card>
              <CardTitulo titulo="Empresas por plano" />
              <ul className="mt-3 space-y-2">
                {painel.series.planos.map((p) => (
                  <li key={p.planoId} className="text-[12.5px]">
                    <div className="flex justify-between"><span className="font-semibold text-ink-800">{p.planoNome}</span><span className="tabular-nums text-ink-500">{p.qtd}</span></div>
                    <div className="mt-1 h-2 rounded bg-ink-100"><div className="h-2 rounded bg-way-500" style={{ width: `${(p.qtd / Math.max(1, totais.empresas)) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}

      {aba === "empresas" && (
        <Card>
          <CardTitulo
            titulo={`Empresas (${linhasFiltradas.length} de ${totais.empresas})`}
            descricao="Busque por nome, CNPJ, e-mail ou telefone. Clique em Ficha para ver contatos, faturas, usuários e saúde fiscal."
            acao={
              <Button
                tamanho="sm"
                variante="secundario"
                onClick={() =>
                  exportar(
                    "empresas",
                    ["Empresa", "CNPJ", "UF", "Plano", "Responsável", "Etiquetas", "Situação", "Mensal", "Próx. vencimento", "Última atividade", "Vendas 30d", "Notas 30d", "Usuários", "Ambiente", "Validade A1", "Dias de atraso", "Em aberto"],
                    linhasFiltradas.map((e) => [e.nome, e.cnpj, e.uf, e.planoNome, e.responsavel, e.etiquetas.join(" "), SITUACAO[e.situacao].rotulo, e.valorMensal, e.proximoVencimento, e.ultimaAtividade, e.vendas30d, e.docs30d, e.usuarios, e.ambiente === "1" ? "Produção" : e.ambiente === "2" ? "Homologação" : "", e.certificadoValidade, e.diasAtraso, e.valorEmAberto]),
                  )
                }
              >
                Exportar CSV
              </Button>
            }
          />
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <FiltroTexto rotulo="Buscar" valor={filtros.busca} aoMudar={(v) => setFiltros((f) => ({ ...f, busca: v }))} placeholder="Nome, CNPJ, e-mail…" largura="w-64" />
            <FiltroMulti rotulo="Situação" opcoes={opcoes.situacoes} selecionados={filtros.situacoes} aoAlternar={alternar("situacoes")} />
            <FiltroMulti rotulo="Plano" opcoes={opcoes.planos} selecionados={filtros.planos} aoAlternar={alternar("planos")} />
            <FiltroMulti rotulo="UF" opcoes={opcoes.ufs} selecionados={filtros.ufs} aoAlternar={alternar("ufs")} />
            <FiltroMulti rotulo="Uso" opcoes={opcoes.uso} selecionados={filtros.uso} aoAlternar={alternar("uso")} />
            {permissoes.contratos && <FiltroMulti rotulo="Contrato" opcoes={opcoes.contratos} selecionados={filtros.contratos} aoAlternar={alternar("contratos")} />}
            {opcoes.etiquetas.length > 0 && <FiltroMulti rotulo="Etiqueta" opcoes={opcoes.etiquetas} selecionados={filtros.etiquetas} aoAlternar={alternar("etiquetas")} />}
            <div>
              <span className="micro mb-1 block text-ink-400">Ambiente</span>
              <Select valor={filtros.ambiente} aoMudar={(v) => setFiltros((f) => ({ ...f, ambiente: v as FiltrosEmpresas["ambiente"] }))} opcoes={[{ valor: "", rotulo: "Todos" }, { valor: "1", rotulo: "Produção" }, { valor: "2", rotulo: "Homologação" }]} />
            </div>
            <label className="flex items-center gap-1.5 pb-2 text-[12.5px] text-ink-700">
              <input type="checkbox" checked={filtros.certificadoVencendo} onChange={(e) => setFiltros((f) => ({ ...f, certificadoVencendo: e.target.checked }))} />
              Certificado vencendo
            </label>
            <Button tamanho="sm" variante="fantasma" onClick={() => setFiltros(FILTROS_VAZIOS)}>Limpar filtros</Button>
          </div>
          <div className="mt-3">
            <Tabela colunas={colunasEmpresas} linhas={linhasFiltradas} chave={(l) => l.id} compacta tamanhoPagina={25} vazio="Nenhuma empresa com esses filtros." />
          </div>
        </Card>
      )}

      {aba === "atrasos" && (
        <div className="space-y-4">
          <Card>
            <CardTitulo
              titulo="Assinaturas em atraso"
              descricao="Uma linha por assinatura: vencimento mais antigo em aberto, dias de atraso e valor em aberto."
              acao={<span className="flex gap-2">{permissoes.bloquear && <Button tamanho="sm" variante="perigo" icone="cadeado" onClick={() => setLote(true)}>Bloquear em lote…</Button>}<Button tamanho="sm" variante="secundario" onClick={() => exportar("atrasos", ["Empresa", "CNPJ", "Plano", "Vencimento", "Dias de atraso", "Valor em aberto", "Faturas", "Assinatura"], painel.atrasos.map((a) => [a.empresaNome, a.cnpj, a.planoNome, a.vencimento, a.diasAtraso, a.valorEmAberto, a.faturas, STATUS_ASSINATURA[a.assinaturaStatus] ?? a.assinaturaStatus]))}>Exportar CSV</Button></span>}
            />
            <div className="mt-3">
              {painel.atrasos.length === 0 ? <Vazio>Nenhuma assinatura em atraso.</Vazio> : <Tabela colunas={colunasAtrasos} linhas={painel.atrasos} chave={(l) => `${l.empresaId}|${l.vencimento}`} compacta />}
            </div>
          </Card>
          <Card>
            <CardTitulo
              titulo="Modo demonstração"
              descricao="Empresas em plano pago sem assinatura ativa: usam o sistema sem pagar."
              acao={<Button tamanho="sm" variante="secundario" onClick={() => exportar("demonstracao", ["Empresa", "CNPJ", "Plano", "Preço/mês", "Teste até", "Assinatura"], painel.demonstracao.map((d) => [d.empresaNome, d.cnpj, d.planoNome, d.preco, d.trialAte, STATUS_ASSINATURA[d.assinaturaStatus] ?? d.assinaturaStatus]))}>Exportar CSV</Button>}
            />
            <div className="mt-3">
              {painel.demonstracao.length === 0 ? <Vazio>Nenhuma empresa em modo demonstração.</Vazio> : <Tabela colunas={colunasDemo} linhas={painel.demonstracao} chave={(l) => l.empresaId} compacta />}
            </div>
          </Card>
        </div>
      )}

      {aba === "auditoria" && (
        <Card>
          <CardTitulo
            titulo="Auditoria da plataforma"
            descricao="Quem bloqueou, desbloqueou ou exportou dados de clientes, e por quê. Os 100 registros mais recentes."
            acao={<Button tamanho="sm" variante="secundario" onClick={() => exportar("auditoria", ["Quando", "Quem", "Perfil", "Ação", "Empresa", "Motivo", "Resumo"], painel.auditoria.map((a) => [a.quando, a.usuarioNome, a.usuarioPapel, a.acao, a.alvo, a.motivo, a.resumo]))}>Exportar CSV</Button>}
          />
          <div className="mt-3">
            {painel.auditoria.length === 0 ? <Vazio>Nenhuma ação registrada ainda.</Vazio> : <Tabela colunas={colunasAuditoria} linhas={painel.auditoria} chave={(l) => l.id} compacta />}
          </div>
        </Card>
      )}

      {lote && <PlataformaLote painel={painel} aoFechar={() => setLote(false)} aoConcluir={() => router.refresh()} />}
      {fichaEmpresa && <PlataformaFicha empresa={fichaEmpresa} permissoes={permissoes} aoFechar={() => setFichaId(null)} aoBloquear={abrirBloqueio} />}

      <Modal
        aberto={Boolean(alvo)}
        aoFechar={() => !ocupado && setAlvo(null)}
        titulo={alvo ? `${alvo.acao === "bloquear" ? (agendarPara ? "Agendar bloqueio" : "Bloquear") : alvo.acao === "desbloquear" ? "Desbloquear" : "Cancelar agendamento"} · ${alvo.nome}` : "Bloqueio"}
        descricao={alvo?.acao === "bloquear" ? (modo === "leitura" ? "A empresa continua consultando e exportando dados; PDV e alterações ficam suspensos. Nada é apagado." : "A empresa perde o acesso ao painel e ao PDV. Nenhum dado é apagado.") : alvo?.acao === "desbloquear" ? "A empresa volta a acessar o painel e o PDV imediatamente." : "O bloqueio programado deixa de valer."}
        largura="max-w-lg"
        rodape={
          <div className="flex justify-end gap-2">
            <Button variante="secundario" disabled={ocupado} onClick={() => setAlvo(null)}>Cancelar</Button>
            <Button variante={alvo?.acao === "bloquear" ? "perigo" : "primario"} icone="cadeado" disabled={ocupado || !motivoOk || (alvo?.acao === "bloquear" && agendarPara !== "" && agendarPara <= painel.hoje)} onClick={confirmar}>
              {ocupado ? "Salvando…" : alvo?.acao === "bloquear" ? (agendarPara ? "Confirmar agendamento" : "Confirmar bloqueio") : alvo?.acao === "desbloquear" ? "Confirmar desbloqueio" : "Cancelar agendamento"}
            </Button>
          </div>
        }
      >
        {alvo?.acao === "desbloquear" && bloqueioAtual?.ativo && (
          <div className="mb-3 rounded-lg bg-ink-50 p-3 text-[12px] text-ink-600">
            <p>Bloqueada desde {bloqueioAtual.desde ? dataHoraBR(bloqueioAtual.desde) : "—"} por {bloqueioAtual.porNome || "—"}.</p>
            <p className="mt-1">Motivo do bloqueio: {bloqueioAtual.motivo || "—"}</p>
          </div>
        )}
        {alvo?.acao === "bloquear" && (
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <div>
              <span className="micro mb-1 block text-ink-400">Modo</span>
              <Select valor={modo} aoMudar={setModo} opcoes={[{ valor: "total", rotulo: "Total (painel e PDV fechados)" }, { valor: "leitura", rotulo: "Somente leitura (consulta e exportação)" }]} />
            </div>
            <div>
              <span className="micro mb-1 block text-ink-400">Agendar para (opcional)</span>
              <Input type="date" valor={agendarPara} aoMudar={setAgendarPara} />
            </div>
          </div>
        )}
        <Campo rotulo={alvo?.acao === "bloquear" ? "Motivo do bloqueio" : alvo?.acao === "desbloquear" ? "Motivo do desbloqueio" : "Motivo do cancelamento"} obrigatorio dica={`Mínimo ${MOTIVO_BLOQUEIO_MIN} caracteres. Texto interno: o cliente não vê este motivo.`}>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value.slice(0, MOTIVO_BLOQUEIO_MAX))}
            rows={4}
            autoFocus
            className="w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] text-ink-900 outline-none focus:border-way-500 focus:ring-2 focus:ring-way-500/20"
            placeholder={alvo?.acao === "bloquear" ? "Ex.: fatura 3 vencida há 35 dias, sem resposta ao contato" : "Ex.: pagamento confirmado no gateway"}
          />
        </Campo>
        <p className={cn("mt-1 text-[11px]", motivoOk ? "text-ink-400" : "text-rose-600")}>{motivoOk ? `${motivo.trim().length} caracteres` : validacao.ok ? "" : validacao.erro}</p>
      </Modal>
    </div>
  );
}
