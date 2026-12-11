"use client";

import { useMemo, useState } from "react";
import { Button, Campo, Input } from "@/components/ui";
import { PromocoesSlide, type ProdutoSlidePdv } from "@/components/PromocoesSlide";
import { promocoesAtivas } from "@/lib/promocoesPdv";
import { moverSlidePdv, ordenarSlidesPdv, slidesVisiveisPdv, type SlidesPdvConfig as ConfigSlidesPdv } from "@/lib/slidesPdvConfig";

export function SlidesPdvConfig({ produtos, valor, aoMudar, podeEditar }: {
  produtos: readonly ProdutoSlidePdv[];
  valor: ConfigSlidesPdv;
  aoMudar: (config: ConfigSlidesPdv) => void;
  podeEditar: boolean;
}) {
  const [busca, setBusca] = useState("");
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const itens = useMemo(() => ordenarSlidesPdv(promocoesAtivas(produtos, produtos.length), valor), [produtos, valor]);
  const visiveis = slidesVisiveisPdv(itens, valor);
  const filtrados = itens.filter((item) => item.nome.toLocaleLowerCase("pt-BR").includes(busca.toLocaleLowerCase("pt-BR")));

  function mover(id: string, destino: number) {
    if (!podeEditar) return;
    aoMudar({ ...valor, ordem: moverSlidePdv(itens.map((item) => item.id), id, destino) });
  }

  function alternar(id: string) {
    if (!podeEditar) return;
    aoMudar({ ...valor, ocultos: valor.ocultos.includes(id) ? valor.ocultos.filter((item) => item !== id) : [...valor.ocultos, id] });
  }

  return (
    <details className="mt-3 rounded-xl border border-ink-200 bg-white" open>
      <summary className="cursor-pointer px-3 py-3 text-[13px] font-bold text-ink-800">Slides do PDV <span className="ml-1 text-[10px] font-semibold text-way-700">EXCLUSIVO DO ERP</span></summary>
      <fieldset disabled={!podeEditar} className="space-y-3 px-3 pb-3 disabled:opacity-70">
        <p className="text-[11.5px] leading-relaxed text-ink-500">Organize as promoções reais da sua empresa. Arraste ou use as setas. Até 6 ofertas visíveis entram na sequência; os demais produtos ficam disponíveis para substituir as ofertas ocultas.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Campo rotulo="Duração de cada slide" className="w-36"><Input type="number" min={3} max={60} valor={String(valor.intervaloSegundos)} aoMudar={(v) => { const n = Number(v); if (n >= 3 && n <= 60) aoMudar({ ...valor, intervaloSegundos: Math.trunc(n) }); }} /></Campo>
          <Campo rotulo="Buscar promoção" className="min-w-40 flex-1"><Input valor={busca} aoMudar={setBusca} placeholder="Nome do produto" /></Campo>
          <Button tamanho="sm" variante="secundario" onClick={() => aoMudar({ ...valor, ordem: [], ocultos: [] })}>Restaurar ordem padrão</Button>
        </div>
        <div className="flex items-center justify-between text-[11px] text-ink-500"><span>{itens.length} promoções vigentes</span><span>{Math.min(6, visiveis.length)} na apresentação · {valor.ocultos.filter((id) => itens.some((item) => item.id === id)).length} ocultas</span></div>
        <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-ink-100 p-1.5" aria-label="Sequência de slides do PDV">
          {filtrados.map((item) => {
            const indice = itens.findIndex((i) => i.id === item.id);
            const oculto = valor.ocultos.includes(item.id);
            return <div key={item.id} draggable={podeEditar && !busca} onDragStart={(event) => { setArrastando(item.id); event.dataTransfer.setData("text/plain", item.id); event.dataTransfer.effectAllowed = "move"; }} onDragOver={(event) => { event.preventDefault(); setSobre(item.id); }} onDrop={(event) => { event.preventDefault(); mover(event.dataTransfer.getData("text/plain"), indice); setArrastando(null); setSobre(null); }} onDragEnd={() => { setArrastando(null); setSobre(null); }} className={`flex items-center gap-2 rounded-lg border px-2 py-2 ${sobre === item.id ? "border-way-500 bg-way-50" : "border-transparent bg-ink-50"} ${arrastando === item.id ? "opacity-40" : ""}`}>
              <span className="w-5 text-center text-[11px] font-semibold text-ink-400" aria-hidden="true">{indice + 1}</span>
              <div className="min-w-0 flex-1"><strong className={`block truncate text-[12px] ${oculto ? "text-ink-400 line-through" : "text-ink-800"}`}>{item.nome}</strong><span className="text-[10px] text-ink-400">{item.destacarPromo ? "Destaque no PDV" : "Promoção vigente"}{indice >= 6 ? " · fora das 6 primeiras" : ""}</span></div>
              <button type="button" disabled={!podeEditar || indice === 0} onClick={() => mover(item.id, indice - 1)} aria-label={`Mover ${item.nome} para cima`} className="rounded border border-ink-200 px-2 py-1 text-[12px] disabled:opacity-30">↑</button>
              <button type="button" disabled={!podeEditar || indice === itens.length - 1} onClick={() => mover(item.id, indice + 1)} aria-label={`Mover ${item.nome} para baixo`} className="rounded border border-ink-200 px-2 py-1 text-[12px] disabled:opacity-30">↓</button>
              <label className="flex items-center gap-1 text-[10px] text-ink-500"><input type="checkbox" checked={!oculto} onChange={() => alternar(item.id)} aria-label={`Mostrar ${item.nome}`} className="size-4 accent-way-600" /> Exibir</label>
            </div>;
          })}
          {filtrados.length === 0 && <p className="px-3 py-6 text-center text-[12px] text-ink-400">{itens.length ? "Nenhuma promoção encontrada para essa busca." : "Nenhuma promoção vigente. Cadastre uma promoção em Produtos → Venda e Preços."}</p>}
        </div>
        <details className="rounded-lg border border-ink-200 p-2"><summary className="cursor-pointer text-[11.5px] font-semibold text-ink-700">Prévia das ofertas</summary><div className="mt-2"><PromocoesSlide produtos={produtos} config={valor} rodape="Prévia da configuração — não inicia venda" /></div></details>
        <p className="text-[10.5px] leading-relaxed text-ink-400">Use <strong>Salvar PDV e impressão</strong> para gravar a ordem. As alterações ficam nesta configuração do ERP; não alteram o app, preços, estoque ou descontos.</p>
      </fieldset>
    </details>
  );
}
