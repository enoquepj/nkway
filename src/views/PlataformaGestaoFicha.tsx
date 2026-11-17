"use client";

import { useState, type ReactNode } from "react";
import { Badge, Button, Input, Select, useToast } from "@/components/ui";
import { dataBR, dataHoraBR } from "@/lib/dominio";
import { CANAIS_CONTATO, RESULTADOS_CONTATO, TEXTO_EVENTO_MAX } from "@/lib/plataforma";
import { definirCortesia, prorrogarTeste, registrarEvento, salvarEtiquetasResponsavel } from "@/server/acoes/plataformaGestao";
import type { FichaEmpresaDto } from "@/server/plataformaCore";

/** Gestão comercial (responsável, etiquetas, cortesia, teste) e linha do tempo da empresa. Etapa B. */

export const ROTULO_EVENTO: Record<string, { rotulo: string; tom: "neutro" | "ok" | "alerta" | "erro" | "info" | "roxo" }> = {
  nota: { rotulo: "Nota", tom: "neutro" },
  contato: { rotulo: "Contato", tom: "info" },
  promessa: { rotulo: "Promessa", tom: "alerta" },
  prorrogacao: { rotulo: "Teste prorrogado", tom: "roxo" },
  cortesia: { rotulo: "Cortesia", tom: "ok" },
  etiqueta: { rotulo: "Responsável/etiquetas", tom: "neutro" },
  contrato: { rotulo: "Contrato", tom: "ok" },
};
const ROTULO_CANAL: Record<string, string> = { whatsapp: "WhatsApp", email: "E-mail", telefone: "Telefone", presencial: "Presencial", outro: "Outro" };
const ROTULO_RESULTADO: Record<string, string> = { atendeu: "Atendeu", nao_atendeu: "Não atendeu", prometeu_pagar: "Prometeu pagar", recusou: "Recusou", sem_retorno: "Sem retorno" };

const caixaTexto = "w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] text-ink-900 outline-none focus:border-way-500 focus:ring-2 focus:ring-way-500/20";

function Rotulo({ children }: { children: ReactNode }) {
  return <span className="micro mb-1 block text-ink-400">{children}</span>;
}

export function GestaoComercial({ ficha, podeNotas, podeComercial, aoAtualizar }: { ficha: FichaEmpresaDto; podeNotas: boolean; podeComercial: boolean; aoAtualizar: () => void }) {
  const toast = useToast();
  const e = ficha.empresa;
  const a = ficha.atributos;
  const [responsavel, setResponsavel] = useState(a.responsavel);
  const [etiquetas, setEtiquetas] = useState(a.etiquetas.join(", "));
  const [cortesiaAte, setCortesiaAte] = useState("");
  const [motivoCortesia, setMotivoCortesia] = useState("");
  const [dias, setDias] = useState("7");
  const [motivoTeste, setMotivoTeste] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function rodar(fn: () => Promise<{ ok: true; aviso: string } | { ok: false; erro: string }>, aoSucesso?: () => void) {
    setOcupado(true);
    try {
      const r = await fn();
      toast(r.ok ? r.aviso : r.erro, r.ok ? "ok" : "erro");
      if (r.ok) {
        aoSucesso?.();
        aoAtualizar();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Falha ao enviar a ação.", "erro");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="rounded-xl border border-ink-100 p-3.5">
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-ink-500">Gestão comercial</h3>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-2">
          <p className="text-[12px] font-semibold text-ink-700">Responsável e etiquetas</p>
          <div>
            <Rotulo>Responsável pelo cliente</Rotulo>
            <Input valor={responsavel} aoMudar={setResponsavel} disabled={!podeNotas} placeholder="Nome de quem cuida" maxLength={80} />
          </div>
          <div>
            <Rotulo>Etiquetas (separe por vírgula)</Rotulo>
            <Input valor={etiquetas} aoMudar={setEtiquetas} disabled={!podeNotas} placeholder="parceiro, piloto, risco-saida" />
          </div>
          {a.etiquetas.length > 0 && <div className="flex flex-wrap gap-1">{a.etiquetas.map((t) => <Badge key={t} tom="neutro">{t}</Badge>)}</div>}
          {podeNotas && (
            <Button tamanho="sm" disabled={ocupado} onClick={() => rodar(() => salvarEtiquetasResponsavel({ empresaId: e.id, responsavel, etiquetas }))}>
              Salvar
            </Button>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-[12px] font-semibold text-ink-700">Cortesia</p>
          <p className="text-[12.5px] text-ink-600">
            {a.cortesiaVigente ? <>Vigente até <strong>{dataBR(a.cortesiaAte)}</strong>{a.cortesiaMotivo ? ` — ${a.cortesiaMotivo}` : ""}</> : "Sem cortesia vigente."}
          </p>
          {podeComercial && (
            <>
              <div>
                <Rotulo>Até quando (concessão)</Rotulo>
                <Input type="date" valor={cortesiaAte} aoMudar={setCortesiaAte} />
              </div>
              <div>
                <Rotulo>Motivo (mín. 10 caracteres)</Rotulo>
                <Input valor={motivoCortesia} aoMudar={setMotivoCortesia} placeholder="Ex.: parceiro piloto até a homologação" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button tamanho="sm" disabled={ocupado || !cortesiaAte} onClick={() => rodar(() => definirCortesia({ empresaId: e.id, ate: cortesiaAte, motivo: motivoCortesia }), () => setMotivoCortesia(""))}>
                  Conceder
                </Button>
                {a.cortesiaVigente && (
                  <Button tamanho="sm" variante="secundario" disabled={ocupado} onClick={() => rodar(() => definirCortesia({ empresaId: e.id, ate: null, motivo: motivoCortesia }), () => setMotivoCortesia(""))}>
                    Remover
                  </Button>
                )}
              </div>
            </>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-[12px] font-semibold text-ink-700">Período de teste</p>
          <p className="text-[12.5px] text-ink-600">{e.trialAte ? <>Teste até <strong>{dataBR(e.trialAte)}</strong></> : "Sem período de teste."}</p>
          {podeComercial && (
            <>
              <div>
                <Rotulo>Prorrogar por</Rotulo>
                <Select valor={dias} aoMudar={setDias} opcoes={[3, 7, 14, 21, 30].map((d) => ({ valor: String(d), rotulo: `${d} dias` }))} />
              </div>
              <div>
                <Rotulo>Motivo (mín. 10 caracteres)</Rotulo>
                <Input valor={motivoTeste} aoMudar={setMotivoTeste} placeholder="Ex.: cliente pediu mais tempo para migrar" />
              </div>
              <Button tamanho="sm" disabled={ocupado} onClick={() => rodar(() => prorrogarTeste({ empresaId: e.id, dias: Number(dias), motivo: motivoTeste }), () => setMotivoTeste(""))}>
                Prorrogar teste
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function LinhaDoTempo({ ficha, podeNotas, aoAtualizar }: { ficha: FichaEmpresaDto; podeNotas: boolean; aoAtualizar: () => void }) {
  const toast = useToast();
  const [tipo, setTipo] = useState("nota");
  const [canal, setCanal] = useState("whatsapp");
  const [resultado, setResultado] = useState("");
  const [promessaAte, setPromessaAte] = useState("");
  const [textoEvento, setTextoEvento] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function registrar() {
    setOcupado(true);
    try {
      const r = await registrarEvento({ empresaId: ficha.empresa.id, tipo, texto: textoEvento, canal: tipo === "contato" ? canal : "", resultado: tipo === "contato" ? resultado : "", promessaAte: tipo === "promessa" ? promessaAte : "" });
      toast(r.ok ? r.aviso : r.erro, r.ok ? "ok" : "erro");
      if (r.ok) {
        setTextoEvento("");
        setPromessaAte("");
        aoAtualizar();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Falha ao registrar.", "erro");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="rounded-xl border border-ink-100 p-3.5">
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-ink-500">Linha do tempo e contatos</h3>
      {podeNotas && (
        <div className="mb-3 space-y-2 rounded-lg bg-ink-50 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Rotulo>Tipo</Rotulo>
              <Select valor={tipo} aoMudar={setTipo} opcoes={[{ valor: "nota", rotulo: "Nota interna" }, { valor: "contato", rotulo: "Contato com o cliente" }, { valor: "promessa", rotulo: "Promessa de pagamento" }]} />
            </div>
            {tipo === "contato" && (
              <>
                <div>
                  <Rotulo>Canal</Rotulo>
                  <Select valor={canal} aoMudar={setCanal} opcoes={CANAIS_CONTATO.map((c) => ({ valor: c, rotulo: ROTULO_CANAL[c] }))} />
                </div>
                <div>
                  <Rotulo>Resultado</Rotulo>
                  <Select valor={resultado} aoMudar={setResultado} opcoes={[{ valor: "", rotulo: "—" }, ...RESULTADOS_CONTATO.map((r) => ({ valor: r, rotulo: ROTULO_RESULTADO[r] }))]} />
                </div>
              </>
            )}
            {tipo === "promessa" && (
              <div>
                <Rotulo>Prometeu pagar até</Rotulo>
                <Input type="date" valor={promessaAte} aoMudar={setPromessaAte} />
              </div>
            )}
          </div>
          <textarea value={textoEvento} onChange={(ev) => setTextoEvento(ev.target.value.slice(0, TEXTO_EVENTO_MAX))} rows={2} className={caixaTexto} placeholder={tipo === "promessa" ? "Ex.: falou com o dono, paga na sexta" : "O que foi combinado ou observado"} />
          <Button tamanho="sm" disabled={ocupado || textoEvento.trim().length < 3} onClick={registrar}>
            Registrar
          </Button>
        </div>
      )}
      {ficha.linhaDoTempo.length === 0 ? (
        <p className="text-[13px] text-ink-400">Nada registrado ainda.</p>
      ) : (
        <ul className="space-y-2">
          {ficha.linhaDoTempo.map((ev) => {
            const meta = ROTULO_EVENTO[ev.tipo] ?? { rotulo: ev.tipo, tom: "neutro" as const };
            const extra =
              ev.tipo === "contato"
                ? [ROTULO_CANAL[ev.canal] ?? ev.canal, ev.resultado ? ROTULO_RESULTADO[ev.resultado] ?? ev.resultado : ""].filter(Boolean).join(" · ")
                : ev.tipo === "promessa"
                  ? `até ${dataBR(ev.promessaAte)}`
                  : ev.tipo === "prorrogacao"
                    ? `+${String(ev.dados.dias ?? "")} dia(s), até ${dataBR(String(ev.dados.para ?? ""))}`
                    : ev.tipo === "cortesia"
                      ? ev.dados.ate ? `até ${dataBR(String(ev.dados.ate))}` : "removida"
                      : "";
            return (
              <li key={ev.id} className="border-b border-ink-50 pb-2 text-[12.5px] last:border-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tom={meta.tom}>{meta.rotulo}</Badge>
                  {extra && <span className="font-semibold text-ink-700">{extra}</span>}
                  <span className="ml-auto text-[11px] text-ink-400">{ev.autorNome} · {dataHoraBR(ev.quando)}</span>
                </div>
                {ev.texto && <p className="mt-1 whitespace-pre-wrap text-ink-700">{ev.texto}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
