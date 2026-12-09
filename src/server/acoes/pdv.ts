"use server";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { caixaMovimentos, caixaSessoes, contas, movimentos, produtos, vendaItens, vendas } from "@/db/schema";
import { ratearPagamentosLiquidos } from "@/lib/caixa";
import { round2 } from "@/lib/dominio";
import type { SituacaoFiscalVenda } from "@/lib/situacaoFiscal";
import { registrarAuditoria } from "@/server/auditoria";
import { cadeia, comoErro, corpo, exigirPermissao, numero, tenant, texto } from "@/server/tenant";
import { executarEmissaoNfceInterna, gravarOperacaoPdv, revalidarTudo, type ItemPdv, type Pagamento, type ResultadoVenda } from "@/server/pdvCore";

// Tipos públicos preservados (as views importam daqui): type-only, não viram server actions.
export type { ItemPdv, Pagamento, ResultadoVenda } from "@/server/pdvCore";

/** Etapa 8 — Cria DAV sem chave, sem protocolo e sem baixa de estoque */
export async function registrarDav(bruto: unknown): Promise<ResultadoVenda> {
  try {
    const input = corpo<{
      itens?: ItemPdv[];
      clienteId?: string | null;
      clienteNome?: string;
      desconto?: number;
      descontoItem?: number;
      frete?: number;
      validade?: string;
      observacao?: string;
    }>(bruto);
    const { empresaId, empresa, usuario } = await exigirPermissao("dav.criar");
    return await gravarOperacaoPdv({
      empresaId,
      empresa,
      usuario,
      modo: "dav",
      itens: input.itens ?? [],
      clienteId: texto(input.clienteId) || null,
      clienteNome: texto(input.clienteNome) || "CONSUMIDOR",
      desconto: numero(input.desconto),
      descontoItem: numero(input.descontoItem),
      frete: numero(input.frete),
      pagamentos: [],
      modelo: "NFC-e",
      validade: texto(input.validade) || undefined,
      observacao: texto(input.observacao) || undefined,
          idFila: typeof (bruto as { idFila?: unknown })?.idFila === "string" ? (bruto as { idFila: string }).idFila : undefined,
    });
  } catch (e) {
    return comoErro(e);
  }
}

/** Etapa 9 — Finaliza a venda baixando estoque e registrando no caixa, sem emitir nota fiscal */
export async function registrarVendaSemNota(bruto: unknown): Promise<ResultadoVenda> {
  try {
    const input = corpo<{
      itens?: ItemPdv[];
      clienteId?: string | null;
      clienteNome?: string;
      desconto?: number;
      descontoItem?: number;
      frete?: number;
      pagamentos?: Pagamento[];
      observacao?: string;
    }>(bruto);
    const { empresaId, empresa, usuario } = await exigirPermissao("pdv.vender");
    return await gravarOperacaoPdv({
      empresaId,
      empresa,
      usuario,
      modo: "sem_nota",
      itens: input.itens ?? [],
      clienteId: texto(input.clienteId) || null,
      clienteNome: texto(input.clienteNome) || "CONSUMIDOR",
      desconto: numero(input.desconto),
      descontoItem: numero(input.descontoItem),
      frete: numero(input.frete),
      pagamentos: input.pagamentos ?? [],
      modelo: "NFC-e",
      observacao: texto(input.observacao) || undefined,
          idFila: typeof (bruto as { idFila?: unknown })?.idFila === "string" ? (bruto as { idFila: string }).idFila : undefined,
    });
  } catch (e) {
    return comoErro(e);
  }
}

/** Etapa 8 — Solicita emissão de NFC-e para uma venda já finalizada (nunca "autorizada" sem SEFAZ) */
export async function emitirNfceDaVenda(bruto: unknown): Promise<
  | {
      ok: true;
      id: string;
      numeroNota: number;
      situacaoFiscal: SituacaoFiscalVenda;
      chave: string | null;
      protocolo: string | null;
      aviso: string;
    }
  | { ok: false; erro: string }
> {
  try {
    const input = corpo<{ vendaId?: unknown; modelo?: unknown }>(bruto);
    const vendaId = texto(input.vendaId);
    if (!vendaId) return { ok: false, erro: "Informe a venda para emitir a NFC-e." };
    const { empresaId, usuario } = await exigirPermissao("pdv.vender");
    const modTxt = texto(input.modelo);
    const modelo: "NFC-e" | "NF-e" | "SAT" =
      modTxt === "NF-e" || modTxt === "SAT" ? modTxt : "NFC-e";
    const r = await executarEmissaoNfceInterna({ empresaId, usuario, vendaId, modelo });
    if (r.ok) revalidarTudo();
    return r;
  } catch (e) {
    return comoErro(e);
  }
}

/** Entrada unificada do PDV (compatível com fila offline e com as 3 opções da Etapa 9) */
export async function registrarVenda(bruto: unknown): Promise<ResultadoVenda> {
  try {
    const input = corpo<{
      itens?: ItemPdv[];
      clienteId?: string | null;
      clienteNome?: string;
      desconto?: number;
      descontoItem?: number;
      frete?: number;
      pagamentos?: Pagamento[];
      tipo?: "fiscal" | "dav" | "sem_nota";
      modelo?: "NFC-e" | "NF-e" | "SAT";
      validade?: string;
      observacao?: string;
    }>(bruto);

    const tipo = texto(input.tipo) || "fiscal";
    if (tipo === "dav") {
      return await registrarDav(input);
    }
    if (tipo === "sem_nota") {
      return await registrarVendaSemNota(input);
    }

    const { empresaId, empresa, usuario } = await exigirPermissao("pdv.vender");
    const modTxt = texto(input.modelo);
    const modelo: "NFC-e" | "NF-e" | "SAT" =
      modTxt === "NF-e" || modTxt === "SAT" ? modTxt : "NFC-e";

    return await gravarOperacaoPdv({
      empresaId,
      empresa,
      usuario,
      modo: "emitir_nfce",
      itens: input.itens ?? [],
      clienteId: texto(input.clienteId) || null,
      clienteNome: texto(input.clienteNome) || "CONSUMIDOR",
      desconto: numero(input.desconto),
      descontoItem: numero(input.descontoItem),
      frete: numero(input.frete),
      pagamentos: input.pagamentos ?? [],
      modelo,
      observacao: texto(input.observacao) || undefined,
          idFila: typeof (bruto as { idFila?: unknown })?.idFila === "string" ? (bruto as { idFila: string }).idFila : undefined,
    });
  } catch (e) {
    return comoErro(e);
  }
}

/** Etapa 8 — Fatura DAV baixando o estoque exatamente uma vez e respeitando situacaoFiscal */
export async function faturarDav(bruto: unknown): Promise<ResultadoVenda> {
  try {
    const input = corpo<{
      davId?: unknown;
      modelo?: unknown;
      emitirNota?: unknown;
      itens?: ItemPdv[];
      clienteId?: unknown;
      clienteNome?: unknown;
      pagamentos?: Pagamento[];
      desconto?: unknown;
      descontoItem?: unknown;
    }>(bruto);
    const davId = texto(input.davId);
    if (!davId) return { ok: false, erro: "Informe o DAV que será faturado." };

    const { empresaId, empresa, usuario } = await exigirPermissao("dav.faturar");
    const [dav] = await db
      .select()
      .from(vendas)
      .where(and(eq(vendas.id, davId), eq(vendas.empresaId, empresaId)))
      .limit(1);
    if (!dav) return { ok: false, erro: "DAV não encontrado." };
    if (dav.tipo !== "dav" || dav.status !== "aberto") {
      return { ok: false, erro: "Este DAV já foi faturado ou cancelado." };
    }

    const itensBanco = await db.select().from(vendaItens).where(eq(vendaItens.vendaId, dav.id));
    const itensEfetivos: ItemPdv[] =
      Array.isArray(input.itens) && input.itens.length > 0
        ? input.itens
        : itensBanco
            .filter((i) => Boolean(i.produtoId))
            .map((i) => ({ produtoId: i.produtoId!, qtd: Number(i.qtd), preco: Number(i.precoUnit) }));

    const modTxt = texto(input.modelo);
    const modelo: "NFC-e" | "NF-e" | "SAT" =
      modTxt === "NF-e" || modTxt === "SAT" ? modTxt : "NFC-e";
    const emitirNota = input.emitirNota === false ? false : true;
    const clienteIdEfetivo =
      input.clienteId !== undefined ? texto(input.clienteId) || null : dav.clienteId;
    const clienteNomeEfetivo =
      input.clienteNome !== undefined ? texto(input.clienteNome) || "CONSUMIDOR" : dav.clienteNome;

    return await gravarOperacaoPdv({
      empresaId,
      empresa,
      usuario,
      modo: emitirNota ? "emitir_nfce" : "sem_nota",
      itens: itensEfetivos,
      clienteId: clienteIdEfetivo,
      clienteNome: clienteNomeEfetivo,
      desconto: input.desconto !== undefined ? numero(input.desconto) : Number(dav.desconto),
      descontoItem: input.descontoItem !== undefined ? numero(input.descontoItem) : 0,
      frete: Number(dav.vFrete),
      pagamentos: Array.isArray(input.pagamentos) ? input.pagamentos : [],
      modelo,
      davOrigemId: dav.id,
      observacao: dav.observacao ?? undefined,
    });
  } catch (e) {
    return comoErro(e);
  }
}

export async function cancelarVenda(bruto: unknown): Promise<{ ok: true } | { ok: false; erro: string }> {
  try {
    const { empresaId, usuario } = await exigirPermissao("venda.cancelar");
    const input = corpo<{ vendaId?: unknown; motivo?: unknown }>(bruto);
    const vendaId = texto(input.vendaId);
    const motivoLimpo = texto(input.motivo).trim();
    if (!vendaId) return { ok: false, erro: "Informe o documento para cancelar." };
    if (!motivoLimpo) return { ok: false, erro: "Descreva o motivo do cancelamento." };

    let [venda] = await db
      .select()
      .from(vendas)
      .where(and(eq(vendas.id, vendaId), eq(vendas.empresaId, empresaId)))
      .limit(1);
    if (!venda) return { ok: false, erro: "Documento não encontrado." };
    if (venda.status === "cancelado") return { ok: false, erro: "Este documento já está cancelado." };

    const movimentouCaixaEEstoque = venda.tipo === "fiscal" || venda.tipo === "sem_nota";

    const cancelamento = await db.transaction(async (tx) => {
      let sessaoEstornoId: string | null = null;
      if (venda.caixaSessaoId) {
        // A mesma trava usada no fechamento garante que o estorno não caia em um snapshot já encerrado.
        const [origem] = await tx.select({ id: caixaSessoes.id, status: caixaSessoes.status })
          .from(caixaSessoes).where(and(eq(caixaSessoes.id, venda.caixaSessaoId), eq(caixaSessoes.empresaId, empresaId))).for("update");
        if (origem?.status === "aberto") sessaoEstornoId = origem.id;
        else if (movimentouCaixaEEstoque) {
          const [aberta] = await tx.select({ id: caixaSessoes.id }).from(caixaSessoes)
            .where(and(eq(caixaSessoes.empresaId, empresaId), eq(caixaSessoes.operadorId, usuario.id), eq(caixaSessoes.status, "aberto")))
            .limit(1).for("update");
          if (!aberta) return { ok: false as const, erro: "Caixa fechado: esta venda pertence a uma sessão já encerrada. Abra uma sessão ou reabra a anterior para registrar o estorno." };
          sessaoEstornoId = aberta.id;
        }
      } else if (movimentouCaixaEEstoque) {
        const [aberta] = await tx.select({ id: caixaSessoes.id }).from(caixaSessoes)
          .where(and(eq(caixaSessoes.empresaId, empresaId), eq(caixaSessoes.operadorId, usuario.id), eq(caixaSessoes.status, "aberto")))
          .limit(1).for("update");
        sessaoEstornoId = aberta?.id ?? null;
      }

      const [atual] = await tx.select().from(vendas).where(and(eq(vendas.id, vendaId), eq(vendas.empresaId, empresaId))).for("update");
      if (!atual) return { ok: false as const, erro: "Documento não encontrado." };
      if (atual.status === "cancelado") return { ok: false as const, erro: "Este documento já está cancelado." };
      if (atual.caixaSessaoId !== venda.caixaSessaoId || atual.tipo !== venda.tipo) return { ok: false as const, erro: "O documento foi alterado simultaneamente. Consulte-o novamente." };
      await tx.update(vendas).set({
        status: "cancelado", situacaoFiscal: "cancelada",
        ...(atual.tipo === "fiscal" ? { statusSefaz: "cancelada_sefaz", cstatSefaz: "135" } : {}),
        observacao: `${atual.observacao ?? ""} · Cancelado: ${motivoLimpo}`.trim(),
      }).where(and(eq(vendas.id, atual.id), eq(vendas.empresaId, empresaId)));
      if (movimentouCaixaEEstoque && sessaoEstornoId) {
        const rateio = ratearPagamentosLiquidos({ total: Number(atual.total), formaPagamento: atual.formaPagamento, pagamentos: (atual.pagamentos ?? []) as { forma: string; valor: number }[] });
        for (const [forma, valor] of Object.entries(rateio)) {
          if (valor <= 0) continue;
          await tx.insert(caixaMovimentos).values({
            empresaId, sessaoId: sessaoEstornoId, tipo: "estorno", forma, valor,
            motivo: `Estorno ${atual.modelo ?? "Venda"} ${atual.numeroNota ?? atual.numero}: ${motivoLimpo}`,
            vendaId: atual.id, usuarioId: usuario.id, usuarioNome: usuario.nome,
          });
        }
      }
      return { ok: true as const, venda: atual };
    });
    if (!cancelamento.ok) return cancelamento;
    venda = cancelamento.venda;

    const itens = await db.select().from(vendaItens).where(eq(vendaItens.vendaId, venda.id));
    if (movimentouCaixaEEstoque) {
      for (const i of itens) {
        if (!i.produtoId) continue;
        const [p] = await db.select().from(produtos).where(eq(produtos.id, i.produtoId)).limit(1);
        if (!p) continue;
        const saldo = round2(Number(p.estoque) + Number(i.qtd));
        await db.update(produtos).set({ estoque: saldo, atualizadoEm: new Date() }).where(eq(produtos.id, p.id));
        await db.insert(movimentos).values({
          empresaId,
          produtoId: p.id,
          produtoNome: p.nome,
          tipo: "devolucao",
          qtd: Number(i.qtd),
          saldoApos: saldo,
          custoUnit: Number(p.custo),
          custoMedioApos: Number(p.custo),
          documento: venda.numeroNota ? `Cancel. NF ${venda.numeroNota}` : `Cancel. Venda ${venda.numero}`,
          observacao: motivoLimpo,
          usuarioId: usuario.id,
          usuarioNome: usuario.nome,
        });
      }
    }

    await db.delete(contas).where(and(eq(contas.vendaId, venda.id), eq(contas.status, "aberta")));
    await registrarAuditoria({
      empresaId,
      usuario,
      acao: "venda.cancelar",
      entidade: "venda",
      registroId: venda.id,
      resumo: `${venda.tipo === "dav" ? `DAV ${venda.numero}` : `${venda.modelo ?? "Venda"} ${venda.numeroNota ?? venda.numero}`} cancelado: ${motivoLimpo}`,
      alteracoes: { numero: venda.numero, numeroNota: venda.numeroNota, total: Number(venda.total), motivo: motivoLimpo },
    });
    revalidarTudo();
    return { ok: true };
  } catch (e) {
    return comoErro(e);
  }
}

export async function excluirDav(bruto: unknown): Promise<{ ok: true } | { ok: false; erro: string }> {
  try {
    const { empresaId } = await exigirPermissao("dav.criar");
    const davId = typeof bruto === "string" ? cadeia(bruto).trim() : texto(corpo<{ davId?: unknown }>(bruto).davId);
    if (!davId) return { ok: false, erro: "DAV não informado." };
    const [dav] = await db
      .select()
      .from(vendas)
      .where(and(eq(vendas.id, davId), eq(vendas.empresaId, empresaId)))
      .limit(1);
    if (!dav) return { ok: false, erro: "DAV não encontrado." };
    if (dav.status === "faturado") return { ok: false, erro: "DAV faturado não pode ser apagado — cancele a nota." };
    await db.delete(vendas).where(eq(vendas.id, davId));
    revalidarTudo();
    return { ok: true };
  } catch (e) {
    return comoErro(e);
  }
}

/** Etapa 10 — Busca paginada de documentos no servidor reaproveitando listarVendasPaginado */
export async function buscarDocumentosPdv(bruto: unknown) {
  try {
    const { empresaId } = await exigirPermissao("documentos.ver");
    const input = corpo<{
      busca?: unknown;
      tipo?: unknown;
      situacao?: unknown;
      inicio?: unknown;
      fim?: unknown;
      pagina?: unknown;
      tamanhoPagina?: unknown;
    }>(bruto);

    const { listarVendasPaginado } = await import("@/server/dados");
    const tipoTxt = texto(input.tipo);
    const tipo =
      tipoTxt === "fiscal" || tipoTxt === "dav" || tipoTxt === "sem_nota"
        ? tipoTxt
        : "todos";

    const resultado = await listarVendasPaginado(empresaId, {
      busca: texto(input.busca),
      tipo,
      situacao: texto(input.situacao),
      inicio: texto(input.inicio),
      fim: texto(input.fim),
      pagina: Math.max(1, Math.floor(numero(input.pagina) || 1)),
      tamanhoPagina: Math.min(50, Math.max(5, Math.floor(numero(input.tamanhoPagina) || 10))),
    });

    return { ok: true as const, ...resultado };
  } catch (e) {
    return comoErro(e);
  }
}

/** atalho do PDV: busca ao vivo por início do nome, SKU ou GTIN */
export async function buscarProdutos(bruto: unknown) {
  try {
    const { empresaId } = await tenant();
    const t = cadeia(bruto).trim().toLowerCase();
    if (!t) return [];
    const linhas = await db
      .select({
        id: produtos.id,
        nome: produtos.nome,
        sku: produtos.sku,
        gtin: produtos.gtin,
        preco: produtos.preco,
        estoque: produtos.estoque,
        unidade: produtos.unidade,
        pesavel: produtos.pesavel,
      })
      .from(produtos)
      .where(and(eq(produtos.empresaId, empresaId), eq(produtos.ativo, true), desc(produtos.nome)))
      .limit(400);
    return linhas
      .filter((p) => p.nome.toLowerCase().includes(t) || p.sku.toLowerCase().startsWith(t) || p.gtin.includes(t))
      .slice(0, 12)
      .map((p) => ({ ...p, preco: Number(p.preco), estoque: Number(p.estoque) }));
  } catch {
    return [];
  }
}
