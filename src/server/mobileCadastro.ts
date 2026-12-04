import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { empresas, usuarios } from "@/db/schema";
import { ApiError } from "@/lib/api";
import { hashSenhaScrypt } from "@/lib/cripto";
import { mascaraDocumento } from "@/lib/dominio";
import { nivelAcesso } from "@/lib/acesso";
import { assinarTokenMobile, TTL_MOBILE_SEGUNDOS } from "@/lib/mobileToken";
import { validarCadastro } from "@/lib/validacao";
import { dtoEmpresa, dtoUsuario } from "@/server/mobileCore";
import { registrarAuditoria } from "@/server/auditoria";
export async function cadastrarMobile(body: Record<string, unknown>) {
  const input = validarCadastro(body);
  const hash = hashSenhaScrypt(input.senha);
  const trialUntil = new Date(Date.now() + 14 * 86400000);
  const resultado = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`nkway-mobile-cnpj:${input.cnpj}`}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`nkway-mobile-email:${input.email}`}))`);
    const [email] = await tx.select({ id: usuarios.id }).from(usuarios).where(sql`lower(${usuarios.email}) = ${input.email}`).limit(1);
    if (email) throw new ApiError("Este e-mail já possui acesso. Faça login.", 400, "email");
    const [cnpj] = await tx.select({ id: empresas.id }).from(empresas).where(sql`regexp_replace(${empresas.cnpj}, '[^0-9]', '', 'g') = ${input.cnpj}`).limit(1);
    if (cnpj) throw new ApiError(input.tipoPessoa === "F" ? "Este CPF já possui cadastro. Entre com a conta existente." : "Este CNPJ já possui cadastro. Entre com a conta da empresa.", 400, "cnpj");
    const [empresa] = await tx.insert(empresas).values({ nome: input.empresa, nomeFantasia: input.empresa, cnpj: mascaraDocumento(input.cnpj), uf: input.uf, municipio: input.municipio, regime: input.regime, porte: input.porte, telefone: input.telefone, email: input.email, plano: "app", trialUntil, fiscal: { ambiente: 2, serieNfce: "1", serieNfe: "1", serieMdfe: "1", crt: input.regime === "mei" ? 4 : 1, ufPadrao: input.uf, mobileCadastro: true, tipoPessoa: input.tipoPessoa } }).returning();
    const [usuario] = await tx.insert(usuarios).values({ empresaId: empresa.id, nome: input.nome, email: input.email, senhaHash: hash, papel: "administrador", ativo: true }).returning();
    return { empresa, usuario };
  });
  await registrarAuditoria({ empresaId: resultado.empresa.id, usuario: resultado.usuario, acao: "empresa.cadastrar_mobile", entidade: "empresa", registroId: resultado.empresa.id, resumo: `Cadastro pelo app Android: ${input.empresa}`, alteracoes: { origem: "app_android", plano: "app", trialDias: 14, tipoPessoa: input.tipoPessoa } }).catch(() => undefined);
  return { ok: true, token: assinarTokenMobile({ empresaId: resultado.empresa.id, usuarioId: resultado.usuario.id }), tokenType: "Bearer", expiresIn: TTL_MOBILE_SEGUNDOS, usuario: dtoUsuario(resultado.usuario), empresa: dtoEmpresa(resultado.empresa), acesso: nivelAcesso({ trialUntil, cadastroMobile: true }) };
}
