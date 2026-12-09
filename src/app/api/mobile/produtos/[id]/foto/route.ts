import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { produtoApresentacoes, produtos } from "@/db/schema";
import { contexto } from "@/lib/session";
import { lerFotoProduto } from "@/server/fotoProduto";
import { contextoMobile } from "@/server/mobileCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const semCache = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const mobile = request.headers.has("authorization");
  const sessao = mobile ? await contextoMobile(request) : await contexto();
  if (!sessao) return new Response(null, { status: 401, headers: semCache });
  if (sessao.bloqueada) return new Response(null, { status: 403, headers: semCache });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return new Response(null, { status: 404, headers: semCache });

  const [linha] = await db.select({ imagem: produtoApresentacoes.imagemJpeg, versao: produtoApresentacoes.imagemVersao })
    .from(produtoApresentacoes).innerJoin(produtos, eq(produtos.id, produtoApresentacoes.produtoId))
    .where(and(eq(produtos.id, id), eq(produtos.empresaId, sessao.empresaId), mobile ? eq(produtos.ativo, true) : undefined)).limit(1);
  const foto = lerFotoProduto(linha?.imagem);
  if (!foto) return new Response(null, { status: 404, headers: semCache });
  const versao = new URL(request.url).searchParams.get("v");
  return new Response(Uint8Array.from(foto), { headers: {
    "Content-Type": "image/jpeg",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": versao && versao === linha.versao ? "private, max-age=3600" : semCache["Cache-Control"],
    Vary: "Authorization, Cookie",
  } });
}