import type { SituacaoEmpresa, TipoFila } from "@/lib/plataforma";

/** Apoio visual da área técnica (`/plataforma`): rótulos, gráfico de barras e utilitários do navegador. */

export type Tom = "neutro" | "ok" | "alerta" | "erro" | "info" | "roxo";

export const SITUACAO: Record<SituacaoEmpresa, { rotulo: string; tom: Tom }> = {
  bloqueada: { rotulo: "Bloqueada", tom: "erro" },
  em_atraso: { rotulo: "Em atraso", tom: "alerta" },
  cortesia: { rotulo: "Cortesia", tom: "info" },
  demonstracao: { rotulo: "Demonstração", tom: "roxo" },
  ativa: { rotulo: "Assinatura ativa", tom: "ok" },
  gratuita: { rotulo: "Plano gratuito", tom: "neutro" },
};

export const STATUS_ASSINATURA: Record<string, string> = {
  ativa: "Ativa",
  aguardando_pagamento: "Aguardando pagamento",
  inadimplente: "Inadimplente",
  cancelada: "Cancelada",
  nenhuma: "Sem assinatura",
};

export const STATUS_FATURA: Record<string, { rotulo: string; tom: Tom }> = {
  pendente: { rotulo: "Pendente", tom: "info" },
  paga: { rotulo: "Paga", tom: "ok" },
  vencida: { rotulo: "Vencida", tom: "erro" },
  cancelada: { rotulo: "Cancelada", tom: "neutro" },
  estornada: { rotulo: "Estornada", tom: "alerta" },
};

export const ROTULO_FILA: Record<TipoFila, string> = {
  atraso: "Atraso",
  promessa: "Promessa",
  promessa_vencida: "Promessa vencida",
  vence_hoje: "Vence hoje",
  teste_acabando: "Teste acabando",
  teste_encerrado: "Teste encerrado",
  certificado: "Certificado A1",
  bloqueada_longa: "Bloqueada",
  sem_atividade: "Sem atividade",
  nunca_usou: "Nunca usou",
  contrato: "Contrato",
};

/** Gráfico de barras simples (sem biblioteca): altura proporcional ao maior valor. */
export function Barras({ dados, formatar, cor = "bg-way-500" }: { dados: { rotulo: string; valor: number }[]; formatar?: (n: number) => string; cor?: string }) {
  const max = Math.max(1, ...dados.map((d) => d.valor));
  return (
    <div className="flex h-32 items-end gap-1.5" role="img" aria-label="Gráfico de barras">
      {dados.map((d) => (
        <div key={d.rotulo} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.rotulo}: ${formatar ? formatar(d.valor) : d.valor}`}>
          <div className={`w-full rounded-t ${cor}`} style={{ height: `${Math.max(d.valor > 0 ? 4 : 1, (d.valor / max) * 100)}%`, opacity: d.valor > 0 ? 1 : 0.25 }} />
          <span className="text-[9.5px] leading-none text-ink-400">{d.rotulo}</span>
        </div>
      ))}
    </div>
  );
}

/** "2026-06" → "06/26" */
export const mesCurto = (mes: string) => `${mes.slice(5, 7)}/${mes.slice(2, 4)}`;

export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = texto;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function baixarArquivo(nome: string, conteudo: string, tipo = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
