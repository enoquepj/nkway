"use server";

import { revalidatePath } from "next/cache";
import { validarMotivoBloqueio } from "@/lib/plataforma";
import { temPermissao } from "@/lib/permissoes";
import { registrarAuditoria } from "@/server/auditoria";
import { alterarBloqueioEmpresa, carregarFichaEmpresa, type AcaoBloqueio, type FichaEmpresaDto } from "@/server/plataformaCore";
import { comoErro, corpo, exigirPlataforma, texto } from "@/server/tenant";

export type ResultadoPlataforma = { ok: true; aviso: string } | { ok: false; erro: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function alterar(bruto: unknown, acao: AcaoBloqueio): Promise<ResultadoPlataforma> {
  try {
    // 1º: permissão (perfil interno + lista NKWAY_DEV_EMAILS + plataforma.bloquear). Os demais recebem "Acesso negado."
    const c = await exigirPlataforma("plataforma.bloquear");
    const input = corpo<{ empresaId?: string; motivo?: string; modo?: string; agendarPara?: string }>(bruto);
    const empresaId = texto(input.empresaId);
    if (!UUID.test(empresaId)) return { ok: false, erro: "Empresa inválida." };

    const motivo = validarMotivoBloqueio(input.motivo);
    if (!motivo.ok) return { ok: false, erro: motivo.erro };
    const modo = input.modo === "leitura" ? "leitura" : "total";

    const r = await alterarBloqueioEmpresa({
      autor: { id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId },
      empresaAlvoId: empresaId,
      acao,
      motivo: motivo.motivo,
      modo,
      agendarPara: texto(input.agendarPara),
    });
    if (!r.ok) return { ok: false, erro: r.erro };

    revalidatePath("/plataforma");
    const quando = acao === "agendar" ? ` a partir de ${texto(input.agendarPara)}` : "";
    return {
      ok: true,
      aviso:
        acao === "agendar"
          ? `Bloqueio de ${r.empresaNome} agendado${quando} (${modo === "leitura" ? "somente leitura" : "total"}). Nada é apagado.`
          : acao === "cancelar_agendamento"
            ? `Agendamento de ${r.empresaNome} cancelado.`
            : r.bloqueado
              ? `${r.empresaNome} ${r.modo === "leitura" ? "em modo somente leitura (consulta e exportação liberadas)" : "bloqueada"}. Nenhum dado foi apagado; o desbloqueio é imediato.`
              : `${r.empresaNome} desbloqueada.`,
    };
  } catch (e) {
    return comoErro(e);
  }
}

/** Bloqueia a empresa por falta de pagamento: modo `total` (padrão) ou `leitura`. Motivo obrigatório (≥ 10 caracteres); auditado. */
export async function bloquearEmpresa(bruto: { empresaId?: string; motivo?: string; modo?: string }): Promise<ResultadoPlataforma> {
  return alterar(bruto, "bloquear");
}

/** Desbloqueia a empresa (motivo obrigatório; auditado). Também encerra um agendamento que já chegou. */
export async function desbloquearEmpresa(bruto: { empresaId?: string; motivo?: string }): Promise<ResultadoPlataforma> {
  return alterar(bruto, "desbloquear");
}

/** Programa o bloqueio para o início de um dia futuro (de amanhã até 90 dias). Vale sozinho na data, sem rotina agendada. */
export async function agendarBloqueio(bruto: { empresaId?: string; motivo?: string; modo?: string; agendarPara?: string }): Promise<ResultadoPlataforma> {
  return alterar(bruto, "agendar");
}

export async function cancelarAgendamentoBloqueio(bruto: { empresaId?: string; motivo?: string }): Promise<ResultadoPlataforma> {
  return alterar(bruto, "cancelar_agendamento");
}

export type ResultadoLote = { ok: true; aviso: string; resultados: { empresaId: string; ok: boolean; erro?: string }[] } | { ok: false; erro: string };

/** Bloqueio (ou agendamento) em lote: no máximo 50 empresas, cada uma em transação própria. Empresa-sede e já bloqueadas ficam de fora, com o motivo. */
export async function bloquearEmpresasEmLote(bruto: { empresaIds?: string[]; motivo?: string; modo?: string; agendarPara?: string }): Promise<ResultadoLote> {
  try {
    const c = await exigirPlataforma("plataforma.bloquear");
    const input = corpo<{ empresaIds?: unknown; motivo?: string; modo?: string; agendarPara?: string }>(bruto);
    const ids = [...new Set((Array.isArray(input.empresaIds) ? input.empresaIds : []).map((x) => texto(x)))];
    if (ids.length === 0) return { ok: false, erro: "Selecione ao menos uma empresa." };
    if (ids.length > 50) return { ok: false, erro: "O lote aceita no máximo 50 empresas por vez." };
    if (ids.some((id) => !UUID.test(id))) return { ok: false, erro: "Há empresa inválida na seleção." };
    const motivo = validarMotivoBloqueio(input.motivo);
    if (!motivo.ok) return { ok: false, erro: motivo.erro };
    const modo = input.modo === "leitura" ? "leitura" : "total";
    const agendarPara = texto(input.agendarPara);
    const autor = { id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId };

    const resultados: { empresaId: string; ok: boolean; erro?: string }[] = [];
    for (const empresaId of ids) {
      const r = await alterarBloqueioEmpresa({ autor, empresaAlvoId: empresaId, acao: agendarPara ? "agendar" : "bloquear", motivo: motivo.motivo, modo, agendarPara });
      resultados.push(r.ok ? { empresaId, ok: true } : { empresaId, ok: false, erro: r.erro });
    }
    revalidatePath("/plataforma");
    const feitas = resultados.filter((r) => r.ok).length;
    return { ok: true, aviso: `${feitas} de ${ids.length} empresa(s) ${agendarPara ? "agendada(s)" : modo === "leitura" ? "em somente leitura" : "bloqueada(s)"}.${feitas < ids.length ? " Veja o motivo das demais." : ""}`, resultados };
  } catch (e) {
    return comoErro(e);
  }
}

/** Abre a ficha de uma empresa (somente leitura): usuários sem senha, faturas, uso e saúde fiscal. */
export async function obterFichaEmpresa(bruto: { empresaId?: string }): Promise<{ ok: true; ficha: FichaEmpresaDto } | { ok: false; erro: string }> {
  try {
    const c = await exigirPlataforma("plataforma.ver");
    const empresaId = texto(corpo<{ empresaId?: string }>(bruto).empresaId);
    if (!UUID.test(empresaId)) return { ok: false, erro: "Empresa inválida." };
    const ficha = await carregarFichaEmpresa(empresaId, c.empresaId, new Date(), { contratos: temPermissao(c.usuario.papel, "plataforma.contratos") });
    if (!ficha) return { ok: false, erro: "Empresa não encontrada." };
    return { ok: true, ficha };
  } catch (e) {
    return comoErro(e);
  }
}

const TIPOS_EXPORTACAO = ["empresas", "atrasos", "demonstracao", "auditoria"] as const;

/**
 * Registra na auditoria que a equipe exportou dados de clientes (CNPJ e e-mails de terceiros: LGPD).
 * A tela só gera o arquivo depois que esta ação responde ok.
 */
export async function registrarExportacaoPlataforma(bruto: { tipo?: string; linhas?: number }): Promise<ResultadoPlataforma> {
  try {
    const c = await exigirPlataforma("plataforma.ver");
    const input = corpo<{ tipo?: string; linhas?: number }>(bruto);
    const tipo = texto(input.tipo);
    if (!(TIPOS_EXPORTACAO as readonly string[]).includes(tipo)) return { ok: false, erro: "Tipo de exportação inválido." };
    const linhas = Math.max(0, Math.min(100000, Math.trunc(Number(input.linhas) || 0)));
    await registrarAuditoria({
      empresaId: c.empresaId,
      usuario: { id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel },
      acao: "plataforma.exportar",
      entidade: "plataforma",
      registroId: tipo,
      resumo: `Exportou ${linhas} linha(s) de ${tipo} (CSV)`,
      alteracoes: { tipo, linhas },
    });
    return { ok: true, aviso: "Exportação registrada na auditoria." };
  } catch (e) {
    return comoErro(e);
  }
}
