"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { moeda } from "@/lib/dominio";
import {
  decidirReajusteAssinatura,
  proporReajusteAssinatura,
  tentarAplicarReajusteAssinatura,
} from "@/server/acoes/plataformaReajustes";
import type { PainelNegociacaoAssinaturas, ReajustePainelDto } from "@/server/assinaturaReajustes";

const NOMES: Record<string, string> = { app: "NKWAY Vendas", start: "MEI Start", me: "ME / Simples", loja_mais: "Loja+" };
const CANAIS = [
  { id: "whatsapp", nome: "WhatsApp" },
  { id: "email", nome: "E-mail" },
  { id: "telefone", nome: "Telefone" },
  { id: "presencial", nome: "Presencial" },
  { id: "outro", nome: "Outro" },
];

function dataHora(valor: string | null) {
  if (!valor) return "—";
  return new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function statusLabel(status: string) {
  switch (status) {
    case "proposta": return "Aguardando resposta";
    case "aceita_pendente_gateway": return "Aceita · sincronização pendente";
    case "aplicada": return "Aplicada após aceite";
    case "recusada": return "Recusada";
    default: return status;
  }
}

export function PlataformaReajustes({ dados }: { dados: PainelNegociacaoAssinaturas }) {
  const router = useRouter();
  const [alvoProposta, setAlvoProposta] = useState<(typeof dados.assinaturas)[number] | null>(null);
  const [valorProposto, setValorProposto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [alvoDecisao, setAlvoDecisao] = useState<ReajustePainelDto | null>(null);
  const [canal, setCanal] = useState("whatsapp");
  const [decididoPor, setDecididoPor] = useState("");
  const [evidencia, setEvidencia] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState<{ ok: boolean; texto: string } | null>(null);

  function abrirProposta(assinatura: (typeof dados.assinaturas)[number]) {
    setMensagem(null);
    setAlvoProposta(assinatura);
    setValorProposto(String((assinatura.valorCatalogoSugerido ?? assinatura.valorCicloContratado).toFixed(2)));
    setMotivo(`Proposta individual para ${NOMES[assinatura.planoId] ?? assinatura.planoId}; valor sujeito ao aceite direto do assinante.`);
  }

  async function enviarProposta(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!alvoProposta) return;
    setOcupado(true);
    setMensagem(null);
    try {
      const resultado = await proporReajusteAssinatura({
        assinaturaId: alvoProposta.id,
        valorProposto,
        motivo,
      });
      if (!resultado.ok) {
        setMensagem({ ok: false, texto: resultado.erro });
        return;
      }
      setMensagem({ ok: true, texto: resultado.aviso });
      setAlvoProposta(null);
      router.refresh();
    } catch (erro) {
      setMensagem({ ok: false, texto: erro instanceof Error ? erro.message : "Falha ao registrar a proposta." });
    } finally {
      setOcupado(false);
    }
  }

  async function registrarDecisao(decisao: "aceita" | "recusada") {
    if (!alvoDecisao) return;
    setOcupado(true);
    setMensagem(null);
    try {
      const resultado = await decidirReajusteAssinatura({
        reajusteId: alvoDecisao.id,
        decisao,
        canal,
        decididoPor,
        evidencia,
      });
      if (!resultado.ok) {
        setMensagem({ ok: false, texto: resultado.erro });
        return;
      }
      setMensagem({ ok: true, texto: resultado.aviso ?? (resultado.status === "recusada" ? "Recusa registrada; valor inalterado." : "Decisão registrada.") });
      setAlvoDecisao(null);
      setDecididoPor("");
      setEvidencia("");
      router.refresh();
    } catch (erro) {
      setMensagem({ ok: false, texto: erro instanceof Error ? erro.message : "Falha ao registrar a decisão." });
    } finally {
      setOcupado(false);
    }
  }

  async function tentarSincronizar(reajusteId: string) {
    setOcupado(true);
    setMensagem(null);
    try {
      const resultado = await tentarAplicarReajusteAssinatura({ reajusteId });
      if (!resultado.ok) {
        setMensagem({ ok: false, texto: resultado.erro });
        return;
      }
      setMensagem({ ok: true, texto: resultado.aviso ?? "Sincronização concluída." });
      router.refresh();
    } catch (erro) {
      setMensagem({ ok: false, texto: erro instanceof Error ? erro.message : "Falha ao sincronizar o gateway." });
    } finally {
      setOcupado(false);
    }
  }

  const pendentes = dados.reajustes.filter((r) => r.status === "proposta" || r.status === "aceita_pendente_gateway");

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <h2 className="font-bold text-amber-950">Reajuste individual — aceite obrigatório</h2>
        <p className="mt-1 text-sm leading-relaxed text-amber-950/80">
          Abrir uma proposta não muda cobrança alguma. O valor só é aplicado depois de registrar a decisão direta do
          assinante com canal, responsável e evidência. No Asaas, a atualização atinge apenas cobranças futuras;
          faturas já geradas não são atualizadas.
        </p>
      </section>

      {mensagem ? (
        <div className={`rounded-lg border px-3 py-2 text-sm ${mensagem.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
          {mensagem.texto}
        </div>
      ) : null}

      <section className="rounded-xl border border-ink-100 bg-white p-4">
        <h2 className="text-base font-bold text-ink-900">Contratos ativos e valor preservado</h2>
        <p className="mt-1 text-sm text-ink-500">A coluna de catálogo é apenas uma referência para a conversa; não é aplicada até o aceite.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead><tr className="border-b border-ink-100 text-xs text-ink-500">
              <th className="px-2 py-2">Assinante</th><th className="px-2 py-2">Plano/ciclo</th><th className="px-2 py-2">Status/gateway</th><th className="px-2 py-2">Contrato atual</th><th className="px-2 py-2">Catálogo atual*</th><th className="px-2 py-2">Ação</th>
            </tr></thead>
            <tbody>
              {dados.assinaturas.map((a) => (
                <tr key={a.id} className="border-b border-ink-50 align-top">
                  <td className="px-2 py-2"><div className="font-semibold">{a.empresaNome}</div><div className="text-xs text-ink-500">{a.cnpj}</div></td>
                  <td className="px-2 py-2">{NOMES[a.planoId] ?? a.planoId} · {a.ciclo}</td>
                  <td className="px-2 py-2"><div>{a.status}</div><div className="text-xs text-ink-500">{a.gateway}</div></td>
                  <td className="px-2 py-2 font-semibold">{moeda(a.valorCicloContratado)}/{a.ciclo === "anual" ? "ano" : "mês"}</td>
                  <td className="px-2 py-2">{a.valorCatalogoSugerido === null ? "—" : `${moeda(a.valorCatalogoSugerido)}/${a.ciclo === "anual" ? "ano" : "mês"}`}</td>
                  <td className="px-2 py-2">
                    {a.propostaAberta ? <span className="text-xs text-amber-800">proposta aberta</span> : (
                      <button type="button" disabled={!a.podeAplicarAutomaticamente || ocupado} onClick={() => abrirProposta(a)} className="rounded-md border border-ink-200 px-2.5 py-1.5 text-xs font-semibold text-ink-800 hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-50">
                        {a.podeAplicarAutomaticamente ? "Propor reajuste" : "Gateway não suportado"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {dados.assinaturas.length === 0 ? <tr><td colSpan={6} className="px-2 py-8 text-center text-sm text-ink-400">Nenhuma assinatura ativa para negociar.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-ink-400">*Preço vigente para novos contratos. Valores contratados não mudam com correção de catálogo.</p>
      </section>

      <section className="rounded-xl border border-ink-100 bg-white p-4">
        <h2 className="text-base font-bold text-ink-900">Propostas e decisões</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead><tr className="border-b border-ink-100 text-xs text-ink-500">
              <th className="px-2 py-2">Assinante</th><th className="px-2 py-2">De → para</th><th className="px-2 py-2">Situação</th><th className="px-2 py-2">Motivo/evidência</th><th className="px-2 py-2">Datas</th><th className="px-2 py-2">Ação</th>
            </tr></thead>
            <tbody>
              {dados.reajustes.map((r) => (
                <tr key={r.id} className="border-b border-ink-50 align-top">
                  <td className="px-2 py-2"><div className="font-semibold">{r.empresaNome}</div><div className="text-xs text-ink-500">{r.cnpj}</div></td>
                  <td className="px-2 py-2 font-semibold">{moeda(r.valorAtual)} → {moeda(r.valorProposto)}<div className="text-xs font-normal text-ink-500">/{r.ciclo === "anual" ? "ano" : "mês"}</div></td>
                  <td className="px-2 py-2"><div>{r.status === "proposta" ? "Aguardando resposta" : r.status === "aceita_pendente_gateway" ? "Aceita · sincronização pendente" : r.status === "aplicada" ? "Aplicada após aceite" : "Recusada"}</div><div className="text-xs text-ink-500">{r.gateway}</div>{r.erroGateway ? <div className="mt-1 max-w-xs text-xs text-rose-700">{r.erroGateway}</div> : null}</td>
                  <td className="px-2 py-2 text-xs"><div>{r.motivo}</div>{r.evidenciaAceite ? <div className="mt-1 text-ink-500">{r.canalDecisao} · {r.decididoPor}: {r.evidenciaAceite}</div> : null}</td>
                  <td className="px-2 py-2 text-xs"><div>Proposta {dataHora(r.propostaEm)}</div>{r.decididoEm ? <div>Decisão {dataHora(r.decididoEm)}</div> : null}{r.aplicadoEm ? <div>Aplicada {dataHora(r.aplicadoEm)}</div> : null}</td>
                  <td className="px-2 py-2">
                    {r.status === "proposta" ? <button type="button" disabled={ocupado} onClick={() => { setAlvoDecisao(r); setMensagem(null); }} className="rounded-md border border-ink-200 px-2.5 py-1.5 text-xs font-semibold text-ink-800 hover:bg-ink-50 disabled:opacity-50">Registrar decisão</button> : null}
                    {r.status === "aceita_pendente_gateway" ? <button type="button" disabled={ocupado} onClick={() => void tentarSincronizar(r.id)} className="rounded-md border border-amber-300 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50">Tentar sincronizar</button> : null}
                  </td>
                </tr>
              ))}
              {dados.reajustes.length === 0 ? <tr><td colSpan={6} className="px-2 py-8 text-center text-sm text-ink-400">Nenhuma proposta de reajuste registrada.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-ink-400">Faturas já geradas permanecem com o valor original. Só novos ciclos futuros recebem o valor após confirmação do gateway.</p>
      </section>

      {alvoProposta ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <section className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <h3 className="text-lg font-bold text-ink-900">Propor reajuste individual</h3>
            <p className="mt-1 text-sm text-ink-600">{alvoProposta.empresaNome} · contrato atual {moeda(alvoProposta.valorCicloContratado)}/{alvoProposta.ciclo === "anual" ? "ano" : "mês"}. A proposta não muda a cobrança.</p>
            <form onSubmit={enviarProposta} className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-ink-500">Novo valor do ciclo (R$)
                <input type="number" min="0.01" max="1000000" step="0.01" required value={valorProposto} onChange={(e) => setValorProposto(e.target.value)} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-900" />
              </label>
              <label className="block text-xs font-semibold text-ink-500">Motivo da proposta
                <textarea minLength={5} maxLength={400} required value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-900" />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAlvoProposta(null)} className="rounded-lg border border-ink-200 px-3 py-2 text-sm">Cancelar</button>
                <button type="submit" disabled={ocupado} className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{ocupado ? "Registrando…" : "Registrar proposta"}</button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {alvoDecisao ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <section className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <h3 className="text-lg font-bold text-ink-900">Registrar decisão do assinante</h3>
            <p className="mt-1 text-sm text-ink-600">{alvoDecisao.empresaNome}: {moeda(alvoDecisao.valorAtual)} → {moeda(alvoDecisao.valorProposto)} por {alvoDecisao.ciclo === "anual" ? "ano" : "mês"}.</p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-ink-500">Canal da negociação
                <select value={canal} onChange={(e) => setCanal(e.target.value)} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-900">
                  {CANAIS.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-ink-500">Assinante/responsável que decidiu
                <input value={decididoPor} onChange={(e) => setDecididoPor(e.target.value)} minLength={2} maxLength={120} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-900" />
              </label>
              <label className="block text-xs font-semibold text-ink-500">Evidência (data, contato, resumo do aceite/recusa)
                <textarea value={evidencia} onChange={(e) => setEvidencia(e.target.value)} minLength={8} maxLength={1000} rows={3} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-900" />
              </label>
              <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Aceitar atualiza Asaas somente para cobranças futuras. Faturas já emitidas não são alteradas.</p>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setAlvoDecisao(null)} className="rounded-lg border border-ink-200 px-3 py-2 text-sm">Cancelar</button>
                <button type="button" disabled={ocupado || evidencia.trim().length < 8 || decididoPor.trim().length < 2} onClick={() => void registrarDecisao("recusada")} className="rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-800 disabled:opacity-50">Recusada</button>
                <button type="button" disabled={ocupado || evidencia.trim().length < 8 || decididoPor.trim().length < 2} onClick={() => void registrarDecisao("aceita")} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Aceita pelo assinante</button>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
