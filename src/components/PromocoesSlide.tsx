"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { moeda } from "@/lib/dominio";
import { promocoesAtivas, type ProdutoPromoPdv } from "@/lib/promocoesPdv";
import { ordenarSlidesPdv, slidesVisiveisPdv, SLIDES_PDV_PADRAO, type SlidesPdvConfig } from "@/lib/slidesPdvConfig";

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
  fullscreen = false,
  config = SLIDES_PDV_PADRAO,
}: {
  produtos: readonly ProdutoSlidePdv[];
  aoSelecionar?: (p: ProdutoSlidePdv) => void;
  rodape?: string;
  /** Modo janela inteira: usado na tela protegida/slide de espera, mas não na fila de compra. */
  fullscreen?: boolean;
  config?: SlidesPdvConfig;
}) {
  const itens = useMemo(() => slidesVisiveisPdv(ordenarSlidesPdv(promocoesAtivas(produtos, produtos.length), config), config).slice(0, 6), [produtos, config]);
  const [indice, setIndice] = useState(0);
  const [pausado, setPausado] = useState(false);

  useEffect(() => {
    if (itens.length <= 1 || pausado) return;
    const t = window.setInterval(() => setIndice((i) => (i + 1) % itens.length), config.intervaloSegundos * 1000);
    return () => window.clearInterval(t);
  }, [itens.length, pausado, config.intervaloSegundos]);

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
      className={fullscreen ? "relative z-10 flex h-full w-full flex-1 flex-col items-center justify-center overflow-hidden text-white" : "relative mb-2 overflow-hidden rounded-xl text-white shadow-sm"}
      style={{ background: "linear-gradient(135deg, var(--pdv-cor, #294B38) 0%, color-mix(in srgb, var(--pdv-cor, #294B38) 70%, #000 30%) 100%)" }}
    >
      <div className={fullscreen ? "flex h-full min-h-0 w-full flex-1 rotate-0 items-stretch p-4 lg:p-8" : "flex min-h-[128px] items-stretch"}>
        <button
          type="button"
          onClick={() => aoSelecionar?.(atual)}
          className="flex min-w-0 flex-1 items-center gap-4 p-4 text-left outline-none focus:ring-2 focus:ring-white/70"
          aria-label={`Oferta: ${atual.nome}, de ${moeda(precoOriginal)} por ${moeda(precoPromo)} (${percent}% off)`}
        >
          <div className={fullscreen ? "min-w-0 flex-1 space-y-4 sm:space-y-6" : "min-w-0 flex-1"}>
            <p className={fullscreen ? "text-xs font-extrabold uppercase tracking-[0.28em] text-white/70" : "text-[10.5px] font-extrabold uppercase tracking-[0.18em] text-white/70"}>Oferta da casa</p>
            <p className={fullscreen ? "text-4xl font-black leading-tight text-white sm:text-5xl lg:text-6xl" : "mt-0.5 truncate text-[17px] font-extrabold leading-tight"}>{atual.nome}</p>
            <p className={fullscreen ? "text-2xl font-extrabold text-white sm:text-4xl" : "mt-1 text-[10.5px] text-white/70"}><span className="line-through opacity-50">{moeda(precoOriginal)}</span> → <span className="font-black">{moeda(precoPromo)}</span>{percent > 0 && <span className="ml-2 rounded bg-amber-400 px-2 py-1 text-sm font-black text-amber-950 align-middle">-{percent}%</span>}</p>
            <p className={fullscreen ? "max-w-xl text-base text-white/75 sm:text-lg" : "mt-1 text-[10px] text-white/60"}>{rodape}</p>
          </div>
          <div className={fullscreen ? "relative min-h-48 min-w-40 hidden h-2/3 w-1/3 shrink-0 overflow-hidden rounded-2xl bg-white/10 sm:flex sm:flex-none" : "relative hidden h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-white/10 sm:block"}>
            {atual.imagemVersao ? (
              <Image
                src={`/api/mobile/produtos/${atual.id}/foto?v=${encodeURIComponent(atual.imagemVersao)}`}
                alt=""
                fill
                sizes={fullscreen ? "(max-width: 640px) 100vw, 33vw" : "96px"}
                className="object-cover"
                unoptimized
              />
            ) : (
              <span className={fullscreen ? "flex h-full w-full items-center justify-center text-8xl font-black text-white/50" : "flex h-full w-full items-center justify-center text-3xl font-black text-white/50"}>{atual.nome.slice(0, 2).toUpperCase()}</span>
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
