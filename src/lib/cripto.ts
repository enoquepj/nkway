import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
export function compararConstante(a: string, b: string): boolean { const aa = Buffer.from(a); const bb = Buffer.from(b); return aa.length === bb.length && timingSafeEqual(aa, bb); }
export function hashSenhaScrypt(senha: string): string { const sal = randomBytes(16).toString("hex"); return `scrypt$16384$8$1$${sal}$${scryptSync(senha, sal, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex")}`; }
export function conferirScrypt(senha: string, hash: string): boolean { try { const [tipo, n, r, p, sal, chave] = hash.split("$"); if (tipo !== "scrypt" || n !== "16384" || r !== "8" || p !== "1" || !sal || !chave) return false; return compararConstante(scryptSync(senha, sal, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex"), chave); } catch { return false; } }
export function tokenSessao(bytes = 32): string { return randomBytes(bytes).toString("base64url"); }
export function assinarHmac(valor: string, segredo: string): string { return createHmac("sha256", segredo).update(valor).digest("base64url"); }
