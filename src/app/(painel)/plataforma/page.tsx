import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { temPermissao } from "@/lib/permissoes";
import { contexto } from "@/lib/session";
import { carregarPainelPlataforma } from "@/server/plataformaCore";
import { listarHistoricoPrecosAssinatura } from "@/server/assinaturaPrecos";
import { carregarPainelNegociacaoAssinaturas } from "@/server/assinaturaReajustes";
import { PlataformaView } from "@/views/Plataforma";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plataforma" };

export default async function PlataformaPage() {
  const c = await contexto();
  if (!c) redirect("/login");
  // Invisível ao contratante: quem não é da equipe da plataforma vê "não encontrado", não "acesso negado".
  if (!c.plataforma) notFound();

  const podeContratos = temPermissao(c.usuario.papel, "plataforma.contratos");
  const podeComercial = temPermissao(c.usuario.papel, "plataforma.comercial");
  const [painel, precosAssinatura, negociacaoAssinaturas] = await Promise.all([
    carregarPainelPlataforma(c.empresaId, new Date(), { contratos: podeContratos }),
    podeComercial ? listarHistoricoPrecosAssinatura() : Promise.resolve([]),
    podeComercial ? carregarPainelNegociacaoAssinaturas() : Promise.resolve({ assinaturas: [], reajustes: [] }),
  ]);
  return (
    <PlataformaView
      painel={painel}
      precosAssinatura={precosAssinatura}
      negociacaoAssinaturas={negociacaoAssinaturas}
      permissoes={{
        bloquear: temPermissao(c.usuario.papel, "plataforma.bloquear"),
        notas: temPermissao(c.usuario.papel, "plataforma.notas"),
        comercial: podeComercial,
        contratos: podeContratos,
      }}
    />
  );
}
