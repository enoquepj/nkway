"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Modal, useToast, cn } from "@/components/ui";
import { dataBR, dataHoraBR, mascaraDocumento, moeda } from "@/lib/dominio";
import { linkEmail, linkWhatsapp, mensagemCobranca } from "@/lib/plataforma";
import { obterFichaEmpresa } from "@/server/acoes/plataforma";
import type { EmpresaPlataformaDto, FichaEmpresaDto } from "@/server/plataformaCore";
import { ContratosFicha } from "./PlataformaContratos";
import { GestaoComercial, LinhaDoTempo } from "./PlataformaGestaoFicha";
import { SITUACAO, STATUS_ASSINATURA, STATUS_FATURA, copiarTexto } from "./plataformaUi";

export type PermissoesPlataforma = { bloquear: boolean; notas: boolean; comercial: boolean; contratos: boolean };

function Secao({ titulo, children, acao }: { titulo: string; children: ReactNode; acao?: ReactNode }) {
  return (
    <section className="rounded-xl border border-ink-100 p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-500">{titulo}</h3>
        {acao}
      </div>
      {children}
    </section>
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="micro text-ink-400">{rotulo}</p>
      <div className="mt-0.5 text-[13px] font-semibold text-ink-900">{children}</div>
    </div>
  );
}

const estiloLink = "inline-flex items-center rounded-lg px-3 py-1.5 text-[12px] font-semibold transition";

export function PlataformaFicha({
  empresa,
  permissoes,
  aoFechar,
  aoBloquear,
}: {
  empresa: EmpresaPlataformaDto;
  permissoes: PermissoesPlataforma;
  aoFechar: () => void;
  aoBloquear: (id: string, nome: string, acao: "bloquear" | "desbloquear" | "cancelar_agendamento") => void;
}) {
  const toast = useToast();
  const router = useRouter();
  const [ficha, setFicha] = useState<FichaEmpresaDto | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(
    (limpar: boolean) => {
      let cancelado = false;
      if (limpar) setFicha(null);
      setErro("");
      obterFichaEmpresa({ empresaId: empresa.id })
        .then((r) => {
          if (cancelado) return;
          if (r.ok) setFicha(r.ficha);
          else setErro(r.erro);
        })
        .catch((e) => !cancelado && setErro(e instanceof Error ? e.message : "Falha ao abrir a ficha."));
      return () => {
        cancelado = true;
      };
    },
    [empresa.id],
  );

  useEffect(() => carregar(true), [carregar]);

  /** depois de uma ação: recarrega a ficha e atualiza o painel (fila, filtros, situação) */
  const aoAtualizar = () => {
    carregar(false);
    router.refresh();
  };

  const copiar = async (texto: string, rotulo: string) => {
    const ok = await copiarTexto(texto);
    toast(ok ? `${rotulo} copiado.` : "Não foi possível copiar.", ok ? "ok" : "erro");
  };

  const e = ficha?.empresa ?? empresa;
  const abertas = ficha?.faturas.filter((f) => f.status === "pendente" || f.status === "vencida") ?? [];
  const msg = mensagemCobranca({
    empresa: e.nome,
    faturas: abertas.map((f) => ({ numero: f.numero, competencia: f.competencia, valor: f.valor, vencimento: f.vencimento, diasAtraso: f.diasAtraso, checkoutUrl: f.checkoutUrl })),
  });
  const wa = abertas.length ? linkWhatsapp(e.telefone, msg) : null;
  const mail = abertas.length ? linkEmail(e.emailCobranca || e.email, "Fatura NKWAY em aberto", msg) : null;

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={e.nome}
      descricao={`${mascaraDocumento(e.cnpj)} · ${e.municipio ? `${e.municipio}/` : ""}${e.uf} · ${e.regime.toUpperCase()}`}
      largura="max-w-5xl"
      rodape={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {wa ? (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={cn(estiloLink, "bg-emerald-600 text-white hover:bg-emerald-700")}>
                Cobrar no WhatsApp
              </a>
            ) : (
              <span className={cn(estiloLink, "cursor-not-allowed bg-ink-100 text-ink-400")} title={abertas.length ? "Telefone não cadastrado ou inválido" : "Sem fatura em aberto"}>
                Cobrar no WhatsApp
              </span>
            )}
            {mail ? (
              <a href={mail} className={cn(estiloLink, "border border-ink-300 bg-white text-ink-800 hover:bg-ink-50")}>
                Cobrar por e-mail
              </a>
            ) : (
              <span className={cn(estiloLink, "cursor-not-allowed bg-ink-100 text-ink-400")} title={abertas.length ? "E-mail não cadastrado ou inválido" : "Sem fatura em aberto"}>
                Cobrar por e-mail
              </span>
            )}
            {abertas.length > 0 && (
              <Button variante="fantasma" tamanho="sm" onClick={() => copiar(msg, "Mensagem de cobrança")}>
                Copiar mensagem
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {permissoes.bloquear && !e.propria && (
              <>
                {e.bloqueio.agendado && (
                  <Button variante="fantasma" onClick={() => aoBloquear(e.id, e.nome, "cancelar_agendamento")}>
                    Cancelar agendamento
                  </Button>
                )}
                {e.bloqueio.ativo && e.bloqueio.modo === "leitura" && (
                  <Button variante="perigo" icone="cadeado" onClick={() => aoBloquear(e.id, e.nome, "bloquear")}>
                    Bloquear totalmente
                  </Button>
                )}
                <Button variante={e.bloqueio.ativo ? "secundario" : "perigo"} icone="cadeado" onClick={() => aoBloquear(e.id, e.nome, e.bloqueio.ativo ? "desbloquear" : "bloquear")}>
                  {e.bloqueio.ativo ? "Desbloquear" : "Bloquear"}
                </Button>
              </>
            )}
            <Button variante="secundario" onClick={aoFechar}>
              Fechar
            </Button>
          </div>
        </div>
      }
    >
      {erro && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-[13px] text-rose-800">{erro}</p>}
      {!ficha && !erro && <p className="py-8 text-center text-[13px] text-ink-400">Carregando a ficha…</p>}

      {ficha && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tom={SITUACAO[e.situacao].tom}>{SITUACAO[e.situacao].rotulo}</Badge>
            <Badge tom="neutro">{e.planoNome}</Badge>
            {e.propria && <Badge tom="info">empresa-sede</Badge>}
            {e.diasAtraso > 0 && <Badge tom="erro">{e.diasAtraso} d em atraso · {moeda(e.valorEmAberto)}</Badge>}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <Secao titulo="Cadastro e contato">
              <div className="grid grid-cols-2 gap-3">
                <Dado rotulo="Razão social">{e.razaoSocial}</Dado>
                <Dado rotulo="Cliente desde">{dataBR(e.criadoEm)}</Dado>
                <Dado rotulo="Telefone">{e.telefone || "—"}</Dado>
                <Dado rotulo="E-mail">{e.email || "—"}</Dado>
                <Dado rotulo="E-mail de cobrança">{e.emailCobranca || "—"}</Dado>
                <Dado rotulo="Teste até">{e.trialAte ? dataBR(e.trialAte) : "—"}</Dado>
              </div>
            </Secao>

            <Secao titulo="Uso e atividade">
              <div className="grid grid-cols-2 gap-3">
                <Dado rotulo="Última atividade">{ficha.uso.ultimoLogin || ficha.uso.ultimaVenda ? dataHoraBR(e.ultimaAtividade) : "Nunca usou"}</Dado>
                <Dado rotulo="Último login">{ficha.uso.ultimoLogin ? dataHoraBR(ficha.uso.ultimoLogin) : "—"}</Dado>
                <Dado rotulo="Vendas (30 dias)">{ficha.uso.vendas30d}</Dado>
                <Dado rotulo="Notas fiscais (30 dias)">{ficha.uso.docs30d}</Dado>
                <Dado rotulo="Produtos cadastrados">{ficha.uso.produtos}</Dado>
                <Dado rotulo="Usuários ativos">{ficha.usuarios.filter((u) => u.ativo).length} de {ficha.usuarios.length}</Dado>
              </div>
            </Secao>
          </div>

          <Secao titulo="Assinatura">
            {ficha.assinaturas.length === 0 ? (
              <p className="text-[13px] text-ink-400">Sem assinatura registrada{e.preco > 0 ? " — plano pago em modo demonstração." : "."}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[12.5px]">
                  <thead>
                    <tr className="text-left text-[10.5px] uppercase text-ink-400">
                      <th className="py-1 pr-3">Status</th><th className="pr-3">Plano</th><th className="pr-3">Ciclo</th><th className="pr-3">Forma</th><th className="pr-3 text-right">Valor</th><th className="pr-3">Próx. venc.</th><th>Gateway</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ficha.assinaturas.map((a) => (
                      <tr key={a.id} className="border-t border-ink-100">
                        <td className="py-1.5 pr-3"><Badge tom={a.status === "ativa" ? "ok" : a.status === "cancelada" ? "neutro" : "alerta"}>{STATUS_ASSINATURA[a.status] ?? a.status}</Badge></td>
                        <td className="pr-3">{a.planoId}</td>
                        <td className="pr-3">{a.ciclo}{a.cancelarAoFimDoCiclo ? " · cancela no fim" : ""}</td>
                        <td className="pr-3">{a.formaPagamento}</td>
                        <td className="pr-3 text-right tabular-nums">{moeda(a.valorCiclo)}</td>
                        <td className="pr-3">{dataBR(a.proximoVencimento)}</td>
                        <td>{a.gateway}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Secao>

          <Secao titulo={`Faturas (${ficha.faturas.length})`}>
            {ficha.faturas.length === 0 ? (
              <p className="text-[13px] text-ink-400">Nenhuma fatura.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[12.5px]">
                  <thead>
                    <tr className="text-left text-[10.5px] uppercase text-ink-400">
                      <th className="py-1 pr-3">Nº</th><th className="pr-3">Competência</th><th className="pr-3">Vencimento</th><th className="pr-3 text-right">Valor</th><th className="pr-3">Status</th><th>Pagamento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ficha.faturas.map((f) => (
                      <tr key={f.id} className="border-t border-ink-100 align-top">
                        <td className="py-1.5 pr-3">{f.numero}</td>
                        <td className="pr-3">{f.competencia || "—"}</td>
                        <td className="pr-3">{dataBR(f.vencimento)}{f.emAtraso ? <span className="ml-1 text-rose-600">({f.diasAtraso} d)</span> : null}</td>
                        <td className="pr-3 text-right tabular-nums">{moeda(f.valor)}</td>
                        <td className="pr-3"><Badge tom={f.emAtraso && f.status === "pendente" ? "erro" : STATUS_FATURA[f.status]?.tom ?? "neutro"}>{f.emAtraso && f.status === "pendente" ? "Vencida" : STATUS_FATURA[f.status]?.rotulo ?? f.status}</Badge></td>
                        <td className="text-[11.5px]">
                          {f.pagoEm ? <span className="text-ink-500">paga em {dataBR(f.pagoEm)}</span> : null}
                          <span className="inline-flex flex-wrap gap-1">
                            {f.checkoutUrl && <a href={f.checkoutUrl} target="_blank" rel="noopener noreferrer" className="rounded border border-ink-300 px-1.5 py-0.5 font-semibold hover:bg-ink-50">Link</a>}
                            {f.pixPayload && <button type="button" onClick={() => copiar(f.pixPayload, "PIX copia e cola")} className="rounded border border-ink-300 px-1.5 py-0.5 font-semibold hover:bg-ink-50">Copiar PIX</button>}
                            {f.linhaDigitavel && <button type="button" onClick={() => copiar(f.linhaDigitavel, "Linha digitável")} className="rounded border border-ink-300 px-1.5 py-0.5 font-semibold hover:bg-ink-50">Copiar boleto</button>}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Secao>

          <div className="grid gap-3 md:grid-cols-2">
            <Secao titulo="Saúde fiscal">
              <div className="grid grid-cols-2 gap-3">
                <Dado rotulo="Ambiente">{ficha.saude.ambiente === "1" ? <Badge tom="ok">Produção</Badge> : ficha.saude.ambiente === "2" ? <Badge tom="info">Homologação</Badge> : "—"}</Dado>
                <Dado rotulo="DF-e">{ficha.saude.dfeAtivo ? "Ativo" : "Desligado"}</Dado>
                <Dado rotulo="Certificado A1">{ficha.saude.certificadoNome || "Não cadastrado"}</Dado>
                <Dado rotulo="Validade">
                  {ficha.saude.certificadoValidade ? (
                    <Badge tom={(ficha.saude.certificadoDias ?? 999) < 0 ? "erro" : (ficha.saude.certificadoDias ?? 999) <= 15 ? "alerta" : "ok"}>
                      {dataBR(ficha.saude.certificadoValidade)} ({ficha.saude.certificadoDias} d)
                    </Badge>
                  ) : "—"}
                </Dado>
              </div>
              {ficha.saude.eventosFiscais.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-ink-100 pt-2 text-[11.5px] text-ink-600">
                  {ficha.saude.eventosFiscais.map((ev, i) => (
                    <li key={i}><span className="font-semibold">{ev.tipo}</span> · {ev.descricao} <span className="text-ink-400">({dataHoraBR(ev.quando)})</span></li>
                  ))}
                </ul>
              )}
            </Secao>

            <Secao titulo={`Usuários (${ficha.usuarios.length})`}>
              <ul className="space-y-1.5 text-[12.5px]">
                {ficha.usuarios.map((u) => (
                  <li key={u.id} className="flex items-baseline justify-between gap-2 border-b border-ink-50 pb-1 last:border-0">
                    <span className="min-w-0 truncate"><span className="font-semibold text-ink-900">{u.nome}</span> <span className="text-ink-400">{u.email}</span></span>
                    <span className="shrink-0 text-[11px] text-ink-500">{u.ativo ? u.papel : "inativo"} · {u.ultimoAcesso ? dataBR(u.ultimoAcesso) : "nunca entrou"}</span>
                  </li>
                ))}
              </ul>
            </Secao>
          </div>

          <GestaoComercial ficha={ficha} podeNotas={permissoes.notas} podeComercial={permissoes.comercial} aoAtualizar={aoAtualizar} />
          <LinhaDoTempo ficha={ficha} podeNotas={permissoes.notas} aoAtualizar={aoAtualizar} />
          {permissoes.contratos && ficha.contratos && <ContratosFicha ficha={ficha} aoAtualizar={aoAtualizar} />}

          <Secao titulo="Bloqueio">
            {e.bloqueio.ativo ? (
              <p className="text-[13px] text-rose-800">
                {e.bloqueio.modo === "leitura" ? "Em modo somente leitura" : "Bloqueada"}
                {e.bloqueio.origem === "agendado" ? " (por agendamento)" : ""} desde {e.bloqueio.desde ? dataHoraBR(e.bloqueio.desde) : "—"} por {e.bloqueio.porNome || "—"}. Motivo: {e.bloqueio.motivo || "—"}
              </p>
            ) : (
              <p className="text-[13px] text-ink-500">Sem bloqueio vigente.</p>
            )}
            {e.bloqueio.agendado && (
              <p className="mt-1 text-[12.5px] text-violet-800">
                Bloqueio {e.bloqueio.agendado.modo === "leitura" ? "em somente leitura" : "total"} agendado para {dataBR(e.bloqueio.agendado.em)} por {e.bloqueio.agendado.porNome || "—"}. Motivo: {e.bloqueio.agendado.motivo}
              </p>
            )}
            {e.bloqueio.historico.length > 0 && (
              <ul className="mt-2 space-y-1 text-[11.5px] text-ink-600">
                {e.bloqueio.historico.map((h, i) => (
                  <li key={i}>{dataHoraBR(h.em)} · <strong>{h.acao === "bloqueou" ? `Bloqueou${h.modo === "leitura" ? " (leitura)" : ""}` : h.acao === "desbloqueou" ? "Desbloqueou" : h.acao === "agendou" ? "Agendou" : "Cancelou agendamento"}</strong> · {h.porNome} · {h.motivo}</li>
                ))}
              </ul>
            )}
          </Secao>
        </div>
      )}
    </Modal>
  );
}
