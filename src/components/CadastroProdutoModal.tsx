"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { validarGtin } from "@/lib/dominio";
import { FotoProdutoCampo } from "@/components/FotoProdutoCampo";
import { ConsultaNcm } from "@/components/ConsultaNcm";
import { ConsultaCest, type OrigemCest } from "@/components/ConsultaCest";
import { PerfilFiscalProduto } from "@/components/PerfilFiscalProduto";
import { PARAMETROS_TRIBUTARIOS_VAZIOS } from "@/lib/tributacao";
import { round2 } from "@/lib/dominio";
import type { ComplementoProdutoDto, PerfilFiscalResumoDto } from "@/server/dados";
import type { ProdutoInput } from "@/server/acoes/cadastros";

type Editando = ProdutoInput & { id?: string; imagemVersao?: string | null };

type Variavel = { id: string; cor: string; tamanho: string; nome: string; sku: string; gtin: string; estoque: number; preco: number };

const uid = () => Math.random().toString(36).slice(2, 9);

function gerarEan13(): string {
  const base = `200${String(Math.floor(Math.random() * 10_000_000_000)).padStart(9, "0")}`;
  let soma = 0;
  for (let i = 0; i < 12; i++) soma += Number(base[i]) * (i % 2 === 0 ? 1 : 3);
  const dv = (10 - (soma % 10)) % 10;
  return `20${base.slice(2, 12)}${dv}`;
}

const slugCurto = (v: string, n: number) =>
  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, n) || "X".repeat(n);

export function CadastroProdutoModal({
  aberto, editando, onChange, onFechar, onSalvar, onSalvarNovo, onCriarVariacoes, salvando, erro,
  podeFiscal, perfis, complementos, regime, markupSugerido, aoMudarMarkup,
}: {
  aberto: boolean;
  editando: Editando | null;
  onChange: (fn: (p: Editando) => Editando) => void;
  onFechar: () => void;
  onSalvar: () => void;
  onSalvarNovo: () => void;
  onCriarVariacoes: (variacoes: Variavel[]) => void;
  salvando: boolean;
  erro: string;
  podeFiscal: boolean;
  perfis: PerfilFiscalResumoDto[];
  complementos: Record<string, ComplementoProdutoDto>;
  regime: string;
  markupSugerido: string;
  aoMudarMarkup: (v: string) => void;
}) {
  const [aba, setAba] = useState<"venda" | "estoque" | "fiscal" | "pdv">("venda");
  const [cores, setCores] = useState<string[]>(["Azul Marinho", "Branco", "Preto"]);
  const [tamanhos, setTamanhos] = useState<string[]>(["P", "M", "G", "GG"]);
  const [corInput, setCorInput] = useState("");
  const [tamanhoInput, setTamanhoInput] = useState("");
  const [variacoes, setVariacoes] = useState<Variavel[]>([]);
  const [editandoVar, setEditandoVar] = useState<string | null>(null);
  const [fotoErro, setFotoErro] = useState("");

  useEffect(() => {
    if (aberto) { setAba("venda"); setVariacoes([]); }
  }, [aberto, editando?.id]);

  useEffect(() => {
    if (!aberto) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "F2") { ev.preventDefault(); onSalvar(); }
      else if (ev.key === "F3") { ev.preventDefault(); onSalvarNovo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aberto, onSalvar, onSalvarNovo]);

  useEffect(() => {
    if (!editando) return;
    const custo = Number(editando.custo) || 0;
    const margem = Number(markupSugerido.replace(",", ".")) || 0;
    if (custo > 0) {
      const preco = round2(custo * (1 + margem / 100));
      if (preco > 0 && preco !== Number(editando.preco)) onChange((p) => ({ ...p, preco }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editando?.custo, markupSugerido]);

  const totalGradeEstoque = variacoes.reduce((s, v) => s + (Number(v.estoque) || 0), 0);

  function gerarGrade() {
    if (!editando) return;
    const baseNome = editando.nome.trim() || "VARIAÇÃO";
    const baseSku = (editando.sku && !editando.sku.startsWith("Automático") ? editando.sku : "AUTO").slice(0, 20);
    const preco = Number(editando.preco) || 0;
    const geradas: Variavel[] = [];
    for (const cor of cores) for (const tamanho of tamanhos) {
      const nome = `${baseNome} · ${cor} · ${tamanho}`.toUpperCase();
      const sku = `${baseSku}-${slugCurto(cor, 3)}-${slugCurto(tamanho, 2)}`;
      geradas.push({ id: uid(), cor, tamanho, nome, sku, gtin: "", estoque: 0, preco });
    }
    setVariacoes(geradas);
  }

  const abas = [
    { id: "venda" as const, rotulo: "1. Venda e Preços" },
    { id: "estoque" as const, rotulo: "2. Estoque e Grade (Variações)" },
    { id: "fiscal" as const, rotulo: "3. Fiscal e Tributação" },
    { id: "pdv" as const, rotulo: "4. PDV e Balança" },
  ];

  if (!aberto || !editando) return null;

  const fotoSrc = editando.imagemProduto === null
    ? null
    : editando.imagemProduto
      ? `data:image/jpeg;base64,${editando.imagemProduto}`
      : editando.id && editando.imagemVersao
        ? `/api/mobile/produtos/${editando.id}/foto?v=${encodeURIComponent(editando.imagemVersao)}`
        : null;

  return (
    <div role="dialog" aria-modal="true" aria-label={editando.id ? "Editar produto" : "Novo produto"} className="fixed inset-0 z-[80] flex flex-col bg-ink-900/50">
      {/* Relatório de cima: breadcrumb + título */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-800 bg-[#0F1B14] px-4 py-2 text-white">
        <div className="flex items-center gap-3 text-[12px] text-ink-400">
          <span>Produtos</span>
          <span aria-hidden="true">›</span>
          <span className="font-semibold text-white">Cadastro de Produto</span>
          <span className="rounded bg-ink-800 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-emerald-300 ring-1 ring-inset ring-emerald-700">{editando.id ? "Editar produto" : "Novo Produto"}</span>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="rounded p-1.5 text-ink-400 transition hover:bg-ink-800 hover:text-white"><X className="size-5" /></button>
      </div>

      {/* Corpo rolável */}
      <div className="min-h-0 flex-1 overflow-y-auto bg-[#F7F8FA]">
        <div className="mx-auto max-w-6xl space-y-4 p-4">
          {(erro || fotoErro) && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12px] font-medium text-rose-700" role="alert">{erro || fotoErro}</p>}
          {/* Bloco superior: foto + identificação */}
          <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
            <div className="grid gap-4 sm:grid-cols-[112px_1fr]">
              <FotoProdutoCampo
                key={editando.id ?? "novo"}
                src={fotoSrc}
                ocupado={salvando}
                aoProcessar={() => undefined}
                aoMudar={(imagemProduto) => { setFotoErro(""); onChange((p) => ({ ...p, imagemProduto })); }}
                aoErro={setFotoErro}
              />
              <div className="grid gap-3">
                <label className="block text-[11.5px] font-semibold text-ink-700">
                  Nome / Descrição do Produto <span className="text-rose-600">*</span>
                  <input value={editando.nome} onChange={(e) => onChange((p) => ({ ...p, nome: e.target.value.toUpperCase() }))} placeholder="CAMISETA MASCULINA ALGODÃO PREMIUM AZUL MARINHO" className="mt-1 block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[14px] font-medium uppercase outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30" autoFocus />
                </label>
                <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr_auto]">
                  <label className="block text-[11.5px] font-semibold text-ink-700">
                    Código de Barras (GTIN/EAN)
                    <div className="mt-1 flex gap-1.5">
                      <input value={editando.gtin} onChange={(e) => onChange((p) => ({ ...p, gtin: e.target.value.replace(/\D/g, "").slice(0, 14) }))} inputMode="numeric" placeholder="7891234567890" className="block w-full rounded-lg border border-ink-200 px-3 py-2 font-mono text-[12.5px] outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30" />
                      <button type="button" onClick={() => onChange((p) => ({ ...p, gtin: gerarEan13() }))} className="shrink-0 rounded-lg border border-ink-200 bg-ink-50 px-2.5 text-[11px] font-bold text-ink-700 hover:bg-ink-100">Gerar Código</button>
                    </div>
                    <span className={`mt-0.5 block text-[10px] font-normal ${editando.gtin ? (validarGtin(editando.gtin) ? "text-emerald-600" : "text-amber-700") : "text-ink-400"}`}>{editando.gtin ? (validarGtin(editando.gtin) ? "GTIN válido" : "GTIN inválido") : "ou vazio = SEM GTIN"}</span>
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">
                    SKU / Código Interno
                    <input value={editando.id ? editando.sku : "Automático (numérico)"} disabled readOnly className="mt-1 block w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 font-mono text-[12.5px] text-ink-500 outline-none" />
                  </label>
                  <div className="flex flex-col justify-end pb-0.5">
                    <span className="block text-[11.5px] font-semibold text-ink-700">Status</span>
                    <label className="mt-1 inline-flex cursor-pointer items-center gap-2">
                      <button type="button" role="switch" aria-checked={editando.ativo} onClick={() => onChange((p) => ({ ...p, ativo: !p.ativo }))} className={`relative h-6 w-11 rounded-full transition ${editando.ativo ? "bg-emerald-600" : "bg-ink-300"}`}>
                        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${editando.ativo ? "left-[22px]" : "left-0.5"}`} />
                      </button>
                      <span className={`text-[12px] font-bold ${editando.ativo ? "text-emerald-700" : "text-ink-500"}`}>{editando.ativo ? "Ativo" : "Inativo"}</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Abas */}
          <div className="border-b border-ink-200 text-ink-500" role="tablist" aria-label="Seções do cadastro">
            <div className="flex flex-wrap gap-x-6">
              {abas.map((t) => (
                <button key={t.id} role="tab" aria-selected={aba === t.id} onClick={() => setAba(t.id)} className={`-mb-px border-b-2 px-1 py-2 text-[12.5px] font-semibold transition ${aba === t.id ? "border-emerald-700 text-emerald-800" : "border-transparent hover:text-ink-800"}`}>{t.rotulo}</button>
              ))}
            </div>
          </div>

          {/* Aba 1: Venda e Preços */}
          {aba === "venda" && (
            <div role="tabpanel" className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-[11.5px] font-semibold text-ink-700">Unidade de Medida
                  <select value={editando.unidade} onChange={(e) => onChange((p) => ({ ...p, unidade: e.target.value }))} className="mt-1 block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-600">
                    {["UN", "KG", "CX", "L", "M", "M2", "PC", "FD", "PAR"].map((u) => <option key={u} value={u}>{u}{u === "UN" ? " · Unidade" : u === "KG" ? " · Quilo" : u === "CX" ? " · Caixa" : ""}</option>)}
                  </select>
                </label>
                <label className="block text-[11.5px] font-semibold text-ink-700">Categoria
                  <input value={editando.categoria} onChange={(e) => onChange((p) => ({ ...p, categoria: e.target.value }))} placeholder="Mercearia" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] outline-none focus:border-emerald-600" />
                </label>
                <label className="block text-[11.5px] font-semibold text-ink-700">Marca / Fabricante
                  <input value={editando.marca} onChange={(e) => onChange((p) => ({ ...p, marca: e.target.value }))} placeholder="Linha Way" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] outline-none focus:border-emerald-600" />
                </label>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-sky-800">Calculadora de Margem e Preço (Cálculo Automático)</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="block text-[11.5px] font-semibold text-ink-700">Preço de Custo (R$)
                    <input inputMode="decimal" value={String(editando.custo).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, custo: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-sky-200 bg-white px-3 py-2 text-right tabular text-[14px] outline-none focus:border-emerald-600" />
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Margem de Lucro (%)
                    <div className="mt-1 flex items-stretch">
                      <input inputMode="decimal" value={markupSugerido} onChange={(e) => aoMudarMarkup(e.target.value)} className="block w-full rounded-l-lg border border-sky-200 bg-white px-3 py-2 text-right tabular text-[14px] outline-none focus:border-emerald-600" />
                      <span className="flex items-center rounded-r-lg border border-l-0 border-sky-200 bg-sky-100 px-3 text-[13px] font-bold text-sky-800">%</span>
                    </div>
                    <span className="mt-0.5 block text-[10px] font-normal text-ink-400">Margem calculada sobre o custo</span>
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Preço de Venda (R$)
                    <input inputMode="decimal" value={String(editando.preco).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, preco: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border-2 border-emerald-600/60 bg-white px-3 py-2 text-right tabular text-[15px] font-bold outline-none focus:border-emerald-700" />
                    <span className="mt-0.5 flex justify-between text-[10px] font-normal text-ink-500"><span>Lucro Bruto: R$ {round2((editando.preco - editando.custo)).toFixed(2).replace(".", ",")}</span><span>Markup: {editando.custo > 0 ? ((editando.preco - editando.custo) / editando.custo).toFixed(2).replace(".", ",") : "0,00"}×</span></span>
                  </label>
                </div>
              </div>
              <fieldset className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <legend className="px-1 text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Preço Promocional (Opcional)</legend>
                <div className="grid gap-3 sm:grid-cols-4">
                  <label className="block text-[11.5px] font-semibold text-ink-700">Preço de Oferta (R$)
                    <input inputMode="decimal" value={editando.precoPromo === null ? "" : String(editando.precoPromo).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, precoPromo: e.target.value.trim() === "" ? null : Number(e.target.value.replace(",", ".")) || null }))} placeholder="0,00" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular outline-none focus:border-emerald-600" />
                    {editando.precoPromo !== null && editando.precoPromo !== undefined && editando.preco > 0 && editando.precoPromo >= editando.preco && <span className="mt-0.5 block text-[10px] font-semibold text-amber-700">a oferta precisa ser menor que o preço normal</span>}
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Início da Promoção
                    <input type="date" value={editando.promocaoInicio ?? ""} onChange={(e) => onChange((p) => ({ ...p, promocaoInicio: e.target.value || null }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] outline-none focus:border-emerald-600" />
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Fim da Promoção
                    <input type="date" value={editando.promocaoFim ?? ""} onChange={(e) => onChange((p) => ({ ...p, promocaoFim: e.target.value || null }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] outline-none focus:border-emerald-600" />
                  </label>
                  <label className="flex items-center gap-2 self-end rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 text-[12px] font-semibold text-ink-700">
                    <input type="checkbox" checked={editando.destacarPromo === true} disabled={!(editando.precoPromo && editando.precoPromo > 0)} onChange={(e) => onChange((p) => ({ ...p, destacarPromo: e.target.checked }))} className="size-4 accent-emerald-700" />
                    Destacar no PDV / Frente de Caixa
                  </label>
                </div>
              </fieldset>
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Acesso Rápido Fiscal (Simplificado) <span className="ml-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold normal-case text-sky-700">Preenche impostos automaticamente</span></p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="block text-[11.5px] font-semibold text-ink-700">Grupo Tributário (Perfil Fiscal)
                    <select value={editando.perfilId ?? ""} onChange={(e) => onChange((p) => ({ ...p, perfilId: e.target.value || null }))} className="mt-1 block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-600">
                      <option value="">Selecionar perfil…</option>
                      {perfis.map((pf) => <option key={pf.id} value={pf.id}>{pf.nome}</option>)}
                    </select>
                  </label>
                  <ConsultaNcm valor={editando.ncm} aoMudar={(ncm) => onChange((p) => ({ ...p, ncm }))} podeAtualizar={podeFiscal} disabled={salvando} />
                  <ConsultaCest valor={editando.cest ?? ""} ncm={editando.ncm} aoMudar={(cest, origem: OrigemCest) => onChange((p) => ({ ...p, cest, cestOrigem: origem }))} podeGerenciar={podeFiscal} disabled={salvando} />
                </div>
              </div>
            </div>
          )}

          {/* Aba 2: Estoque e Grade */}
          {aba === "estoque" && (
            <div role="tabpanel" className="space-y-4">
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Controle de Estoque Principal</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-4">
                  <label className="block text-[11.5px] font-semibold text-ink-700">Estoque Atual
                    <div className="mt-1 flex gap-1.5">
                      <input inputMode="decimal" value={String(editando.estoque).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, estoque: Number(e.target.value.replace(",", ".")) || 0 }))} className="block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular outline-none focus:border-emerald-600" />
                      <span className="flex items-center rounded-lg border border-ink-200 bg-ink-50 px-2 text-[12px] font-bold text-ink-600">{editando.unidade}</span>
                    </div>
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Estoque Mínimo (Alerta)
                    <input inputMode="decimal" value={String(editando.estoqueMin).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, estoqueMin: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular outline-none focus:border-emerald-600" />
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Estoque Máximo
                    <input inputMode="decimal" placeholder="0" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular outline-none placeholder:text-ink-300" title="Informativo; não altera gravação" />
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Localização no Depósito / Loja
                    <input value={editando.localizacao ?? ""} onChange={(e) => onChange((p) => ({ ...p, localizacao: e.target.value }))} placeholder="Corredor B - Prateleira 03" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-[13px] outline-none focus:border-emerald-600" />
                  </label>
                </div>
                <label className="mt-3 inline-flex items-center gap-2 text-[12px] font-semibold text-ink-700">
                  <button type="button" role="switch" aria-checked={editando.controlaEstoque !== false} onClick={() => onChange((p) => ({ ...p, controlaEstoque: p.controlaEstoque === false }))} className={`relative h-5 w-9 rounded-full transition ${editando.controlaEstoque !== false ? "bg-emerald-600" : "bg-ink-300"}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${editando.controlaEstoque !== false ? "left-[18px]" : "left-0.5"}`} /></button>
                  Controlar estoque deste produto
                </label>
              </div>

              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Gerador Rápido de Grade / Variações (Vestuário e Calçados)</p>
                  <span className="rounded bg-ink-50 px-2 py-0.5 text-[10.5px] font-bold text-ink-500">Grade de Produtos</span>
                </div>
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold text-ink-600">Atributo Cores</p>
                    <div className="mt-1 flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-ink-200 bg-white p-1.5">
                      {cores.map((c) => <span key={c} className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 ring-1 ring-inset ring-sky-200">{c}<button type="button" onClick={() => setCores((v) => v.filter((x) => x !== c))} aria-label={`Remover ${c}`} className="text-sky-400 hover:text-sky-700">×</button></span>)}
                      <input value={corInput} onChange={(e) => setCorInput(e.target.value)} onKeyDown={(e) => { if ((e.key === "Enter" || e.key === ",") && corInput.trim()) { e.preventDefault(); setCores((v) => v.includes(corInput.trim()) ? v : [...v, corInput.trim()]); setCorInput(""); } }} placeholder="+ Adicionar cor" className="min-w-24 flex-1 bg-transparent px-1.5 py-1 text-[12px] outline-none" />
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-ink-600">Atributo Tamanhos</p>
                    <div className="mt-1 flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-ink-200 bg-white p-1.5">
                      {tamanhos.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 ring-1 ring-inset ring-sky-200">{t}<button type="button" onClick={() => setTamanhos((v) => v.filter((x) => x !== t))} aria-label={`Remover ${t}`} className="text-sky-400 hover:text-sky-700">×</button></span>)}
                      <input value={tamanhoInput} onChange={(e) => setTamanhoInput(e.target.value)} onKeyDown={(e) => { if ((e.key === "Enter" || e.key === ",") && tamanhoInput.trim()) { e.preventDefault(); setTamanhos((v) => v.includes(tamanhoInput.trim()) ? v : [...v, tamanhoInput.trim()]); setTamanhoInput(""); } }} placeholder="+ Adicionar tamanho" className="min-w-24 flex-1 bg-transparent px-1.5 py-1 text-[12px] outline-none" />
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button type="button" onClick={gerarGrade} className="rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-[12px] font-bold text-emerald-800 hover:bg-emerald-50">Gerar Grade Automática</button>
                </div>
                {variacoes.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left text-[11.5px]">
                      <thead className="bg-ink-50 text-ink-500">
                        <tr><th className="px-3 py-2 font-bold">Variação (Cor / Tamanho)</th><th className="px-3 py-2 font-bold">SKU Específico</th><th className="px-3 py-2 font-bold">Código de Barras (EAN)</th><th className="px-3 py-2 text-right font-bold">Estoque</th><th className="px-3 py-2 text-right font-bold">Preço Venda (R$)</th><th className="px-3 py-2 text-right font-bold">Ações</th></tr>
                      </thead>
                      <tbody className="divide-y divide-ink-100">
                        {variacoes.map((v) => (
                          <tr key={v.id}>
                            <td className="px-3 py-1.5 font-semibold text-ink-800">{v.cor} / {v.tamanho}</td>
                            <td className="px-3 py-1.5 font-mono text-[10.5px] text-ink-600">
                              {editandoVar === v.id
                                ? <input autoFocus value={v.sku} onChange={(e) => setVariacoes((xs) => xs.map((x) => x.id === v.id ? { ...x, sku: e.target.value } : x))} onBlur={() => setEditandoVar(null)} className="w-full rounded border border-ink-200 px-1.5 py-0.5 font-mono outline-none" />
                                : v.sku}
                            </td>
                            <td className="px-3 py-1.5"><input placeholder="" value={v.gtin} onChange={(e) => setVariacoes((xs) => xs.map((x) => x.id === v.id ? { ...x, gtin: e.target.value.replace(/\D/g, "").slice(0, 14) } : x))} className="w-full rounded border border-transparent px-1.5 py-0.5 font-mono text-[10.5px] outline-none focus:border-ink-200" /></td>
                            <td className="px-3 py-1.5 text-right"><input type="number" min={0} value={v.estoque} onChange={(e) => setVariacoes((xs) => xs.map((x) => x.id === v.id ? { ...x, estoque: Math.max(0, Number(e.target.value) || 0) } : x))} className="w-16 rounded border border-transparent px-1.5 py-0.5 text-right tabular outline-none focus:border-ink-200" /></td>
                            <td className="px-3 py-1.5 text-right"><input type="number" min={0} step="0.01" value={v.preco} onChange={(e) => setVariacoes((xs) => xs.map((x) => x.id === v.id ? { ...x, preco: Math.max(0, Number(e.target.value) || 0) } : x))} className="w-24 rounded border border-transparent px-1.5 py-0.5 text-right tabular outline-none focus:border-ink-200" /></td>
                            <td className="px-3 py-1.5 text-right"><button type="button" title="Editar SKU" onClick={() => setEditandoVar((s) => s === v.id ? null : v.id)} className="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-800">✎</button><button type="button" title="Remover variação" onClick={() => setVariacoes((xs) => xs.filter((x) => x.id !== v.id))} className="rounded p-1 text-ink-300 hover:bg-rose-50 hover:text-rose-600">🗑</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-3 py-2 text-[11px] text-ink-500">
                      <span>Total de variações geradas: <strong>{variacoes.length}</strong> | Estoque total na grade: <strong>{totalGradeEstoque} UN</strong></span>
                      <button type="button" onClick={() => onCriarVariacoes(variacoes)} className="rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800">Criar variações cadastradas</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Aba 3: Fiscal e Tributação */}
          {aba === "fiscal" && (
            <div role="tabpanel" className="space-y-4">
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Identificação Fiscal Básica</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="block text-[11.5px] font-semibold text-ink-700">Regime Tributário do Emitente
                    <input value="Simples Nacional" readOnly className="mt-1 block w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-[13px] text-ink-500 outline-none" />
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Grupo Tributário (Perfil Fiscal)
                    <select value={editando.perfilId ?? ""} onChange={(e) => onChange((p) => ({ ...p, perfilId: e.target.value || null }))} className="mt-1 block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-600">
                      <option value="">Revendedor de Mercadorias</option>
                      {perfis.map((pf) => <option key={pf.id} value={pf.id}>{pf.nome}</option>)}
                    </select>
                  </label>
                  <label className="block text-[11.5px] font-semibold text-ink-700">Origem da Mercadoria
                    <select value={editando.origemMercadoria ?? "0"} onChange={(e) => onChange((p) => ({ ...p, origemMercadoria: e.target.value }))} className="mt-1 block w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-600">
                      <option value="0">0 · Nacional, sem substituição</option>
                      <option value="1">1 · Estrangeira, importação direta</option>
                      <option value="2">2 · Estrangeira, adquirida no mercado interno</option>
                      <option value="3">3 · Nacional, com conteúdo de importação &gt; 40%</option>
                      <option value="4">4 · Nacional, resultante de processos produtivos I.P&amp;I</option>
                      <option value="5">5 · Nacional, com conteúdo de importação ≤ 40%</option>
                      <option value="6">6 · Estrangeira, adquirida no mercado interno, sem processo produtivo</option>
                      <option value="7">7 · Estrangeira, compra direta, com processo produtivo básico</option>
                      <option value="8">8 · Nacional, com conteúdo de importação inferior ou igual a 70%</option>
                    </select>
                  </label>
                  <ConsultaNcm valor={editando.ncm} aoMudar={(ncm) => onChange((p) => ({ ...p, ncm }))} podeAtualizar={podeFiscal} disabled={salvando} />
                  <ConsultaCest valor={editando.cest ?? ""} ncm={editando.ncm} aoMudar={(cest, origem: OrigemCest) => onChange((p) => ({ ...p, cest, cestOrigem: origem }))} podeGerenciar={podeFiscal} disabled={salvando} />
                  <label className="block text-[11.5px] font-semibold text-ink-700">Tipo do Item (Bloco K)
                    <select value="00" disabled className="mt-1 block w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-[13px] text-ink-500 outline-none">
                      <option value="00">00 · Mercadoria para Revenda</option>
                      <option value="01">01 · Matéria-prima</option>
                      <option value="02">02 · Embalagem</option>
                      <option value="03">03 · Produto em processo</option>
                      <option value="04">04 · Produto acabado</option>
                      <option value="05">05 · Subproduto</option>
                      <option value="06">06 · Produto intermediário</option>
                      <option value="07">07 · Material de uso e consumo</option>
                      <option value="08">08 · Ativo imobilizado</option>
                      <option value="09">09 · Serviços</option>
                      <option value="10">10 · Outros insumos</option>
                      <option value="99">99 · Outras</option>
                    </select>
                  </label>
                </div>
                {podeFiscal && (
                  <PerfilFiscalProduto
                    produtoId={editando.id ?? null}
                    perfilIdVinculado={editando.id ? (complementos[editando.id]?.perfilId ?? null) : null}
                    perfis={perfis}
                    perfilSelecionado={editando.perfilId ?? ""}
                    aoSelecionarPerfil={(id) => onChange((p) => ({ ...p, perfilId: id || null }))}
                    sobrescreverNcmCest={Boolean(editando.sobrescreverNcmCest)}
                    aoMudarSobrescrever={(v) => onChange((p) => ({ ...p, sobrescreverNcmCest: v }))}
                    aoAplicarRascunho={(hash) => onChange((p) => ({ ...p, perfilId: p.perfilId || null, perfilHash: hash }))}
                    aoDesvincularRascunho={() => onChange((p) => ({ ...p, perfilId: null, sobrescreverNcmCest: false, perfilHash: "" }))}
                    dadosBase={{ ...PARAMETROS_TRIBUTARIOS_VAZIOS, ncm: editando.ncm, cest: editando.cest ?? "", cfop: editando.cfop, csosn: editando.csosn, icmsAliq: String(editando.icmsAliq) }}
                    regime={regime}
                    disabled={salvando}
                  />
                )}
              </div>
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Tributos Federais e Estaduais (ICMS, PIS, COFINS, IPI)</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <fieldset className="rounded-lg border border-ink-100 p-3">
                    <legend className="px-1 text-[11px] font-bold text-ink-600">ICMS (Operações Internas)</legend>
                    <label className="block text-[11px] font-semibold text-ink-700">CSOSN
                      <input value={editando.csosn} onChange={(e) => onChange((p) => ({ ...p, csosn: e.target.value.replace(/\D/g, "").slice(0, 3) }))} placeholder="500" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 font-mono text-[13px] outline-none focus:border-emerald-600" />
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="block text-[11px] font-semibold text-ink-700">Alíquota ICMS (%)
                        <input inputMode="decimal" value={String(editando.icmsAliq).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, icmsAliq: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular text-[12px] outline-none focus:border-emerald-600" />
                      </label>
                      <label className="block text-[11px] font-semibold text-ink-700">MVA / IVA (%)
                        <input inputMode="decimal" value={String(editando.mva ?? 0).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, mva: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular text-[12px] outline-none focus:border-emerald-600" />
                      </label>
                      <label className="col-span-2 flex items-center gap-2 rounded-lg bg-ink-50 px-2 py-1.5 text-[11.5px] font-semibold text-ink-700"><input type="checkbox" checked={editando.isentoIcms === true} onChange={(e) => onChange((p) => ({ ...p, isentoIcms: e.target.checked }))} className="size-4 accent-emerald-700" />Produto isento de ICMS</label>
                    </div>
                  </fieldset>
                  <fieldset className="rounded-lg border border-ink-100 p-3">
                    <legend className="px-1 text-[11px] font-bold text-ink-600">PIS / COFINS</legend>
                    <label className="block text-[11px] font-semibold text-ink-700">CST PIS/COFINS
                      <input value="07" readOnly className="mt-1 block w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 font-mono text-[13px] text-ink-500 outline-none" />
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="block text-[11px] font-semibold text-ink-700">Alíquota PIS (%)
                        <input inputMode="decimal" value={String(editando.pisAliq).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, pisAliq: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular text-[12px] outline-none focus:border-emerald-600" />
                      </label>
                      <label className="block text-[11px] font-semibold text-ink-700">Alíquota COFINS (%)
                        <input inputMode="decimal" value={String(editando.cofinsAliq).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, cofinsAliq: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular text-[12px] outline-none focus:border-emerald-600" />
                      </label>
                    </div>
                  </fieldset>
                  <fieldset className="rounded-lg border border-ink-100 p-3">
                    <legend className="px-1 text-[11px] font-bold text-ink-600">IPI (Não Incidência)</legend>
                    <label className="block text-[11px] font-semibold text-ink-700">CST IPI
                      <input value={editando.ipiCst ?? "00"} onChange={(e) => onChange((p) => ({ ...p, ipiCst: e.target.value.replace(/\D/g, "").slice(0, 2) }))} placeholder="00" className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 font-mono text-[13px] outline-none focus:border-emerald-600" />
                    </label>
                    <div className="mt-2 grid grid-cols-1 gap-2">
                      <label className="block text-[11px] font-semibold text-ink-700">Alíquota IPI (%)
                        <input inputMode="decimal" value={String(editando.ipiAliq ?? 0).replace(".", ",")} onChange={(e) => onChange((p) => ({ ...p, ipiAliq: Number(e.target.value.replace(",", ".")) || 0 }))} className="mt-1 block w-full rounded-lg border border-ink-200 px-3 py-2 text-right tabular text-[12px] outline-none focus:border-emerald-600" />
                      </label>
                    </div>
                  </fieldset>
                </div>
              </div>
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Informações Fiscais Adicionais</p>
                <textarea rows={2} value={editando.infoNfe ?? ""} onChange={(e) => onChange((p) => ({ ...p, infoNfe: e.target.value.slice(0, 500) }))} placeholder="Informações adicionais na NF-e (ex.: MRP de cálcio laticínio…)" className="mt-2 block w-full rounded-lg border border-ink-200 px-3 py-2 text-[12px] outline-none focus:border-emerald-600" />
              </div>
            </div>
          )}

          {/* Aba 4: PDV e Balança */}
          {aba === "pdv" && (
            <div role="tabpanel" className="space-y-4">
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">PDV e Frente de Caixa</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="flex items-center gap-2 self-end rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 text-[12px] font-semibold text-ink-700"><input type="checkbox" checked={editando.pesavel} onChange={(e) => onChange((p) => ({ ...p, pesavel: e.target.checked, ...(e.target.checked ? { unidade: "KG" } : {}) }))} className="size-4 accent-emerald-700" />Vendido por peso (balança)</label>
                  <label className="flex items-center gap-2 self-end rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 text-[12px] font-semibold text-ink-700"><input type="checkbox" checked={editando.cardapio === true} onChange={(e) => onChange((p) => ({ ...p, cardapio: e.target.checked }))} className="size-4 accent-emerald-700" />Cardápio (aparece na Home do app)</label>
                  <label className="flex items-center gap-2 self-end rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 text-[12px] font-semibold text-ink-700"><input type="checkbox" disabled className="size-4" title="Use a configuração geral de PDV" />Slide no PDV (configuração geral)</label>
                </div>
              </div>
              <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-ink-700">Balança</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="block text-[11.5px] font-semibold text-ink-700">Código na balança (PLU)
                    <input value={editando.codigoBalanca === null || editando.codigoBalanca === undefined ? "" : String(editando.codigoBalanca)} onChange={(e) => onChange((p) => ({ ...p, codigoBalanca: e.target.value.replace(/\D/g, "") === "" ? null : Number(e.target.value.replace(/\D/g, "")) }))} placeholder="12" inputMode="numeric" className="mt-1 block w-24 rounded-lg border border-ink-200 px-3 py-2 text-right tabular text-[13px] outline-none focus:border-emerald-600" />
                    <span className="mt-0.5 block text-[10px] font-normal text-ink-400">Usado para etiquetas e vareta da balança (1–999999).</span>
                  </label>
                  <div className="rounded-lg bg-sky-50 p-3 text-[11px] text-sky-900 sm:col-span-2">
                    <p className="font-bold">Como funciona</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      <li>Peso por etiqueta: o ERP já decodifica etiqueta EAN-13 começando com 2 (PPPPPP=peso em gramas ou valor em centavos).</li>
                      <li>Peso ao vivo (USB/Serial/TCP): a leitura chega por um agente local — ver a aba “13 · Balança e impressora térmica” em Configurações.</li>
                      <li>Etiquetadora: envia para a balança o PLU deste campo e o preço por kg.</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Rodapé: Cancelar · Salvar e Cadastrar Novo (F3) · Salvar Produto (F2) */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-ink-200 bg-white px-4 py-2">
        <button type="button" onClick={onFechar} className="text-[12.5px] font-semibold text-ink-500 hover:text-ink-800">Cancelar</button>
        <div className="flex items-center gap-2">
          <button type="button" disabled={salvando} onClick={onSalvarNovo} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 py-2 text-[12px] font-bold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50"><span>Salvar e Cadastrar Novo</span><kbd className="rounded bg-emerald-50 px-1 text-[10px]">F3</kbd></button>
          <button type="button" disabled={salvando} onClick={onSalvar} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-[12.5px] font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"><span>{salvando ? "Salvando…" : "Salvar Produto"}</span><kbd className="rounded bg-emerald-900/40 px-1 text-[10px]">F2</kbd></button>
        </div>
      </div>
    </div>
  );
}
