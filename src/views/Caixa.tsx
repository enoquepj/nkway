"use client";
import { lerValorDinheiro } from "@/lib/caixa";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LinkPdv } from "@/components/LinkPdv";
import {
  Area,
  Badge,
  BarraFiltros,
  Button,
  Campo,
  Chip,
  FiltroMulti,
  FiltroPeriodo,
  FiltroTexto,
  Input,
  Kpi,
  Modal,
  PageHeader,
  cn,
  useToast,
} from "@/components/ui";
import { Tabela, type Coluna } from "@/components/Tabela";
import { FORMAS_PAGAMENTO, dataHoraBR, moeda, round2 } from "@/lib/dominio";
import { alternarItem, casaTexto, emPeriodo, type Periodo } from "@/lib/filtros";
import { temPermissao, type PerfilUsuario } from "@/lib/permissoes";
import { quebrasPendentes, rotuloQuebra, sessaoTemDivergencia as temDivergenciaFechado, situacaoAuditoria, type QuebraCaixaView } from "@/lib/caixaAuditoria";
import { ajustarCaixaFechado, homologarQuebraCaixa, reabrirCaixa } from "@/server/acoes/caixa";
import type { CaixaSessaoFechadaVisivel, CaixaSessaoVisivel } from "@/lib/caixaVisivel";

function parseValorInput(s: string | number | undefined): number {
  // Mesmo parser do servidor: "150.50" é 150,50 (não 15.050,00).
  const n = lerValorDinheiro(s);
  return n === null ? 0 : Math.max(0, n);
}

function sessaoTemDivergencia(s: CaixaSessaoVisivel): boolean {
  return s.status === "fechado" && temDivergenciaFechado(s);
}

/** Situação de auditoria de um turno FECHADO (turno aberto não tem; nada de esperado de turno aberto passa por aqui). */
function auditoriaDeSessao(s: CaixaSessaoVisivel, quebras: Record<string, QuebraCaixaView[]>) {
  return s.status === "fechado" ? situacaoAuditoria(s, quebras[s.id] ?? []) : null;
}

/**
 * Auditoria de Caixa — tela única (substitui "Abertura e fechamento" e a antiga "Auditoria de caixa").
 * Abrir caixa, suprimento, sangria e fechar ficam SOMENTE no PDV (Encerrar Turno, fechamento cego).
 * Aqui: histórico e relatório de fechamentos, conferência esperado × informado, reabertura/ajuste e, para quem tem
 * `caixa.auditoria`, situação de homologação e quebras; `caixa.homologar` homologa com o PIN do gerente.
 */
export function CaixaView({
  historico,
  usuarioAtual,
  quebras = {},
}: {
  historico: CaixaSessaoVisivel[];
  usuarioAtual: { id: string; nome: string; papel: PerfilUsuario };
  /** quebras por turno FECHADO; vazio para quem não tem `caixa.auditoria` */
  quebras?: Record<string, QuebraCaixaView[]>;
}) {
  const toast = useToast();
  const router = useRouter();
  const podeReabrir = temPermissao(usuarioAtual.papel, "caixa.reabrir");
  const podeAjustar = temPermissao(usuarioAtual.papel, "caixa.ajustar");
  const podeAuditar = temPermissao(usuarioAtual.papel, "caixa.auditoria");
  const podeHomologar = temPermissao(usuarioAtual.papel, "caixa.homologar");

  const [ocupado, setOcupado] = useState(false);

  /* ---------------------------------------------- homologação de quebra (PIN do gerente) */
  const [quebraSel, setQuebraSel] = useState<{ id: string; rotulo: string } | null>(null);
  const [senhaGerente, setSenhaGerente] = useState("");

  async function homologar() {
    if (!quebraSel || ocupado) return;
    setOcupado(true);
    try {
      const r = await homologarQuebraCaixa({ quebraId: quebraSel.id, senha: senhaGerente });
      if (!r.ok) {
        toast(r.erro, "erro");
        return;
      }
      toast(r.aviso ?? "Quebra homologada.", "ok");
      setQuebraSel(null);
      setSenhaGerente("");
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }

  /* --------------------------------------- filtros histórico e relatório */
  const [buscaHist, setBuscaHist] = useState("");
  const [periodoHist, setPeriodoHist] = useState<Periodo>({ inicio: "", fim: "" });
  const [operadoresSel, setOperadoresSel] = useState<string[]>([]);
  const [statusSel, setStatusSel] = useState<string[]>([]);

  const linhasHistorico = useMemo(
    () =>
      historico.filter((s) => {
        if (
          !casaTexto(
            `${s.numero} ${s.terminal} ${s.operadorNome} ${s.status === "fechado" ? s.justificativaFechamento : ""} ${s.justificativaReabertura}`,
            buscaHist,
          )
        )
          return false;
        if ((periodoHist.inicio || periodoHist.fim) && !emPeriodo(s.abertoEm, periodoHist)) return false;
        if (operadoresSel.length && !operadoresSel.includes(s.operadorNome)) return false;
        if (statusSel.length) {
          const comDiv = sessaoTemDivergencia(s);
          const ok = statusSel.some((st) => {
            if (st === "aberto") return s.status === "aberto";
            if (st === "fechado") return s.status === "fechado";
            if (st === "divergente") return comDiv;
            if (st === "batido") return s.status === "fechado" && !comDiv;
            if (st === "pendente" || st === "sem_homologacao") return auditoriaDeSessao(s, quebras)?.codigo === st;
            return false;
          });
          if (!ok) return false;
        }
        return true;
      }),
    [historico, quebras, buscaHist, periodoHist, operadoresSel, statusSel],
  );

  /* ------------------------------- modal detalhe / reabrir / ajustar */
  const [detalheSessao, setDetalheSessao] = useState<CaixaSessaoFechadaVisivel | null>(null);
  const [modoAdmin, setModoAdmin] = useState<"nenhum" | "reabrir" | "ajustar">("nenhum");
  const [justAdmin, setJustAdmin] = useState("");
  const [ajusteStr, setAjusteStr] = useState<Record<string, string>>({});

  function abrirDetalhe(s: CaixaSessaoVisivel) {
    if (s.status !== "fechado") return;
    setDetalheSessao(s);
    setModoAdmin("nenhum");
    setJustAdmin("");
    const m: Record<string, string> = {};
    for (const fp of FORMAS_PAGAMENTO) {
      const val = s.valoresInformados[fp.id] ?? 0;
      m[fp.id] = round2(Number(val)).toFixed(2).replace(".", ",");
    }
    setAjusteStr(m);
  }

  async function executarReabertura() {
    if (!detalheSessao) return;
    setOcupado(true);
    const r = await reabrirCaixa({ sessaoId: detalheSessao.id, justificativa: justAdmin });
    setOcupado(false);
    toast(r.ok ? (r.aviso ?? "Caixa reaberto.") : r.erro, r.ok ? "ok" : "erro");
    if (r.ok) setDetalheSessao(null);
  }

  async function executarAjuste() {
    if (!detalheSessao) return;
    const nums: Record<string, number> = {};
    for (const fp of FORMAS_PAGAMENTO) nums[fp.id] = parseValorInput(ajusteStr[fp.id]);
    setOcupado(true);
    const r = await ajustarCaixaFechado({
      sessaoId: detalheSessao.id,
      valoresInformados: nums,
      justificativa: justAdmin,
    });
    setOcupado(false);
    toast(r.ok ? (r.aviso ?? "Conferência ajustada.") : r.erro, r.ok ? "ok" : "erro");
    if (r.ok) setDetalheSessao(null);
  }

  const operadoresUnicos = [...new Set(historico.map((s) => s.operadorNome))].sort();
  const totalFechados = historico.filter((s) => s.status === "fechado").length;
  const totalPendentes = historico.filter((s) => auditoriaDeSessao(s, quebras)?.codigo === "pendente").length;
  const somaVendasPeriodo = round2(
    linhasHistorico.reduce((acc, s) => acc + (s.status === "fechado" ? round2(s.apuracao.totalVendasBrutas - s.apuracao.totalEstornos) : 0), 0),
  );
  const somaInformadoPeriodo = round2(
    linhasHistorico.filter((s) => s.status === "fechado").reduce((acc, s) => acc + s.totalInformado, 0),
  );
  const somaDiferencaPeriodo = round2(
    linhasHistorico.filter((s) => s.status === "fechado").reduce((acc, s) => acc + s.diferencaTotal, 0),
  );

  const colunasHistorico: Coluna<CaixaSessaoVisivel>[] = [
    {
      id: "sessao",
      rotulo: "Sessão / Terminal",
      largura: "150px",
      valor: (s) => s.numero,
      render: (s) => (
        <div>
          <p className="tabular text-[12.5px] font-bold text-ink-900">
            Caixa #{String(s.numero).padStart(3, "0")} <span className="font-normal text-ink-400">· {s.terminal}</span>
          </p>
          <p className="text-[10.5px] text-ink-400">{dataHoraBR(s.abertoEm)}</p>
        </div>
      ),
    },
    {
      id: "operador",
      rotulo: "Operador responsável",
      valor: (s) => s.operadorNome,
      render: (s) => (
        <div>
          <p className="text-[12.5px] font-semibold text-ink-800">{s.operadorNome}</p>
          {s.status === "fechado" && s.fechadoEm && (
            <p className="text-[10.5px] text-ink-400">fechado {dataHoraBR(s.fechadoEm)}</p>
          )}
        </div>
      ),
    },
    {
      id: "inicial",
      rotulo: "Fundo inicial",
      alinhar: "direita",
      valor: (s) => s.saldoInicial,
      render: (s) => <span className="tabular text-[12px] text-ink-600">{moeda(s.saldoInicial)}</span>,
    },
    {
      id: "esperado",
      rotulo: "Esperado",
      alinhar: "direita",
      valor: (s) => s.status === "fechado" ? s.totalEsperado : null,
      render: (s) => <span className="tabular text-[12.5px] font-semibold text-ink-800">{s.status === "fechado" ? moeda(s.totalEsperado) : "—"}</span>,
    },
    {
      id: "informado",
      rotulo: "Informado",
      alinhar: "direita",
      valor: (s) => (s.status === "fechado" ? s.totalInformado : 0),
      render: (s) => (
        <span className="tabular text-[12.5px] font-bold text-ink-900">
          {s.status === "fechado" ? moeda(s.totalInformado) : "—"}
        </span>
      ),
    },
    {
      id: "diferenca",
      rotulo: "Diferença",
      alinhar: "direita",
      valor: (s) => (s.status === "fechado" ? s.diferencaTotal : 0),
      render: (s) => {
        if (s.status !== "fechado") return <span className="text-ink-300">—</span>;
        const dif = round2(s.diferencaTotal);
        if (Math.abs(dif) < 0.01 && sessaoTemDivergencia(s)) return <Badge tom="alerta">Divergência por forma</Badge>;
        if (Math.abs(dif) < 0.01) return <Badge tom="ok">Batido (R$ 0,00)</Badge>;
        return (
          <Badge tom={dif < 0 ? "erro" : "alerta"}>
            {dif > 0 ? `+${moeda(dif)}` : moeda(dif)}
          </Badge>
        );
      },
    },
    ...(podeAuditar
      ? [
          {
            id: "auditoria",
            rotulo: "Auditoria",
            alinhar: "centro",
            valor: (s) => auditoriaDeSessao(s, quebras)?.rotulo ?? "",
            render: (s) => {
              const a = auditoriaDeSessao(s, quebras);
              return a && a.codigo !== "aberto" ? <Badge tom={a.tom}>{a.rotulo}</Badge> : <span className="text-ink-300">—</span>;
            },
          } satisfies Coluna<CaixaSessaoVisivel>,
        ]
      : []),
    {
      id: "status",
      rotulo: "Status",
      alinhar: "centro",
      valor: (s) => s.status,
      render: (s) => (
        <div className="inline-flex flex-col items-center gap-0.5">
          <Badge tom={s.status === "aberto" ? "info" : "neutro"}>
            {s.status === "aberto" ? "Aberto" : "Fechado"}
          </Badge>
          {s.reabertoEm && <span className="text-[9.5px] font-semibold text-amber-600">reaberto</span>}
        </div>
      ),
    },
    {
      id: "acoes",
      rotulo: "",
      alinhar: "direita",
      ocultoNoCsv: true,
      render: (s) => {
        if (s.status !== "fechado") return <span className="text-[11px] text-ink-400">Em andamento</span>;
        const pendentes = quebrasPendentes(quebras[s.id] ?? []);
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {podeHomologar && pendentes.length > 0 && (
              <Button
                tamanho="sm"
                variante="suave"
                onClick={() => setQuebraSel({ id: pendentes[0].id, rotulo: rotuloQuebra(pendentes[0], s.numero, moeda) })}
              >
                Homologar
              </Button>
            )}
            {podeAuditar && auditoriaDeSessao(s, quebras)?.codigo === "sem_homologacao" && (
              <span className="text-[11px] text-ink-400">Revisar manualmente</span>
            )}
            <Button tamanho="sm" variante="secundario" onClick={() => abrirDetalhe(s)}>
              Conferência
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Auditoria de Caixa"
        subtitulo={
          podeAuditar
            ? "Histórico e relatório de fechamentos: conferência esperado × informado, homologação de quebras, reabertura e ajuste"
            : "Histórico e relatório dos seus fechamentos de caixa"
        }
        etiquetas={
          <>
            {podeAuditar && <Badge tom="info">Acesso gerencial</Badge>}
            <Badge tom="neutro">{totalFechados} turno(s) encerrado(s)</Badge>
            {podeAuditar && totalPendentes > 0 && <Badge tom="erro">{totalPendentes} pendente(s) de homologação</Badge>}
            <Badge tom="neutro">Abrir, fechar, suprimento e sangria: no PDV</Badge>
          </>
        }
        acao={
          <LinkPdv>
            <Button variante="secundario" tamanho="sm" icone="caixa">
              Ir para o PDV
            </Button>
          </LinkPdv>
        }
      />

      <div className="space-y-3">
          <div className={cn("grid gap-3 sm:grid-cols-2", podeAuditar ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
            <Kpi
              rotulo="Sessões no filtro"
              valor={String(linhasHistorico.length)}
              detalhe={`${linhasHistorico.filter((s) => s.status === "aberto").length} aberta(s) · ${linhasHistorico.filter((s) => s.status === "fechado").length} fechada(s)`}
              tom="info"
              icone="caixa"
            />
            <Kpi
              rotulo="Vendas líquidas apuradas"
              valor={moeda(somaVendasPeriodo)}
              detalhe="soma das vendas menos estornos"
              tom="ok"
              icone="carteira"
            />
            <Kpi
              rotulo="Total conferido (fechados)"
              valor={moeda(somaInformadoPeriodo)}
              detalhe="valores declarados pelos operadores"
              tom="neutro"
              icone="documento"
            />
            <Kpi
              rotulo="Saldo de divergências"
              valor={somaDiferencaPeriodo > 0 ? `+${moeda(somaDiferencaPeriodo)}` : moeda(somaDiferencaPeriodo)}
              detalhe={!linhasHistorico.some(sessaoTemDivergencia) ? "sem divergências por forma" : "saldo líquido; confira as diferenças por forma"}
              tom={!linhasHistorico.some(sessaoTemDivergencia) ? "ok" : somaDiferencaPeriodo < 0 ? "erro" : "alerta"}
              icone="alerta"
            />
            {podeAuditar && (
              <Kpi
                rotulo="Pendentes de homologação"
                valor={String(linhasHistorico.filter((s) => auditoriaDeSessao(s, quebras)?.codigo === "pendente").length)}
                detalhe={`${linhasHistorico.filter((s) => auditoriaDeSessao(s, quebras)?.codigo === "sem_homologacao").length} divergência(s) sem homologação registrada`}
                tom={totalPendentes > 0 ? "erro" : "ok"}
                icone="cadeado"
              />
            )}
          </div>

          <BarraFiltros>
            <FiltroTexto
              rotulo="Buscar nº, terminal ou operador"
              valor={buscaHist}
              aoMudar={setBuscaHist}
              placeholder="Ex.: CAIXA 1, Ana..."
              largura="w-56"
            />
            <FiltroPeriodo rotulo="Período de abertura" valor={periodoHist} aoMudar={setPeriodoHist} />
            <FiltroMulti
              rotulo="Operador"
              selecionados={operadoresSel}
              aoAlternar={(v) => setOperadoresSel(alternarItem(operadoresSel, v))}
              opcoes={operadoresUnicos.map((op) => ({
                valor: op,
                rotulo: op,
                contagem: historico.filter((s) => s.operadorNome === op).length,
              }))}
            />
            <FiltroMulti
              rotulo="Status"
              selecionados={statusSel}
              aoAlternar={(v) => setStatusSel(alternarItem(statusSel, v))}
              opcoes={[
                { valor: "aberto", rotulo: "Abertos", contagem: historico.filter((s) => s.status === "aberto").length },
                { valor: "fechado", rotulo: "Fechados", contagem: historico.filter((s) => s.status === "fechado").length },
                {
                  valor: "batido",
                  rotulo: "Fechados sem divergência",
                  contagem: historico.filter((s) => s.status === "fechado" && !sessaoTemDivergencia(s)).length,
                },
                {
                  valor: "divergente",
                  rotulo: "Fechados com divergência",
                  contagem: historico.filter(sessaoTemDivergencia).length,
                },
                ...(podeAuditar
                  ? [
                      { valor: "pendente", rotulo: "Pendentes de homologação", contagem: totalPendentes },
                      {
                        valor: "sem_homologacao",
                        rotulo: "Divergência sem homologação",
                        contagem: historico.filter((s) => auditoriaDeSessao(s, quebras)?.codigo === "sem_homologacao").length,
                      },
                    ]
                  : []),
              ]}
            />
            {(buscaHist || periodoHist.inicio || periodoHist.fim || operadoresSel.length > 0 || statusSel.length > 0) && (
              <Button
                tamanho="sm"
                variante="fantasma"
                onClick={() => {
                  setBuscaHist("");
                  setPeriodoHist({ inicio: "", fim: "" });
                  setOperadoresSel([]);
                  setStatusSel([]);
                }}
              >
                Limpar filtros
              </Button>
            )}
          </BarraFiltros>

          {(operadoresSel.length > 0 || statusSel.length > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {operadoresSel.map((op) => (
                <Chip key={op} onClick={() => setOperadoresSel(operadoresSel.filter((x) => x !== op))}>
                  operador: {op}
                </Chip>
              ))}
              {statusSel.map((st) => (
                <Chip key={st} onClick={() => setStatusSel(statusSel.filter((x) => x !== st))}>
                  status: {st}
                </Chip>
              ))}
            </div>
          )}

          <Tabela
            colunas={colunasHistorico}
            linhas={linhasHistorico}
            chave={(s) => s.id}
            nomeExportar="nkway-fechamentos-caixa"
            vazio="Nenhuma sessão de caixa encontrada para os filtros informados."
          />
      </div>

      {/* Modal: Detalhe Histórico + Reabertura / Ajuste (Administrador) */}
      <Modal
        aberto={Boolean(detalheSessao)}
        aoFechar={() => setDetalheSessao(null)}
        titulo={
          detalheSessao
            ? `Relatório do Caixa #${detalheSessao.numero} (${detalheSessao.terminal}) · ${detalheSessao.operadorNome}`
            : "Detalhes da sessão"
        }
        descricao={
          detalheSessao
            ? `Aberto em ${dataHoraBR(detalheSessao.abertoEm)}${detalheSessao.fechadoEm ? ` · Fechado em ${dataHoraBR(detalheSessao.fechadoEm)}` : " · Sessão em andamento"}`
            : ""
        }
        largura="max-w-2xl"
        rodape={
          detalheSessao && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {detalheSessao.status === "fechado" && podeReabrir && (
                  <Button
                    tamanho="sm"
                    variante={modoAdmin === "reabrir" ? "primario" : "secundario"}
                    onClick={() => setModoAdmin(modoAdmin === "reabrir" ? "nenhum" : "reabrir")}
                  >
                    Reabrir caixa
                  </Button>
                )}
                {detalheSessao.status === "fechado" && podeAjustar && (
                  <Button
                    tamanho="sm"
                    variante={modoAdmin === "ajustar" ? "primario" : "secundario"}
                    onClick={() => setModoAdmin(modoAdmin === "ajustar" ? "nenhum" : "ajustar")}
                  >
                    Ajustar conferência
                  </Button>
                )}
              </div>
              <Button variante="secundario" onClick={() => setDetalheSessao(null)}>
                Fechar janela
              </Button>
            </div>
          )
        }
      >
        {detalheSessao && (
          <div className="space-y-4 text-[12.5px]">
            <div className="overflow-x-auto rounded-xl border border-ink-100">
              <table className="w-full text-left text-[12.5px]">
                <thead className="bg-ink-50 text-[11px] uppercase text-ink-400">
                  <tr>
                    <th className="px-3.5 py-2">Forma</th>
                    <th className="px-3.5 py-2 text-right">Esperado</th>
                    <th className="px-3.5 py-2 text-right">Informado</th>
                    <th className="px-3.5 py-2 text-right">Diferença</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-50">
                  {FORMAS_PAGAMENTO.map((fp) => {
                    const esp = round2(detalheSessao.valoresEsperados[fp.id] ?? detalheSessao.apuracao.esperadosMap[fp.id] ?? 0);
                    const inf = round2(detalheSessao.valoresInformados[fp.id] ?? 0);
                    const dif = round2(detalheSessao.diferencas[fp.id] ?? inf - esp);
                    return (
                      <tr key={fp.id}>
                        <td className="px-3.5 py-2 font-medium text-ink-800">{fp.label}</td>
                        <td className="tabular px-3.5 py-2 text-right text-ink-600">{moeda(esp)}</td>
                        <td className="tabular px-3.5 py-2 text-right font-semibold text-ink-900">
                          {detalheSessao.status === "fechado" ? moeda(inf) : "—"}
                        </td>
                        <td className="tabular px-3.5 py-2 text-right font-bold">
                          {detalheSessao.status !== "fechado" ? (
                            "—"
                          ) : Math.abs(dif) < 0.01 ? (
                            <span className="text-way-700">R$ 0,00</span>
                          ) : (
                            <span className={dif < 0 ? "text-rose-700" : "text-amber-700"}>
                              {dif > 0 ? `+${moeda(dif)}` : moeda(dif)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {detalheSessao.justificativaFechamento && (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                <b>Justificativa / histórico de conferência:</b> {detalheSessao.justificativaFechamento}
              </div>
            )}

            {podeAuditar && (() => {
              const viva = historico.find((h) => h.id === detalheSessao.id) ?? detalheSessao;
              const qs = quebras[detalheSessao.id] ?? [];
              const sit = situacaoAuditoria(viva as CaixaSessaoFechadaVisivel, qs);
              return (
                <div className="space-y-2 rounded-xl border border-ink-100 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink-900">Auditoria e homologação</p>
                    <Badge tom={sit.tom}>{sit.rotulo}</Badge>
                  </div>
                  {qs.length === 0 ? (
                    <p className="text-[12px] text-ink-500">
                      {sit.codigo === "sem_homologacao" ? "Há divergência, mas nenhuma quebra foi registrada para este turno: revise manualmente." : "Nenhuma quebra registrada neste turno."}
                    </p>
                  ) : (
                    qs.map((q) => (
                      <div key={q.id} className="flex flex-wrap items-center gap-2 rounded-md bg-ink-50/60 px-2.5 py-1.5 ring-1 ring-inset ring-ink-100">
                        <span className="font-semibold text-ink-800">{q.tipo} {moeda(q.valorDiferenca)}</span>
                        <span className="text-ink-500">· {q.homologadoPorUsuarioId ? `homologada${q.homologadoEm ? ` em ${dataHoraBR(q.homologadoEm)}` : ""}` : "aguardando homologação"}</span>
                        <span className="min-w-0 flex-1 text-ink-600">· {q.justificativa || "sem justificativa"}</span>
                        {podeHomologar && !q.homologadoPorUsuarioId && (
                          <Button tamanho="sm" variante="suave" onClick={() => setQuebraSel({ id: q.id, rotulo: rotuloQuebra(q, detalheSessao.numero, moeda) })}>
                            Homologar
                          </Button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              );
            })()}

            {detalheSessao.justificativaReabertura && (
              <div className="rounded-lg bg-sky-50 px-3 py-2 text-[12px] text-sky-900">
                <b>Última reabertura ({detalheSessao.reabertoPorNome}):</b> {detalheSessao.justificativaReabertura}
              </div>
            )}

            {modoAdmin === "reabrir" && (
              <div className="space-y-3 rounded-xl border border-way-200 bg-way-50/40 p-3.5">
                <p className="font-semibold text-ink-900">
                  Reabertura administrativa do Caixa #{detalheSessao.numero} (registrada na auditoria)
                </p>
                <Area
                  rotulo="Justificativa obrigatória para reabrir (mín. 10 caracteres)"
                  valor={justAdmin}
                  aoMudar={setJustAdmin}
                  linhas={2}
                  placeholder="Informe o motivo da reabertura desta sessão..."
                />
                <div className="flex justify-end">
                  <Button disabled={ocupado} onClick={executarReabertura}>
                    {ocupado ? "Reabrindo…" : "Confirmar reabertura"}
                  </Button>
                </div>
              </div>
            )}

            {modoAdmin === "ajustar" && (
              <div className="space-y-3 rounded-xl border border-ink-200 bg-ink-50/50 p-3.5">
                <p className="font-semibold text-ink-900">
                  Ajustar valores informados do Caixa #{detalheSessao.numero} (registrado na auditoria)
                </p>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {FORMAS_PAGAMENTO.map((fp) => (
                    <Campo key={fp.id} rotulo={fp.label}>
                      <Input
                        dinheiro
                        valor={ajusteStr[fp.id] ?? "0,00"}
                        aoMudar={(v) => setAjusteStr({ ...ajusteStr, [fp.id]: v })}
                      />
                    </Campo>
                  ))}
                </div>
                <Area
                  rotulo="Justificativa obrigatória do ajuste (mín. 10 caracteres)"
                  valor={justAdmin}
                  aoMudar={setJustAdmin}
                  linhas={2}
                  placeholder="Descreva a conferência administrativa ou comprovante localizado..."
                />
                <div className="flex justify-end">
                  <Button disabled={ocupado} onClick={executarAjuste}>
                    {ocupado ? "Aplicando ajuste…" : "Salvar ajuste auditado"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        aberto={Boolean(quebraSel)}
        aoFechar={() => {
          if (ocupado) return;
          setQuebraSel(null);
          setSenhaGerente("");
        }}
        titulo="Homologar quebra de caixa"
        descricao={quebraSel?.rotulo}
        largura="max-w-md"
        rodape={
          <>
            <Button variante="secundario" onClick={() => setQuebraSel(null)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button icone="check" onClick={() => void homologar()} disabled={ocupado || !senhaGerente}>
              {ocupado ? "Processando…" : "Confirmar homologação"}
            </Button>
          </>
        }
      >
        <Campo rotulo="PIN / senha do gerente" obrigatorio dica="Conferida no servidor; nunca exibida ou gravada em log.">
          <Input type="password" autoComplete="off" placeholder="••••••" valor={senhaGerente} aoMudar={setSenhaGerente} />
        </Campo>
      </Modal>
    </div>
  );
}
