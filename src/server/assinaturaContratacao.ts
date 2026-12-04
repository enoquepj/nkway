import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { assinaturaFaturas, assinaturas, empresas } from "@/db/schema";
import { calcularPrecoAssinaturaComCatalogo, calcularProximoVencimento, detectarBandeiraCartao, planoPagoValido, validarCartaoLuhn, validarDocumentoAssinatura, type CicloAssinatura, type FormaAssinatura } from "@/lib/assinatura";
import { hojeISO, mascaraDocumento, moeda, soDigitos, somaDias } from "@/lib/dominio";
import { cancelarAssinaturaNoGateway, provisionarAssinaturaNoGateway } from "@/lib/asaas";
import { obterPrecoAssinaturaVigente } from "@/server/assinaturaPrecos";
import { registrarAuditoria } from "@/server/auditoria";
import { comoErro, corpo, texto } from "@/server/tenant";
export type ResultadoAssinatura = { ok: true; assinaturaId?: string; faturaId?: string; checkoutUrl?: string; statusFatura?: string; aviso?: string } | { ok: false; erro: string };
type ContextoContratacao = { empresaId: string; empresa: { cnpj: string; nome: string; email: string | null; municipio: string | null }; usuario: { id: string; nome: string; email: string; papel: string } };
function revalidarAssinatura() { ["/assinatura", "/config", "/", "/produtos", "/usuarios"].forEach((p) => revalidatePath(p)); revalidatePath("/", "layout"); }
function validarValidadeCartao(mmAa: string): boolean {
  const m = String(mmAa || "").trim().match(/^(\d{2})\s*\/\s*(\d{2,4})$/);
  if (!m) return false;
  const mes = Number(m[1]);
  const anoRaw = Number(m[2]);
  if (mes < 1 || mes > 12) return false;
  const ano = anoRaw < 100 ? 2000 + anoRaw : anoRaw;
  const agora = new Date();
  const anoAtual = agora.getFullYear();
  const mesAtual = agora.getMonth() + 1;
  return ano > anoAtual || (ano === anoAtual && mes >= mesAtual);
}

export async function contratarAssinaturaCore(contexto: ContextoContratacao, bruto: {
  planoId?: string;
  ciclo?: string;
  formaPagamento?: string;
  cnpj?: string;
  razaoSocial?: string;
  emailCobranca?: string;
  cartaoNumero?: string;
  cartaoTitular?: string;
  cartaoValidade?: string;
  cartaoCvv?: string;
  precoId?: string;
}): Promise<ResultadoAssinatura> {
  try {
    const { empresaId, empresa, usuario } = contexto;
    const input = corpo<{
      planoId?: string;
      ciclo?: string;
      formaPagamento?: string;
      cnpj?: string;
      razaoSocial?: string;
      emailCobranca?: string;
      cartaoNumero?: string;
      cartaoTitular?: string;
      cartaoValidade?: string;
      cartaoCvv?: string;
  precoId?: string;
    }>(bruto);

    const planoId = texto(input.planoId);
    if (planoId === "start") {
      return { ok: false, erro: "Use o cancelamento de assinatura para retornar ao plano gratuito." };
    }
    if (!planoPagoValido(planoId)) {
      return { ok: false, erro: "Selecione um plano comercial válido (Android, ME / Simples ou Loja+)." };
    }

    const ciclo: CicloAssinatura = texto(input.ciclo) === "anual" ? "anual" : "mensal";
    const formaBruta = texto(input.formaPagamento);
    const forma: FormaAssinatura =
      formaBruta === "boleto" || formaBruta === "cartao" ? formaBruta : "pix";

    // Documento do faturamento: CPF (conta de pessoa física criada pelo app) ou CNPJ.
    const validacaoDocumento = validarDocumentoAssinatura(texto(input.cnpj) || empresa.cnpj);
    if (!validacaoDocumento.ok) return validacaoDocumento;
    const documento = validacaoDocumento.documento;
    const tipoPessoa = validacaoDocumento.tipoPessoa;
    const rotuloDocumento = tipoPessoa === "F" ? "CPF" : "CNPJ";

    const razaoSocial = (texto(input.razaoSocial) || empresa.nome).slice(0, 140);
    if (razaoSocial.length < 3) {
      return { ok: false, erro: tipoPessoa === "F" ? "Informe o nome completo vinculado ao CPF da assinatura." : "Informe a razão social vinculada ao CNPJ da assinatura." };
    }

    const emailCobranca = (texto(input.emailCobranca) || empresa.email || usuario.email).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(emailCobranca)) {
      return { ok: false, erro: "Informe um e-mail financeiro válido para envio das faturas e NFS-e." };
    }

    let cartaoBandeira = "";
    let cartaoUltimos4 = "";
    if (forma === "cartao") {
      const numLimpo = soDigitos(input.cartaoNumero);
      const titular = texto(input.cartaoTitular);
      const validade = texto(input.cartaoValidade);
      const cvv = soDigitos(input.cartaoCvv);

      if (!validarCartaoLuhn(numLimpo)) {
        return { ok: false, erro: "Número do cartão inválido (verificação Luhn não confere)." };
      }
      if (titular.length < 3) {
        return { ok: false, erro: "Informe o nome impresso no cartão." };
      }
      if (!validarValidadeCartao(validade)) {
        return { ok: false, erro: "Validade do cartão inválida ou expirada (use MM/AA)." };
      }
      if (cvv.length < 3 || cvv.length > 4) {
        return { ok: false, erro: "Código de segurança (CVV) inválido." };
      }

      cartaoBandeira = detectarBandeiraCartao(numLimpo);
      cartaoUltimos4 = numLimpo.slice(-4);
    }

    // Novas contratações usam a versão vigente do catálogo; contratos antigos
    // continuam no snapshot `valorCiclo` e não são tocados por correções de tabela.
    const precoIdEnviado = texto(input.precoId);
    if (!precoIdEnviado) {
      return { ok: false, erro: "Atualize a tela e revise o preço vigente antes de contratar." };
    }
    const precoCatalogo = await obterPrecoAssinaturaVigente(planoId);
    if (precoIdEnviado !== precoCatalogo.id) {
      return { ok: false, erro: "O preço do plano mudou enquanto o checkout estava aberto. Atualize a tela e confirme o novo valor antes de contratar." };
    }
    const preco = calcularPrecoAssinaturaComCatalogo(
      planoId,
      ciclo,
      precoCatalogo.precoMensal,
      precoCatalogo.descontoAnualPct,
    );
    const hoje = hojeISO();
    const vencimentoFatura = forma === "cartao" ? hoje : somaDias(hoje, forma === "boleto" ? 3 : 1);

    const [ultFatura] = await db
      .select({ n: sql<string | null>`max(${assinaturaFaturas.numero})` })
      .from(assinaturaFaturas)
      .where(eq(assinaturaFaturas.empresaId, empresaId));
    const numeroFatura = Number(ultFatura?.n ?? 0) + 1;

    // Contratos anteriores em aberto desta empresa. Eles só são encerrados DEPOIS que o gateway aceitar o novo:
    // se a cobrança nova falhar, o contrato atual continua exatamente como estava.
    const anteriores = await db
      .select()
      .from(assinaturas)
      .where(
        and(
          eq(assinaturas.empresaId, empresaId),
          inArray(assinaturas.status, ["ativa", "aguardando_pagamento", "inadimplente"]),
        ),
      );

    const gw = await provisionarAssinaturaNoGateway({
      empresaId,
      documento,
      razaoSocial,
      emailCobranca,
      municipio: empresa.municipio || "PORTO VELHO",
      planoId,
      ciclo,
      forma,
      valor: preco.valorCiclo,
      vencimentoIso: vencimentoFatura,
      numeroFatura,
    });

    const jaPaga = gw.faturaStatus === "paga";
    const proximoVencimento = jaPaga ? calcularProximoVencimento(hoje, ciclo) : vencimentoFatura;

    // Banco: encerra os contratos anteriores e grava o novo de uma vez só (transação). Se algo falhar, nada muda.
    let novaAssinatura: { id: string };
    let novaFatura: { id: string };
    try {
      const gravado = await db.transaction(async (tx) => {
        for (const ant of anteriores) {
          await tx
            .update(assinaturas)
            .set({
              status: "cancelada",
              canceladaEm: new Date(),
              motivoCancelamento: `Substituída por contratação do plano ${preco.planoNome} (${ciclo})`,
              atualizadoEm: new Date(),
            })
            .where(eq(assinaturas.id, ant.id));
          await tx
            .update(assinaturaFaturas)
            .set({ status: "cancelada" })
            .where(and(eq(assinaturaFaturas.assinaturaId, ant.id), eq(assinaturaFaturas.status, "pendente")));
        }

        const [assinaturaCriada] = await tx
          .insert(assinaturas)
          .values({
            empresaId,
            cnpj: documento,
            razaoSocial,
            emailCobranca,
            planoId,
            ciclo,
            formaPagamento: forma,
            valorCiclo: preco.valorCiclo,
            precoId: precoCatalogo.id,
            origemValor: "catalogo",
            observacaoValor: null,
            status: jaPaga ? "ativa" : "aguardando_pagamento",
            gateway: gw.gateway,
            gatewayCustomerId: gw.customerId,
            gatewaySubscriptionId: gw.subscriptionId,
            cartaoBandeira,
            cartaoUltimos4,
            proximoVencimento,
            cancelarAoFimDoCiclo: false,
          })
          .returning({ id: assinaturas.id });

        const [faturaCriada] = await tx
          .insert(assinaturaFaturas)
          .values({
            empresaId,
            assinaturaId: assinaturaCriada.id,
            numero: numeroFatura,
            cnpj: documento,
            planoId,
            ciclo,
            competencia: vencimentoFatura.slice(0, 7),
            valor: preco.valorCiclo,
            precoId: precoCatalogo.id,
            formaPagamento: forma,
            status: gw.faturaStatus,
            vencimento: vencimentoFatura,
            pagoEm: jaPaga ? new Date() : null,
            gateway: gw.gateway,
            gatewayPaymentId: gw.paymentId,
            checkoutUrl: gw.checkoutUrl,
            pixPayload: gw.pixPayload,
            linhaDigitavel: gw.linhaDigitavel,
            nsuAutorizacao: gw.nsuAutorizacao,
          })
          .returning({ id: assinaturaFaturas.id });

        // Atualiza o documento formatado da empresa caso tenha sido regularizado e ativa o plano se pago.
        // O tipo de pessoa acompanha o documento do faturamento (regularizar com CNPJ muda de "F" para "J").
        await tx
          .update(empresas)
          .set({
            cnpj: mascaraDocumento(documento),
            fiscal: sql`coalesce(${empresas.fiscal}, '{}'::jsonb) || jsonb_build_object('tipoPessoa', ${tipoPessoa}::text)`,
            ...(jaPaga ? { plano: planoId, assinaturaPagoEm: hoje, trialUntil: null } : {}),
          })
          .where(eq(empresas.id, empresaId));

        return { assinaturaCriada, faturaCriada };
      });
      novaAssinatura = gravado.assinaturaCriada;
      novaFatura = gravado.faturaCriada;
    } catch (e) {
      // O banco recusou depois de o gateway aceitar: desfaz no gateway o contrato recém-criado.
      await cancelarAssinaturaNoGateway({ gateway: gw.gateway, gatewaySubscriptionId: gw.subscriptionId });
      throw e;
    }

    // Só agora encerra, no gateway, os contratos que foram substituídos.
    for (const ant of anteriores) {
      await cancelarAssinaturaNoGateway({
        gateway: ant.gateway,
        gatewaySubscriptionId: ant.gatewaySubscriptionId || "",
      });
    }

    await registrarAuditoria({
      empresaId,
      usuario,
      acao: "assinatura.contratar",
      entidade: "assinatura",
      registroId: novaAssinatura.id,
      resumo: `Assinatura ${preco.planoNome} (${ciclo} · ${moeda(preco.valorCiclo)}) iniciada via ${gw.gateway.toUpperCase()} para ${rotuloDocumento} ${mascaraDocumento(documento)}`,
      alteracoes: {
        cnpj: documento,
        tipoPessoa,
        planoId,
        ciclo,
        formaPagamento: forma,
        valorCiclo: preco.valorCiclo,
        precoId: precoCatalogo.id,
        precoMensalCatalogo: precoCatalogo.precoMensal,
        descontoAnualPct: precoCatalogo.descontoAnualPct,
        gateway: gw.gateway,
        statusInicial: jaPaga ? "ativa" : "aguardando_pagamento",
        cartaoFinal: cartaoUltimos4 || null,
      },
    });

    revalidarAssinatura();

    return {
      ok: true,
      assinaturaId: novaAssinatura.id,
      faturaId: novaFatura.id,
      checkoutUrl: gw.checkoutUrl || undefined,
      statusFatura: gw.faturaStatus,
      aviso: jaPaga
        ? `Assinatura ${preco.planoNome} ativada para o ${rotuloDocumento} ${mascaraDocumento(documento)} (${cartaoBandeira} final ${cartaoUltimos4}).`
        : forma === "pix"
          ? `Fatura PIX #${numeroFatura} gerada para o ${rotuloDocumento} ${mascaraDocumento(documento)}. Pague o QR Code para ativar o plano ${preco.planoNome}.`
          : `Boleto #${numeroFatura} registrado para o ${rotuloDocumento} ${mascaraDocumento(documento)} com vencimento em ${vencimentoFatura.split("-").reverse().join("/")}.`,
    };
  } catch (e) {
    return comoErro(e);
  }
}

