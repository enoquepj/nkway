-- NKWAY · Catálogo versionado de preços de assinatura ERP (Etapa 2)
-- Aditiva e idempotente. Não altera valor_ciclo, valores de faturas, planos
-- contratados nem assinaturas existentes. O seed serve somente novos contratos.
-- Não inclui o plano Android app-only (R$ 59,90), que é produto separado.

begin;

create table if not exists public.nk_assinatura_preco (
  id uuid primary key default gen_random_uuid(),
  plano_id text not null,
  preco_mensal numeric(12,2) not null,
  desconto_anual_pct numeric(5,2) not null default 20,
  status text not null default 'vigente', -- vigente | expirado | rascunho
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
);

create index if not exists nk_ass_preco_plano_vigencia_idx
  on public.nk_assinatura_preco (plano_id, status, vigencia_inicio desc);
create unique index if not exists nk_ass_preco_vigente_plano_uidx
  on public.nk_assinatura_preco (plano_id) where status = 'vigente';

-- Travas opcionais para ligar um contrato/fatura à versão usada na contratação.
-- Linhas antigas ficam NULL; nenhum snapshot é inferido ou reescrito.
alter table public.nk_assinatura
  add column if not exists preco_id uuid;
alter table public.nk_assinatura_fatura
  add column if not exists preco_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nk_assinatura_preco_id_fk' and conrelid = 'public.nk_assinatura'::regclass) then
    alter table public.nk_assinatura
      add constraint nk_assinatura_preco_id_fk
      foreign key (preco_id) references public.nk_assinatura_preco(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nk_ass_fatura_preco_id_fk' and conrelid = 'public.nk_assinatura_fatura'::regclass) then
    alter table public.nk_assinatura_fatura
      add constraint nk_ass_fatura_preco_id_fk
      foreign key (preco_id) references public.nk_assinatura_preco(id) on delete set null;
  end if;
end $$;

create index if not exists nk_assinatura_preco_id_idx on public.nk_assinatura (preco_id);
create index if not exists nk_ass_fatura_preco_id_idx on public.nk_assinatura_fatura (preco_id);

-- Seed versiona os preços ERP atuais de PLANOS_CFG sem substituir nenhuma
-- versão vigente que já exista. O desconto anual mantém a regra atual de 20%.
insert into public.nk_assinatura_preco
  (plano_id, preco_mensal, desconto_anual_pct, status, vigencia_inicio, motivo, autor)
values
  ('start', 0.00, 20.00, 'vigente', now(), 'Seed inicial: PLANOS_CFG atual (MEI Start).', 'migracao-20261201'),
  ('me', 49.90, 20.00, 'vigente', now(), 'Seed inicial: PLANOS_CFG atual (ME / Simples).', 'migracao-20261201'),
  ('loja_mais', 99.90, 20.00, 'vigente', now(), 'Seed inicial: PLANOS_CFG atual (Loja+).', 'migracao-20261201')
on conflict (plano_id) where status = 'vigente' do nothing;

-- O usuário app dedicado precisa ler e registrar versões; o restante da
-- autorização será feito server-side pela permissão plataforma.precos.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'nkway_app') then
    execute 'grant select, insert, update on table public.nk_assinatura_preco to nkway_app';
  end if;
end $$;

commit;
