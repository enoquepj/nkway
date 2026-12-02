import { desc } from "drizzle-orm";
import { db } from "@/db";
import { assinaturaAuditoriaPrecos } from "@/db/schema";
import { json, responderErro } from "@/lib/api";
import { exigirTecnica } from "@/lib/tecnica";
export const dynamic = "force-dynamic";
export async function GET() { try { await exigirTecnica(); const eventos = await db.select().from(assinaturaAuditoriaPrecos).orderBy(desc(assinaturaAuditoriaPrecos.criadoEm)).limit(200); return json({ ok: true, eventos }); } catch (e) { return responderErro(e); } }
