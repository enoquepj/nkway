"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Campo, Icon, Input, Select, cn } from "@/components/ui";
import { cadastrar, entrar } from "@/server/acoes/auth";
import {
  PLANOS_CFG,
  UFS,
  mascaraDocumento,
  moeda,
  planoById,
  soDigitos,
} from "@/lib/dominio";

type Aba = "entrar" | "criar";
type TourModuloId = "pdv" | "fiscal" | "app" | "financeiro";
type SetorAtendimentoId = "vendas" | "suporte" | "fiscal";

const DEMO = { email: "demo@nkway.com.br", senha: "nkway123" };
const WHATSAPP_NUMERO = "5571993873167";
const WHATSAPP_EXIBICAO = "(71) 99387-3167";

const SOLUCOES_GRADE = [
  {
    id: "pdv" as TourModuloId,
    numero: "01.",
    titulo: "Frente de Caixa e PDV",
    subtitulo: "Operação rápida de balcão no teclado e app Android",
    descricao:
      "Atenda com atalhos diretos, receba em múltiplas formas de pagamento, gere DAV com validade e imprima cupom térmico de 80 mm.",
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
    id: "fiscal" as TourModuloId,
    numero: "02.",
    titulo: "Emissão Fiscal e Contingência",
    subtitulo: "NFC-e, NF-e, MDF-e e captura automática de DF-e",
    descricao:
      "Emita notas de balcão e operações interestaduais com pré-validação tributária antes de enviar à SEFAZ e fila automática de contingência.",
    itens: [
      "NFC-e (65), NF-e (55) e MDF-e com DAMDFE",
      "Entrada por XML e chave de 44 dígitos",
      "Regras por MEI, Simples Nacional e Presumido",
    ],
    span: "lg:col-span-5",
    destaque: false,
  },
  {
    id: "app" as TourModuloId,
    numero: "03.",
    titulo: "App Android NKWAY (nkway-App)",
    subtitulo: "PDV de mão integrado ao mesmo PostgreSQL do sistema",
    descricao:
      "Venda pelo celular com leitor de código de barras na câmera, catálogo em SQLite offline, Pix com QR Code da empresa e controle de caixa.",
    itens: [
      "Leitura de código de barras pela câmera",
      "Fila offline com sincronização segura via HTTPS",
      "Abertura, fechamento de caixa e recibo no celular",
    ],
    span: "lg:col-span-5",
    destaque: false,
  },
  {
    id: "financeiro" as TourModuloId,
    numero: "04.",
    titulo: "Reforma Tributária 2027 e Financeiro",
    subtitulo: "Estrutura pronta para IBS/CBS, custo médio e contas",
    descricao:
      "Mantenha NCM, CEST, CFOP e alíquotas de IBS e CBS em perfis centralizados enquanto acompanha kardex, margem e contas a pagar/receber.",
    itens: [
      "Perfis fiscais com campos de IBS e CBS (2026–2033)",
      "Transparência tributária (Lei 12.741) por item",
      "Kardex, custo médio ponderado e baixa de títulos",
      "Isolamento completo por CNPJ e multiempresa",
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
    objetivo: "Registrar vendas no balcão em segundos, com teclado ágil e conferência de caixa.",
    fluxo: [
      "Leia o código de barras ou busque o produto por SKU numérico e nome.",
      "Aplique desconto no total ou divida entre dinheiro, Pix, débito e crédito.",
      "Finalize em F10 para emitir o cupom 80 mm, DAV ou enviar a NFC-e.",
    ],
    resultado: "Fila de caixa ágil e conferência cega na troca de turno.",
    metrica: "Integrado ao estoque, ao financeiro e ao app Android",
  },
  fiscal: {
    titulo: "Emissão Fiscal e Reforma Tributária 2027",
    icone: "documento",
    objetivo: "Emitir documentos fiscais sem rejeição e atravessar a transição IBS/CBS sem retrabalho.",
    fluxo: [
      "Configure série, certificado A1 e regime tributário (MEI, Simples ou Presumido).",
      "Padronize NCM, CEST, CFOP e as alíquotas de IBS e CBS em perfis por grupo de produtos.",
      "Transmita NFC-e, NF-e ou MDF-e com pré-auditoria e fila de contingência se a SEFAZ oscilar.",
    ],
    resultado: "Menos notas rejeitadas e base fiscal preparada para a virada de 2027.",
    metrica: "Cronograma tributário acompanhado de 2026 a 2033",
  },
  app: {
    titulo: "PDV de Mão no App Android (nkway-App)",
    icone: "raio",
    objetivo: "Levar o catálogo, a leitura de código de barras e a venda em Pix para qualquer lugar da loja.",
    fluxo: [
      "Entre com a mesma conta do sistema web ou crie sua empresa direto pelo celular.",
      "Escaneie produtos com a câmera, monte o carrinho e gere o QR Code Pix da empresa.",
      "Continue vendendo mesmo sem internet: o app sincroniza a fila ao reconectar.",
    ],
    resultado: "Atendimento móvel no salão ou entrega usando o mesmo estoque do balcão.",
    metrica: "Token seguro via HTTPS sem expor banco ou certificado no aparelho",
  },
  financeiro: {
    titulo: "XML de Compra, Estoque e Financeiro",
    icone: "carteira",
    objetivo: "Transformar cada nota de fornecedor em estoque, custo médio e contas a pagar.",
    fluxo: [
      "Importe o XML da NF-e de compra ou consulte pela chave de 44 dígitos.",
      "Revise custo unitário, markup e margem com atualização automática no kardex.",
      "Acompanhe baixas parciais ou totais, fluxo de caixa e relatórios em CSV.",
    ],
    resultado: "Margem real protegida e fim das planilhas paralelas.",
    metrica: "Custo médio ponderado e histórico auditável por usuário",
  },
};

const CRONOGRAMA_REFORMA = [
  {
    fase: "2026",
    titulo: "Alíquotas de teste no documento",
    texto:
      "Validação inicial das alíquotas de referência de IBS e CBS com destaque informativo e cálculo estimado pela Lei 12.741.",
  },
  {
    fase: "2027",
    titulo: "Entrada efetiva da CBS e ajustes por NCM",
    texto:
      "Início da substituição de PIS/COFINS pela CBS federal, exigindo cadastros com NCM, CEST e perfis tributários atualizados em lote.",
  },
  {
    fase: "2029–2033",
    titulo: "Transição gradual do ICMS e ISS para o IBS",
    texto:
      "Redução progressiva dos tributos antigos e consolidação do IBS estadual/municipal sem precisar recadastrar seus produtos.",
  },
];

const RECURSOS_APP = [
  "Leitor de código de barras nativo usando a câmera do Android",
  "Catálogo e fila de vendas armazenados localmente (SQLite offline)",
  "Recebimento em dinheiro com troco, cartão e Pix com QR Code da empresa",
  "Abertura, conferência e fechamento de caixa sincronizados em tempo real",
  "Acesso direto às telas completas do NKWAY web dentro da mesma sessão",
];

const ATENDIMENTO_SETORES: Record<
  SetorAtendimentoId,
  {
    rotulo: string;
    tag: string;
    descricao: string;
    topicos: { id: string; pergunta: string; resposta: string; sugerirCadastro?: boolean }[];
  }
> = {
  vendas: {
    rotulo: "Vendas e Planos",
    tag: "VENDAS",
    descricao: "Teste grátis de 14 dias, escolha de plano, multiempresa e App Android.",
    topicos: [
      {
        id: "trial",
        pergunta: "Como funciona o teste grátis de 14 dias?",
        resposta:
          "Ao clicar em Criar empresa, sua loja inicia automaticamente com 14 dias livres no plano ME / Simples (emissão fiscal, XML, financeiro e relatórios) sem precisar cadastrar cartão.",
        sugerirCadastro: true,
      },
      {
        id: "planos",
        pergunta: "Qual plano escolher entre MEI, ME/Simples, Loja+ e App?",
        resposta:
          "O MEI Start é gratuito até 300 produtos. Para NFC-e/NF-e e XML, indicamos o ME / Simples (R$ 49,90/mês). Para várias lojas e DF-e automático, escolha o Loja+ (R$ 99,90/mês). Para vender no celular Android, use o plano NKWAY Vendas (R$ 59,90/mês).",
      },
      {
        id: "implantacao",
        pergunta: "Quero ajuda para migrar minha loja ou tirar dúvidas comerciais",
        resposta:
          "Nossa equipe comercial atende pelo WhatsApp (71) 99387-3167 e ajuda a escolher o plano e importar seus produtos via planilha ou XML de compra.",
      },
    ],
  },
  suporte: {
    rotulo: "Suporte Técnico",
    tag: "SUPORTE",
    descricao: "Acesso ao sistema, PDV, estoque, XML de fornecedor e App Android.",
    topicos: [
      {
        id: "app",
        pergunta: "Como conectar o App Android (nkway-App) à minha empresa?",
        resposta:
          "Basta usar o mesmo e-mail e senha cadastrados aqui no portal web. O catálogo sincroniza automaticamente via HTTPS e o app continua vendendo mesmo se a internet oscilar.",
      },
      {
        id: "xml",
        pergunta: "Como dar entrada no estoque usando XML da nota de compra?",
        resposta:
          "Dentro do sistema, acesse Entradas e importe o arquivo XML ou digite a chave de 44 dígitos. Os itens atualizam saldo, custo médio ponderado e lançam o contas a pagar.",
      },
      {
        id: "chamado",
        pergunta: "Estou com erro de acesso ou dúvida operacional na loja",
        resposta:
          "Informe o nome da sua empresa e descreva o que aconteceu abaixo para enviar o resumo direto ao suporte técnico no WhatsApp (71) 99387-3167.",
      },
    ],
  },
  fiscal: {
    rotulo: "Fiscal & Reforma 2027",
    tag: "FISCAL",
    descricao: "Certificado A1, NFC-e/NF-e, MDF-e e adequação para IBS/CBS 2027.",
    topicos: [
      {
        id: "reforma2027",
        pergunta: "O NKWAY já atende à Reforma Tributária de 2027?",
        resposta:
          "Sim. O cadastro tributário já traz campos de IBS e CBS e perfis fiscais reutilizáveis por NCM, CEST e CFOP, preparando a empresa da fase de testes (2026) até a entrada efetiva em 2027 e transição 2029–2033.",
      },
      {
        id: "certificado",
        pergunta: "O que preciso para emitir NFC-e e NF-e com validade jurídica?",
        resposta:
          "Você precisa de CNPJ ativo, inscrição estadual regular na SEFAZ do seu estado, CSC (para NFC-e) e certificado digital modelo A1 (.pfx) configurado na empresa.",
      },
      {
        id: "rejeicao",
        pergunta: "Preciso de apoio com NCM, CFOP ou contingência SEFAZ",
        resposta:
          "Selecione este tópico e envie os detalhes abaixo para falar direto com o atendimento fiscal pelo WhatsApp (71) 99387-3167.",
      },
    ],
  },
};

const SEGMENTOS = [
  {
    titulo: "Mercados e Mercearias",
    icone: "caixa",
    texto:
      "Comece com catálogo inicial pronto, leitor de código de barras no balcão ou celular e fechamento rápido por operador.",
  },
  {
    titulo: "Autopeças, Lojas e Materiais",
    icone: "etiqueta",
    texto:
      "Controle milhares de itens por código interno, markup instantâneo, entrada por XML e conferência ágil de NCM e CEST.",
  },
  {
    titulo: "Distribuidoras e Frotas Próprias",
    icone: "caminhoes",
    texto:
      "Emita NF-e de saída e MDF-e com DAMDFE, controle títulos a receber e acompanhe múltiplas filiais no mesmo painel.",
  },
];

function IconeWhatsApp({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.6-5.2A8.5 8.5 0 1 1 21 11.5Z" />
      <path d="M9.5 8.8c.2-.4.4-.4.7-.4h.5c.2 0 .4.1.5.4l.7 1.6c.1.2.1.5-.1.7l-.5.6c.5.9 1.2 1.6 2.1 2.1l.6-.5c.2-.2.5-.2.7-.1l1.6.7c.3.1.4.3.4.5v.5c0 .3 0 .5-.4.7-.6.3-1.8.4-3.3-.3-1.5-.7-2.8-2-3.5-3.5-.7-1.5-.6-2.7-.3-3.3Z" />
    </svg>
  );
}

export function LoginView({ temDemo }: { temDemo: boolean }) {
  const router = useRouter();
  const [aba, setAba] = useState<Aba>("entrar");
  const [moduloAtivo, setModuloAtivo] = useState<TourModuloId>("pdv");
  const [setorAtivo, setSetorAtivo] = useState<SetorAtendimentoId>("vendas");
  const [topicoIdx, setTopicoIdx] = useState(0);
  const [contatoNome, setContatoNome] = useState("");
  const [contatoMensagem, setContatoMensagem] = useState("");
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
  const planoApp = planoById("app");
  const planoTeste = PLANOS_CFG[1] ?? PLANOS_CFG[0];
  const todosPlanos = [...PLANOS_CFG, planoApp];

  const setorAtual = ATENDIMENTO_SETORES[setorAtivo];
  const topicoAtual = setorAtual.topicos[topicoIdx] ?? setorAtual.topicos[0];
  const resumoWhatsApp = [
    "Olá, equipe NKWAY!",
    `Setor: ${setorAtual.rotulo} [${setorAtual.tag}]`,
    `Assunto: ${topicoAtual.pergunta}`,
    contatoNome.trim() ? `Nome / Empresa: ${contatoNome.trim()}` : null,
    contatoMensagem.trim() ? `Detalhes: ${contatoMensagem.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const whatsappHref = `https://wa.me/${WHATSAPP_NUMERO}?text=${encodeURIComponent(resumoWhatsApp)}`;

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
            className="hidden md:flex items-center gap-6 text-[13.5px] font-medium text-ink-600"
          >
            <a
              href="#solucoes"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Soluções
            </a>
            <a
              href="#fiscal-reforma"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Fiscal 2027
            </a>
            <a
              href="#app-android"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              App Android
            </a>
            <a
              href="#planos"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Planos
            </a>
            <a
              href="#atendimento"
              className="hover:text-ink-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              WhatsApp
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
              ERP Web + App Android · PDV, Emissão Fiscal e Reforma Tributária 2027
            </p>

            <h1 className="max-w-2xl text-[clamp(2rem,3.6vw,3.15rem)] font-bold leading-[1.08] tracking-[-0.025em] [text-wrap:balance]">
              Gestão completa do balcão ao fiscal,{" "}
              <span className="text-[#66CB66]">pronta para a virada de 2027.</span>
            </h1>

            <p className="max-w-xl text-[15px] leading-relaxed text-slate-300">
              Conecte PDV rápido, app Android com leitor de código de barras, entrada por XML da
              SEFAZ, custo médio, financeiro e emissor de NFC-e, NF-e e MDF-e já estruturado para
              IBS e CBS.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => focarAcesso("criar")}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#66CB66] px-5 py-2.5 text-[13.5px] font-bold text-[#1C2430] transition-colors hover:bg-[#57ba57] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Testar 14 dias grátis</span>
                <Icon name="seta" className="size-4" />
              </button>
              <a
                href="#atendimento"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-[13.5px] font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <IconeWhatsApp className="size-4 text-[#66CB66]" />
                <span>Falar no WhatsApp</span>
              </a>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-white/15 pt-6 sm:grid-cols-3">
              <div>
                <div className="tabular text-lg font-bold text-white">14 dias livres</div>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-300">
                  Teste completo no plano {planoTeste.nome} sem cadastrar cartão.
                </p>
              </div>
              <div>
                <div className="tabular text-lg font-bold text-white">NFC-e · NF-e · MDF-e</div>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-300">
                  Emissão com pré-auditoria e campos de IBS/CBS para 2027.
                </p>
              </div>
              <div>
                <div className="tabular text-lg font-bold text-white">App Android</div>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-300">
                  PDV no celular (nkway-App) com câmera e venda offline.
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
                    {aba === "entrar" ? "Entrar na plataforma" : "Criar empresa · 14 dias grátis"}
                  </h2>
                  <p className="text-[12px] text-ink-400">
                    {aba === "entrar"
                      ? "Mesmo acesso para o sistema web e app Android."
                      : `Comece agora no teste de 14 dias do plano ${planoTeste.nome}.`}
                  </p>
                </div>
              </div>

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
                    Teste grátis de 14 dias no plano{" "}
                    <b className="text-ink-700">{planoTeste.nome}</b> com fiscal, XML e financeiro
                    liberados. Depois você escolhe o plano ideal.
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
                    : "Ativar 14 dias grátis"}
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
            Tudo o que sua loja precisa do balcão ao fisco
          </h2>
          <p className="text-[14.5px] leading-relaxed text-ink-500">
            Cada módulo conversa com o estoque, o financeiro, o aplicativo Android e o emissor fiscal
            em tempo real no mesmo banco de dados.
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
                <h3
                  className={cn(
                    "text-lg font-bold tracking-tight",
                    item.destaque ? "text-white" : "text-ink-900",
                  )}
                >
                  {item.numero} {item.titulo}
                </h3>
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
                    "inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer whitespace-nowrap",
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
                    "text-[12.5px] font-medium cursor-pointer whitespace-nowrap",
                    item.destaque
                      ? "text-slate-300 hover:text-white"
                      : "text-ink-500 hover:text-ink-900",
                  )}
                >
                  Testar 14 dias grátis
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4. Emissão Fiscal & Reforma Tributária 2027 */}
      <section id="fiscal-reforma" className="border-y border-ink-100 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
            <div className="space-y-5 lg:col-span-6">
              <p className="text-[13px] font-semibold text-way-700">
                Conformidade SEFAZ e transição IBS / CBS
              </p>
              <h2 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-bold tracking-[-0.02em] text-ink-900 [text-wrap:balance]">
                Emissão fiscal segura hoje e preparada para a Reforma Tributária de 2027
              </h2>
              <p className="text-[14.5px] leading-relaxed text-ink-500">
                Com a virada tributária entre 2026 e 2027, a entrada da CBS e a transição para o IBS
                exigem cadastros limpos por NCM, CEST e CFOP. No NKWAY, você parametriza regras em
                perfis tributários reutilizáveis sem parar a operação nem editar produto por produto.
              </p>

              <div className="grid grid-cols-1 gap-4 border-t border-ink-100 pt-5 sm:grid-cols-2">
                <div className="space-y-1">
                  <h3 className="text-[14px] font-bold text-ink-900">Emissão completa</h3>
                  <p className="text-[13px] leading-relaxed text-ink-500">
                    NFC-e no balcão, NF-e modelo 55, MDF-e com DAMDFE para carga própria e DF-e para
                    capturar notas emitidas contra o seu CNPJ.
                  </p>
                </div>
                <div className="space-y-1">
                  <h3 className="text-[14px] font-bold text-ink-900">Auditoria pré-envio</h3>
                  <p className="text-[13px] leading-relaxed text-ink-500">
                    Validação de chave de 44 dígitos, CST/CSOSN, numeração por série, certificado A1 e
                    contingência automática quando a SEFAZ oscila.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-ink-100 bg-[#f8fafc] p-6 lg:col-span-6">
              <div className="mb-4 flex items-center justify-between gap-3 border-b border-ink-100 pb-3">
                <h3 className="text-base font-bold text-ink-900">
                  Cronograma da Reforma Tributária no NKWAY
                </h3>
                <span className="tabular text-[12px] font-semibold text-way-700">2026 → 2033</span>
              </div>

              <ol className="divide-y divide-ink-100">
                {CRONOGRAMA_REFORMA.map((etapa) => (
                  <li
                    key={etapa.fase}
                    className="grid grid-cols-1 gap-2 py-4 first:pt-1 last:pb-1 sm:grid-cols-12 sm:gap-4"
                  >
                    <div className="tabular font-mono text-[13px] font-bold text-[#1C2430] sm:col-span-3">
                      {etapa.fase}
                    </div>
                    <div className="space-y-1 sm:col-span-9">
                      <p className="text-[13.5px] font-bold text-ink-900">{etapa.titulo}</p>
                      <p className="text-[13px] leading-relaxed text-ink-500">{etapa.texto}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* 5. App Android NKWAY (nkway-App) */}
      <section id="app-android" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid grid-cols-1 gap-10 rounded-2xl border border-[#2B3A54] bg-[#1C2430] p-6 text-white sm:p-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-7">
            <p className="text-[13px] font-semibold text-[#66CB66]">
              Aplicativo Android · Repositório nkway-App (br.com.nkway.app)
            </p>
            <h2 className="text-[clamp(1.6rem,2.5vw,2.2rem)] font-bold tracking-[-0.02em] [text-wrap:balance]">
              PDV de mão no Android conectado direto ao seu servidor NKWAY
            </h2>
            <p className="text-[14.5px] leading-relaxed text-slate-300">
              Para quem atende no corredor da loja, na entrega ou no balcão sem PC por perto: o
              aplicativo trabalha com catálogo offline no aparelho e envia vendas, caixa e cobranças
              Pix por conexão segura ao mesmo banco PostgreSQL do ERP web.
            </p>

            <ul className="space-y-2.5 text-[13.5px] text-slate-200">
              {RECURSOS_APP.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Icon
                    name="check"
                    className="mt-0.5 size-4 shrink-0 text-[#66CB66]"
                    strokeWidth={2.4}
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => focarAcesso("criar")}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#66CB66] px-5 py-2 text-[13px] font-bold text-[#1C2430] transition-colors hover:bg-[#57ba57] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Criar conta para usar no App</span>
                <Icon name="seta" className="size-4" />
              </button>
              <a
                href="#planos"
                className="inline-flex min-h-[42px] items-center rounded-lg border border-white/20 px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                Ver plano {planoApp.nome} ({moeda(planoApp.preco)}/mês)
              </a>
            </div>
          </div>

          {/* Prévia limpa do fluxo no App Android */}
          <div className="lg:col-span-5">
            <div className="mx-auto max-w-sm rounded-2xl border border-white/15 bg-[#2B3A54]/70 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/15 pb-3 text-[12px]">
                <span className="font-bold text-white">NKWAY Vendas · Android</span>
                <span className="font-mono text-[#66CB66]">SQLite + HTTPS</span>
              </div>

              <div className="space-y-2.5 text-[12.5px]">
                <div className="flex items-center justify-between text-slate-200">
                  <span>01. Leitura câmera / código EAN</span>
                  <span className="tabular font-mono text-white">7891000100103</span>
                </div>
                <div className="flex items-center justify-between text-slate-200">
                  <span>02. Carrinho e desconto no item</span>
                  <span className="tabular font-semibold text-white">3 itens · R$ 148,50</span>
                </div>
                <div className="flex items-center justify-between text-slate-200">
                  <span>03. Cobrança Pix QR Code / Cartão</span>
                  <span className="font-semibold text-[#66CB66]">Recibo pronto</span>
                </div>
                <div className="flex items-center justify-between border-t border-white/15 pt-3 text-slate-300">
                  <span>Sincronização com o ERP web</span>
                  <span className="tabular font-mono text-white">/api/mobile/*</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Planos e Teste Grátis de 14 Dias */}
      <section id="planos" className="border-y border-ink-100 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <p className="text-[13px] font-semibold text-way-700">
                Planos transparentes · 14 dias grátis para começar
              </p>
              <h2 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-bold tracking-[-0.02em] text-ink-900 [text-wrap:balance]">
                Comece grátis por 14 dias e escolha o plano no seu ritmo
              </h2>
              <p className="text-[14.5px] leading-relaxed text-ink-500">
                Ao criar sua empresa, você ganha <b className="text-ink-800">14 dias livres</b> no
                plano <b className="text-ink-800">{planoTeste.nome}</b> para testar emissão fiscal,
                XML e financeiro sem compromisso. Depois, continue no plano gratuito MEI ou evolua
                conforme a loja crescer.
              </p>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            {todosPlanos.map((plano) => {
              const ehTrial = plano.id === "me";
              const ehApp = plano.id === "app";
              const ehGratis = plano.preco === 0;

              return (
                <article
                  key={plano.id}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl border p-6 transition-colors",
                    ehTrial
                      ? "border-[#2B3A54] bg-[#1C2430] text-white"
                      : "border-ink-100 bg-[#f8fafc] text-ink-900",
                  )}
                >
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <p
                        className={cn(
                          "text-[12px] font-semibold",
                          ehTrial ? "text-[#66CB66]" : "text-way-700",
                        )}
                      >
                        {ehTrial
                          ? "14 dias grátis ao cadastrar"
                          : ehApp
                            ? "Aplicativo Android (nkway-App)"
                            : ehGratis
                              ? "Plano gratuito permanente"
                              : "Multiloja e alto volume"}
                      </p>
                      <h3
                        className={cn(
                          "text-lg font-bold tracking-tight",
                          ehTrial ? "text-white" : "text-ink-900",
                        )}
                      >
                        {plano.nome}
                      </h3>
                    </div>

                    <div className="border-y border-current/10 py-3">
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className={cn(
                            "tabular text-2xl font-extrabold tracking-tight",
                            ehTrial ? "text-white" : "text-ink-900",
                          )}
                        >
                          {ehGratis ? "R$ 0" : moeda(plano.preco)}
                        </span>
                        <span
                          className={cn(
                            "text-[12px]",
                            ehTrial ? "text-slate-300" : "text-ink-500",
                          )}
                        >
                          {ehGratis ? "/ para sempre" : "/ mês"}
                        </span>
                      </div>
                      <p
                        className={cn(
                          "tabular mt-1 text-[12px]",
                          ehTrial ? "text-slate-300" : "text-ink-500",
                        )}
                      >
                        Até {plano.limiteProdutos.toLocaleString("pt-BR")} produtos ·{" "}
                        {plano.limiteUsuarios}{" "}
                        {plano.limiteUsuarios === 1 ? "usuário" : "usuários"}
                      </p>
                    </div>

                    <ul
                      className={cn(
                        "space-y-2 text-[12.5px]",
                        ehTrial ? "text-slate-200" : "text-ink-700",
                      )}
                    >
                      {plano.recursos.map((recurso) => (
                        <li key={recurso} className="flex items-start gap-2">
                          <Icon
                            name="check"
                            className={cn(
                              "mt-0.5 size-3.5 shrink-0",
                              ehTrial ? "text-[#66CB66]" : "text-way-600",
                            )}
                            strokeWidth={2.4}
                          />
                          <span>{recurso}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => focarAcesso("criar")}
                    className={cn(
                      "mt-6 min-h-[42px] w-full rounded-lg px-4 py-2 text-[13px] font-bold transition-colors whitespace-nowrap cursor-pointer",
                      ehTrial
                        ? "bg-[#66CB66] text-[#1C2430] hover:bg-[#57ba57]"
                        : "bg-[#1C2430] text-white hover:bg-[#2B3A54]",
                    )}
                  >
                    {ehTrial ? "Iniciar 14 dias grátis" : "Começar teste grátis"}
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 7. Tour Interativo da Plataforma */}
      <section id="plataforma" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <p className="text-[13px] font-semibold text-way-700">Tour pela operação</p>
            <h2 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-bold tracking-[-0.02em] text-ink-900 [text-wrap:balance]">
              Explore cada módulo antes mesmo de entrar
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
                { id: "fiscal", label: "Fiscal & 2027" },
                { id: "app", label: "App Android" },
                { id: "financeiro", label: "XML & Financeiro" },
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

        <div className="mt-8 grid grid-cols-1 gap-8 rounded-2xl border border-ink-100 bg-white p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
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
                  className="flex items-start gap-3 rounded-xl border border-ink-100 bg-[#f8fafc] px-4 py-3 text-[13.5px] text-ink-700"
                >
                  <span className="tabular font-mono text-[12px] font-bold text-way-700">
                    0{idx + 1}.
                  </span>
                  <span>{passo}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="space-y-5 rounded-xl border border-ink-100 bg-[#f8fafc] p-6 lg:col-span-5">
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
                Testar 14 dias grátis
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
      </section>

      {/* 8. Central de Atendimento & Triagem WhatsApp (Vendas, Suporte e Fiscal) */}
      <section id="atendimento" className="border-t border-ink-100 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
            <div className="space-y-4 lg:col-span-5">
              <p className="text-[13px] font-semibold text-way-700">
                Central de contato · WhatsApp {WHATSAPP_EXIBICAO}
              </p>
              <h2 className="text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold tracking-[-0.02em] text-ink-900 [text-wrap:balance]">
                Atendimento automático imediato e envio direto para o WhatsApp
              </h2>
              <p className="text-[14.5px] leading-relaxed text-ink-500">
                Escolha abaixo se precisa de <b>Vendas</b>, <b>Suporte</b> ou <b>Fiscal 2027</b>. O
                assistente de triagem responde às principais dúvidas na hora e, se preferir falar
                conosco, já envia o resumo organizado para o nosso WhatsApp.
              </p>

              <div className="space-y-2 border-t border-ink-100 pt-4 text-[13px] text-ink-600">
                <p className="font-semibold text-ink-900">Como funciona em 3 passos:</p>
                <p>01. Selecione o setor e a dúvida mais próxima.</p>
                <p>02. Leia a resposta imediata sem precisar esperar fila.</p>
                <p>03. Clique para continuar no WhatsApp já com seu assunto identificado.</p>
              </div>
            </div>

            <div className="rounded-2xl border border-ink-100 bg-[#f8fafc] p-6 lg:col-span-7">
              <div
                role="tablist"
                aria-label="Setores da central de atendimento"
                className="grid grid-cols-1 gap-2 rounded-xl bg-white p-1.5 border border-ink-100 sm:grid-cols-3"
              >
                {(["vendas", "suporte", "fiscal"] as SetorAtendimentoId[]).map((setorId) => {
                  const s = ATENDIMENTO_SETORES[setorId];
                  const ativo = setorAtivo === setorId;
                  return (
                    <button
                      key={setorId}
                      type="button"
                      role="tab"
                      aria-selected={ativo}
                      onClick={() => {
                        setSetorAtivo(setorId);
                        setTopicoIdx(0);
                      }}
                      className={cn(
                        "min-h-[40px] rounded-lg px-3 py-2 text-[12.5px] font-semibold transition whitespace-nowrap cursor-pointer",
                        ativo
                          ? "bg-[#1C2430] text-white"
                          : "text-ink-600 hover:bg-ink-50 hover:text-ink-900",
                      )}
                    >
                      {s.rotulo}
                    </button>
                  );
                })}
              </div>

              <p className="mt-4 text-[12.5px] text-ink-500">{setorAtual.descricao}</p>

              {/* Perguntas rápidas do atendente de triagem */}
              <div className="mt-3 space-y-2">
                {setorAtual.topicos.map((topico, idx) => {
                  const selecionado = topicoIdx === idx;
                  return (
                    <button
                      key={topico.id}
                      type="button"
                      onClick={() => setTopicoIdx(idx)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-[13px] font-medium transition cursor-pointer",
                        selecionado
                          ? "border-[#1C2430] bg-white text-ink-900"
                          : "border-ink-100 bg-white/70 text-ink-600 hover:border-ink-300",
                      )}
                    >
                      <span>{topico.pergunta}</span>
                      <Icon
                        name="seta"
                        className={cn(
                          "size-4 shrink-0 transition-transform",
                          selecionado ? "text-way-700" : "text-ink-300",
                        )}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Resposta automática instantânea do primeiro contato */}
              <div className="mt-4 rounded-xl border border-ink-100 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-bold text-way-700">
                    Resposta automática · {setorAtual.rotulo}
                  </span>
                  <span className="font-mono text-ink-400">#{setorAtual.tag}</span>
                </div>
                <p className="text-[13.5px] leading-relaxed text-ink-700">{topicoAtual.resposta}</p>
                {topicoAtual.sugerirCadastro && (
                  <div>
                    <button
                      type="button"
                      onClick={() => focarAcesso("criar")}
                      className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-way-700 hover:underline cursor-pointer"
                    >
                      <span>Criar minha empresa agora com 14 dias grátis</span>
                      <Icon name="seta" className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Dados opcionais + envio pronto para WhatsApp Business */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Campo rotulo="Seu nome ou empresa (opcional)">
                  <Input
                    valor={contatoNome}
                    aoMudar={setContatoNome}
                    placeholder="Ex.: Mercado Central"
                    className="min-h-[40px] bg-white"
                  />
                </Campo>
                <Campo rotulo="Mensagem adicional (opcional)">
                  <Input
                    valor={contatoMensagem}
                    aoMudar={setContatoMensagem}
                    placeholder="Ex.: Quero usar o App Android no caixa"
                    className="min-h-[40px] bg-white"
                  />
                </Campo>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-4">
                <span className="tabular text-[12px] text-ink-500">
                  WhatsApp único (Vendas e Suporte):{" "}
                  <b className="text-ink-800">{WHATSAPP_EXIBICAO}</b>
                </span>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#66CB66] px-5 py-2.5 text-[13px] font-bold text-[#1C2430] transition-colors hover:bg-[#57ba57] whitespace-nowrap shrink-0"
                >
                  <IconeWhatsApp className="size-4" />
                  <span>Continuar no WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 9. Segmentos e Conversão Final */}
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

      {/* 10. Rodapé Silencioso */}
      <footer className="border-t border-ink-100 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-[12px] text-ink-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-ink-800">
            <span>NKWAY ERP &amp; PDV</span>
            <span aria-hidden="true">·</span>
            <span className="font-normal text-ink-400">
              Web Next.js + App Android (nkway-App) · WhatsApp {WHATSAPP_EXIBICAO}
            </span>
          </div>
          <p className="leading-relaxed text-ink-400">
            Dados por empresa com isolamento no Postgres. A emissão fiscal com valor jurídico requer
            certificado A1 configurado na empresa.
          </p>
        </div>
      </footer>

      {/* Atalho discreto de WhatsApp para levar direto à triagem */}
      <a
        href="#atendimento"
        aria-label="Abrir central de atendimento WhatsApp"
        className="fixed bottom-4 right-4 z-20 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#2B3A54]/20 bg-[#1C2430] px-4 py-2 text-[12.5px] font-semibold text-white shadow-lg transition-colors hover:bg-[#2B3A54] whitespace-nowrap"
      >
        <IconeWhatsApp className="size-4 text-[#66CB66]" />
        <span>WhatsApp</span>
      </a>
    </div>
  );
}
