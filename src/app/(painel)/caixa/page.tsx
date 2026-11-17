import { redirect } from "next/navigation";
import { normalizarPerfil, temPermissao } from "@/lib/permissoes";
import { projetarCaixaVisivel } from "@/lib/caixaVisivel";
import { contexto } from "@/lib/session";
import { listarQuebrasPorSessao } from "@/server/caixaCore";
import { listarSessoesCaixa } from "@/server/dados";
import { CaixaView } from "@/views/Caixa";

export const dynamic = "force-dynamic";

/**
 * Auditoria de Caixa — tela única (substitui "Abertura e fechamento" e a antiga "Auditoria de caixa").
 * Quem opera caixa (`caixa.abrir`) vê os PRÓPRIOS turnos; quem audita (`caixa.auditoria`: gerente e administrador)
 * vê todos, com a situação de homologação e as quebras. Os demais perfis voltam ao painel.
 * Valores esperados de turno ABERTO nunca saem do servidor (`projetarCaixaVisivel`); as quebras só vêm de turnos fechados.
 */
export default async function CaixaPage() {
  const c = await contexto();
  if (!c) redirect("/login");

  const papel = normalizarPerfil(c.usuario.papel);
  const podeAuditar = temPermissao(papel, "caixa.auditoria");
  if (!podeAuditar && !temPermissao(papel, "caixa.abrir")) redirect("/");

  const sessoes = await listarSessoesCaixa(c.empresaId, c.usuario.id, papel);
  const historico = sessoes.map(projetarCaixaVisivel);
  const quebras = podeAuditar
    ? await listarQuebrasPorSessao(
        c.empresaId,
        historico.filter((s) => s.status === "fechado").map((s) => s.id),
      )
    : {};

  return <CaixaView historico={historico} usuarioAtual={{ id: c.usuario.id, nome: c.usuario.nome, papel }} quebras={quebras} />;
}
