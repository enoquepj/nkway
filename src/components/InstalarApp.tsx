"use client";

/**
 * Etapa 4 · Fase 1 (piloto PWA/TWA): registra o Service Worker existente e oferece a
 * instalação pelo evento `beforeinstallprompt`. Não altera o PDV, não cria token novo:
 * o piloto usa o MESMO login web por cookie. Nenhum dado é guardado em cache.
 */
import { useEffect, useState } from "react";

type EventoInstalar = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstalarApp() {
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [instalado, setInstalado] = useState(false);
  const [online, setOnline] = useState(true);
  const [sw, setSw] = useState("verificando");

  useEffect(() => {
    setOnline(navigator.onLine);
    const entra = () => setOnline(true);
    const sai = () => setOnline(false);
    const aoPedir = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoInstalar);
    };
    const aoInstalar = () => {
      setInstalado(true);
      setEvento(null);
    };
    window.addEventListener("online", entra);
    window.addEventListener("offline", sai);
    window.addEventListener("beforeinstallprompt", aoPedir);
    window.addEventListener("appinstalled", aoInstalar);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then(() => setSw("ativo"))
        .catch(() => setSw("indisponível"));
    } else {
      setSw("indisponível");
    }

    const emTelaCheia =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (emTelaCheia) setInstalado(true);

    return () => {
      window.removeEventListener("online", entra);
      window.removeEventListener("offline", sai);
      window.removeEventListener("beforeinstallprompt", aoPedir);
      window.removeEventListener("appinstalled", aoInstalar);
    };
  }, []);

  const instalar = async () => {
    if (!evento) return;
    await evento.prompt();
    const escolha = await evento.userChoice;
    if (escolha.outcome === "accepted") setInstalado(true);
    setEvento(null);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${online ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
          <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-500" : "bg-amber-500"}`} />
          {online ? "Conectado" : "Sem conexão"}
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-3 py-1 text-xs text-slate-600">
          Service Worker: <strong className="font-semibold">{sw}</strong>
        </span>
        {instalado && <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">App já instalado</span>}
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={instalar}
          disabled={!evento || instalado}
          className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {instalado ? "Instalado neste aparelho" : evento ? "Instalar no celular" : "Use o menu do navegador para instalar"}
        </button>
        <a href="/pdv" className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
          Abrir o PDV
        </a>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        No Android, abra esta página no Chrome, toque no menu (⋮) e escolha <strong>Adicionar à tela de início</strong>.
        O atalho abre em tela cheia e mantém o PDV disponível na última versão carregada quando a internet cair.
        Vendas ficam na fila offline com <code>idFila</code> e sobem ao reconectar.
      </p>
    </section>
  );
}
