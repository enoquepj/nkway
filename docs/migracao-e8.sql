-- NKWAY E7/E8 — compatível com o ERP atual (nk_*). Aditiva e idempotente.
-- 0. Retrato antes da migração. Nenhum valor contratado é atualizado.
select 'antes' as etapa, count(*) as contratos, coalesce(sum(valor_ciclo),0) as soma_contratada from nk_assinatura;
begin;
-- Catálogo e propostas já existem no main atual; IF NOT EXISTS preserva os dados.
create table if not exists nk_assinatura_preco (id uuid primary key default gen_random_uuid(), plano_id text not null, preco_mensal numeric(12,2) not null check (preco_mensal >= 0), desconto_anual_pct numeric(5,2) not null default 20 check (desconto_anual_pct between 0 and 100), status text not null default 'vigente' check (status in ('vigente','expirado','rascunho')), vigencia_inicio timestamptz not null default now(), vigencia_fim timestamptz, motivo text not null default '', autor text not null default '', created_at timestamptz default now(), atualizado_em timestamptz default now());
create table if not exists nk_assinatura_reajuste (id uuid primary key default gen_random_uuid(), assinatura_id uuid not null references nk_assinatura(id) on delete cascade, empresa_id uuid not null references nk_empresa(id) on delete cascade, preco_referencia_id uuid references nk_assinatura_preco(id) on delete set null, valor_atual numeric(12,2) not null check (valor_atual > 0), valor_proposto numeric(12,2) not null check (valor_proposto > 0), motivo text not null, status text not null default 'proposta' check (status in ('proposta','aceita_pendente_gateway','aplicada','recusada')), proposto_por text not null, proposta_em timestamptz not null default now(), canal_decisao text, decidido_por text, decisao_registrada_por text, decidido_em timestamptz, evidencia_aceite text, aplicado_em timestamptz, erro_gateway text, created_at timestamptz not null default now(), atualizado_em timestamptz not null default now());
create table if not exists nk_assinatura_auditoria_preco (id uuid primary key default gen_random_uuid(), empresa_id uuid references nk_empresa(id) on delete set null, assinatura_id uuid references nk_assinatura(id) on delete set null, preco_id uuid references nk_assinatura_preco(id) on delete set null, acao text not null, autor text not null, antes jsonb not null default '{}'::jsonb, depois jsonb not null default '{}'::jsonb, criado_em timestamptz not null default now());
alter table nk_assinatura add column if not exists preco_id uuid;
alter table nk_assinatura add column if not exists origem_valor text not null default 'catalogo';
alter table nk_assinatura add column if not exists observacao_valor text;
alter table nk_assinatura_fatura add column if not exists preco_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nk_assinatura_preco_id_fk' and conrelid = 'nk_assinatura'::regclass) then alter table nk_assinatura add constraint nk_assinatura_preco_id_fk foreign key (preco_id) references nk_assinatura_preco(id) on delete set null; end if;
  if not exists (select 1 from pg_constraint where conname = 'nk_ass_fatura_preco_id_fk' and conrelid = 'nk_assinatura_fatura'::regclass) then alter table nk_assinatura_fatura add constraint nk_ass_fatura_preco_id_fk foreign key (preco_id) references nk_assinatura_preco(id) on delete set null; end if;
end $$;
create unique index if not exists nk_ass_preco_vigente_plano_uidx on nk_assinatura_preco(plano_id) where status='vigente';
create index if not exists nk_ass_preco_plano_vigencia_idx on nk_assinatura_preco(plano_id,status,vigencia_inicio desc);
create index if not exists nk_assinatura_preco_id_idx on nk_assinatura(preco_id);
create index if not exists nk_ass_fatura_preco_id_idx on nk_assinatura_fatura(preco_id);
create index if not exists nk_ass_reajuste_ass_status_idx on nk_assinatura_reajuste(assinatura_id,status);
create index if not exists nk_ass_reajuste_empresa_data_idx on nk_assinatura_reajuste(empresa_id,proposta_em desc);
create unique index if not exists nk_ass_reajuste_aberto_ass_uidx on nk_assinatura_reajuste(assinatura_id) where status in ('proposta','aceita_pendente_gateway');
create index if not exists nk_ass_aud_preco_data_idx on nk_assinatura_auditoria_preco(criado_em desc);
create index if not exists nk_ass_aud_preco_ass_idx on nk_assinatura_auditoria_preco(assinatura_id);
insert into nk_assinatura_preco(plano_id,preco_mensal,desconto_anual_pct,status,motivo,autor) values ('app',59.90,20,'vigente','Plano Android separado do ERP','migracao-e7-e8') on conflict (plano_id) where status='vigente' do nothing;
-- 7. RLS: nk_* do ERP está sem RLS; se habilitado no futuro, aplicar o padrão existente.
commit;
-- 9. Retrato depois: compare com o passo 0.
select 'depois' as etapa, count(*) as contratos, coalesce(sum(valor_ciclo),0) as soma_contratada from nk_assinatura;
-- Rollback somente se não houver dados novos dependentes: não executar em produção sem revisão.
-- alter table nk_assinatura drop column if exists observacao_valor, drop column if exists origem_valor;
-- drop table if exists nk_assinatura_auditoria_preco;
