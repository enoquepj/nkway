import type { Metadata } from "next";
import InstalarApp from "@/components/InstalarApp";

export const metadata: Metadata = {
  title: "Instalar o NKWAY no celular",
  description: "Piloto PWA/TWA do NKWAY: instalar o PDV em tela cheia no Android.",
};

/** Página pública: só orienta a instalação. Não expõe dados, token, segredo ou configuração fiscal. */
export default function InstalarAppPage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">Etapa 4 · Fase 1</p>
          <h1 className="text-2xl font-bold text-slate-900">NKWAY no celular (piloto PWA/TWA)</h1>
          <p className="text-sm leading-relaxed text-slate-600">
            O mesmo PDV do navegador, instalado como app em tela cheia. Serve para validar o uso em loja e na rua
            com custo zero, antes do app React Native em repositório separado.
          </p>
        </header>

        <InstalarApp />

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-semibold text-slate-800">O que este piloto já entrega</h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-600">
            <li>• Tela cheia, ícone e atalhos para o PDV e para a Auditoria de Caixa.</li>
            <li>• Última tela do PDV disponível sem internet (Service Worker existente, sem cache de dados).</li>
            <li>• Fila offline de vendas com <code>idFila</code> e sincronização ao reconectar.</li>
            <li>• Fechamento cego, suprimento/sangria e homologação pelo mesmo fluxo do web.</li>
            <li>• Login e permissões iguais aos do navegador, sem token novo nem acesso direto ao banco.</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <h2 className="text-sm font-semibold text-amber-900">Limites do piloto (motivo da Fase 2)</h2>
          <ul className="mt-3 space-y-2 text-sm text-amber-800">
            <li>• Sem impressora térmica Bluetooth ESC/POS e sem leitor de código de barras pela câmera.</li>
            <li>• Sincronização em segundo plano limitada; sem cache SQLite do catálogo.</li>
            <li>• Para publicar como TWA na Play Store, o <code>assetlinks.json</code> exige a impressão digital da
              assinatura do app: ela é gerada no computador no momento do build e <strong>nunca</strong> fica neste repositório.</li>
          </ul>
        </section>

        <p className="text-center text-xs text-slate-400">
          Produção: nkway.vercel.app · health em /api/health · versão em /api/versao
        </p>
      </div>
    </main>
  );
}
