"use server";

import { revalidatePath } from "next/cache";
import { validarMotivoBloqueio } from "@/lib/plataforma";
import { alterarBloqueioEmpresa } from "@/server/plataformaCore";
import { comoErro, corpo, exigirPlataforma, texto } from "@/server/tenant";

export type ResultadoPlataforma = { ok: true; aviso: string } | { ok: false; erro: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function alterar(bruto: unknown, acao: "bloquear" | "desbloquear"): Promise<ResultadoPlataforma> {
  try {
    // 1º: permissão (perfil interno + lista NKWAY_DEV_EMAILS). Qualquer outro perfil recebe "Acesso negado."
    const c = await exigirPlataforma("plataforma.bloquear");
    const input = corpo<{ empresaId?: string; motivo?: string }>(bruto);
    const empresaId = texto(input.empresaId);
    if (!UUID.test(empresaId)) return { ok: false, erro: "Empresa inválida." };

    const motivo = validarMotivoBloqueio(input.motivo);
    if (!motivo.ok) return { ok: false, erro: motivo.erro };

    const r = await alterarBloqueioEmpresa({
      autor: { id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId },
      empresaAlvoId: empresaId,
      acao,
      motivo: motivo.motivo,
    });
    if (!r.ok) return { ok: false, erro: r.erro };

    revalidatePath("/plataforma");
    return {
      ok: true,
      aviso: r.bloqueado
        ? `${r.empresaNome} bloqueada. Nenhum dado foi apagado; o desbloqueio é imediato.`
        : `${r.empresaNome} desbloqueada.`,
    };
  } catch (e) {
    return comoErro(e);
  }
}

/** Bloqueia a empresa por falta de pagamento (motivo obrigatório, ≥ 10 caracteres; auditado). */
export async function bloquearEmpresa(bruto: { empresaId?: string; motivo?: string }): Promise<ResultadoPlataforma> {
  return alterar(bruto, "bloquear");
}

/** Desbloqueia a empresa (motivo obrigatório; auditado). */
export async function desbloquearEmpresa(bruto: { empresaId?: string; motivo?: string }): Promise<ResultadoPlataforma> {
  return alterar(bruto, "desbloquear");
}
