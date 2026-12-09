import { sql } from "drizzle-orm";
import { db } from "@/db";

let aplicado = false;

/**
 * Versão das migrações aditivas deste arquivo. SEMPRE que um comando for acrescentado aqui, aumente
 * esta versão: o boot só roda os comandos quando a versão gravada no banco é diferente desta. Sem
 * isso, cada instância nova do servidor (cold start) executaria dezenas de comandos de DDL, cada um
 * com lock na tabela, e o banco ficaria lento com muitos assinantes usando ao mesmo tempo.
 */
const VERSAO_MIGRACOES = "2026-12-09-pdv-2";

/**
 * Garante de forma idempotente e aditiva as colunas/tabelas novas das Fases 1, 2 e 3
 * sem apagar nenhum dado cadastrado e sem tocar nas tabelas legadas.
 */
export async function garantirMigracoesNk() {
  if (aplicado) return;
  let gravada: string | null = null;
  try {
    const marca = await db.execute(sql`select valor from nk_manutencao where chave = 'migracoes_nk'`);
    gravada = (marca.rows[0] as { valor?: string } | undefined)?.valor ?? null;
  } catch {
    gravada = null; // a tabela de marca ainda não existe: aplica tudo
  }
  if (gravada === VERSAO_MIGRACOES) {
    aplicado = true;
    return;
  }
  await db.execute(sql`create table if not exists nk_manutencao (chave text primary key, valor text not null, atualizado_em timestamptz not null default now())`);
  await db.execute(sql`
    alter table nk_usuario
      add column if not exists ativo boolean not null default true,
      add column if not exists atualizado_em timestamptz default now()
  `);
  await db.execute(sql`create index if not exists nk_usuario_empresa_idx on nk_usuario (empresa_id)`);
  await db.execute(sql`
    create table if not exists nk_produto_apresentacao (
      produto_id uuid primary key references nk_produto (id) on delete cascade,
      cardapio boolean not null default false,
      imagem_jpeg text,
      imagem_versao text
    )
  `);
  await db.execute(sql`
    alter table nk_produto
      add column if not exists preco_promo numeric(12,4),
      add column if not exists promocao_inicio date,
      add column if not exists promocao_fim date,
      add column if not exists destacar_promo boolean not null default false,
      add column if not exists desconto_maximo numeric(6,2) not null default 0,
      add column if not exists controla_estoque boolean not null default true,
      add column if not exists codigo_balanca integer,
      add column if not exists ipi_cst text not null default '00',
      add column if not exists ipi_aliq numeric(6,2) not null default 0,
      add column if not exists mva numeric(6,2) not null default 0,
      add column if not exists origem_mercadoria text not null default '0',
      add column if not exists info_nfe text not null default '',
      add column if not exists isento_icms boolean not null default false
  `);
  await db.execute(sql`
    create table if not exists nk_auditoria (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      usuario_id uuid,
      usuario_nome text not null default '',
      usuario_papel text not null default '',
      acao text not null,
      entidade text not null,
      registro_id text not null default '',
      resumo text not null default '',
      alteracoes jsonb default '{}'::jsonb,
      created_at timestamptz default now()
    )
  `);
  await db.execute(sql`create index if not exists nk_auditoria_empresa_data_idx on nk_auditoria (empresa_id, created_at)`);
  await db.execute(sql`create index if not exists nk_auditoria_empresa_acao_idx on nk_auditoria (empresa_id, acao)`);

  // Fase 2, Fase 3 e Emissor Fiscal — Vínculos de caixa, XML real e rastreamento SEFAZ em nk_venda
  await db.execute(sql`
    alter table nk_venda
      add column if not exists operador_id uuid,
      add column if not exists caixa_sessao_id uuid,
      add column if not exists xml_fiscal text,
      add column if not exists status_sefaz text default 'simulado',
      add column if not exists cstat_sefaz text default '100',
      add column if not exists motivo_sefaz text default '',
      add column if not exists emissor_provedor text default 'local',
      add column if not exists situacao_fiscal text,
      add column if not exists protocolo_origem text,
      add column if not exists status_comercial text
  `);
  await db.execute(sql`create index if not exists nk_venda_status_sefaz_idx on nk_venda (empresa_id, status_sefaz)`);
  await db.execute(sql`create index if not exists nk_venda_situacao_fiscal_idx on nk_venda (empresa_id, situacao_fiscal)`);
  await db.execute(sql`create index if not exists nk_venda_caixa_sessao_idx on nk_venda (caixa_sessao_id)`);
  await db.execute(sql`
    create table if not exists nk_caixa_sessao (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      numero integer not null,
      terminal text not null default 'CAIXA 1',
      operador_id uuid not null references nk_usuario (id),
      operador_nome text not null,
      status text not null default 'aberto',
      saldo_inicial numeric(12, 2) not null default 0,
      valores_esperados jsonb default '{}'::jsonb,
      valores_informados jsonb default '{}'::jsonb,
      diferencas jsonb default '{}'::jsonb,
      total_esperado numeric(12, 2) not null default 0,
      total_informado numeric(12, 2) not null default 0,
      diferenca_total numeric(12, 2) not null default 0,
      observacao_abertura text default '',
      justificativa_fechamento text default '',
      aberto_em timestamptz default now(),
      fechado_em timestamptz,
      fechado_por_id uuid,
      fechado_por_nome text default '',
      reaberto_em timestamptz,
      reaberto_por_nome text default '',
      justificativa_reabertura text default ''
    )
  `);
  await db.execute(sql`create index if not exists nk_caixa_sessao_empresa_idx on nk_caixa_sessao (empresa_id, aberto_em)`);
  await db.execute(sql`create index if not exists nk_caixa_sessao_operador_idx on nk_caixa_sessao (empresa_id, operador_id, status)`);
  await db.execute(sql`
    create unique index if not exists nk_caixa_sessao_operador_aberto_uidx
      on nk_caixa_sessao (empresa_id, operador_id)
      where status = 'aberto'
  `);
  await db.execute(sql`
    create table if not exists nk_caixa_movimento (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      sessao_id uuid not null references nk_caixa_sessao (id) on delete cascade,
      tipo text not null,
      forma text not null default 'dinheiro',
      valor numeric(12, 2) not null default 0,
      motivo text not null default '',
      venda_id uuid,
      usuario_id uuid,
      usuario_nome text not null default '',
      created_at timestamptz default now()
    )
  `);
  await db.execute(sql`create index if not exists nk_caixa_mov_sessao_idx on nk_caixa_movimento (sessao_id)`);
  await db.execute(sql`create index if not exists nk_caixa_mov_empresa_idx on nk_caixa_movimento (empresa_id)`);

  // Assinatura comercial recorrente por CNPJ com gateway
  await db.execute(sql`
    create table if not exists nk_assinatura (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      cnpj text not null,
      razao_social text not null default '',
      email_cobranca text not null default '',
      plano_id text not null,
      ciclo text not null default 'mensal',
      forma_pagamento text not null default 'pix',
      valor_ciclo numeric(12, 2) not null default 0,
      status text not null default 'aguardando_pagamento',
      gateway text not null default 'sandbox',
      gateway_customer_id text default '',
      gateway_subscription_id text default '',
      cartao_bandeira text default '',
      cartao_ultimos4 text default '',
      proximo_vencimento date not null,
      cancelar_ao_fim_do_ciclo boolean not null default false,
      cancelada_em timestamptz,
      motivo_cancelamento text default '',
      created_at timestamptz default now(),
      atualizado_em timestamptz default now()
    )
  `);
  await db.execute(sql`create index if not exists nk_assinatura_empresa_idx on nk_assinatura (empresa_id)`);
  await db.execute(sql`create index if not exists nk_assinatura_cnpj_idx on nk_assinatura (cnpj)`);
  await db.execute(sql`create index if not exists nk_assinatura_gateway_sub_idx on nk_assinatura (gateway_subscription_id)`);
  await db.execute(sql`
    create table if not exists nk_assinatura_fatura (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      assinatura_id uuid not null references nk_assinatura (id) on delete cascade,
      numero integer not null,
      cnpj text not null,
      plano_id text not null,
      ciclo text not null default 'mensal',
      competencia text not null default '',
      valor numeric(12, 2) not null default 0,
      forma_pagamento text not null default 'pix',
      status text not null default 'pendente',
      vencimento date not null,
      pago_em timestamptz,
      gateway text not null default 'sandbox',
      gateway_payment_id text default '',
      checkout_url text default '',
      pix_payload text default '',
      linha_digitavel text default '',
      nsu_autorizacao text default '',
      created_at timestamptz default now()
    )
  `);
  await db.execute(sql`create index if not exists nk_ass_fatura_empresa_idx on nk_assinatura_fatura (empresa_id, created_at)`);
  await db.execute(sql`create index if not exists nk_ass_fatura_ass_idx on nk_assinatura_fatura (assinatura_id)`);
  await db.execute(sql`create index if not exists nk_ass_fatura_gw_pay_idx on nk_assinatura_fatura (gateway_payment_id)`);

  // Catálogo versionado dos planos ERP. Seed somente se não houver uma versão vigente;
  // nunca recalcula nem atualiza valor_ciclo de contrato ou valor de fatura existente.
  await db.execute(sql`
    create table if not exists nk_assinatura_preco (
      id uuid primary key default gen_random_uuid(),
      plano_id text not null,
      preco_mensal numeric(12,2) not null,
      desconto_anual_pct numeric(5,2) not null default 20,
      status text not null default 'vigente',
      vigencia_inicio timestamptz not null default now(),
      vigencia_fim timestamptz,
      motivo text not null default '',
      autor text not null default '',
      created_at timestamptz not null default now(),
      atualizado_em timestamptz not null default now(),
      constraint nk_ass_preco_valor_chk check (preco_mensal >= 0),
      constraint nk_ass_preco_desconto_chk check (desconto_anual_pct >= 0 and desconto_anual_pct <= 100),
      constraint nk_ass_preco_status_chk check (status in ('vigente','expirado','rascunho')),
      constraint nk_ass_preco_vigencia_chk check (vigencia_fim is null or vigencia_fim > vigencia_inicio)
    )
  `);
  await db.execute(sql`create index if not exists nk_ass_preco_plano_vigencia_idx on nk_assinatura_preco (plano_id, status, vigencia_inicio desc)`);
  await db.execute(sql`create unique index if not exists nk_ass_preco_vigente_plano_uidx on nk_assinatura_preco (plano_id) where status = 'vigente'`);
  await db.execute(sql`alter table nk_assinatura add column if not exists preco_id uuid`);
  await db.execute(sql`alter table nk_assinatura add column if not exists origem_valor text not null default 'catalogo', add column if not exists observacao_valor text`);
  await db.execute(sql`alter table nk_assinatura_fatura add column if not exists preco_id uuid`);
  await db.execute(sql`
    do $$ begin
      if not exists (select 1 from pg_constraint where conname = 'nk_assinatura_preco_id_fk' and conrelid = 'nk_assinatura'::regclass) then
        alter table nk_assinatura add constraint nk_assinatura_preco_id_fk foreign key (preco_id) references nk_assinatura_preco(id) on delete set null;
      end if;
      if not exists (select 1 from pg_constraint where conname = 'nk_ass_fatura_preco_id_fk' and conrelid = 'nk_assinatura_fatura'::regclass) then
        alter table nk_assinatura_fatura add constraint nk_ass_fatura_preco_id_fk foreign key (preco_id) references nk_assinatura_preco(id) on delete set null;
      end if;
    end $$
  `);
  await db.execute(sql`create index if not exists nk_assinatura_preco_id_idx on nk_assinatura (preco_id)`);
  await db.execute(sql`create index if not exists nk_ass_fatura_preco_id_idx on nk_assinatura_fatura (preco_id)`);
  await db.execute(sql`
    insert into nk_assinatura_preco
      (plano_id, preco_mensal, desconto_anual_pct, status, vigencia_inicio, motivo, autor)
    values
      ('start', 0.00, 20.00, 'vigente', now(), 'Seed inicial: PLANOS_CFG atual (MEI Start).', 'migracao-20261201'),
      ('me', 49.90, 20.00, 'vigente', now(), 'Seed inicial: PLANOS_CFG atual (ME / Simples).', 'migracao-20261201'),
      ('loja_mais', 99.90, 20.00, 'vigente', now(), 'Seed inicial: PLANOS_CFG atual (Loja+).', 'migracao-20261201'),
      ('app', 59.90, 20.00, 'vigente', now(), 'Plano Android separado do ERP; somente novas contratações.', 'migracao-e7-e8')
    on conflict (plano_id) where status = 'vigente' do nothing
  `);


  // E8 · reajuste individual negociado. A proposta não atualiza contrato/fatura/gateway.
  await db.execute(sql`
    create table if not exists nk_assinatura_reajuste (
      id uuid primary key default gen_random_uuid(),
      assinatura_id uuid not null references nk_assinatura (id) on delete cascade,
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      preco_referencia_id uuid references nk_assinatura_preco (id) on delete set null,
      valor_atual numeric(12,2) not null,
      valor_proposto numeric(12,2) not null,
      motivo text not null,
      status text not null default 'proposta',
      proposto_por text not null,
      proposta_em timestamptz not null default now(),
      canal_decisao text,
      decidido_por text,
      decisao_registrada_por text,
      decidido_em timestamptz,
      evidencia_aceite text,
      aplicado_em timestamptz,
      erro_gateway text,
      created_at timestamptz not null default now(),
      atualizado_em timestamptz not null default now(),
      constraint nk_ass_reajuste_valores_chk check (valor_atual > 0 and valor_proposto > 0 and valor_atual <> valor_proposto),
      constraint nk_ass_reajuste_status_chk check (status in ('proposta','aceita_pendente_gateway','aplicada','recusada')),
      constraint nk_ass_reajuste_decisao_chk check (status = 'proposta' or (canal_decisao is not null and length(trim(coalesce(decidido_por,''))) >= 2 and length(trim(coalesce(evidencia_aceite,''))) >= 8 and decidido_em is not null)),
      constraint nk_ass_reajuste_aplicada_chk check (status <> 'aplicada' or aplicado_em is not null)
    )
  `);
  await db.execute(sql`create index if not exists nk_ass_reajuste_empresa_data_idx on nk_assinatura_reajuste (empresa_id, proposta_em desc)`);
  await db.execute(sql`create index if not exists nk_ass_reajuste_ass_status_idx on nk_assinatura_reajuste (assinatura_id, status)`);
  await db.execute(sql`create unique index if not exists nk_ass_reajuste_aberto_ass_uidx on nk_assinatura_reajuste (assinatura_id) where status in ('proposta','aceita_pendente_gateway')`);
  await db.execute(sql`create table if not exists nk_assinatura_auditoria_preco (id uuid primary key default gen_random_uuid(), empresa_id uuid references nk_empresa(id) on delete set null, assinatura_id uuid references nk_assinatura(id) on delete set null, preco_id uuid references nk_assinatura_preco(id) on delete set null, acao text not null, autor text not null, antes jsonb not null default '{}'::jsonb, depois jsonb not null default '{}'::jsonb, criado_em timestamptz not null default now())`);
  await db.execute(sql`create index if not exists nk_ass_aud_preco_data_idx on nk_assinatura_auditoria_preco (criado_em desc)`);
  await db.execute(sql`create index if not exists nk_ass_aud_preco_ass_idx on nk_assinatura_auditoria_preco (assinatura_id)`);

  // Etapa 1 (2026) — quebra de caixa e homologação: ADITIVO, sem RLS, sem tocar no legado.
  await db.execute(sql`
    alter table nk_caixa_sessao
      add column if not exists status_aprovacao text,
      add column if not exists homologado_por_usuario_id uuid,
      add column if not exists fundo_troco numeric(12, 2)
  `);
  await db.execute(sql`
    create table if not exists nk_caixa_quebra_log (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa (id) on delete cascade,
      sessao_id uuid not null references nk_caixa_sessao (id) on delete cascade,
      usuario_id uuid references nk_usuario (id),
      valor_diferenca numeric(12, 2) not null default 0,
      tipo text not null default 'FALTA',
      justificativa text not null default '',
      homologado_por_usuario_id uuid,
      homologado_em timestamptz,
      created_at timestamptz default now()
    )
  `);
  await db.execute(sql`create index if not exists nk_caixa_quebra_sessao_idx on nk_caixa_quebra_log (sessao_id)`);
  await db.execute(sql`create index if not exists nk_caixa_quebra_empresa_idx on nk_caixa_quebra_log (empresa_id, created_at)`);

  // Parametrização fiscal de produtos: somente tabelas novas, sem reescrever cadastros legados.
  await db.execute(sql`
    create table if not exists nk_fiscal_parametro (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa(id) on delete cascade,
      tipo text not null,
      codigo text not null default '',
      nome text not null,
      regime text not null default 'todos',
      dados jsonb not null default '{}'::jsonb,
      ativo boolean not null default true,
      criado_em timestamptz not null default now(),
      atualizado_em timestamptz not null default now()
    )
  `);
  await db.execute(sql`create index if not exists nk_fiscal_parametro_empresa_tipo_idx on nk_fiscal_parametro(empresa_id, tipo)`);
  await db.execute(sql`create unique index if not exists nk_fiscal_codigo_empresa_tipo_uidx on nk_fiscal_parametro(empresa_id, tipo, codigo) where tipo <> 'perfil'`);
  await db.execute(sql`create unique index if not exists nk_fiscal_perfil_empresa_nome_uidx on nk_fiscal_parametro(empresa_id, lower(nome)) where tipo = 'perfil'`);
  await db.execute(sql`
    create table if not exists nk_produto_tributacao (
      id uuid primary key default gen_random_uuid(),
      empresa_id uuid not null references nk_empresa(id) on delete cascade,
      produto_id uuid not null references nk_produto(id) on delete cascade,
      perfil_id uuid references nk_fiscal_parametro(id) on delete set null,
      dados jsonb not null default '{}'::jsonb,
      atualizado_em timestamptz not null default now()
    )
  `);
  await db.execute(sql`create unique index if not exists nk_produto_tributacao_produto_uidx on nk_produto_tributacao(produto_id)`);
  await db.execute(sql`create index if not exists nk_produto_tributacao_empresa_idx on nk_produto_tributacao(empresa_id)`);
  // Etapa 1 NCM: última cópia íntegra e trava persistente por empresa. Nenhum produto é alterado.
  await db.execute(sql`
    create table if not exists nk_catalogo_ncm (
      empresa_id uuid primary key references nk_empresa(id) on delete cascade,
      registros jsonb,
      hash text,
      referencia date,
      referencia_fonte text,
      ato text,
      total_registros integer not null default 0,
      total_codigos integer not null default 0,
      coletado_em timestamptz,
      tentativa_em timestamptz,
      falha_em timestamptz,
      erro text,
      lease_id uuid,
      lease_ate timestamptz,
      repetir_apos timestamptz
    )
  `);
  // Etapa 2 CEST: referência local por empresa (CEST ↔ NCM) com proveniência declarada.
  // Aditiva e idempotente: não altera nk_produto, notas, parâmetros ou legado.
  await db.execute(sql`
    create table if not exists nk_catalogo_cest (
      empresa_id uuid primary key references nk_empresa(id) on delete cascade,
      registros jsonb,
      hash text,
      fonte text,
      total_registros integer not null default 0,
      atualizado_em timestamptz
    )
  `);
  // Tabelas de domínio oficiais (CFOP/CST/CSOSN/origem/cClassTrib/cBenef) — dados públicos de referência,
  // semeados por script; aditivo/idempotente, sem tocar em produtos, notas, parâmetros ou legado.
  await db.execute(sql`
    create table if not exists nk_tabela_dominio (
      id uuid primary key default gen_random_uuid(),
      tipo text not null,
      codigo text not null,
      descricao text not null default '',
      uf text not null default '',
      vig_ini date,
      vig_fim date,
      fonte text not null default '',
      versao text not null default '',
      ativo boolean not null default true,
      criado_em timestamptz not null default now(),
      atualizado_em timestamptz not null default now()
    )
  `);
  await db.execute(sql`create unique index if not exists nk_tabela_dominio_tipo_codigo_uf_uidx on nk_tabela_dominio(tipo, codigo, uf)`);
  await db.execute(sql`create index if not exists nk_tabela_dominio_tipo_idx on nk_tabela_dominio(tipo)`);
  await db.execute(sql`
    create table if not exists nk_tabela_dominio_meta (
      tipo text primary key,
      fonte text not null default '',
      referencia text not null default '',
      url text not null default '',
      versao text not null default '',
      total integer not null default 0,
      atualizado_em timestamptz not null default now()
    )
  `);
  // Etapa 1 PDV/impressão: configuração do cupom por empresa (confirmação, vias,
  // logo, cabeçalho, cancelados, desconto por item, uma linha, confissão, layout).
  // Aditiva e idempotente: não altera vendas, produtos, caixa ou documentos.
  await db.execute(sql`
    create table if not exists nk_pdv_config (
      empresa_id uuid primary key references nk_empresa(id) on delete cascade,
      dados jsonb not null default '{}'::jsonb,
      atualizado_em timestamptz not null default now()
    )
  `);

  // Gestão de assinantes (área técnica): tabelas aditivas, sem tocar em dados existentes
  await db.execute(sql`create table if not exists nk_plataforma_evento (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references nk_empresa (id) on delete cascade,
  tipo text not null,
  canal text not null default '',
  resultado text not null default '',
  texto text not null default '',
  promessa_ate date,
  autor_id uuid,
  autor_nome text not null default '',
  dados jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
)`);
  await db.execute(sql`create index if not exists nk_plat_evento_empresa_idx on nk_plataforma_evento (empresa_id, created_at)`);
  await db.execute(sql`create table if not exists nk_plataforma_empresa (
  empresa_id uuid primary key references nk_empresa (id) on delete cascade,
  responsavel_nome text not null default '',
  etiquetas jsonb not null default '[]'::jsonb,
  cortesia_ate date,
  cortesia_motivo text not null default '',
  atualizado_em timestamptz default now(),
  atualizado_por text not null default ''
)`);
  await db.execute(sql`create table if not exists nk_plataforma_mrr_dia (
  dia date primary key,
  mrr numeric(14,2) not null default 0,
  assinaturas_ativas integer not null default 0,
  empresas integer not null default 0,
  valor_vencido numeric(14,2) not null default 0,
  faturas_vencidas integer not null default 0,
  atualizado_em timestamptz default now()
)`);


  // Contrato assinado digitalmente (área técnica): tabela aditiva; o conteúdo é cifrado pela aplicação
  await db.execute(sql`create table if not exists nk_plataforma_contrato (
  id uuid primary key,
  empresa_id uuid not null references nk_empresa (id) on delete cascade,
  nome_arquivo text not null,
  formato text not null,
  mime text not null,
  tamanho integer not null,
  sha256 text not null,
  conteudo_cifrado bytea not null,
  assinatura_detectada boolean not null default false,
  qtd_assinaturas integer not null default 0,
  padrao text not null default '',
  tipo_assinatura text not null default '',
  assinado_em date,
  signatarios text not null default '',
  vigencia_inicio date,
  vigencia_fim date,
  observacao text not null default '',
  status text not null default 'vigente',
  enviado_por_id uuid,
  enviado_por_nome text not null default '',
  created_at timestamptz default now(),
  arquivado_em timestamptz,
  arquivado_por text not null default '',
  arquivado_motivo text not null default ''
)`);
  await db.execute(sql`create index if not exists nk_plat_contrato_empresa_idx on nk_plataforma_contrato (empresa_id, created_at)`);

  // Consultas mais usadas por vários assinantes ao mesmo tempo: sync por delta e resumo/painel por período.
  await db.execute(sql`create index if not exists nk_produto_empresa_atualizado_idx on nk_produto (empresa_id, atualizado_em)`);
  await db.execute(sql`create index if not exists nk_venda_empresa_data_idx on nk_venda (empresa_id, data)`);

  await db.execute(sql`insert into nk_manutencao (chave, valor) values ('migracoes_nk', ${VERSAO_MIGRACOES}) on conflict (chave) do update set valor = excluded.valor, atualizado_em = now()`);

  aplicado = true;
}
