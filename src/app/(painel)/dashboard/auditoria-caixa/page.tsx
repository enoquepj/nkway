import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Rota EXTINTA: a Auditoria de Caixa agora é a tela única `/caixa`.
 * Mantida só como redirecionamento para não quebrar favoritos, links antigos e mensagens já enviadas.
 * A permissão continua sendo decidida em `/caixa` (e as ações no servidor).
 */
export default function AuditoriaCaixaRotaAntiga() {
  redirect("/caixa");
}
