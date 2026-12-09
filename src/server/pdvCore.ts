/**
 * NKWAY — Núcleo de gravação de vendas do PDV (extraído de acoes/pdv.ts na Etapa 2 mobile).
 * Módulo puro de servidor (NÃO "use server"): recebe empresaId/empresa/usuario explícitos,
 * sem ler cookie. As server actions (acoes/pdv.ts) e a API mobile (/api/mobile/vendas)
 * chamam este mesmo núcleo — uma única lógica de venda, estoque, kardex, financeiro,
 * caixa e fiscal. A autorização (exigirPermissao / token mobile) fica na camada de cima.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { caixaSessoes, clientes, contas, movimentos, pdvConfigs, produtos, vendaItens, vendas } from "@/db/schema";
import { hojeISO, round2, somaDias, valorAPrazo } from "@/lib/dominio";
import { erroEstoquePdv, qtdEstoquePdv, totalizarQuantidadesPdv } from "@/lib/estoquePdv";
import { lerRegrasDescontoPdv, validarDescontoFechamento, REGRAS_DESCONTO_PADRAO } from "@/lib/descontosPdv";

/** Regras de desconto da empresa a partir da config do PDV (fallback: padrão liberado). */
async function lerRegrasDescontoPdvDeEmpresa(empresaId: string) {
  try {
    const [linha] = await db.select({ dados: pdvConfigs.dados }).from(pdvConfigs).where(eq(pdvConfigs.empresaId, empresaId)).limit(1);
    return lerRegrasDescontoPdv(linha?.dados ?? {});
  } catch {
    return REGRAS_DESCONTO_PADRAO;
  }
}
import { normalizarPagamentosLiquidosPdv, parcelasParaGravarPdv, trocoDaVendaGravadaPdv, validarCreditoVendaPdv } from "@/lib/pagamentoPdv";
import type { SituacaoFiscalVenda } from "@/lib/situacaoFiscal";
import { diagnosticoEmissorServidor, transmitirVendaParaEmissor } from "@/server/emissorFiscalCore";
import { numero, texto } from "@/server/tenant";

export type ItemPdv = { produtoId: string; qtd: number; preco: number };
export type Pagamento = { forma: string; valor: number };

const REVALIDAR = ["/", "/pdv", "/caixa", "/documentos", "/emissor", "/estoque", "/financeiro", "/produtos", "/clientes"];
export const revalidarTudo = () => REVALIDAR.forEach((p) => revalidatePath(p));

async function proximoNumero(empresaId: string, campo: "numero" | "numeroNota") {
  const alvo = campo === "numero" ? vendas.numero : vendas.numeroNota;
  const [r] = await db
    .select({ n: sql<string | null>`max(${alvo})` })
    .from(vendas)
    .where(eq(vendas.empresaId, empresaId));
  return Number(r?.n ?? 0) + 1;
}

export async function proximoNumeroFiscal(empresaId: string, modelo: string, serie: string) {
  const { proximoNumeroNota } = await import("@/server/acoes/numeracao");
  return proximoNumeroNota(empresaId, modelo, serie);
}

const diasCondicao = (c: string) => (c === "7d" ? 7 : c === "14d" ? 14 : c === "60d" ? 60 : c === "30d" ? 30 : 0);

export type ResultadoVenda =
  | {
      ok: true;
      id: string;
      total: number;
      numero: number;
      numeroNota: number | null;
      chave: string | null;
      protocolo: string | null;
      situacaoFiscal: SituacaoFiscalVenda;
      troco: number;
      aviso?: string;
      /** Venda já existia (reenvio da fila offline): nada foi gravado de novo. */
      duplicada?: boolean;
    }
  | { ok: false; erro: string };

export type ModoGravacaoInterna = "dav" | "sem_nota" | "emitir_nfce";

export async function buscarSessaoCaixaAberta(empresaId: string, operadorId: string) {
  const [aberta] = await db
    .select({ id: caixaSessoes.id, numero: caixaSessoes.numero, terminal: caixaSessoes.terminal })
    .from(caixaSessoes)
    .where(
      and(
        eq(caixaSessoes.empresaId, empresaId),
        eq(caixaSessoes.operadorId, operadorId),
        eq(caixaSessoes.status, "aberto"),
      ),
    )
    .limit(1);
  return aberta ?? null;
}

/**
 * Núcleo interno de gravação de DAV, Venda sem nota ou Venda com emissão de NFC-e.
 * Regra estrita (Etapas 7 e 8): nunca inventa protocolo, chave ou autorização SEFAZ.
 */
export async function gravarOperacaoPdv(params: {
  empresaId: string;
  empresa: { uf: string; cnpj: string; fiscal: unknown };
  usuario: { id: string; nome: string; papel: string };
  modo: ModoGravacaoInterna;
  itens: ItemPdv[];
  clienteId: string | null;
  clienteNome: string;
  desconto: number;
  descontoItem?: number;
  frete: number;
  pagamentos: Pagamento[];
  modelo: "NFC-e" | "NF-e" | "SAT";
  validade?: string;
  observacao?: string;
  davOrigemId?: string;
  operador?: string;
  caixa?: string;
  /** Id gerado no navegador para a fila offline; impede gravar a mesma venda duas vezes num reenvio. */
  idFila?: string;
  validarVendaNova?: () => Promise<string | undefined>;
}): Promise<ResultadoVenda> {
  const idFila = params.idFila && /^[A-Za-z0-9_.-]{6,80}$/.test(params.idFila) ? params.idFila : undefined;
  if (idFila) {
    const marca = `[fila:${idFila}]`;
    const [existente] = await db.select({ id: vendas.id, total: vendas.total, numero: vendas.numero, numeroNota: vendas.numeroNota, chave: vendas.chave, protocolo: vendas.protocolo, situacaoFiscal: vendas.situacaoFiscal, pagamentos: vendas.pagamentos })
      .from(vendas).where(and(eq(vendas.empresaId, params.empresaId), sql`${vendas.observacao} like ${"%" + marca + "%"}`)).limit(1);
    if (existente) {
      return { ok: true, id: existente.id, total: Number(existente.total), numero: existente.numero, numeroNota: existente.numeroNota ?? null, chave: existente.chave ?? null, protocolo: existente.protocolo ?? null,
        situacaoFiscal: (existente.situacaoFiscal ?? "nao_emitida") as SituacaoFiscalVenda, troco: trocoDaVendaGravadaPdv(existente.pagamentos, Number(existente.total)), duplicada: true,
        aviso: `Venda #${existente.numero} já estava gravada (reenvio da fila offline); nada foi duplicado.` };
    }
  }
  const itens = (Array.isArray(params.itens) ? params.itens : [])
    .map((i) => ({
      produtoId: texto((i as { produtoId?: unknown })?.produtoId),
      qtd: qtdEstoquePdv(numero((i as { qtd?: unknown })?.qtd)),
      preco: numero((i as { preco?: unknown })?.preco),
    }))
    .filter((i) => i.produtoId && i.qtd > 0);

  if (itens.length === 0) {
    return { ok: false, erro: "A venda está sem itens válidos." };
  }

  const ehDav = params.modo === "dav";
  const baixaEstoque = !ehDav;
  const quantidades = totalizarQuantidadesPdv(itens);

  let sessaoAberta: { id: string; numero: number; terminal: string } | null = null;
  if (!ehDav) {
    sessaoAberta = await buscarSessaoCaixaAberta(params.empresaId, params.usuario.id);
    if (!sessaoAberta) {
      return {
        ok: false,
        erro: "Caixa fechado: abra o seu caixa antes de finalizar vendas.",
      };
    }
  }

  const erroVendaNova = await params.validarVendaNova?.();
  if (erroVendaNova) return { ok: false, erro: erroVendaNova };

  const produtosRows = await db
    .select()
    .from(produtos)
    .where(
      and(
        eq(produtos.empresaId, params.empresaId),
        sql`${produtos.id} in (${sql.join(itens.map((i) => sql`${i.produtoId}`), sql`,`)})`,
      ),
    );
  const porId = new Map(produtosRows.map((p) => [p.id, p]));
  for (const i of itens) {
    if (!porId.has(i.produtoId)) {
      return { ok: false, erro: "Um dos itens não pertence a esta empresa." };
    }
  }

  const subtotal = round2(itens.reduce((s, i) => s + i.qtd * i.preco, 0));
  const desconto = Math.min(Math.max(0, round2(params.desconto)), subtotal);
  const frete = Math.max(0, round2(params.frete || 0));
  const total = round2(subtotal - desconto + frete);
  if (total < 0) return { ok: false, erro: "O desconto não pode superar o subtotal." };

  // Reforço no servidor das regras de desconto (Configurações → PDV e impressão → Descontos).
  if (!ehDav) {
    const regras = await lerRegrasDescontoPdvDeEmpresa(params.empresaId);
    const descontoItem = Math.max(0, round2(Number(params.descontoItem ?? 0) || 0));
    const descontoFechamento = round2(Math.max(0, desconto - descontoItem));
    if (desconto > 0 && !regras.habilitarDesconto) {
      return { ok: false, erro: "Descontos desabilitados nesta empresa." };
    }
    if (desconto > subtotal) {
      return { ok: false, erro: "O desconto não pode superar o subtotal." };
    }
    if (descontoFechamento > 0) {
      const conferido = validarDescontoFechamento(regras, { subtotal, descontoItemTotal: descontoItem, descontoFechamento });
      if (!conferido.ok) return { ok: false, erro: `Desconto recusado pelas regras da empresa: ${conferido.erro}` };
    }
  }

  const pagamentos = (Array.isArray(params.pagamentos) ? params.pagamentos : [])
    .map((p) => ({
      forma: texto((p as { forma?: unknown })?.forma) || "dinheiro",
      valor: round2(Math.max(0, numero((p as { valor?: unknown })?.valor))),
    }))
    .filter((p) => p.valor > 0);

  let pagamentosEfetivos = pagamentos;
  let troco = 0;

  if (!ehDav) {
    const normPag = normalizarPagamentosLiquidosPdv(pagamentos, total);
    if (!normPag.ok) {
      return { ok: false, erro: normPag.erro };
    }
    pagamentosEfetivos = normPag.pagamentosLiquidos;
    troco = normPag.troco;
  }

  const formaPrincipal = pagamentosEfetivos.length
    ? pagamentosEfetivos.slice().sort((a, b) => b.valor - a.valor)[0].forma
    : "dinheiro";
  const aPrazo = !ehDav ? valorAPrazo(pagamentosEfetivos, total, formaPrincipal) : 0;

  if (!ehDav && aPrazo > 0) {
    if (!params.clienteId) {
      return {
        ok: false,
        erro: "Identifique um cliente cadastrado (F8) para registrar venda a prazo ou boleto.",
      };
    }
    const [cliCredito] = await db
      .select()
      .from(clientes)
      .where(and(eq(clientes.id, params.clienteId), eq(clientes.empresaId, params.empresaId)))
      .limit(1);
    if (!cliCredito) {
      return { ok: false, erro: "Cliente informado não pertence a esta empresa." };
    }
    const [resAberto] = await db
      .select({
        saldo: sql<string>`coalesce(sum(${contas.valor} - ${contas.valorPago}), 0)`,
      })
      .from(contas)
      .where(
        and(
          eq(contas.empresaId, params.empresaId),
          eq(contas.tipo, "receber"),
          eq(contas.status, "aberta"),
          sql`(${contas.contraparteId} = ${cliCredito.id} or (${contas.contraparteId} is null and ${contas.contraparteNome} = ${cliCredito.nome}))`,
        ),
      );
    const checkCredito = validarCreditoVendaPdv({
      modo: params.modo,
      pagamentos: pagamentosEfetivos,
      totalVenda: total,
      cliente: {
        id: cliCredito.id,
        nome: cliCredito.nome,
        limiteCredito: Number(cliCredito.limiteCredito) || 0,
        saldoEmAberto: Number(resAberto?.saldo ?? 0) || 0,
      },
    });
    if (!checkCredito.ok) {
      return { ok: false, erro: checkCredito.erro };
    }
  }

  const [configEstoque] = baixaEstoque ? await db.select({ dados: pdvConfigs.dados }).from(pdvConfigs).where(eq(pdvConfigs.empresaId, params.empresaId)).limit(1) : [];
  const permiteSemEstoque = configEstoque?.dados?.permitirVendaSemEstoque === true;
  if (baixaEstoque) {
    for (const [produtoId, qtd] of quantidades) {
      const p = porId.get(produtoId)!;
      if (!p.ativo) return { ok: false, erro: `Produto inativo: ${p.nome}.` };
      const erro = erroEstoquePdv(p, qtd, permiteSemEstoque);
      if (erro) return { ok: false, erro };
    }
  }

  // A trava do DAV e a inclusão financeira da venda são feitas juntas abaixo,
  // depois de travar novamente a sessão, para não faturar um DAV em caixa encerrado.
  const numeroVenda = await proximoNumero(params.empresaId, "numero");
  const fiscalCfg = (params.empresa.fiscal ?? {}) as Record<string, unknown>;
  const ambiente = String(fiscalCfg.ambiente ?? "2");
  const tipoRegistro = ehDav ? "dav" : params.modo === "sem_nota" ? "sem_nota" : "fiscal";
  const serieEscolhida =
    tipoRegistro === "fiscal"
      ? String(fiscalCfg[params.modelo === "NF-e" ? "serieNfe" : "serieNfce"] ?? "1")
      : null;
  const numeroNotaReservado =
    tipoRegistro === "fiscal"
      ? await proximoNumeroFiscal(params.empresaId, params.modelo, serieEscolhida!)
      : null;

  const situacaoFiscalInicial: SituacaoFiscalVenda =
    tipoRegistro === "fiscal" ? "pendente_transmissao" : "nao_emitida";

  const gravacao = await db.transaction(async (tx) => {
    if (sessaoAberta) {
      const [sessao] = await tx.select({ status: caixaSessoes.status, operadorId: caixaSessoes.operadorId })
        .from(caixaSessoes)
        .where(and(eq(caixaSessoes.id, sessaoAberta.id), eq(caixaSessoes.empresaId, params.empresaId)))
        .for("update");
      if (!sessao || sessao.status !== "aberto" || sessao.operadorId !== params.usuario.id) {
        return { ok: false as const, erro: "A sessão de caixa foi encerrada simultaneamente. Abra o caixa antes de finalizar a venda." };
      }
    }
    const estoques = baixaEstoque ? await tx.select({ id: produtos.id, nome: produtos.nome, ativo: produtos.ativo, estoque: produtos.estoque,
      estoqueMin: produtos.estoqueMin, unidade: produtos.unidade, custo: produtos.custo }).from(produtos)
      .where(and(eq(produtos.empresaId, params.empresaId), inArray(produtos.id, [...quantidades.keys()])))
      .orderBy(asc(produtos.id)).for("update") : [];
    if (baixaEstoque) {
      if (estoques.length !== quantidades.size) return { ok: false as const, erro: "Um produto da venda não está mais disponível." };
      for (const p of estoques) {
        if (!p.ativo) return { ok: false as const, erro: `Produto inativo: ${p.nome}.` };
        const erro = erroEstoquePdv(p, quantidades.get(p.id)!, permiteSemEstoque);
        if (erro) return { ok: false as const, erro };
      }
    }
    if (params.davOrigemId) {
      const travado = await tx.update(vendas).set({ status: "faturado", situacaoFiscal: "nao_emitida" })
        .where(and(eq(vendas.id, params.davOrigemId), eq(vendas.empresaId, params.empresaId), eq(vendas.tipo, "dav"), eq(vendas.status, "aberto")))
        .returning({ id: vendas.id });
      if (travado.length === 0) return { ok: false as const, erro: "Este DAV já foi faturado ou cancelado." };
    }
    const [venda] = await tx
    .insert(vendas)
    .values({
      empresaId: params.empresaId,
      numero: numeroVenda,
      clienteId: params.clienteId || null,
      clienteNome: params.clienteNome || "CONSUMIDOR",
      subtotal,
      desconto,
      vFrete: frete,
      total,
      formaPagamento: formaPrincipal,
      pagamentos: parcelasParaGravarPdv(pagamentosEfetivos, troco),
      tipo: tipoRegistro,
      status: ehDav ? "aberto" : "faturado",
      modelo: tipoRegistro === "fiscal" ? params.modelo : null,
      serie: serieEscolhida,
      numeroNota: numeroNotaReservado,
      chave: null,
      protocolo: null,
      protocoloOrigem: null,
      situacaoFiscal: situacaoFiscalInicial,
      statusSefaz: tipoRegistro === "fiscal" ? "pendente_envio" : "simulado",
      cstatSefaz: tipoRegistro === "fiscal" ? "" : "100",
      motivoSefaz:
        tipoRegistro === "fiscal"
          ? "Pendente de transmissão à SEFAZ"
          : "",
      autorizadaEm: null,
      validade: ehDav ? params.validade || somaDias(hojeISO(), 3) : null,
      observacao: [params.observacao || "", idFila ? `[fila:${idFila}]` : ""].filter(Boolean).join(" ") || null,
      operador: params.operador || params.usuario.nome || "Operador (provisório)",
      operadorId: params.usuario.id,
      caixaSessaoId: sessaoAberta?.id ?? null,
      caixa: sessaoAberta?.terminal || params.caixa || "CAIXA 1",
      ambiente,
      origem: params.davOrigemId ? "dav" : idFila ? "pdv_offline" : "pdv",
      davOrigemId: params.davOrigemId ?? null,
      data: new Date(),
    })
    .returning({ id: vendas.id });
    await tx.insert(vendaItens).values(
      itens.map((i) => {
        const p = porId.get(i.produtoId)!;
        return {
          vendaId: venda.id,
          produtoId: i.produtoId,
          nome: p.nome,
          qtd: round2(i.qtd * 1000) / 1000,
          precoUnit: i.preco,
          total: round2(i.qtd * i.preco),
          unidade: p.unidade,
          gtin: p.gtin,
        };
      }),
    );
    let aviso: string | undefined;
    for (const p of estoques) {
      const qtd = quantidades.get(p.id)!;
      const saldo = qtdEstoquePdv(Number(p.estoque) - qtd);
      await tx.update(produtos).set({ estoque: saldo, atualizadoEm: new Date() }).where(and(eq(produtos.id, p.id), eq(produtos.empresaId, params.empresaId)));
      await tx.insert(movimentos).values({
        empresaId: params.empresaId,
        produtoId: p.id,
        produtoNome: p.nome,
        tipo: "venda",
        qtd: -qtd,
        saldoApos: saldo,
        custoUnit: Number(p.custo),
        custoMedioApos: Number(p.custo),
        documento:
          tipoRegistro === "fiscal"
            ? `Nº ${numeroNotaReservado ?? numeroVenda} ${params.modelo}`
            : `Venda #${numeroVenda}`,
        observacao: params.davOrigemId ? "Faturamento de DAV" : "Venda registrada no PDV",
        usuarioId: params.usuario.id,
        usuarioNome: params.usuario.nome,
      });
      if (saldo < 0) aviso = `${p.nome} ficou com estoque negativo.`;
      else if (!aviso && saldo <= Number(p.estoqueMin)) aviso = `${p.nome} ficou em nível crítico de estoque.`;
    }
    return { ok: true as const, venda, aviso };
  });
  if (!gravacao.ok) return gravacao;
  const venda = gravacao.venda;
  let aviso = gravacao.aviso;

  if (aPrazo > 0) {
    const [cli] = params.clienteId
      ? await db.select().from(clientes).where(eq(clientes.id, params.clienteId)).limit(1)
      : [];
    const dias = cli ? diasCondicao(cli.condicaoPadrao) : 30;
    const rotuloDoc =
      tipoRegistro === "fiscal"
        ? `${params.modelo} nº ${numeroNotaReservado}`
        : `Venda nº ${numeroVenda}`;
    await db.insert(contas).values({
      empresaId: params.empresaId,
      tipo: "receber",
      descricao: `${rotuloDoc} — ${params.clienteNome || "CONSUMIDOR"}`,
      categoria: "Vendas",
      contraparteId: params.clienteId,
      contraparteTipo: params.clienteId ? "cliente" : null,
      contraparteNome: params.clienteNome || "CONSUMIDOR",
      origem: params.davOrigemId ? "dav" : "pdv",
      origemId: venda.id,
      valor: aPrazo,
      vencimento: somaDias(hojeISO(), dias || 30),
      forma: formaPrincipal,
      vendaId: venda.id,
      status: "aberta",
    });
  }

  let chaveFinal: string | null = null;
  let protocoloFinal: string | null = null;
  let situacaoFinal: SituacaoFiscalVenda = situacaoFiscalInicial;

  if (params.modo === "emitir_nfce") {
    const rEmissao = await executarEmissaoNfceInterna({
      empresaId: params.empresaId,
      usuario: params.usuario,
      vendaId: venda.id,
      modelo: params.modelo,
    });
    if (rEmissao.ok) {
      chaveFinal = rEmissao.chave;
      protocoloFinal = rEmissao.protocolo;
      situacaoFinal = rEmissao.situacaoFiscal;
      if (rEmissao.aviso && !aviso) aviso = rEmissao.aviso;
    } else if (!aviso) {
      aviso = rEmissao.erro;
    }
  }

  revalidarTudo();
  return {
    ok: true,
    id: venda.id,
    total,
    numero: numeroVenda,
    numeroNota: numeroNotaReservado,
    chave: chaveFinal,
    protocolo: protocoloFinal,
    situacaoFiscal: situacaoFinal,
    troco,
    aviso,
  };
}

/**
 * Emissão de NFC-e / NF-e sobre venda existente (Etapa 8).
 * Sem SEFAZ live configurada: mantém `situacaoFiscal = "pendente_transmissao"`,
 * NUNCA inventa protocolo/chave e NUNCA grava `"autorizada"`.
 */
export async function executarEmissaoNfceInterna(params: {
  empresaId: string;
  usuario: { id: string; nome: string; papel: string };
  vendaId: string;
  modelo?: "NFC-e" | "NF-e" | "SAT";
}): Promise<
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
  const [venda] = await db
    .select()
    .from(vendas)
    .where(and(eq(vendas.id, params.vendaId), eq(vendas.empresaId, params.empresaId)))
    .limit(1);

  if (!venda) return { ok: false, erro: "Venda não encontrada nesta empresa." };
  if (venda.status === "cancelado") return { ok: false, erro: "Venda cancelada não pode emitir nota fiscal." };
  if (venda.tipo === "dav" && venda.status === "aberto") {
    return { ok: false, erro: "DAV em aberto deve ser faturado antes da emissão fiscal." };
  }
  if (venda.situacaoFiscal === "autorizada" && venda.protocoloOrigem === "autorizado_sefaz") {
    return { ok: false, erro: "Esta venda já possui nota fiscal autorizada pela SEFAZ." };
  }

  const [emp] = await db.select().from(clientes).where(sql`false`).limit(0);
  void emp;
  const { empresas } = await import("@/db/schema");
  const [empresaRow] = await db.select().from(empresas).where(eq(empresas.id, params.empresaId)).limit(1);
  const fiscalCfg = ((empresaRow?.fiscal ?? {}) as Record<string, unknown>);

  const modelo = (params.modelo || (venda.modelo as "NFC-e" | "NF-e" | "SAT") || "NFC-e");
  const serie = venda.serie || String(fiscalCfg[modelo === "NF-e" ? "serieNfe" : "serieNfce"] ?? "1");
  const numeroNota = venda.numeroNota ?? (await proximoNumeroFiscal(params.empresaId, modelo, serie));

  const diag = diagnosticoEmissorServidor();

  if (!diag.modoLive) {
    await db
      .update(vendas)
      .set({
        tipo: "fiscal",
        modelo,
        serie,
        numeroNota,
        chave: null,
        protocolo: null,
        protocoloOrigem: null,
        autorizadaEm: null,
        situacaoFiscal: "pendente_transmissao",
        statusSefaz: "pendente_envio",
        cstatSefaz: "",
        motivoSefaz: "Pendente de transmissão: SEFAZ live não configurada neste ambiente.",
      })
      .where(and(eq(vendas.id, venda.id), eq(vendas.empresaId, params.empresaId)));

    return {
      ok: true,
      id: venda.id,
      numeroNota,
      situacaoFiscal: "pendente_transmissao",
      chave: null,
      protocolo: null,
      aviso: `${modelo} nº ${numeroNota} salva como pendente de transmissão (SEFAZ não configurada).`,
    };
  }

  await db
    .update(vendas)
    .set({
      tipo: "fiscal",
      modelo,
      serie,
      numeroNota,
      situacaoFiscal: "pendente_transmissao",
      statusSefaz: "pendente_envio",
    })
    .where(and(eq(vendas.id, venda.id), eq(vendas.empresaId, params.empresaId)));

  const rFis = await transmitirVendaParaEmissor({
    empresaId: params.empresaId,
    vendaId: venda.id,
    usuario: params.usuario,
    registrarNaAuditoria: true,
  });

  const autorizadaReal = rFis.statusSefaz === "autorizada" && Boolean(rFis.protocolo);
  const situacaoFiscal: SituacaoFiscalVenda = autorizadaReal
    ? "autorizada"
    : rFis.statusSefaz === "rejeitada"
      ? "rejeitada"
      : "pendente_transmissao";

  await db
    .update(vendas)
    .set({
      situacaoFiscal,
      protocoloOrigem: autorizadaReal ? "autorizado_sefaz" : null,
    })
    .where(and(eq(vendas.id, venda.id), eq(vendas.empresaId, params.empresaId)));

  return {
    ok: true,
    id: venda.id,
    numeroNota,
    situacaoFiscal,
    chave: autorizadaReal ? rFis.chave : null,
    protocolo: autorizadaReal ? rFis.protocolo : null,
    aviso: autorizadaReal
      ? `${modelo} nº ${numeroNota} autorizada pela SEFAZ.`
      : `${modelo} nº ${numeroNota} registrada (${situacaoFiscal}: ${rFis.motivo}).`,
  };
}

