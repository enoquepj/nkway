import { eq } from "drizzle-orm";
import { db } from "@/db";
import { empresas } from "@/db/schema";
import { TTL_MOBILE_SEGUNDOS, assinarTokenMobile } from "@/lib/mobileToken";
import { autenticarMobile, dtoEmpresa, dtoUsuario, registrarLoginMobile } from "@/server/mobileCore";
import { consumoRate, ipDe, MENSAGEM_RATE_LIMIT } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };

/**
 * POST /api/mobile/entrar — login do app Android.
 * Corpo: { email, senha }. Devolve token bearer (12 h) + usuário/empresa seguros.
 * Mesma validação do login web; o token nunca vai na URL. Erros genéricos (sem enumeração).
 */
export async function POST(request: Request) {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return Response.json({ ok: false, erro: "Corpo inválido." }, { status: 400, headers: SEM_CACHE });
  }
  try {
    const ip = ipDe(request.headers);
    const consumo = consumoRate(`login:${ip}`, 10, 60_000);
    if (!consumo.permitido) return Response.json({ ok: false, erro: MENSAGEM_RATE_LIMIT }, { status: 429, headers: SEM_CACHE });
    const r = await autenticarMobile(corpo);
    if (!r.ok) return Response.json({ ok: false, erro: r.erro }, { status: 401, headers: SEM_CACHE });
    const [empresa] = await db.select().from(empresas).where(eq(empresas.id, r.usuario.empresaId)).limit(1);
    if (!empresa) return Response.json({ ok: false, erro: "E-mail ou senha não conferem." }, { status: 401, headers: SEM_CACHE });
    const token = assinarTokenMobile({ empresaId: empresa.id, usuarioId: r.usuario.id });
    await registrarLoginMobile(r.usuario);
    return Response.json(
      { ok: true, token, tokenType: "Bearer", expiresIn: TTL_MOBILE_SEGUNDOS, usuario: dtoUsuario(r.usuario), empresa: dtoEmpresa(empresa) },
      { headers: SEM_CACHE },
    );
  } catch (e) {
    console.error("[mobile/entrar] falha no login", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível entrar. Tente novamente." }, { status: 500, headers: SEM_CACHE });
  }
}
