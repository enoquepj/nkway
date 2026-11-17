-- NKWAY — gestão de assinantes na área técnica (/plataforma). ADITIVA e idempotente: só cria tabelas novas.
-- É aplicada automaticamente por src/db/migracao.ts no boot do servidor; não precisa rodar à mão.
-- Sem RLS por enquanto (mesma decisão das demais nk_*); o conteúdo de contratos é cifrado pela aplicação (AES-256-GCM).

create table if not exists nk_plataforma_evento (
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
);
create index if not exists nk_plat_evento_empresa_idx on nk_plataforma_evento (empresa_id, created_at);
create table if not exists nk_plataforma_empresa (
  empresa_id uuid primary key references nk_empresa (id) on delete cascade,
  responsavel_nome text not null default '',
  etiquetas jsonb not null default '[]'::jsonb,
  cortesia_ate date,
  cortesia_motivo text not null default '',
  atualizado_em timestamptz default now(),
  atualizado_por text not null default ''
);
create table if not exists nk_plataforma_mrr_dia (
  dia date primary key,
  mrr numeric(14,2) not null default 0,
  assinaturas_ativas integer not null default 0,
  empresas integer not null default 0,
  valor_vencido numeric(14,2) not null default 0,
  faturas_vencidas integer not null default 0,
  atualizado_em timestamptz default now()
);
