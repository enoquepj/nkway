import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { dataBR, moeda } from "@/lib/dominio";
import { MENSAGEM_EMPRESA_BLOQUEADA, MENSAGEM_SOMENTE_LEITURA } from "@/lib/plataforma";
import { contexto } from "@/lib/session";
import { listarFaturasAbertasDaEmpresa } from "@/server/plataformaCore";
import { BotaoSairBloqueio } from "./BotaoSairBloqueio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Acesso suspenso" };

/**
 * Destino de /painel e /pdv quando a empresa está bloqueada por falta de pagamento.
 * Mostra só o aviso padrão e as faturas em aberto DA PRÓPRIA empresa (para o cliente conseguir regularizar).
 * O motivo interno digitado pela equipe da plataforma NUNCA aparece aqui.
 */
export default async function BloqueioPage() {
  const c = await contexto();
  if (!c) redirect("/login");
  if (!c.bloqueada && !c.somenteLeitura) redirect("/");

  const faturas = await listarFaturasAbertasDaEmpresa(c.empresaId);
  const nome = c.empresa.nomeFantasia || c.empresa.nome;
  const leitura = c.somenteLeitura;

  return (
    <main className="mx-auto grid min-h-screen max-w-2xl place-items-center px-5 py-10">
      <section className="w-full rounded-2xl border border-ink-100 bg-white p-7 shadow-[0_24px_60px_rgba(16,24,40,0.12)]">
        <p className={leitura ? "micro text-amber-700" : "micro text-rose-700"}>{leitura ? "Somente leitura" : "Acesso suspenso"}</p>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-ink-900">{nome}</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-ink-700">{leitura ? MENSAGEM_SOMENTE_LEITURA : MENSAGEM_EMPRESA_BLOQUEADA}</p>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-500">
          Seus dados continuam guardados e nada foi apagado. Assim que o pagamento for confirmado e o acesso liberado pela
          equipe, o sistema volta ao normal.
        </p>

        {faturas.length > 0 && (
          <div className="mt-6">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-ink-500">Faturas em aberto</h2>
            <ul className="mt-2 space-y-3">
              {faturas.map((f) => (
                <li key={`${f.numero}-${f.vencimento}`} className="rounded-xl border border-ink-100 p-3 text-[13px]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-ink-900">
                      Fatura {f.numero}
                      {f.competencia ? ` · ${f.competencia}` : ""}
                    </span>
                    <span className="font-bold tabular-nums text-ink-900">{moeda(f.valor)}</span>
                  </div>
                  <p className="mt-0.5 text-ink-500">Vencimento {dataBR(f.vencimento)}</p>
                  {f.checkoutUrl && (
                    <a
                      href={f.checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-block rounded-lg bg-way-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-way-700"
                    >
                      Pagar esta fatura
                    </a>
                  )}
                  {f.pixPayload && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[12px] font-semibold text-ink-700">PIX copia e cola</summary>
                      <p className="mt-1 break-all rounded-md bg-ink-50 p-2 font-mono text-[11px] text-ink-700">{f.pixPayload}</p>
                    </details>
                  )}
                  {f.linhaDigitavel && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[12px] font-semibold text-ink-700">Linha digitável do boleto</summary>
                      <p className="mt-1 break-all rounded-md bg-ink-50 p-2 font-mono text-[11px] text-ink-700">{f.linhaDigitavel}</p>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {leitura && (
            <Link href="/" className="rounded-lg bg-way-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-way-700">
              Continuar em modo somente leitura
            </Link>
          )}
          <BotaoSairBloqueio />
        </div>
      </section>
    </main>
  );
}
