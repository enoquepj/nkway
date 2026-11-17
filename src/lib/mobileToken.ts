/**
 * NKWAY — Token de sessão do app Android (Etapa 1 / API mobile).
 *
 * Espelha EXATAMENTE o esquema HMAC do cookie web (`src/lib/session.ts`): mesmo segredo
 * (`AUTH_SECRET`), mesmo `base64url(payload).base64url(HMAC-sha256)`. Mantido em arquivo
 * próprio e ISOLADO para não alterar o núcleo de sessão web — o app usa o token como
 * `Authorization: Bearer`, nunca como cookie.
 *
 * Diferenças de propósito:
 *  - carrega `mob: 1` (um cookie web, sem essa marca, NÃO vale como bearer mobile);
 *  - carrega `exp` (validade absoluta) além do `iat`;
 *  - não toca em `cookies()`/`headers()` — é puro, testável fora do Next.
 *
 * O tenant (empresa_id) e o usuário vêm do payload assinado; a autorização é sempre
 * revalidada no servidor a cada chamada (ver `src/server/mobileCore.ts`).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Validade do token mobile: 12 h (o app renova no login; logout = descartar o token). */
export const TTL_MOBILE_SEGUNDOS = 12 * 60 * 60;

export type SessaoMobile = { empresaId: string; usuarioId: string };

function segredo(): string {
  return process.env.AUTH_SECRET || "nkway-segredo-local-dev-troque-em-producao";
}

const b64u = (buf: Buffer) => buf.toString("base64url");

function assinar(payload: string): string {
  return b64u(createHmac("sha256", segredo()).update(payload).digest());
}

/** Assina um token mobile para o par empresa/usuário. `ttl` em segundos (padrão 12 h). */
export function assinarTokenMobile(sessao: SessaoMobile, ttlSegundos = TTL_MOBILE_SEGUNDOS): string {
  const agora = Date.now();
  const payload = b64u(
    Buffer.from(JSON.stringify({ empresaId: sessao.empresaId, usuarioId: sessao.usuarioId, iat: agora, exp: agora + ttlSegundos * 1000, mob: 1 })),
  );
  return `${payload}.${assinar(payload)}`;
}

/** Verifica assinatura (tempo constante), marca mobile e validade. `null` para qualquer lixo. */
export function lerTokenMobile(token: string | null | undefined): SessaoMobile | null {
  if (!token || typeof token !== "string") return null;
  const [payload, assinatura] = token.split(".");
  if (!payload || !assinatura) return null;
  const esperado = assinar(payload);
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const dados = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessaoMobile & { iat?: number; exp?: number; mob?: number };
    if (dados.mob !== 1) return null;
    if (typeof dados.exp !== "number" || dados.exp <= Date.now()) return null;
    if (!dados.empresaId || !dados.usuarioId) return null;
    return { empresaId: dados.empresaId, usuarioId: dados.usuarioId };
  } catch {
    return null;
  }
}

/** Extrai o bearer do header Authorization (`Bearer <token`). Não aceita token na URL. */
export function bearerDeAuthorization(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(String(header ?? "").trim());
  return m ? m[1].trim() : null;
}
