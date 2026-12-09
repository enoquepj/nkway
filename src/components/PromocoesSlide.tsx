"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { moeda } from "@/lib/dominio";
import { promocoesAtivas, type ProdutoPromoPdv } from "@/lib/promocoesPdv";

export type ProdutoSlidePdv = ProdutoPromoPdv & {
  id: string;
  nome: string;
  imagemVersao?: string | null;
};

/**
 * Slide rotativo de destaques (produtos com promoção vigente) para o PDV e para
 * a consulta de preço. Sem bibliotecas: troca de quadro por timer e navegação manual.
 */
export function PromocoesSlide({
  produtos,
  aoSelecionar,
  rodape = "Toque em uma oferta para iniciar a venda",
}: {
  produtos: readonly ProdutoSlidePdv[];
  aoSelecionar?: (p: ProdutoSlidePdv) => void;
  rodape?: string;
}) {
  const itens = useMemo(() => promocoesAtivas(produtos, 6), [produtos]);
  const [indice, setIndice] = useState(0);
  const [pausado, setPausado] = useState(false);

  useEffect(() => {
    if (itens.length <= 1 || pausado) return;
    const t = window.setInterval(() => setIndice((i) => (i + 1) % itens.length), 5000);
    return () => window.clearInterval(t);
  }, [itens.length, pausado]);

  useEffect(() => {
    setIndice((i) => Math.min(i, Math.max(0, itens.length - 1)));
  }, [itens.length]);

  if (itens.length === 0) return null;
  const atual = itens[Math.min(indice, itens.length - 1)];
  const precoOriginal = atual.preco;
  const precoPromo = atual.precoPromo ?? atual.preco;
  const percent = precoOriginal > 0 ? Math.round((1 - precoPromo / precoOriginal) * 100) : 0;

  return (
    <section
      aria-label="Ofertas em destaque"
      aria-roledescription="carrossel"
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      className="relative mb-2 overflow-hidden rounded-xl text-white shadow-sm"
      style={{ background: "linear-gradient(135deg, var(--pdv-cor, #294B38) 0%, color-mix(in srgb, var(--pdv-cor, #294B38) 70%, #000 30%) 100%)" }}
    >
      <div className="flex min-h-[128px] items-stretch">
        <button
          type="button"
          onClick={() => aoSelecionar?.(atual)}
          className="flex min-w-0 flex-1 items-center gap-4 p-4 text-left outline-none focus:ring-2 focus:ring-white/70"
          aria-label={`Oferta: ${atual.nome}, de ${moeda(precoOriginal)} por ${moeda(precoPromo)} (${percent}% off)`}
        >
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-extrabold uppercase tracking-[0.18em] text-white/70">Oferta da casa</p>
            <p className="mt-0.5 truncate text-[17px] font-extrabold leading-tight">{atual.nome}</p>
            <p className="mt-1 text-[10.5px] text-white/70"><span className="line-through">{moeda(precoOriginal)}</span> → <span className="font-bold">por {moeda(precoPromo)}</span>{percent > 0 && <span className="ml-1 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-amber-950">-{percent}%</span>}</p>
            <p className="mt-1 text-[10px] text-white/60">{rodape}</p>
          </div>
          <div className="relative hidden h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-white/10 sm:block">
            {atual.imagemVersao ? (
              <Image
                src={`/api/mobile/produtos/${atual.id}/foto?v=${encodeURIComponent(atual.imagemVersao)}`}
                alt=""
                fill
                sizes="96px"
                className="object-cover"
                unoptimized
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-3xl font-black text-white/50">{atual.nome.slice(0, 2).toUpperCase()}</span>
            )}
          </div>
        </button>
        <div className="flex w-9 shrink-0 flex-col items-center justify-center gap-1 border-l border-white/15 bg-black/10">
          <button type="button" aria-label="Oferta anterior" onClick={() => setIndice((i) => (i - 1 + itens.length) % itens.length)} className="rounded p-1 text-white/80 transition hover:bg-white/15 hover:text-white">‹</button>
          <span className="font-mono text-[10px] text-white/70">{indice + 1}/{itens.length}</span>
          <button type="button" aria-label="Próxima oferta" onClick={() => setIndice((i) => (i + 1) % itens.length)} className="rounded p-1 text-white/80 transition hover:bg-white/15 hover:text-white">›</button>
        </div>
      </div>
      <div className="flex items-center justify-center gap-1.5 bg-black/25 py-1.5" aria-hidden="true">
        {itens.map((item, i) => (
          <button key={item.id} type="button" onClick={() => setIndice(i)} className={`size-1.5 rounded-full transition ${i === indice ? "scale-125 bg-white" : "bg-white/40 hover:bg-white/70"}`} />
        ))}
      </div>
    </section>
  );
}
