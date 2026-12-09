"use client";

import { useEffect, useRef } from "react";
import { LADO_MAX_FOTO, MAX_BASE64_FOTO } from "@/lib/fotoProduto";

async function prepararImagem(arquivo: File) {
  if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type) || arquivo.size > 12 * 1024 * 1024) throw new Error("Selecione JPG, PNG ou WebP de até 12 MB.");
  const url = URL.createObjectURL(arquivo);
  try {
    const imagem = new Image();
    imagem.src = url;
    await imagem.decode();
    const canvas = document.createElement("canvas");
    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("Não foi possível preparar a imagem neste navegador.");
    for (const [lado, qualidade] of [[LADO_MAX_FOTO, 0.84], [LADO_MAX_FOTO, 0.65], [384, 0.68]]) {
      const escala = Math.min(1, lado / Math.max(imagem.naturalWidth, imagem.naturalHeight));
      canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
      canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
      contexto.fillStyle = "#fff";
      contexto.fillRect(0, 0, canvas.width, canvas.height);
      contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", qualidade).split(",")[1];
      if (data && data.length <= MAX_BASE64_FOTO) return data;
    }
    throw new Error("Imagem muito grande. Escolha uma foto mais leve.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function FotoProdutoCampo({ src, ocupado, aoProcessar, aoMudar, aoErro }: {
  src: string | null;
  ocupado: boolean;
  aoProcessar: (v: boolean) => void;
  aoMudar: (imagem: string | null) => void;
  aoErro: (texto: string) => void;
}) {
  const tarefa = useRef(0);
  useEffect(() => () => { tarefa.current++; aoProcessar(false); }, [aoProcessar]);

  return <div className="flex min-w-0 items-start gap-3">
    {src && <img src={src} alt="Prévia da foto do produto" className="size-20 shrink-0 rounded-lg border border-ink-100 object-cover" />}
    <div className="min-w-0 flex-1">
      <label className="block text-[12px] font-semibold text-ink-800">
        Imagem do produto
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={ocupado} className="mt-1 block w-full text-[12px] text-ink-600 file:mr-2 file:rounded-md file:border-0 file:bg-ink-100 file:px-2 file:py-1.5 file:font-semibold"
          onChange={async (e) => {
            const arquivo = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!arquivo) return;
            const id = ++tarefa.current;
            aoProcessar(true);
            aoErro("");
            try {
              const foto = await prepararImagem(arquivo);
              if (id === tarefa.current) aoMudar(foto);
            } catch (erro) {
              if (id === tarefa.current) aoErro(erro instanceof Error ? erro.message : "Não foi possível abrir a imagem.");
            } finally {
              if (id === tarefa.current) aoProcessar(false);
            }
          }} />
      </label>
      <p className="mt-1 text-[11px] text-ink-500">JPG, PNG ou WebP. A foto é reduzida para o cardápio do app.</p>
      {src && <button type="button" disabled={ocupado} className="mt-1 text-[12px] font-semibold text-rose-600" onClick={() => aoMudar(null)}>Remover imagem</button>}
    </div>
  </div>;
}