import { criarSessao } from "@/lib/session";
import { contextoMobile } from "@/server/mobileCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const SEM_CACHE = { "Cache-Control": "no-store, private" };

/** Páginas do site que o app abre na WebView (as mesmas do menu do app). Qualquer outra é recusada. */
const PAGINAS = new Set(["/", "/produtos", "/clientes", "/pdv", "/caixa", "/estoque", "/financeiro", "/relatorios", "/config", "/usuarios"]);

/**
 * POST /api/mobile/entrar-web — ponte de sessão para as páginas do site abertas DENTRO do app.
 *
 * O app (WebView em modo anônimo) envia um formulário com o token bearer no CORPO da requisição
 * (nunca na URL, nunca em cabeçalho que vaze para outros sites). O token é validado como em qualquer
 * rota mobile (`contextoMobile`), a sessão web é criada com o mesmo cookie httpOnly do login do site
 * e a resposta redireciona (303) para a página pedida. Assim quem já entrou no app não digita o login
 * de novo em Produtos, Clientes, Caixa etc.
 *
 * Segurança: só POST · token só no corpo · destino restrito à lista acima (evita redirecionamento
 * aberto) · o app mantém a WebView anônima, então, ao sair do app, nenhum login web fica no aparelho.
 */
export async function GET() {
  return Response.json({ ok: false, erro: "Use POST com o token no corpo." }, { status: 405, headers: SEM_CACHE });
}

export async function POST(request: Request) {
  try {
    const formulario = await request.formData().catch(() => null);
    const token = String(formulario?.get("token") ?? "");
    const para = String(formulario?.get("para") ?? "/");
    if (!token) return Response.json({ ok: false, erro: "Token ausente." }, { status: 401, headers: SEM_CACHE });
    if (!PAGINAS.has(para)) return Response.json({ ok: false, erro: "Página não permitida." }, { status: 400, headers: SEM_CACHE });

    const c = await contextoMobile(new Request(request.url, { headers: { authorization: `Bearer ${token}` } }));
    if (!c) return Response.json({ ok: false, erro: "Sessão expirada. Entre novamente." }, { status: 401, headers: SEM_CACHE });

    await criarSessao({ empresaId: c.empresaId, usuarioId: c.usuario.id });
    return new Response(null, { status: 303, headers: { Location: para, ...SEM_CACHE } });
  } catch (e) {
    console.error("[mobile/entrar-web] falha", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível abrir a página. Tente novamente." }, { status: 500, headers: SEM_CACHE });
  }
}
