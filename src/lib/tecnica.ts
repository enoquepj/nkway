import { cookies } from "next/headers";
import { ApiError, texto } from "@/lib/api";
import { assinarHmac, compararConstante } from "@/lib/cripto";
import { contexto } from "@/lib/session";
import { temPermissao } from "@/lib/permissoes";
export const COOKIE_TECNICA = "nkway.tecnica";
export const TTL_TECNICA = 8 * 60 * 60;
export function tokenTecnicoConfigurado() { return Boolean(process.env.NKWAY_TECH_TOKEN?.trim()); }
export function conferirTokenTecnico(token: string) { const esperado = process.env.NKWAY_TECH_TOKEN?.trim(); return Boolean(esperado && compararConstante(token, esperado)); }
export function criarCookieTecnico() { const segredo = process.env.NKWAY_TECH_TOKEN?.trim(); if (!segredo) throw new ApiError("NKWAY_TECH_TOKEN não configurado. Configure o segredo na Vercel.", 503); const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TTL_TECNICA * 1000, tipo: "tecnica" })).toString("base64url"); return `${payload}.${assinarHmac(payload, segredo)}`; }
export function cookieTecnicoValido(valor: string | undefined) { const segredo = process.env.NKWAY_TECH_TOKEN?.trim(); if (!segredo || !valor) return false; const [payload, assinatura] = valor.split("."); if (!payload || !assinatura || !compararConstante(assinatura, assinarHmac(payload, segredo))) return false; try { const d = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); return d.tipo === "tecnica" && typeof d.exp === "number" && d.exp > Date.now(); } catch { return false; } }
export async function sessaoTecnica() { const jar = await cookies(); if (cookieTecnicoValido(jar.get(COOKIE_TECNICA)?.value)) return { autor: "Área técnica (token)", modo: "token" as const }; const c = await contexto(); if (c?.plataforma && temPermissao(c.usuario.papel, "plataforma.comercial")) return { autor: c.usuario.nome || c.usuario.email, modo: "plataforma" as const }; return null; }
export async function exigirTecnica() { const s = await sessaoTecnica(); if (!s) throw new ApiError("Acesso técnico não autorizado.", 401); return s; }
export function cookieSeguro(request: Request) { return request.headers.get("x-forwarded-proto")?.includes("https") || new URL(request.url).protocol === "https:"; }
