"use server";
import { criarNovaVersao } from "@/server/precificacao";
import { comoErro, exigirPlataforma } from "@/server/tenant";
export async function criarVersaoPrecoAssinatura(bruto: { planoId?: unknown; precoMensal?: unknown; descontoAnualPct?: unknown; motivo?: unknown }) {
  try { const c = await exigirPlataforma("plataforma.comercial"); return criarNovaVersao(c.usuario.nome || c.usuario.email || c.usuario.papel, bruto); } catch (e) { return comoErro(e); }
}
