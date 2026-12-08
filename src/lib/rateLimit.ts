/**
 * Limite de tentativas por IP para login e cadastro (protege contra brute force).
 *
 * É uma proteção de conveniência por instância do servidor — não é uma reserva global:
 * em ambientes com muitas instâncias (serverless), cada instância mantém sua própria janela.
 * Serve para travar tentativas repetidas perto do login; não substitui um gateway de proteção.
 */
type Entrada = { tentativas: number[] };
const globalStore = globalThis as Record<string, unknown>;
const store = (globalStore.__nkwayRateLimit as Map<string, Entrada> | undefined) ?? new Map<string, Entrada>();
globalStore.__nkwayRateLimit = store;

export type Consumo = { permitido: boolean; restante: number; retornaEmMs: number };

/** Consome uma tentativa. Retorna se é permitido e o tempo até liberar, quando bloqueado. */
export function consumoRate(chave: string, limite: number, janelaMs: number): Consumo {
  const agora = Date.now();
  let entrada = store.get(chave);
  if (!entrada) {
    entrada = { tentativas: [] };
    store.set(chave, entrada);
  }
  entrada.tentativas = entrada.tentativas.filter((t) => agora - t < janelaMs);
  if (entrada.tentativas.length >= limite) {
    const retornaEmMs = Math.max(0, entrada.tentativas[0] + janelaMs - agora);
    return { permitido: false, restante: 0, retornaEmMs };
  }
  entrada.tentativas.push(agora);
  // Limpeza preguiçosa de chaves antigas para não crescer sem fim (rodada a cada 500 chamadas).
  if (store.size > 500 && Math.random() < 0.1) {
    for (const [k, v] of store) {
      v.tentativas = v.tentativas.filter((t) => agora - t < janelaMs);
      if (v.tentativas.length === 0) store.delete(k);
    }
  }
  return { permitido: true, restante: limite - entrada.tentativas.length, retornaEmMs: 0 };
}

/** IP do cliente a partir dos cabeçalhos HTTP (padrão de proteção de brute force). */
export function ipDe(headers: Headers): string {
  const cf = headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  const real = headers.get("x-real-ip");
  if (real) return real.trim();
  return "desconhecido";
}

/** Mensagem única de "tentativas demais", sem enumeração e sem tempo exato decorado. */
export const MENSAGEM_RATE_LIMIT = "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
