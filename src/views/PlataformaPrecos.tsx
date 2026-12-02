"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { moeda } from "@/lib/dominio";
import { criarVersaoPrecoAssinatura } from "@/server/acoes/plataformaPrecos";
import type { HistoricoPrecoAssinatura } from "@/server/assinaturaPrecos";

const PLANOS_EDITAVEIS = [
  { id: "app", nome: "NKWAY Vendas" },
  { id: "me", nome: "ME / Simples" },
  { id: "loja_mais", nome: "Loja+" },
] as const;
const NOME_PLANO: Record<string, string> = { app: "NKWAY Vendas", start: "MEI Start", me: "ME / Simples", loja_mais: "Loja+" };

function dataHora(valor: string) {
  if (!valor) return "—";
  return new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function PlataformaPrecos({ precos }: { precos: HistoricoPrecoAssinatura[] }) {
  const router = useRouter();
  const [planoId, setPlanoId] = useState<(typeof PLANOS_EDITAVEIS)[number]["id"]>("app");
  const [precoMensal, setPrecoMensal] = useState("");
  const [descontoAnualPct, setDescontoAnualPct] = useState("");
  const [motivo, setMotivo] = useState("");
  const [confirmarEscopo, setConfirmarEscopo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState<{ ok: boolean; texto: string } | null>(null);

  const atual = useMemo(
    () => precos.find((p) => p.planoId === planoId && p.status === "vigente") ?? null,
    [precos, planoId],
  );

  useEffect(() => {
    setPrecoMensal(atual ? Number(atual.precoMensal).toFixed(2) : "");
    setDescontoAnualPct(atual ? Number(atual.descontoAnualPct).toFixed(2) : "20.00");
  }, [atual?.id, atual?.precoMensal, atual?.descontoAnualPct]);

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMensagem(null);
    setOcupado(true);
    try {
      const resultado = await criarVersaoPrecoAssinatura({
        planoId,
        precoMensal,
        descontoAnualPct,
        motivo,
      });
      if (!resultado.ok) {
        setMensagem({ ok: false, texto: resultado.erro });
        return;
      }
      setMensagem({
        ok: true,
        texto: `${resultado.aviso} ${resultado.contratosPreservados} contrato(s) existente(s) preservado(s); contratos alterados: ${resultado.contratosAtualizados}.`,
      });
      setMotivo("");
      setConfirmarEscopo(false);
      router.refresh();
    } catch (erro) {
      setMensagem({ ok: false, texto: erro instanceof Error ? erro.message : "Falha ao salvar preço." });
    } finally {
      setOcupado(false);
    }
  }

  const valorAnual = (preco: HistoricoPrecoAssinatura) =>
    Math.round((Number(preco.precoMensal) * (1 - Number(preco.descontoAnualPct) / 100) * 12 + Number.EPSILON) * 100) / 100;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
        <h2 className="font-bold text-emerald-900">Correção de catálogo sem reajuste automático</h2>
        <p className="mt-1 text-sm leading-relaxed text-emerald-900/80">
          Uma nova versão passa a valer somente para <strong>novas contratações</strong>. Esta ação não atualiza
          <code className="mx-1">nk_assinatura.valor_ciclo</code>, faturas, contratos existentes ou valores no Asaas.
          Reajuste de cliente ativo exige negociação e aceite explícitos, em etapa posterior.
        </p>
      </section>

      <section className="rounded-xl border border-ink-100 bg-white p-4">
        <h2 className="text-base font-bold text-ink-900">Publicar nova versão de preço</h2>
        <p className="mt-1 text-sm text-ink-500">
          O preço mensal e o desconto anual são versionados juntos. A versão anterior permanece no histórico; não é apagada.
        </p>

        <form onSubmit={salvar} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-semibold text-ink-500">Plano pago</span>
            <select
              value={planoId}
              onChange={(event) => setPlanoId(event.target.value as (typeof PLANOS_EDITAVEIS)[number]["id"])}
              className="mt-1 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900"
            >
              {PLANOS_EDITAVEIS.map((plano) => (
                <option key={plano.id} value={plano.id}>{plano.nome}</option>
              ))}
            </select>
          </label>

          <div className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-600">
            Vigente agora: <strong>{atual ? moeda(Number(atual.precoMensal)) : "sem versão"}/mês</strong>
            {atual ? ` · ${Number(atual.descontoAnualPct)}% anual` : ""}
          </div>

          <label className="block">
            <span className="text-xs font-semibold text-ink-500">Novo preço mensal (R$)</span>
            <input
              type="number"
              required
              min="0.01"
              max="100000"
              step="0.01"
              value={precoMensal}
              onChange={(event) => setPrecoMensal(event.target.value)}
              className="mt-1 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-ink-500">Desconto anual (%)</span>
            <input
              type="number"
              required
              min="0"
              max="100"
              step="0.01"
              value={descontoAnualPct}
              onChange={(event) => setDescontoAnualPct(event.target.value)}
              className="mt-1 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900"
            />
          </label>

          <div className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-600 sm:col-span-2">
            Prévia anual: <strong>{moeda(Math.round((Number(precoMensal || 0) * (1 - Number(descontoAnualPct || 0) / 100) * 12 + Number.EPSILON) * 100) / 100)}</strong>
            <span className="ml-2 text-xs text-ink-400">(somente novos contratos)</span>
          </div>

          <label className="block sm:col-span-2">
            <span className="text-xs font-semibold text-ink-500">Motivo da correção (obrigatório, fica no histórico)</span>
            <textarea
              required
              minLength={5}
              maxLength={300}
              rows={3}
              value={motivo}
              onChange={(event) => setMotivo(event.target.value)}
              placeholder="Ex.: reajuste anual pelo IPCA e custos operacionais"
              className="mt-1 w-full resize-y rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900"
            />
          </label>

          <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 sm:col-span-2">
            <input
              type="checkbox"
              checked={confirmarEscopo}
              onChange={(event) => setConfirmarEscopo(event.target.checked)}
              className="mt-0.5 accent-emerald-600"
            />
            Confirmo que a nova versão vale só para futuras contratações; licenças atuais, faturas e Asaas não serão alterados.
          </label>

          {mensagem ? (
            <p className={`rounded-lg border px-3 py-2 text-sm sm:col-span-2 ${mensagem.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
              {mensagem.texto}
            </p>
          ) : null}

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={ocupado || !atual || !precoMensal || !motivo.trim() || !confirmarEscopo}
              className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ocupado ? "Publicando versão…" : "Publicar nova versão (novos contratos)"}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-ink-100 bg-white p-4">
        <h2 className="text-base font-bold text-ink-900">Histórico do catálogo</h2>
        <p className="mt-1 text-sm text-ink-500">Versões antigas são preservadas e continuam ligadas aos contratos que as usaram.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-100 text-xs text-ink-500">
                <th className="px-2 py-2">Plano</th>
                <th className="px-2 py-2">Mensal</th>
                <th className="px-2 py-2">Desconto anual</th>
                <th className="px-2 py-2">Anual</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">Vigência desde</th>
                <th className="px-2 py-2">Vigência até</th>
                <th className="px-2 py-2">Autor / motivo</th>
              </tr>
            </thead>
            <tbody>
              {precos.map((preco) => (
                <tr key={preco.id} className="border-b border-ink-50 align-top">
                  <td className="px-2 py-2 font-semibold">{NOME_PLANO[preco.planoId] ?? preco.planoId}</td>
                  <td className="px-2 py-2 tabular">{moeda(Number(preco.precoMensal))}</td>
                  <td className="px-2 py-2 tabular">{Number(preco.descontoAnualPct)}%</td>
                  <td className="px-2 py-2 tabular">{moeda(valorAnual(preco))}</td>
                  <td className="px-2 py-2">
                    <span className={`rounded-full px-2 py-1 text-xs ${preco.status === "vigente" ? "bg-emerald-100 text-emerald-800" : "bg-ink-100 text-ink-600"}`}>
                      {preco.status}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-xs">{dataHora(preco.vigenciaInicio)}</td>
                  <td className="px-2 py-2 text-xs">{preco.vigenciaFim ? dataHora(preco.vigenciaFim) : "Atual"}</td>
                  <td className="px-2 py-2 text-xs">
                    <div>{preco.autor || "—"}</div>
                    <div className="mt-1 max-w-sm whitespace-normal text-ink-500">{preco.motivo || "—"}</div>
                  </td>
                </tr>
              ))}
              {precos.length === 0 ? <tr><td colSpan={8} className="px-2 py-6 text-center text-sm text-ink-400">Sem versões de preço no catálogo.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
