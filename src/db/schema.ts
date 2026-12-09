import {
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ParametrosTributarios } from "@/lib/tributacao";
import type { RegistroNcm } from "@/lib/ncm";
import type { RegistroCest } from "@/lib/cest";

/** Plano comercial — freemium com trial de 14 dias */
export const PLANOS = ["start", "me", "loja_mais"] as const;
export type PlanoId = (typeof PLANOS)[number];

export const empresas = pgTable("nk_empresa", {
  id: uuid("id").primaryKey().defaultRandom(),
  nome: text("nome").notNull(),
  nomeFantasia: text("nome_fantasia"),
  cnpj: text("cnpj").notNull(),
  uf: text("uf").notNull().default("RO"),
  municipio: text("municipio").default(""),
  codMunicipio: text("cod_municipio").default(""),
  ie: text("ie").default(""),
  regime: text("regime").notNull().default("mei"),
  porte: text("porte").notNull().default("MEI"),
  telefone: text("telefone").default(""),
  email: text("email").default(""),
  endereco: text("endereco").default(""),
  numero: text("numero").default(""),
  bairro: text("bairro").default(""),
  cep: text("cep").default(""),
  plano: text("plano").notNull().default("mei"),
  trialUntil: timestamp("trial_until", { withTimezone: true }),
  assinaturaPagoEm: date("assinatura_pago_em"),
  /** Configuração fiscal completa (série, ambiente, CSC, certificado) */
  fiscal: jsonb("fiscal").$type<Record<string, unknown>>().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const usuarios = pgTable(
  "nk_usuario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    email: text("email").notNull(),
    senhaHash: text("senha_hash").notNull(),
    /** administrador (ou owner legado) | operador | vendedor */
    papel: text("papel").notNull().default("operador"),
    ativo: boolean("ativo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("nk_usuario_email_idx").on(t.email), index("nk_usuario_empresa_idx").on(t.empresaId)],
);

export const produtos = pgTable(
  "nk_produto",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    sku: text("sku").notNull().default(""),
    gtin: text("gtin").notNull().default("SEM GTIN"),
    categoria: text("categoria").notNull().default("Geral"),
    marca: text("marca").notNull().default(""),
    unidade: text("unidade").notNull().default("UN"),
    custo: numeric("custo", { precision: 12, scale: 4, mode: "number" }).notNull().default(0),
    preco: numeric("preco", { precision: 12, scale: 4, mode: "number" }).notNull().default(0),
    estoque: numeric("estoque", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    estoqueMin: numeric("estoque_min", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    pesavel: boolean("pesavel").notNull().default(false),
    ativo: boolean("ativo").notNull().default(true),
    ncm: text("ncm").notNull().default("00000000"),
    cest: text("cest").notNull().default(""),
    /** ➕ FILTROS.md: lote e validade para perecíveis */
    lote: text("lote").notNull().default(""),
    validade: date("validade"),
    /** ➕ FILTROS.md: corredor/prateleira ou depósito */
    localizacao: text("localizacao").notNull().default(""),
    cfop: text("cfop").notNull().default("5102"),
    csosn: text("csosn").notNull().default("102"),
    icmsAliq: numeric("icms_aliq", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    pisAliq: numeric("pis_aliq", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    cofinsAliq: numeric("cofins_aliq", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    ibsAliq: numeric("ibs_aliq", { precision: 6, scale: 2, mode: "number" }).notNull().default(0.1),
    cbsAliq: numeric("cbs_aliq", { precision: 6, scale: 2, mode: "number" }).notNull().default(0.9),
    /** Preço promocional do produto (null = sem promoção). */
    precoPromo: numeric("preco_promo", { precision: 12, scale: 4, mode: "number" }),
    promocaoInicio: date("promocao_inicio"),
    promocaoFim: date("promocao_fim"),
    /** Exibe o produto no slide promocional do PDV e da consulta de preço (quando a empresa habilita o slide). */
    destacarPromo: boolean("destacar_promo").notNull().default(false),
    /** Desconto máximo item, em % (0 = usar o limite geral quando habilitado; >0 exige valor <= o informado). */
    descontoMaximo: numeric("desconto_maximo", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    /** Se falso, a venda não bloqueia/trava pelo estoque deste produto (saldo pode negativo ou não ser conferido). */
    controlaEstoque: boolean("controla_estoque").notNull().default(true),
    /** Código PLU do produto na balança (preços por kg). */
    codigoBalanca: integer("codigo_balanca"),
    ipiCst: text("ipi_cst").notNull().default("00"),
    ipiAliq: numeric("ipi_aliq", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    mva: numeric("mva", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    /** Origem da mercadoria 0–8 (EC 87). */
    origemMercadoria: text("origem_mercadoria").notNull().default("0"),
    /** Informações adicionais de produto (NF-e). */
    infoNfe: text("info_nfe").notNull().default(""),
    isentoIcms: boolean("isento_icms").notNull().default(false),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_produto_empresa_idx").on(t.empresaId),
    index("nk_produto_sku_idx").on(t.sku),
    index("nk_produto_gtin_idx").on(t.gtin),
    /** Sync do app por delta: (empresa, atualizado_em) evita varrer todo o catálogo da empresa. */
    index("nk_produto_empresa_atualizado_idx").on(t.empresaId, t.atualizadoEm),
  ],
);

/** Mídia de catálogo fica separada do produto para não carregar fotos em consultas de estoque. */
export const produtoApresentacoes = pgTable("nk_produto_apresentacao", {
  produtoId: uuid("produto_id").primaryKey().references(() => produtos.id, { onDelete: "cascade" }),
  cardapio: boolean("cardapio").notNull().default(false),
  imagemJpeg: text("imagem_jpeg"),
  imagemVersao: text("imagem_versao"),
});

/** Último catálogo oficial íntegro por empresa. Atualizar esta cópia nunca altera mercadorias. */
export const catalogosNcm = pgTable("nk_catalogo_ncm", {
  empresaId: uuid("empresa_id").primaryKey().references(() => empresas.id, { onDelete: "cascade" }),
  registros: jsonb("registros").$type<RegistroNcm[]>(),
  hash: text("hash"),
  referencia: date("referencia"),
  referenciaFonte: text("referencia_fonte"),
  ato: text("ato"),
  totalRegistros: integer("total_registros").notNull().default(0),
  totalCodigos: integer("total_codigos").notNull().default(0),
  coletadoEm: timestamp("coletado_em", { withTimezone: true }),
  tentativaEm: timestamp("tentativa_em", { withTimezone: true }),
  falhaEm: timestamp("falha_em", { withTimezone: true }),
  erro: text("erro"),
  leaseId: uuid("lease_id"),
  leaseAte: timestamp("lease_ate", { withTimezone: true }),
  repetirApos: timestamp("repetir_apos", { withTimezone: true }),
});

/**
 * Etapa 2 (CEST): referência LOCAL por empresa (CEST ↔ NCM), com proveniência declarada.
 * O CONFAZ publica o CEST apenas em anexos PDF; nenhuma fonte de terceiro foi adotada.
 * Atualizar esta referência nunca altera mercadorias, notas ou parâmetros.
 */
export const catalogoCest = pgTable("nk_catalogo_cest", {
  empresaId: uuid("empresa_id").primaryKey().references(() => empresas.id, { onDelete: "cascade" }),
  registros: jsonb("registros").$type<RegistroCest[]>(),
  hash: text("hash"),
  fonte: text("fonte"),
  totalRegistros: integer("total_registros").notNull().default(0),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }),
});

/**
 * Tabelas de domínio OFICIAIS (nacionais) usadas como opções selecionáveis na parametrização fiscal.
 * Dados públicos de referência (CFOP, CSTs, CSOSN, origem, cClassTrib, cCredPres, cBenef por UF),
 * semeados por script a partir da fonte oficial e nunca por empresa. Não guardam dados de tenant.
 */
export const tabelaDominio = pgTable(
  "nk_tabela_dominio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tipo: text("tipo").notNull(),
    codigo: text("codigo").notNull(),
    descricao: text("descricao").notNull().default(""),
    uf: text("uf").notNull().default(""),
    vigIni: date("vig_ini"),
    vigFim: date("vig_fim"),
    fonte: text("fonte").notNull().default(""),
    versao: text("versao").notNull().default(""),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("nk_tabela_dominio_tipo_codigo_uf_uidx").on(t.tipo, t.codigo, t.uf),
    index("nk_tabela_dominio_tipo_idx").on(t.tipo),
  ],
);

/** Metadados (fonte, referência/versão do ato, contagem e data) de cada tipo de tabela de domínio. */
export const tabelaDominioMeta = pgTable("nk_tabela_dominio_meta", {
  tipo: text("tipo").primaryKey(),
  fonte: text("fonte").notNull().default(""),
  referencia: text("referencia").notNull().default(""),
  url: text("url").notNull().default(""),
  versao: text("versao").notNull().default(""),
  total: integer("total").notNull().default(0),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Códigos mantidos pela empresa e perfis fiscais reutilizáveis; não é tabela oficial. */
export const parametrosFiscais = pgTable(
  "nk_fiscal_parametro",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    codigo: text("codigo").notNull().default(""),
    nome: text("nome").notNull(),
    regime: text("regime").notNull().default("todos"),
    dados: jsonb("dados").$type<Partial<ParametrosTributarios>>().notNull().default({}),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("nk_fiscal_parametro_empresa_tipo_idx").on(t.empresaId, t.tipo),
    uniqueIndex("nk_fiscal_codigo_empresa_tipo_uidx").on(t.empresaId, t.tipo, t.codigo).where(sql`${t.tipo} <> 'perfil'`),
    uniqueIndex("nk_fiscal_perfil_empresa_nome_uidx").on(t.empresaId, sql`lower(${t.nome})`).where(sql`${t.tipo} = 'perfil'`),
  ],
);

/** Complemento fiscal opcional; não altera a estrutura ou os valores de nk_produto legado. */
export const produtoTributacoes = pgTable(
  "nk_produto_tributacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id").notNull().references(() => produtos.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id").references(() => parametrosFiscais.id, { onDelete: "set null" }),
    dados: jsonb("dados").$type<Partial<ParametrosTributarios>>().notNull().default({}),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("nk_produto_tributacao_produto_uidx").on(t.produtoId),
    index("nk_produto_tributacao_empresa_idx").on(t.empresaId),
  ],
);

export const clientes = pgTable(
  "nk_cliente",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    documento: text("documento").notNull().default(""),
    email: text("email").default(""),
    telefone: text("telefone").default(""),
    cidade: text("cidade").default(""),
    uf: text("uf").default(""),
    cep: text("cep").default(""),
    logradouro: text("logradouro").default(""),
    numero: text("numero").default(""),
    bairro: text("bairro").default(""),
    indIe: text("ind_ie").default("9"),
    limiteCredito: numeric("limite_credito", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    condicaoPadrao: text("condicao_padrao").notNull().default("a vista"),
    observacao: text("observacao"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("nk_cliente_empresa_idx").on(t.empresaId)],
);

export const fornecedores = pgTable(
  "nk_fornecedor",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    cnpj: text("cnpj").notNull().default(""),
    cidade: text("cidade").default(""),
    uf: text("uf").default(""),
    telefone: text("telefone").default(""),
    email: text("email").default(""),
    prazoPagDias: integer("prazo_pag_dias").notNull().default(30),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("nk_fornecedor_empresa_idx").on(t.empresaId)],
);

export const vendas = pgTable(
  "nk_venda",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    clienteId: uuid("cliente_id"),
    clienteNome: text("cliente_nome").notNull().default("CONSUMIDOR"),
    subtotal: numeric("subtotal", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    desconto: numeric("desconto", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    vFrete: numeric("v_frete", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    total: numeric("total", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    /** forma de pagamento principal (de maior valor quando dividido) */
    formaPagamento: text("forma_pagamento").notNull().default("dinheiro"),
    /** [{ forma, valor, recebido }] — divisão de pagamento do PDV */
    pagamentos: jsonb("pagamentos").$type<{ forma: string; valor: number }[]>().default([]),
    tipo: text("tipo").notNull().default("fiscal"),
    status: text("status").notNull().default("faturado"),
    modelo: text("modelo"),
    serie: text("serie"),
    numeroNota: integer("numero_nota"),
    chave: text("chave"),
    protocolo: text("protocolo"),
    /** autorizado_sefaz | simulado | null (Etapa 7 — sem alterar registros antigos sem confirmação) */
    protocoloOrigem: text("protocolo_origem"),
    /** nao_emitida | pendente_transmissao | simulado | autorizada | rejeitada | cancelada */
    situacaoFiscal: text("situacao_fiscal"),
    /** XML fiscal autorizado efetivamente armazenado ou retornado pela integração (nunca fictício) */
    xmlFiscal: text("xml_fiscal"),
    /** simulado | pendente_envio | contingencia | autorizada | rejeitada | cancelada_sefaz */
    statusSefaz: text("status_sefaz").default("simulado"),
    cstatSefaz: text("cstat_sefaz").default("100"),
    motivoSefaz: text("motivo_sefaz").default(""),
    emissorProvedor: text("emissor_provedor").default("local"),
    autorizadaEm: bigint("autorizada_em", { mode: "number" }),
    validade: date("validade"),
    observacao: text("observacao"),
    operador: text("operador").default("Frente de caixa"),
    operadorId: uuid("operador_id"),
    /** Sessão de caixa do operador vinculada à venda fiscal (Fase 2) */
    caixaSessaoId: uuid("caixa_sessao_id"),
    /** ➕ FILTROS.md: terminal físico do PDV */
    caixa: text("caixa").default(""),
    /** ➕ FILTROS.md: 1 produção · 2 homologação (separa notas de teste) */
    ambiente: text("ambiente").default("2"),
    /** ➕ FILTROS.md: de onde veio o lançamento (pdv, dav, importação) */
    origem: text("origem").default("pdv"),
    /** DAV que originou esta nota */
    davOrigemId: uuid("dav_origem_id"),
    /**
     * Confirmação comercial explícita do motor de caixa: `orcamento` | `concretizado`.
     * NULL = legado preservado (nunca convertido automaticamente); a decisão é inferida
     * pelos campos reais em `src/lib/caixa.ts` (`compoeCaixa` / `classificarVendaCaixa`).
     */
    statusComercial: text("status_comercial"),
    data: timestamp("data", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_venda_empresa_idx").on(t.empresaId),
    index("nk_venda_data_idx").on(t.data),
    index("nk_venda_caixa_sessao_idx").on(t.caixaSessaoId),
    /** Resumo da loja, painel e relatórios por período: (empresa, data). */
    index("nk_venda_empresa_data_idx").on(t.empresaId, t.data),
  ],
);

export const vendaItens = pgTable(
  "nk_venda_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendaId: uuid("venda_id")
      .notNull()
      .references(() => vendas.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id"),
    nome: text("nome").notNull(),
    qtd: numeric("qtd", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    precoUnit: numeric("preco_unit", { precision: 12, scale: 4, mode: "number" }).notNull().default(0),
    total: numeric("total", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    unidade: text("unidade").default("UN"),
    gtin: text("gtin"),
  },
  (t) => [index("nk_venda_item_venda_idx").on(t.vendaId)],
);

/** Kardex — todo movimento de estoque com saldo após (trilha auditável) */
export const movimentos = pgTable(
  "nk_movimento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id").notNull(),
    produtoNome: text("produto_nome").notNull(),
    /** entrada | venda | ajuste | perda | devolucao | inventario */
    tipo: text("tipo").notNull(),
    qtd: numeric("qtd", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    saldoApos: numeric("saldo_apos", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    custoUnit: numeric("custo_unit", { precision: 12, scale: 4, mode: "number" }).notNull().default(0),
    custoMedioApos: numeric("custo_medio_apos", { precision: 12, scale: 4, mode: "number" }).notNull().default(0),
    documento: text("documento").default(""),
    observacao: text("observacao"),
    /** ➕ FILTROS.md: quem fez o ajuste, perda ou inventário */
    usuarioId: uuid("usuario_id"),
    usuarioNome: text("usuario_nome").default(""),
    data: timestamp("data", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_movimento_empresa_idx").on(t.empresaId),
    index("nk_movimento_produto_idx").on(t.produtoId),
  ],
);

/** Entrada de mercadoria — XML de NF-e, chave SEFAZ ou digitação manual */
export const entradas = pgTable(
  "nk_entrada",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    numeroNota: text("numero_nota").notNull().default("0"),
    serie: text("serie").notNull().default("1"),
    chave: text("chave").notNull().default(""),
    fornecedor: text("fornecedor").notNull().default(""),
    cnpjFornecedor: text("cnpj_fornecedor").notNull().default(""),
    fornecedorId: uuid("fornecedor_id"),
    emissao: date("emissao").notNull(),
    valorProdutos: numeric("valor_produtos", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    valorFrete: numeric("valor_frete", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    total: numeric("total", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    /** pendente → conferida → lancada */
    status: text("status").notNull().default("pendente"),
    origem: text("origem").notNull().default("manual"),
    gerarFinanceiro: boolean("gerar_financeiro").notNull().default(true),
    /** itens vindos do XML/manual antes do vínculo com o cadastro interno */
    itens: jsonb("itens").$type<EntradaItem[]>().default([]),
    observacao: text("observacao"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    lancadaEm: timestamp("lancada_em", { withTimezone: true }),
  },
  (t) => [index("nk_entrada_empresa_idx").on(t.empresaId), index("nk_entrada_status_idx").on(t.status)],
);

/** Financeiro — contas a pagar e receber, baixa de títulos */
export const contas = pgTable(
  "nk_conta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull().default("receber"),
    descricao: text("descricao").notNull(),
    categoria: text("categoria").notNull().default("Vendas"),
    contraparteNome: text("contraparte_nome").default(""),
    /** cliente ou fornecedor vinculado (uuid) — o nome é só rótulo para o relatório */
    contraparteId: uuid("contraparte_id"),
    /** cliente | fornecedor | null (lançamento avulso) */
    contraparteTipo: text("contraparte_tipo").default(""),
    valor: numeric("valor", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    valorPago: numeric("valor_pago", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    vencimento: date("vencimento").notNull(),
    pagoEm: date("pago_em"),
    status: text("status").notNull().default("aberta"),
    forma: text("forma"),
    /** ➕ FILTROS.md: Venda PDV · Entrada XML · Devolução · Manual */
    origem: text("origem").default("manual"),
    /** id do documento de origem (venda, entrada ou devolução) */
    origemId: uuid("origem_id"),
    /** vínculo com documento emitido / entrada lançada */
    vendaId: uuid("venda_id"),
    entradaId: uuid("entrada_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("nk_conta_empresa_idx").on(t.empresaId), index("nk_conta_venc_idx").on(t.vencimento)],
);

/** MDF-e — manifesto de transporte de documentos fiscais */
export const mdfes = pgTable(
  "nk_mdfe",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    serie: text("serie").notNull().default("1"),
    chave: text("chave").notNull().default(""),
    protocolo: text("protocolo").default(""),
    ufInicio: text("uf_inicio").notNull(),
    ufFim: text("uf_fim").notNull(),
    municipioCarregamento: text("municipio_carregamento").default(""),
    municipioDescarregamento: text("municipio_descarregamento").default(""),
    placa: text("placa").notNull(),
    rntrc: text("rntrc").default(""),
    condutor: text("condutor").default(""),
    cpfCondutor: text("cpf_condutor").default(""),
    documentos: jsonb("documentos").$type<{ chave: string; tipo: string; valor: number }[]>().default([]),
    pesoBruto: numeric("peso_bruto", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    valorCarga: numeric("valor_carga", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("autorizado"),
    emitidoEm: timestamp("emitido_em", { withTimezone: true }).defaultNow(),
    encerradoEm: timestamp("encerrado_em", { withTimezone: true }),
  },
  (t) => [index("nk_mdfe_empresa_idx").on(t.empresaId)],
);

/** Devolução de compra — devolvemos mercadoria ao fornecedor (saída de estoque) */
export const devolucoes = pgTable(
  "nk_devolucao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    serie: text("serie").notNull().default("1"),
    /** chave de acesso desta nota de devolução (44 dígitos) */
    chave: text("chave").notNull().default(""),
    /** NFref — chave da nota de entrada que originou a devolução */
    chaveReferente: text("chave_referente").notNull().default(""),
    entradaId: uuid("entrada_id"),
    fornecedor: text("fornecedor").notNull().default(""),
    cnpjFornecedor: text("cnpj_fornecedor").notNull().default(""),
    fornecedorId: uuid("fornecedor_id"),
    /** 5201 = devolução dentro do estado, 6201 = devolução para outro estado */
    cfop: text("cfop").notNull().default("5201"),
    emissao: date("emissao").notNull(),
    valorProdutos: numeric("valor_produtos", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    total: numeric("total", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    /** aberta → emitida → cancelada */
    status: text("status").notNull().default("emitida"),
    gerarFinanceiro: boolean("gerar_financeiro").notNull().default(true),
    motivo: text("motivo").default(""),
    itens: jsonb("itens").$type<DevolucaoItem[]>().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_devolucao_empresa_idx").on(t.empresaId),
    index("nk_devolucao_entrada_idx").on(t.entradaId),
  ],
);

/** Inutilização de numeração — intervalo de nota que não será mais usado */
export const inutilizacoes = pgTable(
  "nk_inutilizacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    modelo: text("modelo").notNull().default("NFC-e"),
    serie: text("serie").notNull().default("1"),
    numeroInicial: integer("numero_inicial").notNull(),
    numeroFinal: integer("numero_final").notNull(),
    justificativa: text("justificativa").notNull(),
    /** homologado → cancelado */
    status: text("status").notNull().default("homologado"),
    protocolo: text("protocolo").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_inutilizacao_empresa_idx").on(t.empresaId),
    index("nk_inutilizacao_modelo_idx").on(t.empresaId, t.modelo, t.serie),
  ],
);

/** Eventos fiscais da NF-e/NFC-e — carta de correção e cancelamento */
export const eventosFiscais = pgTable(
  "nk_evento_fiscal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    vendaId: uuid("venda_id").notNull(),
    chave: text("chave").notNull().default(""),
    /** carta_correcao | cancelamento */
    tipo: text("tipo").notNull(),
    /** número do evento por chave (1 a 20 na carta de correção) */
    sequencia: integer("sequencia").notNull().default(1),
    descricao: text("descricao").notNull(),
    protocolo: text("protocolo").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_evento_empresa_idx").on(t.empresaId),
    index("nk_evento_venda_idx").on(t.vendaId),
  ],
);

/** Trilha de auditoria multi-tenant (Fase 1) — usuário, data, ação, registro e alterações */
export const auditorias = pgTable(
  "nk_auditoria",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id"),
    usuarioNome: text("usuario_nome").notNull().default(""),
    usuarioPapel: text("usuario_papel").notNull().default(""),
    acao: text("acao").notNull(),
    entidade: text("entidade").notNull(),
    registroId: text("registro_id").notNull().default(""),
    resumo: text("resumo").notNull().default(""),
    alteracoes: jsonb("alteracoes").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_auditoria_empresa_data_idx").on(t.empresaId, t.createdAt),
    index("nk_auditoria_empresa_acao_idx").on(t.empresaId, t.acao),
  ],
);

/** Sessão de caixa por operador (Fase 2) — abertura, apuração por forma e fechamento */
export const caixaSessoes = pgTable(
  "nk_caixa_sessao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    terminal: text("terminal").notNull().default("CAIXA 1"),
    operadorId: uuid("operador_id").notNull().references(() => usuarios.id),
    operadorNome: text("operador_nome").notNull(),
    /** aberto | fechado */
    status: text("status").notNull().default("aberto"),
    saldoInicial: numeric("saldo_inicial", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    valoresEsperados: jsonb("valores_esperados").$type<Record<string, number>>().default({}),
    valoresInformados: jsonb("valores_informados").$type<Record<string, number>>().default({}),
    diferencas: jsonb("diferencas").$type<Record<string, number>>().default({}),
    totalEsperado: numeric("total_esperado", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    totalInformado: numeric("total_informado", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    diferencaTotal: numeric("diferenca_total", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    observacaoAbertura: text("observacao_abertura").default(""),
    justificativaFechamento: text("justificativa_fechamento").default(""),
    abertoEm: timestamp("aberto_em", { withTimezone: true }).defaultNow(),
    fechadoEm: timestamp("fechado_em", { withTimezone: true }),
    fechadoPorId: uuid("fechado_por_id"),
    fechadoPorNome: text("fechado_por_nome").default(""),
    reabertoEm: timestamp("reaberto_em", { withTimezone: true }),
    reabertoPorNome: text("reaberto_por_nome").default(""),
    justificativaReabertura: text("justificativa_reabertura").default(""),
    /** null | pendente | homologado — aprovação de quebra no fechamento às cegas */
    statusAprovacao: text("status_aprovacao"),
    homologadoPorUsuarioId: uuid("homologado_por_usuario_id"),
    /** fundo de troco provisionado para a próxima abertura (R$ 100,00 por padrão) */
    fundoTroco: numeric("fundo_troco", { precision: 12, scale: 2, mode: "number" }),
  },
  (t) => [
    index("nk_caixa_sessao_empresa_idx").on(t.empresaId, t.abertoEm),
    index("nk_caixa_sessao_operador_idx").on(t.empresaId, t.operadorId, t.status),
  ],
);

/** Movimentações financeiras de caixa (Fase 2) — suprimento, sangria, estorno e ajuste */
export const caixaMovimentos = pgTable(
  "nk_caixa_movimento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    sessaoId: uuid("sessao_id").notNull().references(() => caixaSessoes.id, { onDelete: "cascade" }),
    /** suprimento | sangria | estorno | ajuste */
    tipo: text("tipo").notNull(),
    forma: text("forma").notNull().default("dinheiro"),
    valor: numeric("valor", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    motivo: text("motivo").notNull().default(""),
    vendaId: uuid("venda_id"),
    usuarioId: uuid("usuario_id"),
    usuarioNome: text("usuario_nome").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_caixa_mov_sessao_idx").on(t.sessaoId),
    index("nk_caixa_mov_empresa_idx").on(t.empresaId),
  ],
);

/**
 * Log de quebra de caixa (fechamento às cegas).
 * `SOBRA` quando Valor_Informado > Valor_Esperado; `FALTA` no caso contrário.
 * `homologadoPorUsuarioId` só é preenchido por usuário com `caixa.homologar`.
 */
export const caixaQuebraLogs = pgTable(
  "nk_caixa_quebra_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    sessaoId: uuid("sessao_id").notNull().references(() => caixaSessoes.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuarios.id),
    valorDiferenca: numeric("valor_diferenca", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    tipo: text("tipo").notNull().default("FALTA"),
    justificativa: text("justificativa").notNull().default(""),
    homologadoPorUsuarioId: uuid("homologado_por_usuario_id"),
    homologadoEm: timestamp("homologado_em", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_caixa_quebra_sessao_idx").on(t.sessaoId),
    index("nk_caixa_quebra_empresa_idx").on(t.empresaId, t.createdAt),
  ],
);

/** Configuração de PDV e impressão do cupom por empresa (Etapa 1: confirmação, vias, logo, cabeçalho, cancelados, desconto por item, uma linha, confissão, layout 80mm/A4 + rodapé). JSON sanitizado em `src/lib/pdvImpressao.ts`; nunca guarda segredo. */
export const pdvConfigs = pgTable("nk_pdv_config", {
  empresaId: uuid("empresa_id").primaryKey().references(() => empresas.id, { onDelete: "cascade" }),
  dados: jsonb("dados").$type<Record<string, unknown>>().notNull().default({}),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

export type CaixaQuebraLogRow = typeof caixaQuebraLogs.$inferSelect;

/**
 * Marca de versão das migrações aditivas do boot (`src/db/migracao.ts`): evita repetir dezenas de
 * comandos de DDL a cada cold start quando há muitos assinantes usando o sistema ao mesmo tempo.
 */
export const manutencao = pgTable("nk_manutencao", {
  chave: text("chave").primaryKey(),
  valor: text("valor").notNull(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

export type DevolucaoItem = {
  produtoId: string | null;
  nome: string;
  unidade: string;
  ncm: string;
  cfop: string;
  qtd: number;
  custo: number;
  total: number;
};

export type EntradaItem = {
  /** produto interno vinculado (null = novo, criado ao lançar) */
  produtoId: string | null;
  nome: string;
  nomeFornecedor?: string;
  sku: string;
  ncm: string;
  cfop: string;
  unidade: string;
  gtin?: string;
  qtd: number;
  qtdNota: number;
  custo: number;
  preco: number;
};

export type EmpresaRow = typeof empresas.$inferSelect;
export type ProdutoRow = typeof produtos.$inferSelect;
export type ClienteRow = typeof clientes.$inferSelect;
export type FornecedorRow = typeof fornecedores.$inferSelect;
export type VendaRow = typeof vendas.$inferSelect;
export type VendaItemRow = typeof vendaItens.$inferSelect;
export type MovimentoRow = typeof movimentos.$inferSelect;
export type EntradaRow = typeof entradas.$inferSelect;
export type DevolucaoRow = typeof devolucoes.$inferSelect;
export type InutilizacaoRow = typeof inutilizacoes.$inferSelect;
export type EventoFiscalRow = typeof eventosFiscais.$inferSelect;
export type ContaRow = typeof contas.$inferSelect;
export type MdfeRow = typeof mdfes.$inferSelect;
export type UsuarioRow = typeof usuarios.$inferSelect;
export type AuditoriaRow = typeof auditorias.$inferSelect;
/** Catálogo versionado de preços dos planos ERP; o snapshot em cada contrato permanece imutável. */
export const assinaturaPrecos = pgTable(
  "nk_assinatura_preco",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planoId: text("plano_id").notNull(),
    precoMensal: numeric("preco_mensal", { precision: 12, scale: 2, mode: "number" }).notNull(),
    descontoAnualPct: numeric("desconto_anual_pct", { precision: 5, scale: 2, mode: "number" }).notNull().default(20),
    /** vigente | expirado | rascunho */
    status: text("status").notNull().default("vigente"),
    vigenciaInicio: timestamp("vigencia_inicio", { withTimezone: true }).notNull().defaultNow(),
    vigenciaFim: timestamp("vigencia_fim", { withTimezone: true }),
    motivo: text("motivo").notNull().default(""),
    autor: text("autor").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_ass_preco_plano_vigencia_idx").on(t.planoId, t.status, t.vigenciaInicio),
    uniqueIndex("nk_ass_preco_vigente_plano_uidx").on(t.planoId).where(sql`${t.status} = 'vigente'`),
  ],
);

export type AssinaturaPrecoRow = typeof assinaturaPrecos.$inferSelect;

/** Assinatura comercial recorrente por CNPJ com gateway (Asaas / Stripe / Sandbox) */
export const assinaturas = pgTable(
  "nk_assinatura",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    /** CNPJ de 14 dígitos (sem máscara) titular da assinatura recorrente */
    cnpj: text("cnpj").notNull(),
    razaoSocial: text("razao_social").notNull().default(""),
    emailCobranca: text("email_cobranca").notNull().default(""),
    /** me | loja_mais */
    planoId: text("plano_id").notNull(),
    /** mensal | anual */
    ciclo: text("ciclo").notNull().default("mensal"),
    /** pix | boleto | cartao */
    formaPagamento: text("forma_pagamento").notNull().default("pix"),
    valorCiclo: numeric("valor_ciclo", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    /** Versão de catálogo no momento da contratação; null mantém compatibilidade com contratos legados. */
    precoId: uuid("preco_id").references(() => assinaturaPrecos.id, { onDelete: "set null" }),
    origemValor: text("origem_valor").notNull().default("catalogo"),
    observacaoValor: text("observacao_valor"),
    /** ativa | aguardando_pagamento | inadimplente | cancelada */
    status: text("status").notNull().default("aguardando_pagamento"),
    /** asaas | stripe | sandbox */
    gateway: text("gateway").notNull().default("sandbox"),
    gatewayCustomerId: text("gateway_customer_id").default(""),
    gatewaySubscriptionId: text("gateway_subscription_id").default(""),
    /** somente metadados não sensíveis (nunca armazenar número completo nem CVV) */
    cartaoBandeira: text("cartao_bandeira").default(""),
    cartaoUltimos4: text("cartao_ultimos4").default(""),
    proximoVencimento: date("proximo_vencimento").notNull(),
    cancelarAoFimDoCiclo: boolean("cancelar_ao_fim_do_ciclo").notNull().default(false),
    canceladaEm: timestamp("cancelada_em", { withTimezone: true }),
    motivoCancelamento: text("motivo_cancelamento").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_assinatura_empresa_idx").on(t.empresaId),
    index("nk_assinatura_cnpj_idx").on(t.cnpj),
    index("nk_assinatura_gateway_sub_idx").on(t.gatewaySubscriptionId),
    index("nk_assinatura_preco_id_idx").on(t.precoId),
  ],
);

/** Faturas geradas pela recorrência da assinatura (PIX, Boleto ou Cartão) */
export const assinaturaFaturas = pgTable(
  "nk_assinatura_fatura",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    assinaturaId: uuid("assinatura_id").notNull().references(() => assinaturas.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    cnpj: text("cnpj").notNull(),
    planoId: text("plano_id").notNull(),
    ciclo: text("ciclo").notNull().default("mensal"),
    competencia: text("competencia").notNull().default(""),
    valor: numeric("valor", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    /** Versão que originou a fatura; legadas ficam sem vínculo e sem backfill. */
    precoId: uuid("preco_id").references(() => assinaturaPrecos.id, { onDelete: "set null" }),
    formaPagamento: text("forma_pagamento").notNull().default("pix"),
    /** pendente | paga | vencida | cancelada | estornada */
    status: text("status").notNull().default("pendente"),
    vencimento: date("vencimento").notNull(),
    pagoEm: timestamp("pago_em", { withTimezone: true }),
    gateway: text("gateway").notNull().default("sandbox"),
    gatewayPaymentId: text("gateway_payment_id").default(""),
    checkoutUrl: text("checkout_url").default(""),
    pixPayload: text("pix_payload").default(""),
    linhaDigitavel: text("linha_digitavel").default(""),
    nsuAutorizacao: text("nsu_autorizacao").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("nk_ass_fatura_empresa_idx").on(t.empresaId, t.createdAt),
    index("nk_ass_fatura_ass_idx").on(t.assinaturaId),
    index("nk_ass_fatura_gw_pay_idx").on(t.gatewayPaymentId),
    index("nk_ass_fatura_preco_id_idx").on(t.precoId),
  ],
);

/** Proposta individual de reajuste; o contrato só muda após aceite registrado e gateway sincronizado. */
export const assinaturaReajustes = pgTable(
  "nk_assinatura_reajuste",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assinaturaId: uuid("assinatura_id").notNull().references(() => assinaturas.id, { onDelete: "cascade" }),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    precoReferenciaId: uuid("preco_referencia_id").references(() => assinaturaPrecos.id, { onDelete: "set null" }),
    valorAtual: numeric("valor_atual", { precision: 12, scale: 2, mode: "number" }).notNull(),
    valorProposto: numeric("valor_proposto", { precision: 12, scale: 2, mode: "number" }).notNull(),
    motivo: text("motivo").notNull(),
    /** proposta | aceita_pendente_gateway | aplicada | recusada */
    status: text("status").notNull().default("proposta"),
    propostoPor: text("proposto_por").notNull(),
    propostaEm: timestamp("proposta_em", { withTimezone: true }).notNull().defaultNow(),
    canalDecisao: text("canal_decisao"),
    decididoPor: text("decidido_por"),
    decisaoRegistradaPor: text("decisao_registrada_por"),
    decididoEm: timestamp("decidido_em", { withTimezone: true }),
    evidenciaAceite: text("evidencia_aceite"),
    aplicadoEm: timestamp("aplicado_em", { withTimezone: true }),
    erroGateway: text("erro_gateway"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("nk_ass_reajuste_empresa_data_idx").on(t.empresaId, t.propostaEm),
    index("nk_ass_reajuste_ass_status_idx").on(t.assinaturaId, t.status),
    uniqueIndex("nk_ass_reajuste_aberto_ass_uidx")
      .on(t.assinaturaId)
      .where(sql`${t.status} in ('proposta', 'aceita_pendente_gateway')`),
  ],
);

export type AssinaturaReajusteRow = typeof assinaturaReajustes.$inferSelect;

/** Trilha imutável de alterações de catálogo e negociações; sem dados sensíveis. */
export const assinaturaAuditoriaPrecos = pgTable("nk_assinatura_auditoria_preco", {
  id: uuid("id").primaryKey().defaultRandom(),
  empresaId: uuid("empresa_id").references(() => empresas.id, { onDelete: "set null" }),
  assinaturaId: uuid("assinatura_id").references(() => assinaturas.id, { onDelete: "set null" }),
  precoId: uuid("preco_id").references(() => assinaturaPrecos.id, { onDelete: "set null" }),
  acao: text("acao").notNull(),
  autor: text("autor").notNull(),
  antes: jsonb("antes").$type<Record<string, unknown>>().notNull().default({}),
  depois: jsonb("depois").$type<Record<string, unknown>>().notNull().default({}),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("nk_ass_aud_preco_data_idx").on(t.criadoEm), index("nk_ass_aud_preco_ass_idx").on(t.assinaturaId)]);


export type CaixaSessaoRow = typeof caixaSessoes.$inferSelect;
export type CaixaMovimentoRow = typeof caixaMovimentos.$inferSelect;
export type AssinaturaRow = typeof assinaturas.$inferSelect;
export type AssinaturaFaturaRow = typeof assinaturaFaturas.$inferSelect;


/* ------------------------------------------------------------------ gestão de assinantes (área técnica) */

/** Linha do tempo interna por empresa: nota, contato, promessa de pagamento, prorrogação de teste, cortesia, etiquetas. Invisível ao contratante. */
export const plataformaEventos = pgTable(
  "nk_plataforma_evento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    /** nota | contato | promessa | prorrogacao | cortesia | etiqueta */
    tipo: text("tipo").notNull(),
    /** whatsapp | email | telefone | presencial | outro (contato) */
    canal: text("canal").notNull().default(""),
    /** atendeu | nao_atendeu | prometeu_pagar | recusou | sem_retorno (contato) */
    resultado: text("resultado").notNull().default(""),
    texto: text("texto").notNull().default(""),
    promessaAte: date("promessa_ate"),
    autorId: uuid("autor_id"),
    autorNome: text("autor_nome").notNull().default(""),
    dados: jsonb("dados").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("nk_plat_evento_empresa_idx").on(t.empresaId, t.createdAt)],
);

/** Atributos comerciais internos (1 linha por empresa): responsável, etiquetas e cortesia. */
export const plataformaEmpresas = pgTable("nk_plataforma_empresa", {
  empresaId: uuid("empresa_id").primaryKey().references(() => empresas.id, { onDelete: "cascade" }),
  responsavelNome: text("responsavel_nome").notNull().default(""),
  etiquetas: jsonb("etiquetas").$type<string[]>().notNull().default([]),
  cortesiaAte: date("cortesia_ate"),
  cortesiaMotivo: text("cortesia_motivo").notNull().default(""),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).defaultNow(),
  atualizadoPor: text("atualizado_por").notNull().default(""),
});

/** Retrato diário do MRR (gravado quando alguém abre /plataforma): dá histórico real de crescimento e churn. */
export const plataformaMrrDia = pgTable("nk_plataforma_mrr_dia", {
  dia: date("dia").primaryKey(),
  mrr: numeric("mrr", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
  assinaturasAtivas: integer("assinaturas_ativas").notNull().default(0),
  empresas: integer("empresas").notNull().default(0),
  valorVencido: numeric("valor_vencido", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
  faturasVencidas: integer("faturas_vencidas").notNull().default(0),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).defaultNow(),
});

/** bytea como Buffer (conteúdo de contratos, já CIFRADO pela aplicação). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** Contrato assinado digitalmente anexado a uma empresa (área técnica). Conteúdo cifrado (AES-256-GCM); metadados em claro. Nunca apagado: o antigo é arquivado. */
export const plataformaContratos = pgTable(
  "nk_plataforma_contrato",
  {
    id: uuid("id").primaryKey(),
    empresaId: uuid("empresa_id").notNull().references(() => empresas.id, { onDelete: "cascade" }),
    nomeArquivo: text("nome_arquivo").notNull(),
    /** pdf | p7s | p7m | xml */
    formato: text("formato").notNull(),
    mime: text("mime").notNull(),
    tamanho: integer("tamanho").notNull(),
    sha256: text("sha256").notNull(),
    conteudoCifrado: bytea("conteudo_cifrado").notNull(),
    assinaturaDetectada: boolean("assinatura_detectada").notNull().default(false),
    qtdAssinaturas: integer("qtd_assinaturas").notNull().default(0),
    padrao: text("padrao").notNull().default(""),
    /** icp_brasil | govbr | outro */
    tipoAssinatura: text("tipo_assinatura").notNull().default(""),
    assinadoEm: date("assinado_em"),
    signatarios: text("signatarios").notNull().default(""),
    vigenciaInicio: date("vigencia_inicio"),
    vigenciaFim: date("vigencia_fim"),
    observacao: text("observacao").notNull().default(""),
    /** vigente | arquivado */
    status: text("status").notNull().default("vigente"),
    enviadoPorId: uuid("enviado_por_id"),
    enviadoPorNome: text("enviado_por_nome").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    arquivadoEm: timestamp("arquivado_em", { withTimezone: true }),
    arquivadoPor: text("arquivado_por").notNull().default(""),
    arquivadoMotivo: text("arquivado_motivo").notNull().default(""),
  },
  (t) => [index("nk_plat_contrato_empresa_idx").on(t.empresaId, t.createdAt)],
);
