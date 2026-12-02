"use server";
import { proporReajusteCore, decidirReajusteCore, tentarAplicarReajusteCore } from "@/server/reajustesCore";
import { comoErro, exigirPlataforma } from "@/server/tenant";
export async function proporReajusteAssinatura(bruto: { assinaturaId?: string; valorProposto?: number | string; motivo?: string }) { try { const c = await exigirPlataforma("plataforma.comercial"); return proporReajusteCore(c.usuario.nome || c.usuario.email, bruto); } catch (e) { return comoErro(e); } }
export async function decidirReajusteAssinatura(bruto: { reajusteId?: string; decisao?: string; canal?: string; decididoPor?: string; evidencia?: string }) { try { const c = await exigirPlataforma("plataforma.comercial"); return decidirReajusteCore(c.usuario.nome || c.usuario.email, bruto); } catch (e) { return comoErro(e); } }
export async function tentarAplicarReajusteAssinatura(bruto: { reajusteId?: string }) { try { const c = await exigirPlataforma("plataforma.comercial"); return tentarAplicarReajusteCore(c.usuario.nome || c.usuario.email, bruto); } catch (e) { return comoErro(e); } }
