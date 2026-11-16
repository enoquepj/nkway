"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Campo, Card, CardTitulo, Kpi, Modal, Vazio, useToast, cn } from "@/components/ui";
import { Tabela, type Coluna } from "@/components/Tabela";
import { dataBR, dataHoraBR, mascaraDocumento, moeda } from "@/lib/dominio";
import { MOTIVO_BLOQUEIO_MAX, MOTIVO_BLOQUEIO_MIN, validarMotivoBloqueio, type SituacaoEmpresa } from "@/lib/plataforma";
import { bloquearEmpresa, desbloquearEmpresa } from "@/server/acoes/plataforma";
import type { AtrasoDto, DemonstracaoDto, EmpresaPlataformaDto, PainelPlataformaDto } from "@/server/plataformaCore";

type Tom = "neutro" | "ok" | "alerta" | "erro" | "info" | "roxo";

const SITUACAO: Record<SituacaoEmpresa, { rotulo: string; tom: Tom }> = {
  bloqueada: { rotulo: "Bloqueada", tom: "erro" },
  em_atraso: { rotulo: "Em atraso", tom: "alerta" },
  demonstracao: { rotulo: "Demonstração", tom: "roxo" },
  ativa: { rotulo: "Assinatura ativa", tom: "ok" },
  gratuita: { rotulo: "Plano gratuito", tom: "neutro" },
};

const STATUS_ASSINATURA: Record<string, string> = {
  ativa: "Ativa",
  aguardando_pagamento: "Aguardando pagamento",
  inadimplente: "Inadimplente",
  cancelada: "Cancelada",
  nenhuma: "Sem assinatura",
};

type Alvo = { id: string; nome: string; acao: "bloquear" | "desbloquear"; empresa: EmpresaPlataformaDto | null };

export function PlataformaView({ painel }: { painel: PainelPlataformaDto }) {
  const router = useRouter();
  const toast = useToast();
  const [alvo, setAlvo] = useState<Alvo | null>(null);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const porId = useMemo(() => new Map(painel.empresas.map((e) => [e.id, e])), [painel.empresas]);
  const { resumo, totais } = painel;

  const validacao = validarMotivoBloqueio(motivo);
  const motivoOk = validacao.ok;

  function abrir(empresaId: string, nome: string, acao: "bloquear" | "desbloquear") {
    setMotivo("");
    setAlvo({ id: empresaId, nome, acao, empresa: porId.get(empresaId) ?? null });
  }

  async function confirmar() {
    if (!alvo || !motivoOk) return;
    setOcupado(true);
    try {
      const r = await (alvo.acao === "bloquear" ? bloquearEmpresa : desbloquearEmpresa)({ empresaId: alvo.id, motivo });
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

  const botaoAcao = (empresaId: string, nome: string, bloqueada: boolean, propria: boolean) => (
    <Button
      tamanho="sm"
      variante={bloqueada ? "secundario" : "perigo"}
      disabled={propria}
      title={propria ? "Empresa-sede da equipe técnica: não pode ser bloqueada." : undefined}
      onClick={() => abrir(empresaId, nome, bloqueada ? "desbloquear" : "bloquear")}
    >
      {bloqueada ? "Desbloquear" : "Bloquear"}
    </Button>
  );

  const colAtrasos: Coluna<AtrasoDto>[] = [
    {
      id: "empresa",
      rotulo: "Empresa",
      valor: (l) => l.empresaNome,
      render: (l) => (
        <span>
          <strong className="block text-ink-900">{l.empresaNome}</strong>
          <span className="text-[11px] text-ink-400">{mascaraDocumento(l.cnpj)}</span>
        </span>
      ),
    },
    { id: "plano", rotulo: "Plano", valor: (l) => l.planoNome },
    { id: "venc", rotulo: "Vencimento", valor: (l) => l.vencimento, render: (l) => dataBR(l.vencimento) },
    {
      id: "dias",
      rotulo: "Dias de atraso",
      alinhar: "direita",
      valor: (l) => l.diasAtraso,
      render: (l) => <Badge tom={l.diasAtraso >= 30 ? "erro" : l.diasAtraso >= 7 ? "alerta" : "info"}>{l.diasAtraso} d</Badge>,
    },
    { id: "valor", rotulo: "Valor em aberto", alinhar: "direita", valor: (l) => l.valorEmAberto, render: (l) => <strong className="tabular">{moeda(l.valorEmAberto)}</strong> },
    { id: "fat", rotulo: "Faturas", alinhar: "direita", valor: (l) => l.faturas },
    { id: "ass", rotulo: "Assinatura", valor: (l) => STATUS_ASSINATURA[l.assinaturaStatus] ?? l.assinaturaStatus },
    {
      id: "acao",
      rotulo: "Ação",
      ocultoNoCsv: true,
      render: (l) => botaoAcao(l.empresaId, l.empresaNome, l.bloqueada, porId.get(l.empresaId)?.propria ?? false),
    },
  ];

  const colDemo: Coluna<DemonstracaoDto>[] = [
    {
      id: "empresa",
      rotulo: "Empresa",
      valor: (l) => l.empresaNome,
      render: (l) => (
        <span>
          <strong className="block text-ink-900">{l.empresaNome}</strong>
          <span className="text-[11px] text-ink-400">{mascaraDocumento(l.cnpj)}</span>
        </span>
      ),
    },
    { id: "plano", rotulo: "Plano pago", valor: (l) => l.planoNome },
    { id: "preco", rotulo: "Preço/mês", alinhar: "direita", valor: (l) => l.preco, render: (l) => <span className="tabular">{moeda(l.preco)}</span> },
    { id: "teste", rotulo: "Teste até", valor: (l) => l.trialAte ?? "", render: (l) => (l.trialAte ? dataBR(l.trialAte) : "—") },
    { id: "ass", rotulo: "Assinatura", valor: (l) => STATUS_ASSINATURA[l.assinaturaStatus] ?? l.assinaturaStatus },
    { id: "sit", rotulo: "Situação", valor: (l) => (l.bloqueada ? "Bloqueada" : "Em demonstração"), render: (l) => (l.bloqueada ? <Badge tom="erro">Bloqueada</Badge> : <Badge tom="roxo">Em demonstração</Badge>) },
  ];

  const colEmpresas: Coluna<EmpresaPlataformaDto>[] = [
    {
      id: "empresa",
      rotulo: "Empresa",
      valor: (l) => l.nome,
      render: (l) => (
        <span>
          <strong className="block text-ink-900">
            {l.nome} {l.propria && <Badge tom="info">sede</Badge>}
          </strong>
          <span className="text-[11px] text-ink-400">
            {mascaraDocumento(l.cnpj)} · {l.uf}
          </span>
        </span>
      ),
    },
    { id: "plano", rotulo: "Plano", valor: (l) => l.planoNome },
    { id: "usu", rotulo: "Usuários", alinhar: "direita", valor: (l) => l.usuarios },
    { id: "ass", rotulo: "Assinatura", valor: (l) => STATUS_ASSINATURA[l.assinaturaStatus] ?? l.assinaturaStatus },
    {
      id: "sit",
      rotulo: "Situação",
      valor: (l) => SITUACAO[l.situacao].rotulo,
      render: (l) => <Badge tom={SITUACAO[l.situacao].tom}>{SITUACAO[l.situacao].rotulo}</Badge>,
    },
    {
      id: "bloq",
      rotulo: "Bloqueio",
      valor: (l) => (l.bloqueio.ativo ? `${l.bloqueio.desde ?? ""} ${l.bloqueio.motivo}` : ""),
      render: (l) =>
        l.bloqueio.ativo ? (
          <span className="text-[11.5px] text-ink-600">
            desde {l.bloqueio.desde ? dataHoraBR(l.bloqueio.desde) : "—"}
            <br />
            por {l.bloqueio.porNome || "—"}
          </span>
        ) : (
          <span className="text-ink-300">—</span>
        ),
    },
    {
      id: "acao",
      rotulo: "Ação",
      ocultoNoCsv: true,
      render: (l) => botaoAcao(l.id, l.nome, l.bloqueio.ativo, l.propria),
    },
  ];

  const bloqueioAtual = alvo?.empresa?.bloqueio;

  return (
    <div className="space-y-5">
      <header>
        <p className="micro text-ink-400">Área técnica · invisível ao contratante</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink-900">Plataforma</h1>
        <p className="mt-1 max-w-3xl text-[13px] text-ink-500">
          Financeiro das assinaturas, atrasos, empresas em demonstração e bloqueio por falta de pagamento. O bloqueio não apaga
          nenhum dado do cliente e pode ser desfeito a qualquer momento. Atualizado em {dataHoraBR(painel.geradoEm)}.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi rotulo="MRR (receita mensal recorrente)" valor={moeda(resumo.mrr)} tom="ok" icone="carteira" detalhe={`${resumo.assinaturasAtivas} assinatura(s) ativa(s) · ARR ${moeda(resumo.arr)}`} />
        <Kpi rotulo="Vencido em risco" valor={moeda(resumo.valorVencido)} tom={resumo.valorVencido > 0 ? "erro" : "neutro"} icone="cadeado" detalhe={`${totais.emAtraso} empresa(s) em atraso`} />
        <Kpi rotulo="Pendente (no prazo)" valor={moeda(resumo.valorPendente)} tom="info" icone="grafico" detalhe={`${resumo.faturasPendentes} fatura(s) a vencer`} />
        <Kpi rotulo="Faturas vencidas" valor={String(resumo.faturasVencidas)} tom={resumo.faturasVencidas > 0 ? "alerta" : "neutro"} icone="documento" detalhe={`${totais.bloqueadas} empresa(s) bloqueada(s) de ${totais.empresas}`} />
      </div>

      <Card>
        <CardTitulo titulo="Assinaturas em atraso" descricao="Uma linha por assinatura: vencimento mais antigo em aberto, dias de atraso e valor em aberto." />
        <div className="mt-3">
          {painel.atrasos.length === 0 ? (
            <Vazio>Nenhuma assinatura em atraso.</Vazio>
          ) : (
            <Tabela colunas={colAtrasos} linhas={painel.atrasos} chave={(l) => `${l.empresaId}|${l.vencimento}`} nomeExportar="plataforma-atrasos" compacta />
          )}
        </div>
      </Card>

      <Card>
        <CardTitulo titulo="Modo demonstração" descricao="Empresas em plano pago sem assinatura ativa: usam o sistema sem pagar." />
        <div className="mt-3">
          {painel.demonstracao.length === 0 ? (
            <Vazio>Nenhuma empresa em modo demonstração.</Vazio>
          ) : (
            <Tabela colunas={colDemo} linhas={painel.demonstracao} chave={(l) => l.empresaId} nomeExportar="plataforma-demonstracao" compacta />
          )}
        </div>
      </Card>

      <Card>
        <CardTitulo titulo="Empresas e bloqueio" descricao="Bloquear exige motivo (mínimo de 10 caracteres) e fica registrado na auditoria. Bloqueada, a empresa só vê a tela de acesso suspenso." />
        <div className="mt-3">
          <Tabela colunas={colEmpresas} linhas={painel.empresas} chave={(l) => l.id} nomeExportar="plataforma-empresas" compacta />
        </div>
      </Card>

      <Modal
        aberto={Boolean(alvo)}
        aoFechar={() => !ocupado && setAlvo(null)}
        titulo={alvo ? `${alvo.acao === "bloquear" ? "Bloquear" : "Desbloquear"} · ${alvo.nome}` : "Bloqueio"}
        descricao={
          alvo?.acao === "bloquear"
            ? "A empresa perde o acesso ao painel e ao PDV. Nenhum dado é apagado."
            : "A empresa volta a acessar o painel e o PDV imediatamente."
        }
        largura="max-w-lg"
        rodape={
          <div className="flex justify-end gap-2">
            <Button variante="secundario" disabled={ocupado} onClick={() => setAlvo(null)}>
              Cancelar
            </Button>
            <Button variante={alvo?.acao === "bloquear" ? "perigo" : "primario"} icone="cadeado" disabled={ocupado || !motivoOk} onClick={confirmar}>
              {ocupado ? "Salvando…" : alvo?.acao === "bloquear" ? "Confirmar bloqueio" : "Confirmar desbloqueio"}
            </Button>
          </div>
        }
      >
        {alvo?.acao === "desbloquear" && bloqueioAtual?.ativo && (
          <div className="mb-3 rounded-lg bg-ink-50 p-3 text-[12px] text-ink-600">
            <p>
              Bloqueada desde {bloqueioAtual.desde ? dataHoraBR(bloqueioAtual.desde) : "—"} por {bloqueioAtual.porNome || "—"}.
            </p>
            <p className="mt-1">Motivo do bloqueio: {bloqueioAtual.motivo || "—"}</p>
          </div>
        )}
        <Campo
          rotulo={alvo?.acao === "bloquear" ? "Motivo do bloqueio" : "Motivo do desbloqueio"}
          obrigatorio
          dica={`Mínimo ${MOTIVO_BLOQUEIO_MIN} caracteres. Texto interno: o cliente não vê este motivo.`}
        >
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value.slice(0, MOTIVO_BLOQUEIO_MAX))}
            rows={4}
            autoFocus
            className="w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] text-ink-900 outline-none focus:border-way-500 focus:ring-2 focus:ring-way-500/20"
            placeholder={alvo?.acao === "bloquear" ? "Ex.: fatura 3 vencida há 35 dias, sem resposta ao contato" : "Ex.: pagamento confirmado no gateway"}
          />
        </Campo>
        <p className={cn("mt-1 text-[11px]", motivoOk ? "text-ink-400" : "text-rose-600")}>
          {motivoOk ? `${motivo.trim().length} caracteres` : validacao.ok ? "" : validacao.erro}
        </p>
      </Modal>
    </div>
  );
}
