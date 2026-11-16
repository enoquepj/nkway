"use client";

import { useState } from "react";

/** Sair da conta na tela de bloqueio: mesmo fluxo do Shell (`POST /api/sair`, depois `/login`). */
export function BotaoSairBloqueio() {
  const [saindo, setSaindo] = useState(false);
  const [erro, setErro] = useState("");

  async function sair() {
    setSaindo(true);
    setErro("");
    try {
      const resposta = await fetch("/api/sair", { method: "POST", credentials: "same-origin", cache: "no-store" });
      const resultado = (await resposta.json().catch(() => null)) as { ok: boolean; erro?: string } | null;
      if (!resposta.ok || !resultado?.ok) {
        setErro(resultado?.erro || "Não foi possível encerrar a sessão. Tente novamente.");
        setSaindo(false);
        return;
      }
      window.location.replace("/login");
    } catch {
      setErro("Não foi possível encerrar a sessão. Tente novamente.");
      setSaindo(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={sair}
        disabled={saindo}
        className="rounded-lg bg-ink-900 px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-ink-800 disabled:opacity-60"
      >
        {saindo ? "Saindo…" : "Sair da conta"}
      </button>
      {erro && (
        <p role="alert" className="mt-2 text-[12px] text-rose-700">
          {erro}
        </p>
      )}
    </div>
  );
}
