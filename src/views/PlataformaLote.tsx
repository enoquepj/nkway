"use client";

import { useMemo, useState } from "react";
import { Badge, Button, Campo, Input, Modal, Select, useToast, cn } from "@/components/ui";
import { dataBR, moeda } from "@/lib/dominio";
import { MOTIVO_BLOQUEIO_MAX, MOTIVO_BLOQUEIO_MIN, diasAte, validarMotivoBloqueio } from "@/lib/plataforma";
import { bloquearEmpresasEmLote, type ResultadoLote } from "@/server/acoes/plataforma";
import type { EmpresaPlataformaDto, PainelPlataformaDto } from "@/server/plataformaCore";

/** Bloqueio (ou agendamento) em lote a partir dos atrasos. Promessa de pagamento vigente, empresa-sede e já bloqueadas ficam de fora. */
export function PlataformaLote({ painel, aoFechar, aoConcluir }: { painel: PainelPlataformaDto; aoFechar: () => void; aoConcluir: () => void }) {
  const toast = useToast();
  const [minDias, setMinDias] = useState("30");
  const [modo, setModo] = useState("leitura");
  const [agendarPara, setAgendarPara] = useState("");
  const [motivo, setMotivo] = useState("");
  const [desmarcadas, setDesmarcadas] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<Extract<ResultadoLote, { ok: true }> | null>(null);

  const porId = useMemo(() => new Map<string, EmpresaPlataformaDto>(painel.empresas.map((e) => [e.id, e])), [painel.empresas]);
  const candidatas = useMemo(
    () =>
      painel.atrasos.filter((a) => {
        const e = porId.get(a.empresaId);
        if (!e || e.propria || e.bloqueio.ativo) return false;
        const promessa = e.promessaAte !== null && (diasAte(e.promessaAte, painel.hoje) ?? -1) >= 0;
        return a.diasAtraso >= Number(minDias) && !promessa;
      }),
    [painel, porId, minDias],
  );
  const marcadas = candidatas.filter((c) => !desmarcadas.includes(c.empresaId));
  const motivoOk = validarMotivoBloqueio(motivo).ok;

  async function confirmar() {
    setOcupado(true);
    try {
      const r = await bloquearEmpresasEmLote({ empresaIds: marcadas.map((c) => c.empresaId), motivo, modo, agendarPara });
      if (!r.ok) return toast(r.erro, "erro");
      toast(r.aviso, "ok");
      setResultado(r);
      aoConcluir();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Falha ao enviar o lote.", "erro");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Modal
      aberto
      aoFechar={() => !ocupado && aoFechar()}
      titulo="Bloquear em lote"
      descricao="Selecione as empresas em atraso. Nada é apagado; o desbloqueio é imediato."
      largura="max-w-3xl"
      rodape={
        <div className="flex justify-end gap-2">
          <Button variante="secundario" disabled={ocupado} onClick={aoFechar}>{resultado ? "Fechar" : "Cancelar"}</Button>
          {!resultado && (
            <Button variante="perigo" icone="cadeado" disabled={ocupado || !motivoOk || marcadas.length === 0 || marcadas.length > 50} onClick={confirmar}>
              {ocupado ? "Aplicando…" : `${agendarPara ? "Agendar" : modo === "leitura" ? "Colocar em leitura" : "Bloquear"} ${marcadas.length} empresa(s)`}
            </Button>
          )}
        </div>
      }
    >
      {resultado ? (
        <ul className="space-y-1 text-[13px]">
          {resultado.resultados.map((r) => (
            <li key={r.empresaId} className="flex items-center gap-2">
              <Badge tom={r.ok ? "ok" : "alerta"}>{r.ok ? "feito" : "ignorada"}</Badge>
              <span className="font-semibold text-ink-900">{porId.get(r.empresaId)?.nome ?? r.empresaId}</span>
              {r.erro && <span className="text-ink-500">— {r.erro}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div><span className="micro mb-1 block text-ink-400">Atraso mínimo</span><Select valor={minDias} aoMudar={setMinDias} opcoes={[7, 15, 30, 45, 60].map((d) => ({ valor: String(d), rotulo: `${d}+ dias` }))} /></div>
            <div><span className="micro mb-1 block text-ink-400">Modo</span><Select valor={modo} aoMudar={setModo} opcoes={[{ valor: "leitura", rotulo: "Somente leitura (consulta e exportação)" }, { valor: "total", rotulo: "Total (painel e PDV fechados)" }]} /></div>
            <div><span className="micro mb-1 block text-ink-400">Agendar para (opcional)</span><Input type="date" valor={agendarPara} aoMudar={setAgendarPara} /></div>
          </div>
          <div className="max-h-56 overflow-auto rounded-lg border border-ink-100">
            {candidatas.length === 0 ? (
              <p className="p-3 text-[13px] text-ink-400">Nenhuma empresa em atraso com esse filtro (promessa vigente e bloqueadas ficam de fora).</p>
            ) : (
              <ul className="divide-y divide-ink-50">
                {candidatas.map((c) => {
                  const ligada = !desmarcadas.includes(c.empresaId);
                  return (
                    <li key={c.empresaId} className={cn("flex items-center gap-3 px-3 py-1.5 text-[12.5px]", !ligada && "opacity-50")}>
                      <input type="checkbox" checked={ligada} onChange={() => setDesmarcadas((d) => (ligada ? [...d, c.empresaId] : d.filter((x) => x !== c.empresaId)))} />
                      <span className="min-w-0 flex-1 truncate font-semibold text-ink-900">{c.empresaNome}</span>
                      <Badge tom={c.diasAtraso >= 30 ? "erro" : "alerta"}>{c.diasAtraso} d</Badge>
                      <span className="tabular-nums text-ink-700">{moeda(c.valorEmAberto)}</span>
                      <span className="text-[11px] text-ink-400">desde {dataBR(c.vencimento)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {marcadas.length > 50 && <p className="text-[12px] text-rose-600">O lote aceita no máximo 50 empresas; desmarque algumas.</p>}
          <Campo rotulo="Motivo (vale para todas)" obrigatorio dica={`Mínimo ${MOTIVO_BLOQUEIO_MIN} caracteres. Texto interno: o cliente não vê.`}>
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value.slice(0, MOTIVO_BLOQUEIO_MAX))} rows={3} className="w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] text-ink-900 outline-none focus:border-way-500 focus:ring-2 focus:ring-way-500/20" placeholder="Ex.: atraso acima de 30 dias sem retorno aos contatos" />
          </Campo>
        </div>
      )}
    </Modal>
  );
}
