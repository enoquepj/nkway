"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Campo, Icon, Input, Select, cn } from "@/components/ui";
import { cadastrar, entrar } from "@/server/acoes/auth";
import { UFS, PLANOS_CFG, mascaraDocumento, soDigitos } from "@/lib/dominio";

type Aba = "entrar" | "criar";
type TourModuloId = "pdv" | "estoque" | "fiscal" | "financeiro";

const DEMO = { email: "demo@nkway.com.br", senha: "nkway123" };

const SOLUCOES_GRADE = [
  {
    id: "pdv" as TourModuloId,
    numero: "01.",
    titulo: "Frente de Caixa e PDV",
    subtitulo: "Operação rápida de balcão sem depender de internet estável",
    descricao:
      "Atenda no teclado com atalhos diretos, receba em múltiplas formas de pagamento, gere DAV com validade e imprima o cupom térmico de 80 mm.",
    itens: [
      "Venda por teclado (↑ ↓ Enter F10)",
      "Pagamento dividido e troco automático",
      "Cupom térmico 80 mm e PDF compartilhável",
      "Abertura, sangria, suprimento e fechamento cego",
    ],
    span: "lg:col-span-7",
    destaque: true,
  },
  {
    id: "estoque" as TourModuloId,
    numero: "02.",
    titulo: "Estoque e Custo Médio",
    subtitulo: "Controle real de margem, markup e inventário",
    descricao:
      "Cada entrada ou ajuste atualiza o saldo e o custo médio ponderado automaticamente, com rastreio completo de movimentações no kardex.",
    itens: [
      "Kardex detalhado por produto",
      "Markup e margem recalculados na hora",
      "Curva ABC e alertas de estoque mínimo",
    ],
    span: "lg:col-span-5",
    destaque: false,
  },
  {
    id: "fiscal" as TourModuloId,
    numero: "03.",
    titulo: "Fiscal, XML e Reforma 2026–2033",
    subtitulo: "Entrada ágil pela SEFAZ e conferência tributária",
    descricao:
      "Importe notas de compra por XML ou chave de acesso, mantenha NCM, CEST e CFOP padronizados e acompanhe a transição IBS/CBS.",
    itens: [
      "Importação por XML da SEFAZ",
      "Tabelas NCM, CEST e perfil tributário",
      "Emissão de NFC-e, NF-e e MDF-e com DAMDFE",
    ],
    span: "lg:col-span-5",
    destaque: false,
  },
  {
    id: "financeiro" as TourModuloId,
    numero: "04.",
    titulo: "Financeiro e Multiempresa",
    subtitulo: "Visão clara de caixa, títulos e unidades",
    descricao:
      "Centralize contas a pagar e receber com baixa de títulos, acompanhe o fechamento diário do caixa e opere várias lojas com dados isolados.",
    itens: [
      "Contas a pagar e receber com baixa",
      "Relatórios gerenciais e exportação CSV",
      "Isolamento completo por CNPJ no banco",
    ],
    span: "lg:col-span-7",
    destaque: false,
  },
];

const TOUR_MODULOS: Record<
  TourModuloId,
  {
    titulo: string;
    icone: string;
    objetivo: string;
    fluxo: string[];
    resultado: string;
    metrica: string;
  }
> = {
  pdv: {
    titulo: "Operação de Frente de Caixa (PDV)",
    icone: "caixa",
    objetivo: "Registrar vendas no balcão em segundos, inclusive offline e com app Android.",
    fluxo: [
      "Leia o código de barras ou busque o produto por SKU numérico e nome.",
      "Aplique desconto no total ou divida entre dinheiro, Pix, débito e crédito.",
      "Finalize em F10 e emita o cupom 80 mm ou DAV para entrega.",
    ],
    resultado: "Fila de caixa ágil e conferência cega na troca de turno.",
    metrica: "100% operacional offline-first com sincronização segura",
  },
  estoque: {
    titulo: "Entrada por XML e Custo Médio",
    icone: "caixaEstoque",
    objetivo: "Transformar a nota de compra do fornecedor em estoque e preço atualizado.",
    fluxo: [
      "Carregue o XML da NF-e de compra ou digite a chave de 44 dígitos.",
      "Vincule os itens aos produtos internos ou cadastre novos em lote.",
      "Revise custo unitário, markup e margem com atualização automática do kardex.",
    ],
    resultado: "Fim dos furos de inventário e da precificação manual no escuro.",
    metrica: "Custo médio ponderado e histórico completo por item",
  },
  fiscal: {
    titulo: "Emissão e Parametrização Fiscal",
    icone: "documento",
    objetivo: "Manter documentos fiscais e tributação alinhados do Simples ao Presumido.",
    fluxo: [
      "Configure ambiente, séries e regime tributário (MEI, Simples ou Presumido).",
      "Valide NCM, CEST, CFOP e alíquotas IBS/CBS na ficha tributária do produto.",
      "Gere NFC-e, NF-e ou MDF-e com pré-validação antes da transmissão.",
    ],
    resultado: "Menos rejeições fiscais e preparo gradual para a Reforma Tributária.",
    metrica: "Regras fiscais preparadas para o cronograma 2026–2033",
  },
  financeiro: {
    titulo: "Gestão Financeira e Transporte",
    icone: "carteira",
    objetivo: "Integrar o faturamento do balcão ao contas a receber, pagar e fretes.",
    fluxo: [
      "Receba lançamentos automáticos das vendas a prazo e das compras por XML.",
      "Efetue baixas parciais ou totais de títulos com controle por caixa.",
      "Acompanhe curvas ABC, despesas e emissões de MDF-e por veículo/motorista.",
    ],
    resultado: "Decisões apoiadas em margem real e fluxo de caixa atualizado.",
    metrica: "Relatórios exportáveis em CSV e auditoria por usuário",
  },
};

const SEGMENTOS = [
  {
    titulo: "Mercados e Mercearias",
    icone: "caixa",
    texto:
      "Comece com catálogo inicial pronto, leitor de código de barras, controle de validade de orçamento e fechamento rápido por operador.",
  },
  {
    titulo: "Autopeças, Lojas e Materiais",
    icone: "etiqueta",
    texto:
      "Controle milhares de itens por código interno único, markup instantâneo, histórico de preços e consulta ágil de NCM e CEST.",
  },
  {
    titulo: "Distribuidoras e Frotas Próprias",
    icone: "caminhoes",
    texto:
      "Emita NF-e de saída e MDF-e com DAMDFE, controle títulos a receber e acompanhe todas as filiais em um único painel.",
  },
];

export function LoginView({ temDemo }: { temDemo: boolean }) {
  const router = useRouter();
  const [aba, setAba] = useState<Aba>("entrar");
  const [moduloAtivo, setModuloAtivo] = useState<TourModuloId>("pdv");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);

  const [form, setForm] = useState({
    email: temDemo ? DEMO.email : "",
    senha: temDemo ? DEMO.senha : "",
  });

  const [novo, setNovo] = useState({
    empresa: "",
    cnpj: "",
    uf: "RO",
    municipio: "Ji-Paraná",
    regime: "mei",
    porte: "MEI",
    nome: "",
    email: "",
    senha: "",
    comCatalogo: true,
  });

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const setN = <K extends keyof typeof novo>(k: K, v: (typeof novo)[K]) =>
    setNovo((f) => ({ ...f, [k]: v }));

  const focarAcesso = (destino: Aba) => {
    setAba(destino);
    setErro("");
    if (typeof document !== "undefined") {
      document.getElementById("acesso-portal")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  async function submeter() {
    setErro("");
    setOcupado(true);
    try {
      if (aba === "entrar") {
        const r = await entrar(form);
        if (!r.ok) return setErro(r.erro);
        router.push("/");
        router.refresh();
      } else {
        const r = await cadastrar({ ...novo, cnpj: soDigitos(novo.cnpj), email: novo.email });
        if (!r.ok) return setErro(r.erro);
        router.push("/");
        router.refresh();
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao acessar o servidor.");
    } finally {
      setOcupado(false);
    }
  }

  const tour = TOUR_MODULOS[moduloAtivo];

  return (
    <div className="min-h-screen bg-[#f4f6f8] text-ink-800">
      {/* 1. Barra Superior Institucional (3 zonas limpas, single-line) */}
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="#acesso-portal"
            onClick={(e) => {
              e.preventDefault();
              focarAcesso("entrar");
            }}
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-ink-900 whitespace-nowrap shrink-0"
          >
            <span className="grid size-8 place-items-center rounded-lg bg-[#66CB66] text-sm font-black text-[#1C2430]">
              N
            </span>
            <span>NKWAY</span>
          </a>

          <nav
            aria-label="Navegação institucional"
            className="hidden md:flex items-center gap-7 text-[13.5px] font-medium text-ink-600"
          >
            <a
              href="#solucoes"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Soluções
            </a>
            <a
              href="#plataforma"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Plataforma
            </a>
            <a
              href="#segmentos"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Segmentos
            </a>
            <a
              href="#acesso-portal"
              onClick={(e) => {
                e.preventDefault();
                focarAcesso("criar");
              }}
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Criar empresa
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => focarAcesso("entrar")}
              className="min-h-[40px] rounded-lg bg-[#1C2430] px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#2B3A54] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Acessar sistema
            </button>
          </div>
        </div>
      </header>

      {/* 2. Hero Corporativo + Cartão Focal de Acesso */}
      <section className="relative overflow-hidden bg-[#1C2430] text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              "linear-gradient(transparent 0 39px, rgba(255,255,255,.08) 39px 40px), linear-gradient(90deg, transparent 0 39px, rgba(255,255,255,.08) 39px 40px)",
            backgroundSize: "40px 40px",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#66CB66]/10 blur-3xl"
        />

        <div className="relative mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:items-center lg:py-14">
          {/* Coluna Esquerda: Posicionamento Executivo */}
          <div className="space-y-6 lg:col-span-7">
            <p className="text-[13px] font-medium text-[#66CB66]">
              Sistema de Gestão Empresarial · ERP, PDV e Fiscal
            </p>

            <h1 className="max-w-2xl text-[clamp(2rem,3.6vw,3.15rem)] font-bold leading-[1.08] tracking-[-0.025em] [text-wrap:balance]">
              A plataforma de gestão que conecta{" "}
              <span className="text-[#66CB66]">caixa, estoque e fiscal.</span>
            </h1>

            <p className="max-w-xl text-[15px] leading-relaxed text-slate-300">
              Da abertura do balcão à emissão da nota: frente de caixa ágil no teclado, entrada de
              mercadoria por XML da SEFAZ, custo médio ponderado, kardex completo e financeiro
              integrado em um só ambiente.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => focarAcesso("criar")}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#66CB66] px-5 py-2.5 text-[13.5px] font-bold text-[#1C2430] transition-colors hover:bg-[#57ba57] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Começar teste de 14 dias</span>
                <Icon name="seta" className="size-4" />
              </button>
              <a
                href="#plataforma"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-[13.5px] font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <span>Explorar módulos</span>
              </a>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-white/15 pt-6 sm:grid-cols-3">
              <div>
                <div className="tabular text-lg font-bold text-white">PDV + Offline</div>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-300">
                  Venda pelo teclado e cupom térmico 80 mm mesmo sem sinal.
                </p>
              </div>
              <div>
                <div className="tabular text-lg font-bold text-white">XML SEFAZ</div>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-300">
                  Atualize estoque, custo médio e contas a pagar em lote.
                </p>
              </div>
              <div>
                <div className="tabular text-lg font-bold text-white">14 dias livres</div>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-300">
                  Plano {PLANOS_CFG[1].nome} liberado para validar sua operação.
                </p>
              </div>
            </div>
          </div>

          {/* Coluna Direita: Cartão de Login / Criar Empresa */}
          <div id="acesso-portal" className="lg:col-span-5">
            <div className="rounded-2xl border border-ink-100 bg-white p-6 text-ink-900 shadow-[0_24px_60px_-28px_rgba(0,0,0,.55)]">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[17px] font-bold tracking-tight text-ink-900">
                    {aba === "entrar" ? "Entrar na plataforma" : "Cadastrar empresa"}
                  </h2>
                  <p className="text-[12px] text-ink-400">
                    {aba === "entrar"
                      ? "Acesse seu ambiente multiempresa com segurança."
                      : "Crie seu CNPJ de operação em menos de 1 minuto."}
                  </p>
                </div>
              </div>

              {/* Controle segmentado funcional (Entrar | Criar empresa) */}
              <div
                role="tablist"
                aria-label="Modo de acesso"
                className="mb-4 grid grid-cols-2 rounded-lg bg-ink-50 p-1"
              >
                {(["entrar", "criar"] as Aba[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    role="tab"
                    aria-selected={aba === a}
                    onClick={() => {
                      setAba(a);
                      setErro("");
                    }}
                    className={cn(
                      "min-h-[38px] rounded-md px-3 py-1.5 text-[13px] font-semibold transition whitespace-nowrap cursor-pointer",
                      aba === a
                        ? "bg-white text-ink-900 shadow-sm"
                        : "text-ink-500 hover:text-ink-800",
                    )}
                  >
                    {a === "entrar" ? "Entrar" : "Criar empresa"}
                  </button>
                ))}
              </div>

              {aba === "entrar" ? (
                <div className="space-y-3.5">
                  <Campo rotulo="E-mail de acesso" obrigatorio>
                    <Input
                      type="email"
                      autoComplete="username"
                      valor={form.email}
                      aoMudar={(v) => set("email", v)}
                      placeholder="voce@suaempresa.com.br"
                      className="min-h-[42px]"
                    />
                  </Campo>
                  <Campo rotulo="Senha" obrigatorio>
                    <div className="relative">
                      <Input
                        type={mostrarSenha ? "text" : "password"}
                        autoComplete="current-password"
                        valor={form.senha}
                        aoMudar={(v) => set("senha", v)}
                        placeholder="••••••"
                        onKeyDown={(e) => e.key === "Enter" && submeter()}
                        className="min-h-[42px] pr-20"
                      />
                      <button
                        type="button"
                        onClick={() => setMostrarSenha((prev) => !prev)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-[11px] font-semibold text-ink-500 hover:bg-ink-50 hover:text-ink-800 cursor-pointer"
                      >
                        {mostrarSenha ? "Ocultar" : "Mostrar"}
                      </button>
                    </div>
                  </Campo>
                </div>
              ) : (
                <div className="space-y-3">
                  <Campo rotulo="Razão social" obrigatorio>
                    <Input
                      valor={novo.empresa}
                      aoMudar={(v) => setN("empresa", v)}
                      placeholder="COMERCIAL SÃO JORGE LTDA"
                      className="min-h-[40px]"
                    />
                  </Campo>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Campo rotulo="CNPJ" obrigatorio>
                      <Input
                        valor={novo.cnpj}
                        aoMudar={(v) => setN("cnpj", mascaraDocumento(v))}
                        placeholder="00.000.000/0000-00"
                        inputMode="numeric"
                        className="min-h-[40px]"
                      />
                    </Campo>
                    <Campo rotulo="Porte / regime">
                      <Select
                        valor={`${novo.porte}|${novo.regime}`}
                        aoMudar={(v) => {
                          const [porte, regime] = v.split("|");
                          setN("porte", porte);
                          setN("regime", regime);
                        }}
                        opcoes={[
                          { valor: "MEI|mei", rotulo: "MEI · SNEI" },
                          { valor: "ME|simples", rotulo: "ME · Simples Nacional" },
                          { valor: "ME|presumido", rotulo: "ME · Presumido" },
                          { valor: "EPP|presumido", rotulo: "EPP · Presumido" },
                        ]}
                        className="min-h-[40px]"
                      />
                    </Campo>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Campo rotulo="UF">
                      <Select
                        valor={novo.uf}
                        aoMudar={(v) => setN("uf", v)}
                        opcoes={Object.keys(UFS).map((uf) => ({ valor: uf, rotulo: uf }))}
                        className="min-h-[40px]"
                      />
                    </Campo>
                    <Campo rotulo="Município">
                      <Input
                        valor={novo.municipio}
                        aoMudar={(v) => setN("municipio", v)}
                        placeholder="Ji-Paraná"
                        className="min-h-[40px]"
                      />
                    </Campo>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Campo rotulo="Seu nome">
                      <Input
                        valor={novo.nome}
                        aoMudar={(v) => setN("nome", v)}
                        placeholder="Proprietário"
                        className="min-h-[40px]"
                      />
                    </Campo>
                    <Campo rotulo="E-mail de acesso" obrigatorio>
                      <Input
                        type="email"
                        valor={novo.email}
                        aoMudar={(v) => setN("email", v)}
                        placeholder="voce@loja.com.br"
                        className="min-h-[40px]"
                      />
                    </Campo>
                  </div>
                  <Campo rotulo="Senha de acesso" obrigatorio dica="Mínimo de 6 caracteres.">
                    <Input
                      type={mostrarSenha ? "text" : "password"}
                      valor={novo.senha}
                      aoMudar={(v) => setN("senha", v)}
                      placeholder="••••••"
                      className="min-h-[40px]"
                    />
                  </Campo>
                  <label className="flex items-start gap-2.5 rounded-lg border border-ink-100 bg-ink-50 p-2.5 text-[12px] text-ink-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={novo.comCatalogo}
                      onChange={(e) => setN("comCatalogo", e.target.checked)}
                      className="mt-0.5 size-4 accent-way-600"
                    />
                    <span>
                      Criar catálogo inicial de mercearia (17 produtos), 3 clientes e 2 fornecedores
                      para começar operando hoje.
                    </span>
                  </label>
                  <p className="text-[11.5px] leading-snug text-ink-400">
                    O acesso inicia no período de testes do plano{" "}
                    <b className="text-ink-700">{PLANOS_CFG[1].nome}</b> por 14 dias com fiscal,
                    XML e financeiro liberados.
                  </p>
                </div>
              )}

              {erro && (
                <p
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700"
                >
                  <Icon name="alerta" className="mt-px size-4 shrink-0" />
                  <span>{erro}</span>
                </p>
              )}

              <Button
                className="mt-4 min-h-[44px] w-full cursor-pointer"
                onClick={submeter}
                disabled={ocupado}
                icone={ocupado ? "atualizar" : "seta"}
              >
                {ocupado
                  ? "Aguarde…"
                  : aba === "entrar"
                    ? "Entrar no sistema"
                    : "Criar conta e entrar"}
              </Button>

              {aba === "entrar" && temDemo && (
                <div className="mt-4 border-t border-ink-100 pt-3 text-center text-[12px] text-ink-500">
                  <p>
                    Ambiente de demonstração:{" "}
                    <b className="font-mono text-ink-700">{DEMO.email}</b> · senha{" "}
                    <b className="font-mono text-ink-700">{DEMO.senha}</b>{" "}
                    <button
                      type="button"
                      className="ml-1 font-semibold text-way-700 underline decoration-way-300 hover:text-way-800 cursor-pointer"
                      onClick={() => {
                        set("email", DEMO.email);
                        set("senha", DEMO.senha);
                      }}
                    >
                      Preencher
                    </button>
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Soluções da Plataforma (Bento Assimétrico no padrão Sankhya) */}
      <section id="solucoes" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-[13px] font-semibold text-way-700">Soluções integradas</p>
          <h2 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-bold tracking-[-0.02em] text-ink-900 [text-wrap:balance]">
            Soluções da plataforma de gestão NKWAY
          </h2>
          <p className="text-[14.5px] leading-relaxed text-ink-500">
            Cada módulo conversa com o estoque, o financeiro e o fiscal em tempo real para eliminar
            retrabalho entre o balcão e o escritório.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {SOLUCOES_GRADE.map((item) => (
            <article
              key={item.id}
              className={cn(
                "flex flex-col justify-between rounded-2xl border p-6 transition-colors",
                item.destaque
                  ? "border-[#2B3A54] bg-[#1C2430] text-white"
                  : "border-ink-100 bg-white text-ink-900",
                item.span,
              )}
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h3
                    className={cn(
                      "text-lg font-bold tracking-tight",
                      item.destaque ? "text-white" : "text-ink-900",
                    )}
                  >
                    {item.numero} {item.titulo}
                  </h3>
                </div>
                <p
                  className={cn(
                    "text-[13px] font-medium",
                    item.destaque ? "text-[#66CB66]" : "text-way-700",
                  )}
                >
                  {item.subtitulo}
                </p>
                <p
                  className={cn(
                    "text-[13.5px] leading-relaxed",
                    item.destaque ? "text-slate-300" : "text-ink-500",
                  )}
                >
                  {item.descricao}
                </p>
                <ul
                  className={cn(
                    "grid grid-cols-1 gap-2 pt-2 text-[12.5px] sm:grid-cols-2",
                    item.destaque ? "text-slate-200" : "text-ink-700",
                  )}
                >
                  {item.itens.map((linha) => (
                    <li key={linha} className="flex items-start gap-2">
                      <Icon
                        name="check"
                        className={cn(
                          "mt-0.5 size-3.5 shrink-0",
                          item.destaque ? "text-[#66CB66]" : "text-way-600",
                        )}
                        strokeWidth={2.4}
                      />
                      <span>{linha}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div
                className={cn(
                  "mt-6 flex items-center justify-between border-t pt-4",
                  item.destaque ? "border-white/15" : "border-ink-100",
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    setModuloAtivo(item.id);
                    document
                      .getElementById("plataforma")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer",
                    item.destaque
                      ? "text-[#66CB66] hover:underline"
                      : "text-way-700 hover:underline",
                  )}
                >
                  <span>Ver fluxo no tour</span>
                  <Icon name="seta" className="size-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => focarAcesso("criar")}
                  className={cn(
                    "text-[12.5px] font-medium cursor-pointer",
                    item.destaque
                      ? "text-slate-300 hover:text-white"
                      : "text-ink-500 hover:text-ink-900",
                  )}
                >
                  Testar grátis
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4. Tour Interativo da Plataforma */}
      <section id="plataforma" className="border-y border-ink-100 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <p className="text-[13px] font-semibold text-way-700">Tour pela operação</p>
              <h2 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-bold tracking-[-0.02em] text-ink-900 [text-wrap:balance]">
                Explore nossa plataforma com um tour prático
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Módulos do tour"
              className="flex flex-wrap gap-1.5 rounded-xl bg-ink-50 p-1.5"
            >
              {(
                [
                  { id: "pdv", label: "PDV Rápido" },
                  { id: "estoque", label: "XML & Estoque" },
                  { id: "fiscal", label: "Fiscal & NCM" },
                  { id: "financeiro", label: "Financeiro" },
                ] as { id: TourModuloId; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={moduloAtivo === tab.id}
                  onClick={() => setModuloAtivo(tab.id)}
                  className={cn(
                    "min-h-[38px] rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold transition whitespace-nowrap cursor-pointer",
                    moduloAtivo === tab.id
                      ? "bg-[#1C2430] text-white"
                      : "text-ink-600 hover:text-ink-900",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-8 rounded-2xl border border-ink-100 bg-[#f8fafc] p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
            <div className="space-y-4 lg:col-span-7">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-way-50 text-way-700">
                  <Icon name={tour.icone} className="size-5" />
                </span>
                <div>
                  <h3 className="text-lg font-bold text-ink-900">{tour.titulo}</h3>
                  <p className="text-[13px] text-ink-500">{tour.objetivo}</p>
                </div>
              </div>

              <ol className="space-y-3 pt-2">
                {tour.fluxo.map((passo, idx) => (
                  <li
                    key={passo}
                    className="flex items-start gap-3 rounded-xl border border-ink-100 bg-white px-4 py-3 text-[13.5px] text-ink-700"
                  >
                    <span className="tabular font-mono text-[12px] font-bold text-way-700">
                      0{idx + 1}.
                    </span>
                    <span>{passo}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-5 rounded-xl border border-ink-100 bg-white p-6 lg:col-span-5">
              <div>
                <p className="text-[12px] font-semibold text-way-700">Resultado operacional</p>
                <p className="mt-1 text-base font-bold text-ink-900">{tour.resultado}</p>
              </div>
              <div className="border-t border-ink-100 pt-4">
                <p className="text-[12px] text-ink-400">Capacidade do módulo</p>
                <p className="tabular mt-1 text-[13.5px] font-semibold text-ink-800">
                  {tour.metrica}
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <Button
                  className="min-h-[42px] flex-1 cursor-pointer"
                  onClick={() => focarAcesso("criar")}
                  icone="seta"
                >
                  Criar empresa agora
                </Button>
                {temDemo && (
                  <Button
                    variante="secundario"
                    className="min-h-[42px] cursor-pointer"
                    onClick={() => {
                      set("email", DEMO.email);
                      set("senha", DEMO.senha);
                      focarAcesso("entrar");
                    }}
                  >
                    Usar conta demo
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Segmentos e Conversão Final */}
      <section id="segmentos" className="bg-[#1C2430] text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/15 pb-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-[13px] font-semibold text-[#66CB66]">Estrutura pronta para crescer</p>
              <h2 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-bold tracking-[-0.02em] [text-wrap:balance]">
                Do MEI ao varejo com múltiplas lojas
              </h2>
            </div>
            <button
              type="button"
              onClick={() => focarAcesso("entrar")}
              className="min-h-[44px] rounded-lg bg-[#66CB66] px-5 py-2.5 text-[13px] font-bold text-[#1C2430] transition-colors hover:bg-[#57ba57] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ir para o acesso do sistema
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {SEGMENTOS.map((seg) => (
              <div
                key={seg.titulo}
                className="rounded-2xl border border-white/15 bg-[#2B3A54]/60 p-6 space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <Icon name={seg.icone} className="size-5 text-[#66CB66] shrink-0" />
                  <h3 className="text-base font-bold text-white">{seg.titulo}</h3>
                </div>
                <p className="text-[13.5px] leading-relaxed text-slate-300">{seg.texto}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Rodapé Silencioso */}
      <footer className="border-t border-ink-100 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-[12px] text-ink-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-ink-800">
            <span>NKWAY ERP &amp; PDV</span>
            <span aria-hidden="true">·</span>
            <span className="font-normal text-ink-400">Next.js + PostgreSQL multiempresa</span>
          </div>
          <p className="leading-relaxed text-ink-400">
            Dados por empresa com isolamento no Postgres. A emissão fiscal em homologação requer
            certificado A1 homologado para valor jurídico.
          </p>
        </div>
      </footer>
    </div>
  );
}
