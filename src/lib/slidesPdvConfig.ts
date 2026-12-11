export type SlidesPdvConfig = {
  ordem: string[];
  ocultos: string[];
  intervaloSegundos: number;
};

export const SLIDES_PDV_PADRAO: SlidesPdvConfig = {
  ordem: [],
  ocultos: [],
  intervaloSegundos: 5,
};

function idsUnicos(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return [...new Set(valor.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 128))].slice(0, 500);
}

/** Normaliza somente a apresentação. Não altera preços, promoções, estoque ou caixa. */
export function normalizarSlidesPdv(valor: unknown): SlidesPdvConfig {
  const fonte = valor && typeof valor === "object" && !Array.isArray(valor) ? valor as Record<string, unknown> : {};
  const intervalo = Number(fonte.intervaloSegundos);
  return {
    ordem: idsUnicos(fonte.ordem),
    ocultos: idsUnicos(fonte.ocultos),
    intervaloSegundos: Number.isFinite(intervalo) && intervalo >= 3 && intervalo <= 60 ? Math.trunc(intervalo) : 5,
  };
}

/** Mantém a ordem atual dos itens não configurados; os IDs antigos não afetam os novos. */
export function ordenarSlidesPdv<T extends { id: string }>(itens: readonly T[], config?: SlidesPdvConfig): T[] {
  const posicoes = new Map((config?.ordem ?? []).map((id, indice) => [id, indice]));
  return [...itens].sort((a, b) => (posicoes.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (posicoes.get(b.id) ?? Number.MAX_SAFE_INTEGER));
}

export function slidesVisiveisPdv<T extends { id: string }>(itens: readonly T[], config?: SlidesPdvConfig): T[] {
  const ocultos = new Set(config?.ocultos ?? []);
  return itens.filter((item) => !ocultos.has(item.id));
}

export function moverSlidePdv(ordem: readonly string[], id: string, destino: number): string[] {
  const atual = [...new Set(ordem)];
  const origem = atual.indexOf(id);
  if (origem < 0 || destino < 0 || destino >= atual.length || origem === destino) return atual;
  atual.splice(origem, 1);
  atual.splice(destino, 0, id);
  return atual;
}
