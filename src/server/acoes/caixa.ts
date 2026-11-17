"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { caixaMovimentos, caixaSessoes } from "@/db/schema";
import { calcularConferenciaCaixa, FUNDO_TROCO_PADRAO } from "@/lib/caixa";
import { FORMAS_PAGAMENTO, moeda, round2 } from "@/lib/dominio";
import { registrarAuditoria } from "@/server/auditoria";
import {
  abrirSessaoCaixa,
  apurarSessaoNoBanco,
  fecharSessaoCaixaTransacional,
  homologarQuebra,
  movimentarSessaoCaixa,
} from "@/server/caixaCore";
import { comoErro, corpo, exigirPermissao, numero, texto } from "@/server/tenant";

export type ResultadoCaixa =
  | { ok: true; id?: string; numero?: number; aviso?: string; diverge?: boolean; pendenteHomologacao?: boolean }
  | { ok: false; erro: string; requerHomologacao?: boolean };

function revalidarCaixa() {
  ["/caixa", "/pdv", "/", "/relatorios", "/usuarios", "/dashboard/relatorios/pdv"].forEach((p) => revalidatePath(p));
}

export async function abrirCaixa(bruto: {
  saldoInicial?: number | string;
  terminal?: string;
  observacao?: string;
  operadorNome?: string;
}): Promise<ResultadoCaixa> {
  try {
    const { empresaId, usuario } = await exigirPermissao("caixa.abrir");
    const input = corpo<{ saldoInicial?: number | string; terminal?: string; observacao?: string; operadorNome?: string }>(bruto);
    // Etapa 3 mobile: a regra de abertura é a MESMA do app (núcleo `caixaCore`); aqui só
    // resolvemos tenant/permissão pelo cookie e revalidamos as telas do painel.
    const resultado = await abrirSessaoCaixa({
      empresaId,
      usuario,
      saldoInicial: input.saldoInicial,
      terminal: input.terminal,
      observacao: input.observacao,
      operadorNome: input.operadorNome,
      origem: "web",
    });
    if (resultado.ok) revalidarCaixa();
    return resultado;
  } catch (e) {
    return comoErro(e);
  }
}

export async function registrarMovimentoCaixa(bruto: {
  sessaoId?: string;
  tipo?: string;
  forma?: string;
  valor?: number | string;
  motivo?: string;
}): Promise<ResultadoCaixa> {
  try {
    const { empresaId, usuario } = await exigirPermissao("caixa.movimentar");
    const input = corpo<{ sessaoId?: unknown; tipo?: unknown; forma?: unknown; valor?: unknown; motivo?: unknown }>(bruto);
    // Mesma transação `FOR UPDATE` do app, com `lerValorDinheiro` no núcleo único.
    const resultado = await movimentarSessaoCaixa({
      empresaId,
      usuario,
      sessaoId: input.sessaoId,
      tipo: input.tipo,
      forma: input.forma,
      valor: input.valor,
      motivo: input.motivo,
      origem: "web",
    });
    if (resultado.ok) revalidarCaixa();
    return resultado;
  } catch (e) {
    return comoErro(e);
  }
}

/**
 * Fechamento às cegas — ÚNICA via de fechar turno (modal do PDV: Encerrar Turno).
 * A antiga `fecharCaixa`, da tela /caixa, foi removida junto com a aba "Abertura e fechamento": a tela agora é só
 * Auditoria de Caixa. O núcleo (`fecharSessaoCaixaTransacional`) não mudou; os registros antigos com origem "caixa"
 * continuam legíveis. Fechamentos novos são auditados como `caixa.fechamento_cego`.
 */
async function executarFechamentoCego(bruto: unknown): Promise<ResultadoCaixa> {
  try {
    const { empresaId, usuario } = await exigirPermissao("caixa.fechar");
    const input = corpo<{
      sessaoId?: unknown; valoresInformados?: unknown;
      justificativa?: unknown; gerenteEmail?: unknown; gerenteSenha?: unknown;
    }>(bruto);
    const sessaoId = texto(input.sessaoId);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessaoId)) {
      return { ok: false, erro: "Informe uma sessão de caixa válida." };
    }
    const resultado = await fecharSessaoCaixaTransacional({
      empresaId, sessaoId, usuario,
      valoresInformados: corpo<Record<string, unknown>>(input.valoresInformados),
      justificativa: texto(input.justificativa),
      cego: {
        origem: "pdv",
        gerenteEmail: texto(input.gerenteEmail),
        gerenteSenha: typeof input.gerenteSenha === "string" ? input.gerenteSenha : "",
      },
    });
    if (!resultado.ok) return resultado;
    revalidarCaixa();
    const diverge = resultado.conferencia.temDivergencia || resultado.apuracao.inconsistencias.length > 0;
    return {
      ok: true, id: resultado.sessaoId, numero: resultado.numero, diverge, pendenteHomologacao: Boolean(resultado.pendenteHomologacao),
      aviso: diverge
        ? (resultado.pendenteHomologacao
          ? `DIVERGE · Turno #${resultado.numero} encerrado com divergência de ${moeda(Math.abs(resultado.conferencia.diferencaTotal))}, registrado como crítico na auditoria e PENDENTE de homologação do gerente. Fundo de troco de ${moeda(FUNDO_TROCO_PADRAO)} provisionado.`
          : `DIVERGE · Turno #${resultado.numero} encerrado com divergência homologada pelo gerente e registrada na auditoria. Fundo de troco de ${moeda(FUNDO_TROCO_PADRAO)} provisionado.`)
        : `Turno #${resultado.numero} encerrado sem divergências. Fundo de troco de ${moeda(FUNDO_TROCO_PADRAO)} provisionado para o próximo turno.`,
    };
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : "";
    if (mensagem.startsWith("Sessão expirada") || mensagem.startsWith("Acesso negado")) return { ok: false, erro: mensagem };
    console.error("[caixa] Não foi possível concluir o fechamento:", e instanceof Error ? e.name : "erro inesperado");
    return { ok: false, erro: "Não foi possível concluir o fechamento. Confira o estado do turno antes de tentar novamente." };
  }
}

export async function reabrirCaixa(bruto: {
  sessaoId?: string;
  justificativa?: string;
}): Promise<ResultadoCaixa> {
  try {
    const { empresaId, usuario } = await exigirPermissao("caixa.reabrir");
    const input = corpo<{ sessaoId?: string; justificativa?: string }>(bruto);
    const sessaoId = texto(input.sessaoId);
    const justificativa = texto(input.justificativa);

    if (!sessaoId) return { ok: false, erro: "Informe a sessão de caixa para reabertura." };
    if (justificativa.length < 10) {
      return { ok: false, erro: "Informe a justificativa de reabertura (mín. 10 caracteres)." };
    }

    const [sessao] = await db
      .select()
      .from(caixaSessoes)
      .where(and(eq(caixaSessoes.id, sessaoId), eq(caixaSessoes.empresaId, empresaId)))
      .limit(1);

    if (!sessao) return { ok: false, erro: "Sessão de caixa não encontrada." };
    if (sessao.status !== "fechado") return { ok: false, erro: "Esta sessão de caixa já está aberta." };

    const [outraAberta] = await db
      .select({ numero: caixaSessoes.numero })
      .from(caixaSessoes)
      .where(
        and(
          eq(caixaSessoes.empresaId, empresaId),
          eq(caixaSessoes.operadorId, sessao.operadorId),
          eq(caixaSessoes.status, "aberto"),
        ),
      )
      .limit(1);

    if (outraAberta) {
      return {
        ok: false,
        erro: `O operador ${sessao.operadorNome} já possui o Caixa #${outraAberta.numero} aberto. Feche-o antes de reabrir esta sessão.`,
      };
    }

    const [reaberto] = await db
      .update(caixaSessoes)
      .set({
        status: "aberto",
        reabertoEm: new Date(),
        reabertoPorNome: usuario.nome,
        justificativaReabertura: justificativa,
      })
      .where(
        and(
          eq(caixaSessoes.id, sessao.id),
          eq(caixaSessoes.empresaId, empresaId),
          eq(caixaSessoes.status, "fechado"),
        ),
      )
      .returning({ id: caixaSessoes.id });

    if (!reaberto) {
      return { ok: false, erro: "Não foi possível reabrir: o estado da sessão mudou simultaneamente." };
    }

    await registrarAuditoria({
      empresaId,
      usuario,
      acao: "caixa.reabrir",
      entidade: "caixa_sessao",
      registroId: sessao.id,
      resumo: `Caixa #${sessao.numero} (${sessao.operadorNome}) reaberto por ${usuario.nome}: ${justificativa}`,
      alteracoes: {
        antes: { status: "fechado", totalInformado: Number(sessao.totalInformado), diferencaTotal: Number(sessao.diferencaTotal) },
        depois: { status: "aberto", justificativaReabertura: justificativa },
      },
    });

    revalidarCaixa();
    return {
      ok: true,
      id: sessao.id,
      numero: sessao.numero,
      aviso: `Caixa #${sessao.numero} reaberto e registrado na auditoria.`,
    };
  } catch (e) {
    return comoErro(e);
  }
}

export async function ajustarCaixaFechado(bruto: {
  sessaoId?: string;
  valoresInformados?: Record<string, number | string>;
  justificativa?: string;
}): Promise<ResultadoCaixa> {
  try {
    const { empresaId, usuario } = await exigirPermissao("caixa.ajustar");
    const input = corpo<{
      sessaoId?: string;
      valoresInformados?: Record<string, number | string>;
      justificativa?: string;
    }>(bruto);

    const sessaoId = texto(input.sessaoId);
    const justificativa = texto(input.justificativa);
    if (!sessaoId) return { ok: false, erro: "Informe a sessão de caixa para ajuste." };
    if (justificativa.length < 10) {
      return { ok: false, erro: "Informe a justificativa do ajuste de conferência (mín. 10 caracteres)." };
    }

    const [sessao] = await db
      .select()
      .from(caixaSessoes)
      .where(and(eq(caixaSessoes.id, sessaoId), eq(caixaSessoes.empresaId, empresaId)))
      .limit(1);

    if (!sessao) return { ok: false, erro: "Sessão de caixa não encontrada." };
    if (sessao.status !== "fechado") {
      return { ok: false, erro: "O ajuste de conferência aplica-se apenas a caixas já fechados." };
    }

    // Ajuste explícito e auditado: recalcula pelo motor corrigido e registra esperados antes/depois
    const apuracao = await apurarSessaoNoBanco(empresaId, sessao);

    const informadosNum: Record<string, number> = {};
    const mapaBruto = corpo<Record<string, unknown>>(input.valoresInformados);
    for (const fp of FORMAS_PAGAMENTO) {
      const v = numero(mapaBruto[fp.id]);
      if (v < 0) return { ok: false, erro: `O valor ajustado em ${fp.label} não pode ser negativo.` };
      informadosNum[fp.id] = round2(v);
    }

    // Diferença entre o que foi informado agora e o que estava informado antes
    const informadosAntigos: Record<string, number> = {};
    for (const fp of FORMAS_PAGAMENTO) {
      informadosAntigos[fp.id] = round2(Number(sessao.valoresInformados?.[fp.id] ?? 0));
    }
    const conferenciaAntiga = calcularConferenciaCaixa(sessao.valoresEsperados ?? {}, informadosAntigos);
    const conferencia = calcularConferenciaCaixa(sessao.valoresEsperados ?? {}, informadosNum);
    const deltaAjuste = round2(conferencia.totalInformado - conferenciaAntiga.totalInformado);

    await db
      .update(caixaSessoes)
      .set({
        // valoresEsperados NUNCA muda: snapshot original do fechamento
        valoresInformados: conferencia.informados,
        diferencas: conferencia.diferencas,
        totalEsperado: sessao.totalEsperado,
        totalInformado: conferencia.totalInformado,
        diferencaTotal: conferencia.diferencaTotal,
        justificativaFechamento: `${sessao.justificativaFechamento ? `${sessao.justificativaFechamento} | ` : ""}Ajuste (${usuario.nome}): ${justificativa}`,
      })
      .where(and(eq(caixaSessoes.id, sessao.id), eq(caixaSessoes.empresaId, empresaId), eq(caixaSessoes.status, "fechado")));

    await db.insert(caixaMovimentos).values({
      empresaId,
      sessaoId: sessao.id,
      tipo: "ajuste",
      forma: "dinheiro",
      valor: Math.abs(deltaAjuste),
      motivo: `Ajuste pós-fechamento: ${justificativa}`,
      usuarioId: usuario.id,
      usuarioNome: usuario.nome,
    });

    await registrarAuditoria({
      empresaId,
      usuario,
      acao: "caixa.ajustar",
      entidade: "caixa_sessao",
      registroId: sessao.id,
      resumo: `Conferência do Caixa #${sessao.numero} ajustada por ${usuario.nome} · nova dif. ${moeda(conferencia.diferencaTotal)}`,
      alteracoes: {
        antes: {
          esperados: sessao.valoresEsperados,
          informados: sessao.valoresInformados,
          diferencas: sessao.diferencas,
          totalEsperado: Number(sessao.totalEsperado),
          totalInformado: Number(sessao.totalInformado),
          diferencaTotal: Number(sessao.diferencaTotal),
        },
        depois: {
          informados: conferencia.informados,
          diferencas: conferencia.diferencas,
          totalInformado: conferencia.totalInformado,
          diferencaTotal: conferencia.diferencaTotal,
          justificativa,
        },
      },
    });

    revalidarCaixa();
    return {
      ok: true,
      id: sessao.id,
      numero: sessao.numero,
      aviso: `Conferência do Caixa #${sessao.numero} ajustada e auditada com sucesso.`,
    };
  } catch (e) {
    return comoErro(e);
  }
}

/**
 * FECHAMENTO ÀS CEGAS (blind balance) — usado pelo modal do PDV.
 * O cliente envia SOMENTE o que contou fisicamente; inputs do modal iniciam vazios.
 * Os esperados são recalculados no servidor e NUNCA voltam na resposta.
 * Com diferença: justificativa obrigatória + homologação por gerente (`caixa.homologar`),
 * log em `nk_caixa_quebra_log`, recolhimento líquido ao cofre e provisionamento do fundo.
 */
export async function fecharTurnoCego(bruto: {
  sessaoId?: string;
  valoresInformados?: Record<string, number | string>;
  justificativa?: string;
  gerenteEmail?: string;
  gerenteSenha?: string;
}): Promise<ResultadoCaixa> {
  return executarFechamentoCego(bruto);
}

/** Homologação remota de quebra pendente (tela Auditoria de Caixa, `/caixa`). */
export async function homologarQuebraCaixa(bruto: {
  quebraId?: string;
  senha?: string;
}): Promise<ResultadoCaixa> {
  try {
    const { empresaId, usuario } = await exigirPermissao("caixa.homologar");
    const input = corpo<{ quebraId?: string; senha?: string }>(bruto);
    const resultado = await homologarQuebra({
      empresaId,
      usuario,
      quebraId: input.quebraId,
      senha: input.senha,
      origem: "web",
    });
    if (resultado.ok) revalidarCaixa();
    return resultado;
  } catch (e) {
    return comoErro(e);
  }
}
