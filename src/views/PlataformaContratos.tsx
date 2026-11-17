"use client";

import { useRef, useState } from "react";
import { Badge, Button, Input, Select, useToast } from "@/components/ui";
import { dataBR, dataHoraBR } from "@/lib/dominio";
import { AVISO_VALIDACAO, CONTRATO_MAX_BYTES, ROTULO_TIPO_ASSINATURA, TIPOS_ASSINATURA } from "@/lib/contratoDigital";
import { arquivarContrato } from "@/server/acoes/plataformaGestao";
import type { FichaEmpresaDto } from "@/server/plataformaCore";

/** Contrato assinado digitalmente (Etapa C): anexar, baixar com auditoria, arquivar. Só aparece com `plataforma.contratos`. */

const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
const Rotulo = ({ children }: { children: React.ReactNode }) => <span className="micro mb-1 block text-ink-400">{children}</span>;

export function ContratosFicha({ ficha, aoAtualizar }: { ficha: FichaEmpresaDto; aoAtualizar: () => void }) {
  const toast = useToast();
  const campoArquivo = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [tipo, setTipo] = useState("icp_brasil");
  const [assinadoEm, setAssinadoEm] = useState("");
  const [signatarios, setSignatarios] = useState("");
  const [vigIni, setVigIni] = useState("");
  const [vigFim, setVigFim] = useState("");
  const [obs, setObs] = useState("");
  const [semAssinatura, setSemAssinatura] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [arquivando, setArquivando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const contratos = ficha.contratos ?? [];
  const vigente = contratos.find((c) => c.status === "vigente");
  const grande = Boolean(arquivo && arquivo.size > CONTRATO_MAX_BYTES);

  async function enviar() {
    if (!arquivo) return;
    setOcupado(true);
    setAvisos([]);
    try {
      const f = new FormData();
      f.set("empresaId", ficha.empresa.id);
      f.set("arquivo", arquivo);
      f.set("tipoAssinatura", tipo);
      f.set("assinadoEm", assinadoEm);
      f.set("signatarios", signatarios);
      f.set("vigenciaInicio", vigIni);
      f.set("vigenciaFim", vigFim);
      f.set("observacao", obs);
      f.set("permitirSemAssinatura", semAssinatura ? "true" : "");
      const resp = await fetch("/api/plataforma/contrato", { method: "POST", body: f, credentials: "same-origin" });
      const r = (await resp.json().catch(() => null)) as { ok: boolean; aviso?: string; erro?: string; avisos?: string[] } | null;
      if (!r?.ok) return toast(r?.erro ?? "Falha ao anexar o contrato.", "erro");
      toast(r.aviso ?? "Contrato anexado.", "ok");
      setAvisos(r.avisos ?? []);
      setArquivo(null);
      setSemAssinatura(false);
      setObs("");
      if (campoArquivo.current) campoArquivo.current.value = "";
      aoAtualizar();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Falha ao anexar o contrato.", "erro");
    } finally {
      setOcupado(false);
    }
  }

  async function arquivar(id: string) {
    setOcupado(true);
    try {
      const r = await arquivarContrato({ contratoId: id, motivo });
      toast(r.ok ? r.aviso : r.erro, r.ok ? "ok" : "erro");
      if (r.ok) {
        setArquivando(null);
        setMotivo("");
        aoAtualizar();
      }
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="rounded-xl border border-ink-100 p-3.5">
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-ink-500">Contrato assinado digitalmente</h3>
      <p className="mb-3 rounded-lg bg-sky-50 p-2.5 text-[11.5px] text-sky-900">
        Aceita PDF (PAdES), P7S, P7M e XML assinado, até 4 MB. O arquivo é guardado <strong>cifrado</strong>; todo envio, download e arquivamento fica na auditoria. {AVISO_VALIDACAO}
      </p>

      {contratos.length === 0 ? (
        <p className="mb-3 text-[13px] text-ink-400">Nenhum contrato anexado a esta empresa.</p>
      ) : (
        <ul className="mb-3 space-y-2">
          {contratos.map((c) => (
            <li key={c.id} className="rounded-lg border border-ink-100 p-2.5 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tom={c.status === "vigente" ? "ok" : "neutro"}>{c.status === "vigente" ? "Vigente" : "Arquivado"}</Badge>
                {c.assinaturaDetectada ? <Badge tom="ok">Assinatura detectada{c.qtdAssinaturas > 1 ? ` (${c.qtdAssinaturas})` : ""}</Badge> : <Badge tom="alerta">Sem assinatura detectada</Badge>}
                {c.padrao && <span className="text-[11px] text-ink-500">{c.padrao}</span>}
                <strong className="min-w-0 truncate text-ink-900">{c.nomeArquivo}</strong>
                <span className="text-[11px] text-ink-400">{c.formato.toUpperCase()} · {kb(c.tamanho)}</span>
                <span className="ml-auto flex gap-2">
                  <a href={`/api/plataforma/contrato/${c.id}`} className="rounded border border-ink-300 px-2 py-1 text-[12px] font-semibold hover:bg-ink-50">Baixar</a>
                  {c.status === "vigente" && <Button tamanho="sm" variante="fantasma" onClick={() => setArquivando(arquivando === c.id ? null : c.id)}>Arquivar</Button>}
                </span>
              </div>
              <div className="mt-1 grid gap-x-4 gap-y-0.5 text-[11.5px] text-ink-600 sm:grid-cols-2">
                <span>Assinatura: {c.tipoAssinatura ? ROTULO_TIPO_ASSINATURA[c.tipoAssinatura] ?? c.tipoAssinatura : "—"}{c.assinadoEm ? ` · em ${dataBR(c.assinadoEm)}` : ""}</span>
                <span>Vigência: {c.vigenciaInicio ? dataBR(c.vigenciaInicio) : "—"} a {c.vigenciaFim ? dataBR(c.vigenciaFim) : "sem prazo"}</span>
                {c.signatarios && <span className="sm:col-span-2">Signatários: {c.signatarios}</span>}
                <span>Enviado por {c.enviadoPorNome} em {dataHoraBR(c.enviadoEm)}</span>
                <span className="break-all font-mono text-[10px] text-ink-400">SHA-256 {c.sha256.slice(0, 24)}…</span>
                {c.observacao && <span className="sm:col-span-2">Obs.: {c.observacao}</span>}
                {c.status !== "vigente" && <span className="sm:col-span-2 text-ink-500">Arquivado em {dataHoraBR(c.arquivadoEm)} por {c.arquivadoPor} — {c.arquivadoMotivo}</span>}
              </div>
              {arquivando === c.id && (
                <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-ink-50 p-2">
                  <div className="min-w-[240px] flex-1">
                    <Rotulo>Motivo do arquivamento (mín. 10 caracteres)</Rotulo>
                    <Input valor={motivo} aoMudar={setMotivo} placeholder="Ex.: contrato rescindido em comum acordo" />
                  </div>
                  <Button tamanho="sm" variante="perigo" disabled={ocupado} onClick={() => arquivar(c.id)}>Confirmar</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2 rounded-lg bg-ink-50 p-3">
        <p className="text-[12px] font-semibold text-ink-700">{vigente ? "Anexar novo contrato (o vigente será arquivado, não apagado)" : "Anexar contrato assinado"}</p>
        <div>
          <Rotulo>Arquivo (.pdf, .p7s, .p7m ou .xml)</Rotulo>
          <input ref={campoArquivo} type="file" accept=".pdf,.p7s,.p7m,.xml" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} className="block w-full text-[12.5px] text-ink-700 file:mr-3 file:rounded-lg file:border-0 file:bg-ink-900 file:px-3 file:py-1.5 file:text-[12px] file:font-semibold file:text-white" />
          {grande && <p className="mt-1 text-[11.5px] text-rose-600">O arquivo passa do limite de 4 MB.</p>}
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div><Rotulo>Tipo de assinatura</Rotulo><Select valor={tipo} aoMudar={setTipo} opcoes={TIPOS_ASSINATURA.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_ASSINATURA[t] }))} /></div>
          <div><Rotulo>Assinado em</Rotulo><Input type="date" valor={assinadoEm} aoMudar={setAssinadoEm} /></div>
          <div><Rotulo>Signatários</Rotulo><Input valor={signatarios} aoMudar={setSignatarios} placeholder="Nomes ou CNPJs" maxLength={300} /></div>
          <div><Rotulo>Vigência — início</Rotulo><Input type="date" valor={vigIni} aoMudar={setVigIni} /></div>
          <div><Rotulo>Vigência — fim (opcional)</Rotulo><Input type="date" valor={vigFim} aoMudar={setVigFim} /></div>
          <div><Rotulo>Observação</Rotulo><Input valor={obs} aoMudar={setObs} maxLength={400} /></div>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-ink-700">
          <input type="checkbox" checked={semAssinatura} onChange={(e) => setSemAssinatura(e.target.checked)} />
          Anexar mesmo sem assinatura detectada (será marcado como “sem assinatura”)
        </label>
        <Button tamanho="sm" disabled={ocupado || !arquivo || grande} onClick={enviar}>{ocupado ? "Enviando…" : "Anexar contrato"}</Button>
        {avisos.length > 0 && <ul className="list-disc pl-5 text-[11.5px] text-amber-800">{avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
      </div>
    </section>
  );
}
