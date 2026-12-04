import { UFS, validarCnpj, validarCpf } from "@/lib/dominio";
import { ApiError, texto } from "@/lib/api";
export const digitos = (valor: unknown) => String(valor ?? "").replace(/\D/g, "");
export function validarEmail(valor: unknown): boolean { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(valor ?? "").trim()); }
export function validarTelefone(valor: unknown): boolean { const d = digitos(valor); return d.length === 10 || d.length === 11; }
export function gerarCnpjValido(base?: string): string {
  const b = (base ? digitos(base) : String(Math.floor(Math.random() * 1e12))).slice(0, 12).padStart(12, "0");
  const dv = (v: string) => { let peso = v.length - 7; let soma = 0; for (const n of v) { soma += Number(n) * peso--; if (peso < 2) peso = 9; } const r = soma % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = dv(b); return `${b}${d1}${dv(`${b}${d1}`)}`;
}
export type CadastroMobileInput = { empresa: string; cnpj: string; tipoPessoa: "F" | "J"; nome: string; email: string; senha: string; telefone: string; uf: string; municipio: string; regime: string; porte: string };

/**
 * Documento do cadastro feito pelo app: CPF (11 dígitos, pessoa física) ou CNPJ (14, pessoa jurídica).
 * O campo continua chegando como `cnpj` (o app manda os dígitos do CPF ali) e também aceita `cpf`/`documento`.
 */
export function validarDocumentoCadastro(valor: unknown): { documento: string; tipoPessoa: "F" | "J" } {
  const d = digitos(valor);
  if (d.length === 11) {
    if (!validarCpf(d)) throw new ApiError("CPF inválido: confira os 11 dígitos e os dígitos verificadores.", 400, "cnpj");
    return { documento: d, tipoPessoa: "F" };
  }
  if (d.length !== 14) throw new ApiError("Informe um CPF (11 dígitos) ou um CNPJ (14 dígitos) válido.", 400, "cnpj");
  if (!validarCnpj(d)) throw new ApiError("CNPJ inválido: confira os 14 dígitos e os dígitos verificadores.", 400, "cnpj");
  return { documento: d, tipoPessoa: "J" };
}

export function validarCadastro(body: Record<string, unknown>): CadastroMobileInput {
  const empresa = texto(body.empresa ?? body.razaoSocial ?? body.nomeEmpresa, 140);
  const nome = texto(body.nome ?? body.nomeResponsavel ?? body.responsavel, 120);
  const { documento: cnpj, tipoPessoa } = validarDocumentoCadastro(body.cnpj ?? body.cpf ?? body.documento);
  const email = texto(body.email, 254).toLowerCase();
  const senha = String(body.senha ?? "");
  const telefone = digitos(body.telefone ?? body.celular);
  const uf = texto(body.uf || "RO", 2).toUpperCase();
  if (empresa.length < 3) throw new ApiError(tipoPessoa === "F" ? "Informe o nome do negócio ou do profissional (mínimo 3 caracteres)." : "Informe o nome da empresa (mínimo 3 caracteres).", 400, "empresa");
  if (nome.length < 2) throw new ApiError("Informe o nome do responsável.", 400, "nome");
  if (!validarEmail(email)) throw new ApiError("Informe um e-mail válido.", 400, "email");
  if (senha.length < 6 || senha.length > 128) throw new ApiError("A senha deve ter entre 6 e 128 caracteres.", 400, "senha");
  if (telefone && !validarTelefone(telefone)) throw new ApiError("Telefone inválido: informe DDD e número.", 400, "telefone");
  if (!Object.hasOwn(UFS, uf)) throw new ApiError("Informe uma UF válida de duas letras.", 400, "uf");
  return { empresa, nome, cnpj, tipoPessoa, email, senha, telefone, uf, municipio: texto(body.municipio, 120), regime: texto(body.regime || "mei", 20), porte: texto(body.porte || "MEI", 20) };
}
