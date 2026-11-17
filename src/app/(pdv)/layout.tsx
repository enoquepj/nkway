import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { contexto } from "@/lib/session";
import { RegistroOfflinePdv } from "@/components/RegistroOfflinePdv";

export const dynamic = "force-dynamic";

export default async function PdvLayout({ children }: { children: ReactNode }) {
  const c = await contexto();
  if (!c) redirect("/login");
  // Empresa bloqueada (total ou somente leitura) por falta de pagamento: o PDV não abre (a equipe da plataforma é isenta).
  if (c.bloqueada || c.somenteLeitura) redirect("/bloqueio");

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-[#eef0f4]">
      <RegistroOfflinePdv />
      {children}
    </div>
  );
}
