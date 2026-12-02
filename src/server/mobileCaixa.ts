/**
 * NKWAY — Etapa 3 mobile: caixa no app (abrir, suprimento/sangria, fechamento cego e homologação).
 *
 * Regra de ouro (igual às Etapas 1 e 2): o app NUNCA conecta no PostgreSQL. O tenant vem do
 * token bearer, a autorização é revalidada no servidor e TODA a lógica de caixa é a do núcleo
 * `src/server/caixaCore.ts` + `src/lib/caixa.ts` — as mesmas funções usadas pelas actions web.
 *
 * Fechamento às cegas: o app envia só o que contou fisicamente (texto, `lerValorDinheiro`),
 * justificativa e, se quiser, e-mail + PIN do gerente. Os esperados são apurados no servidor
 * e NUNCA voltam na resposta (`blind balance`). Divergência → DIVERGE pendente de homologação
 * quando não há gerente presente. O limite de gaveta é respeitado pelo estado devolvido ao app
 * e pela recusa de venda em dinheiro em `mobileVendas.ts`.
 *
 * Sem schema novo, sem RLS, sem segredo novo, sem `package.json` e sem infraestrutura.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { caixaSessoes, usuarios } from "@/db/schema";
import { LIMITE_DINHEIRO_GAVETA } from "@/lib/caixa";
import { FORMAS_PAGAMENTO } from "@/lib/dominio";
import { MENSAGEM_EMPRESA_BLOQUEADA, MENSAGEM_SOMENTE_LEITURA } from "@/lib/plataforma";
import { rotuloPerfil, temPermissao, type PermissaoAcao } from "@/lib/permissoes";
import { contextoMobile, type ContextoMobile } from "@/server/mobileCore";
import {
  abrirSessaoCaixa,
  fecharSessaoCaixaTransacional,
  homologarQuebra,
  idFilaValido,
  listarQuebrasPorSessao,
  marcaFila,
  movimentarSessaoCaixa,
  obterEstadoGavetaSessao,
} from "@/server/caixaCore";
import { corpo, texto } from "@/server/tenant";
import { normalizarCorpoPdv } from "@/lib/pdv";

export type RespostaMobile = { status: number; body: Record<string, unknown> };

const falha = (status: number, erro: string, extra: Record<string, unknown> = {}): RespostaMobile => ({
  status,
  body: { ok: false, erro, ...extra },
});
const sucesso = <T extends Record<string, unknown>>(body: T): RespostaMobile => ({ status: 200, body: { ok: true, ...body } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Bloqueio total / somente leitura recusam escrita; a matriz de permissões é a do web. */
function autorizar(c: ContextoMobile, acao: PermissaoAcao): RespostaMobile | null {
  if (c.bloqueada) return falha(403, MENSAGEM_EMPRESA_BLOQUEADA);
  if (c.somenteLeitura) return falha(403, MENSAGEM_SOMENTE_LEITURA);
  if (!temPermissao(c.usuario.papel, acao)) {
    return falha(403, `Acesso negado: o perfil ${rotuloPerfil(c.usuario.papel)} não possui permissão para esta ação (${acao}).`);
  }
  return null;
}

/** `idFila` opcional: mesmo contrato `[fila:id]` da fila de vendas (reenvio não duplica). */
function fila(bruto: unknown): { idFila: string | null; erro?: RespostaMobile } {
  const v = bruto === undefined || bruto === null || bruto === "" ? null : idFilaValido(bruto);
  if (v === null && bruto !== undefined && bruto !== null && bruto !== "") {
    return { idFila: null, erro: falha(400, "idFila inválido. Use letras, números, ponto, traço, dois-pontos ou sublinhado (até 80 caracteres).") };
  }
  return { idFila: v };
}

/** POST /api/mobile/caixa/abrir — operador entre os usuários ativos da empresa (núcleo web). */
export async function abrirCaixaMobile(c: ContextoMobile, bruto: unknown): Promise<RespostaMobile> {
  const negado = autorizar(c, "caixa.abrir");
  if (negado) return negado;
  const input = corpo<{ saldoInicial?: unknown; terminal?: unknown; observacao?: unknown; operadorNome?: unknown; idFila?: unknown }>(normalizarCorpoPdv(bruto));
  const f = fila(input.idFila);
  if (f.erro) return f.erro;
  const r = await abrirSessaoCaixa({
    empresaId: c.empresaId,
    usuario: c.usuario,
    saldoInicial: input.saldoInicial,
    terminal: input.terminal,
    observacao: input.observacao,
    operadorNome: input.operadorNome,
    idFila: f.idFila,
    origem: "mobile",
  });
  return r.ok ? { status: 200, body: { ...r } } : falha(400, r.erro);
}

/** POST /api/mobile/caixa/movimentar — suprimento/sangria com `FOR UPDATE` e saldo verificado. */
export async function movimentarCaixaMobile(c: ContextoMobile, bruto: unknown): Promise<RespostaMobile> {
  const negado = autorizar(c, "caixa.movimentar");
  if (negado) return negado;
  const input = corpo<{ sessaoId?: unknown; tipo?: unknown; forma?: unknown; valor?: unknown; motivo?: unknown; idFila?: unknown }>(normalizarCorpoPdv(bruto));
  const f = fila(input.idFila);
  if (f.erro) return f.erro;
  const r = await movimentarSessaoCaixa({
    empresaId: c.empresaId,
    usuario: c.usuario,
    sessaoId: input.sessaoId,
    tipo: input.tipo,
    forma: input.forma,
    valor: input.valor,
    motivo: input.motivo,
    idFila: f.idFila,
    origem: "mobile",
  });
  return r.ok ? { status: 200, body: { ...r } } : falha(400, r.erro);
}

/**
 * POST /api/mobile/caixa/fechar — ÚNICA via de fechamento do app, às cegas.
 * `valoresInformados` é um mapa forma → texto digitado ("1.500,50"); `sessaoId` ausente
 * resolve a sessão aberta do próprio operador. `gerenteEmail` + `gerenteSenha` homologam
 * na hora; sem eles a divergência vira DIVERGE pendente (homologável em `/homologar`).
 */
export async function fecharCaixaMobile(c: ContextoMobile, bruto: unknown): Promise<RespostaMobile> {
  const negado = autorizar(c, "caixa.fechar");
  if (negado) return negado;
  const input = corpo<{
    sessaoId?: unknown;
    valoresInformados?: unknown;
    justificativa?: unknown;
    gerenteEmail?: unknown;
    gerenteSenha?: unknown;
    idFila?: unknown;
  }>(normalizarCorpoPdv(bruto));
  const f = fila(input.idFila);
  if (f.erro) return f.erro;

  let sessaoId = texto(input.sessaoId);
  if (!sessaoId) {
    const estado = await obterEstadoGavetaSessao(c.empresaId, c.usuario.id);
    if (!estado) return falha(400, "Nenhum caixa aberto para este operador.");
    sessaoId = estado.sessaoId;
  }
  if (!UUID.test(sessaoId)) return falha(400, "Informe uma sessão de caixa válida.");

  // Reenvio da fila offline: sessão já fechada com o mesmo marcador → `duplicada:true`.
  if (f.idFila) {
    const [sessao] = await db
      .select({ status: caixaSessoes.status, numero: caixaSessoes.numero, justificativa: caixaSessoes.justificativaFechamento })
      .from(caixaSessoes)
      .where(and(eq(caixaSessoes.id, sessaoId), eq(caixaSessoes.empresaId, c.empresaId)))
      .limit(1);
    if (sessao?.status === "fechado" && String(sessao.justificativa ?? "").includes(marcaFila(f.idFila))) {
      return sucesso({ duplicada: true, sessaoId, numero: sessao.numero, aviso: "Fechamento já registrado anteriormente pelo app." });
    }
  }

  const justificativa = `${texto(input.justificativa)}${f.idFila ? ` ${marcaFila(f.idFila)}` : ""}`.trim();
  const r = await fecharSessaoCaixaTransacional({
    empresaId: c.empresaId,
    sessaoId,
    usuario: c.usuario,
    valoresInformados: corpo<Record<string, unknown>>(input.valoresInformados),
    justificativa,
    cego: {
      origem: "mobile",
      gerenteEmail: texto(input.gerenteEmail),
      gerenteSenha: typeof input.gerenteSenha === "string" ? input.gerenteSenha : "",
    },
  });
  if (!r.ok) return falha(400, r.erro, r.requerHomologacao ? { requerHomologacao: true } : {});
  // Blind balance: NENHUM esperado, apuração, conferência ou saldo volta para o app.
  return sucesso({
    sessaoId: r.sessaoId,
    numero: r.numero,
    diverge: r.diverge,
    pendenteHomologacao: r.pendenteHomologacao,
    aviso: r.diverge
      ? r.pendenteHomologacao
        ? "DIVERGE · turno encerrado e registrado como pendente de homologação do gerente."
        : "DIVERGE · turno encerrado com homologação registrada."
      : "Turno encerrado sem divergências.",
  });
}

/** POST /api/mobile/caixa/homologar — PIN do próprio gerente; nunca aceita o PIN de outro usuário. */
export async function homologarCaixaMobile(c: ContextoMobile, bruto: unknown): Promise<RespostaMobile> {
  const negado = autorizar(c, "caixa.homologar");
  if (negado) return negado;
  const input = corpo<{ quebraId?: unknown; senha?: unknown }>(normalizarCorpoPdv(bruto));
  const r = await homologarQuebra({
    empresaId: c.empresaId,
    usuario: c.usuario,
    quebraId: input.quebraId,
    senha: input.senha,
    origem: "mobile",
  });
  return r.ok ? { status: 200, body: { ...r } } : falha(400, r.erro);
}

/**
 * GET /api/mobile/caixa/estado — leitura de apoio: sessão aberta (sem qualquer valor esperado),
 * operadores ATIVOS da empresa para a abertura, formas para a contagem cega, limite lógico da
 * gaveta e quebras pendentes só para quem pode homologar. Empresa bloqueada (total) → 403.
 */
export async function estadoCaixaMobile(c: ContextoMobile): Promise<RespostaMobile> {
  if (c.bloqueada) return falha(403, MENSAGEM_EMPRESA_BLOQUEADA);
  const [estado, operadores] = await Promise.all([
    obterEstadoGavetaSessao(c.empresaId, c.usuario.id),
    db
      .select({ id: usuarios.id, nome: usuarios.nome })
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, c.empresaId), eq(usuarios.ativo, true)))
      .orderBy(asc(usuarios.nome)),
  ]);

  let quebrasPendentes: { id: string; sessaoId: string; tipo: string; valorDiferenca: number; justificativa: string }[] = [];
  if (temPermissao(c.usuario.papel, "caixa.homologar")) {
    const fechadas = await db
      .select({ id: caixaSessoes.id })
      .from(caixaSessoes)
      .where(and(eq(caixaSessoes.empresaId, c.empresaId), eq(caixaSessoes.status, "fechado"), eq(caixaSessoes.statusAprovacao, "pendente")))
      .orderBy(desc(caixaSessoes.fechadoEm))
      .limit(50);
    const porSessao = await listarQuebrasPorSessao(c.empresaId, fechadas.map((s) => s.id));
    quebrasPendentes = Object.entries(porSessao).flatMap(([sessaoId, lista]) =>
      lista
        .filter((q) => !q.homologadoPorUsuarioId)
        .map((q) => ({ id: q.id, sessaoId, tipo: q.tipo, valorDiferenca: q.valorDiferenca, justificativa: q.justificativa })),
    );
  }

  return sucesso({
    sessao: estado,
    operadores,
    formas: FORMAS_PAGAMENTO.map((f) => ({ id: f.id, rotulo: f.label })),
    limiteDinheiroGaveta: LIMITE_DINHEIRO_GAVETA,
    podeHomologar: temPermissao(c.usuario.papel, "caixa.homologar"),
    quebrasPendentes,
    servidorEm: new Date().toISOString(),
  });
}

/** Envelope HTTP comum às 5 rotas: 401/403/400/500 genéricos, `no-store` e corpo tolerante. */
export async function responderMobile(
  request: Request,
  fn: (c: ContextoMobile, bruto: unknown) => Promise<RespostaMobile>,
  opcoes: { lerCorpo?: boolean } = {},
): Promise<Response> {
  const SEM_CACHE = { "Cache-Control": "no-store, private" };
  let c: ContextoMobile | null = null;
  try {
    c = await contextoMobile(request);
  } catch (e) {
    console.error("[mobile/caixa] falha no contexto", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível validar a sessão." }, { status: 500, headers: SEM_CACHE });
  }
  if (!c) return Response.json({ ok: false, erro: "Sessão expirada. Entre novamente." }, { status: 401, headers: SEM_CACHE });

  let bruto: unknown = {};
  if (opcoes.lerCorpo !== false) {
    try {
      bruto = await request.json();
    } catch {
      return Response.json({ ok: false, erro: "Corpo inválido." }, { status: 400, headers: SEM_CACHE });
    }
  }
  try {
    const { status, body } = await fn(c, bruto);
    return Response.json(body, { status, headers: SEM_CACHE });
  } catch (e) {
    console.error("[mobile/caixa] falha na operação", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false, erro: "Não foi possível concluir a operação. Tente novamente." }, { status: 500, headers: SEM_CACHE });
  }
}
