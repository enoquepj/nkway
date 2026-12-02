export type NivelAcesso = "trial" | "carencia" | "leitura" | "bloqueado" | "ativo";
export type AcessoMobile = { nivel: NivelAcesso; bloqueada: boolean; somenteLeitura: boolean; diasRestantes: number; trialTerminaEm: string | null; mensagem: string };
export function nivelAcesso(params: { trialUntil?: Date | string | null; cadastroMobile?: boolean; assinaturaStatus?: string | null; agora?: Date }): AcessoMobile {
  const agora = params.agora ?? new Date();
  const fim = params.trialUntil ? new Date(params.trialUntil) : null;
  if (params.assinaturaStatus === "ativa") return { nivel: "ativo", bloqueada: false, somenteLeitura: false, diasRestantes: 0, trialTerminaEm: fim?.toISOString() ?? null, mensagem: "Assinatura ativa." };
  if (!params.cadastroMobile) return { nivel: "ativo", bloqueada: false, somenteLeitura: false, diasRestantes: 0, trialTerminaEm: fim?.toISOString() ?? null, mensagem: "Acesso da empresa preservado." };
  const dias = fim && !Number.isNaN(fim.getTime()) ? Math.ceil((fim.getTime() - agora.getTime()) / 86400000) : 0;
  if (dias > 0) return { nivel: "trial", bloqueada: false, somenteLeitura: false, diasRestantes: dias, trialTerminaEm: fim!.toISOString(), mensagem: `Teste gratuito: ${dias} dia(s) restante(s).` };
  const vencidos = fim ? Math.floor((agora.getTime() - fim.getTime()) / 86400000) : 999;
  if (vencidos < 3) return { nivel: "carencia", bloqueada: false, somenteLeitura: false, diasRestantes: 3 - vencidos, trialTerminaEm: fim?.toISOString() ?? null, mensagem: "Carência de 3 dias: regularize sua assinatura para continuar vendendo." };
  if (vencidos < 33) return { nivel: "leitura", bloqueada: false, somenteLeitura: true, diasRestantes: 33 - vencidos, trialTerminaEm: fim?.toISOString() ?? null, mensagem: "Somente leitura: consulte seus dados e regularize a assinatura." };
  return { nivel: "bloqueado", bloqueada: true, somenteLeitura: false, diasRestantes: 0, trialTerminaEm: fim?.toISOString() ?? null, mensagem: "Acesso suspenso. Regularize a assinatura para continuar." };
}
