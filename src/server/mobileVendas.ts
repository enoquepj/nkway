/**
 * NKWAY — Etapa 2 mobile: gravação de venda pelo app.
 *
 * Reutiliza o MESMO núcleo do PDV web (`gravarOperacaoPdv` em `src/server/pdvCore.ts`):
 * mesma transação de estoque/kardex/financeiro/caixa, mesmo fiscal (contingência inclusa),
 * mesma idempotência por `idFila` (`[fila:id]`, reenvio devolve `duplicada:true`).
 * A diferença é só a camada de cima: o tenant vem do token mobile (não do cookie) e a
 * autorização usa a matriz de permissões. A origem app fica registrada na auditoria
 * (`venda.mobile`); o contrato da fila é idêntico ao do PDV web offline.
 *
 * O recibo é montado no app pela lib pura compartilhada (`montarReciboDeFechamentoPdv`),
 * como o PDV web faz no cliente — a rota devolve o mesmo `ResultadoVenda` do web.
 */
import { MENSAGEM_EMPRESA_BLOQUEADA, MENSAGEM_SOMENTE_LEITURA } from "@/lib/plataforma";
import { rotuloPerfil, temPermissao } from "@/lib/permissoes";
import { registrarAuditoria } from "@/server/auditoria";
import { obterEstadoGavetaSessao } from "@/server/caixaCore";
import type { ContextoMobile } from "@/server/mobileCore";
import { gravarOperacaoPdv, type ItemPdv, type Pagamento, type ResultadoVenda } from "@/server/pdvCore";
import { corpo, numero, texto } from "@/server/tenant";
import { normalizarCorpoPdv } from "@/lib/pdv";

type EntradaVendaMobile = {
  itens?: ItemPdv[];
  clienteId?: string | null;
  clienteNome?: string;
  desconto?: number;
  frete?: number;
  pagamentos?: Pagamento[];
  tipo?: "fiscal" | "dav" | "sem_nota";
  modelo?: "NFC-e" | "NF-e" | "SAT";
  validade?: string;
  observacao?: string;
  idFila?: string;
};

/** Vendas sem nota/fiscal exigem caixa aberto do operador (como no web). DAV não movimenta caixa. */
export async function registrarVendaMobile(c: ContextoMobile, bruto: unknown): Promise<{ status: number; body: ResultadoVenda }> {
  if (c.bloqueada) return { status: 403, body: { ok: false, erro: MENSAGEM_EMPRESA_BLOQUEADA } };
  if (c.somenteLeitura) return { status: 403, body: { ok: false, erro: MENSAGEM_SOMENTE_LEITURA } };

  const input = corpo<EntradaVendaMobile>(normalizarCorpoPdv(bruto));
  const tipo = texto(input.tipo) || "fiscal";
  const modo: "dav" | "sem_nota" | "emitir_nfce" = tipo === "dav" ? "dav" : tipo === "sem_nota" ? "sem_nota" : "emitir_nfce";
  const acao = modo === "dav" ? "dav.criar" : "pdv.vender";
  if (!temPermissao(c.usuario.papel, acao)) {
    return { status: 403, body: { ok: false, erro: `Acesso negado: o perfil ${rotuloPerfil(c.usuario.papel)} não possui permissão para esta ação (${acao}).` } };
  }
  const modTxt = texto(input.modelo);
  const modelo: "NFC-e" | "NF-e" | "SAT" = modTxt === "NF-e" || modTxt === "SAT" ? modTxt : "NFC-e";

  // Etapa 3: limite de dinheiro em gaveta decidido no SERVIDOR (o app só mostra o estado).
  // Reutiliza `obterEstadoGavetaSessao`/`apurarSessaoCaixa`, sem revelar saldo ao app.
  const pagamentos = Array.isArray(input.pagamentos) ? input.pagamentos : [];
  if (modo !== "dav" && pagamentos.some((p) => p && String(p.forma ?? "").toLowerCase() === "dinheiro" && numero(p.valor) > 0)) {
    const gaveta = await obterEstadoGavetaSessao(c.empresaId, c.usuario.id);
    if (gaveta?.bloquearVendaDinheiro) {
      return { status: 400, body: { ok: false, erro: "Gaveta bloqueada: limite de dinheiro atingido. Registre uma sangria antes de receber em dinheiro." } };
    }
  }

  const r = await gravarOperacaoPdv({
    empresaId: c.empresaId,
    empresa: c.empresa,
    usuario: c.usuario,
    modo,
    itens: Array.isArray(input.itens) ? input.itens : [],
    clienteId: texto(input.clienteId) || null,
    clienteNome: texto(input.clienteNome) || "CONSUMIDOR",
    desconto: numero(input.desconto),
    frete: numero(input.frete),
    pagamentos: Array.isArray(input.pagamentos) ? input.pagamentos : [],
    modelo,
    validade: texto(input.validade) || undefined,
    observacao: texto(input.observacao) || undefined,
    idFila: typeof input.idFila === "string" ? input.idFila : undefined,
  });

  if (r.ok && !r.duplicada) {
    await registrarAuditoria({
      empresaId: c.empresaId,
      usuario: c.usuario,
      acao: "venda.mobile",
      entidade: "venda",
      registroId: r.id,
      resumo: `Venda mobile #${r.numero} (${modo}) — total R$ ${r.total.toFixed(2)}${r.duplicada ? " [reenvio]" : ""}`,
      alteracoes: { origem: "app_android", modo, total: r.total, troco: r.troco, situacaoFiscal: r.situacaoFiscal },
    }).catch(() => undefined);
  }

  return { status: r.ok ? 200 : 400, body: r };
}
