"use server";

import { revalidatePath } from "next/cache";
import {
  atualizarEtiquetasResponsavel,
  definirCortesiaEmpresa,
  prorrogarTesteEmpresa,
  registrarEventoEmpresa,
  type AutorGestao,
  type ResultadoGestao,
} from "@/server/plataformaGestaoCore";
import { arquivarContratoPorId } from "@/server/plataformaContratos";
import { comoErro, corpo, exigirPlataforma, texto } from "@/server/tenant";
import type { PermissaoPlataforma } from "@/lib/permissoes";

/**
 * Ações de gestão de assinantes (Etapa B). Cada uma exige a SUA permissão `plataforma.*` no servidor
 * (esconder o botão na tela não é controle de acesso) e devolve `{ ok, aviso | erro }`.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function executar(
  permissao: PermissaoPlataforma,
  bruto: unknown,
  fn: (autor: AutorGestao, empresaId: string, entrada: Record<string, unknown>) => Promise<ResultadoGestao>,
): Promise<ResultadoGestao> {
  try {
    const c = await exigirPlataforma(permissao);
    const entrada = corpo<Record<string, unknown>>(bruto);
    const empresaId = texto(entrada.empresaId);
    if (!UUID.test(empresaId)) return { ok: false, erro: "Empresa inválida." };
    const r = await fn({ id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId }, empresaId, entrada);
    if (r.ok) revalidatePath("/plataforma");
    return r;
  } catch (e) {
    return comoErro(e);
  }
}

/** Nota, contato ou promessa de pagamento (plataforma.notas). */
export async function registrarEvento(bruto: { empresaId?: string; tipo?: string; texto?: string; canal?: string; resultado?: string; promessaAte?: string }): Promise<ResultadoGestao> {
  return executar("plataforma.notas", bruto, (autor, empresaId, e) => registrarEventoEmpresa(autor, empresaId, e));
}

/** Responsável e etiquetas internas (plataforma.notas). */
export async function salvarEtiquetasResponsavel(bruto: { empresaId?: string; etiquetas?: string[] | string; responsavel?: string }): Promise<ResultadoGestao> {
  return executar("plataforma.notas", bruto, (autor, empresaId, e) => atualizarEtiquetasResponsavel(autor, empresaId, e));
}

/** Prorroga o teste de 1 a 30 dias, com motivo (plataforma.comercial). */
export async function prorrogarTeste(bruto: { empresaId?: string; dias?: number; motivo?: string }): Promise<ResultadoGestao> {
  return executar("plataforma.comercial", bruto, (autor, empresaId, e) => prorrogarTesteEmpresa(autor, empresaId, e));
}

/** Concede ou remove cortesia, com motivo (plataforma.comercial). */
export async function definirCortesia(bruto: { empresaId?: string; ate?: string | null; motivo?: string }): Promise<ResultadoGestao> {
  return executar("plataforma.comercial", bruto, (autor, empresaId, e) => definirCortesiaEmpresa(autor, empresaId, e));
}

/** Arquiva (não apaga) um contrato, com motivo (plataforma.contratos). */
export async function arquivarContrato(bruto: { contratoId?: string; motivo?: string }): Promise<{ ok: true; aviso: string } | { ok: false; erro: string }> {
  try {
    const c = await exigirPlataforma("plataforma.contratos");
    const e = corpo<{ contratoId?: string; motivo?: string }>(bruto);
    const id = texto(e.contratoId);
    if (!UUID.test(id)) return { ok: false, erro: "Contrato inválido." };
    const r = await arquivarContratoPorId({ id: c.usuario.id, nome: c.usuario.nome, papel: c.usuario.papel, empresaId: c.empresaId }, id, e.motivo);
    if (r.ok) revalidatePath("/plataforma");
    return r;
  } catch (e) {
    return comoErro(e);
  }
}
