-- NKWAY — contrato assinado digitalmente na área técnica (/plataforma). ADITIVA e idempotente: só cria tabela nova.
-- É aplicada automaticamente por src/db/migracao.ts no boot do servidor; não precisa rodar à mão.
-- O conteúdo do arquivo é cifrado pela aplicação (AES-256-GCM) ANTES de chegar aqui; não há RLS (mesma decisão das demais nk_*).

create table if not exists nk_plataforma_contrato (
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
);
create index if not exists nk_plat_contrato_empresa_idx on nk_plataforma_contrato (empresa_id, created_at);
