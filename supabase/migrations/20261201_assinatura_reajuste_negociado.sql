-- NKWAY E8 · reajuste individual negociado (Etapa 5)
-- Aditiva/idempotente: registra propostas e aceite; não altera assinaturas/faturas existentes.
-- A atualização de valor no contrato e Asaas só ocorre depois de aceite explícito.

begin;

create table if not exists public.nk_assinatura_reajuste (
  id uuid primary key default gen_random_uuid(),
  assinatura_id uuid not null references public.nk_assinatura(id) on delete cascade,
  empresa_id uuid not null references public.nk_empresa(id) on delete cascade,
  preco_referencia_id uuid references public.nk_assinatura_preco(id) on delete set null,
  valor_atual numeric(12,2) not null,
  valor_proposto numeric(12,2) not null,
  motivo text not null,
  status text not null default 'proposta', -- proposta | aceita_pendente_gateway | aplicada | recusada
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
);

create index if not exists nk_ass_reajuste_empresa_data_idx on public.nk_assinatura_reajuste (empresa_id, proposta_em desc);
create index if not exists nk_ass_reajuste_ass_status_idx on public.nk_assinatura_reajuste (assinatura_id, status);
create unique index if not exists nk_ass_reajuste_aberto_ass_uidx on public.nk_assinatura_reajuste (assinatura_id) where status in ('proposta','aceita_pendente_gateway');

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'nkway_app') then
    execute 'grant select, insert, update on table public.nk_assinatura_reajuste to nkway_app';
  end if;
end $$;

commit;
