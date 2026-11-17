/**
 * NKWAY — Perfis de acesso e matriz de permissões por ação (Fase 1 + Etapa 1/2026).
 * Módulo puro (sem dependências Node), compartilhado entre Server Actions e interface.
 *
 * Checagem server-side: `exigirPermissao()` nas Server Actions (`src/server/tenant.ts`);
 * `temPermissao()` no núcleo `src/server/caixaCore.ts`. Nunca há RLS/JWT client-side:
 * o app conecta com o usuário PostgreSQL único `nkway_app` e filtra por `empresa_id`.
 */

export const PERFIS_USUARIO = ["administrador", "gerente", "operador", "vendedor"] as const;
export type PerfilUsuario = (typeof PERFIS_USUARIO)[number];

export const ROTULO_PERFIL: Record<PerfilUsuario, { nome: string; descricao: string; tom: "ok" | "info" | "roxo" }> = {
  administrador: {
    nome: "Administrador",
    descricao: "Acesso total à empresa, usuários, permissões, auditoria, reabertura de caixa e configurações fiscais.",
    tom: "ok",
  },
  gerente: {
    nome: "Gerente",
    descricao: "Supervisão do caixa: auditoria de turnos, homologação de quebras, reabertura/ajuste e consulta de todos os operadores. Não gerencia usuários nem configurações fiscais.",
    tom: "roxo",
  },
  operador: {
    nome: "Operador",
    descricao: "Opera frente de caixa (abertura, vendas fiscais, sangria/suprimento e fechamento), documentos e estoque operacional.",
    tom: "info",
  },
  vendedor: {
    nome: "Vendedor",
    descricao: "Atendimento e pré-venda: consulta catálogo, cadastra clientes e emite DAVs/orçamentos sem operar numerário de caixa.",
    tom: "roxo",
  },
};

/**
 * Permissões de AÇÃO DA EMPRESA (o que um usuário do contratante pode fazer na própria empresa).
 * As permissões da área técnica da plataforma NÃO ficam aqui: ver `PERMISSOES_PLATAFORMA`.
 * O administrador recebe toda esta lista — por isso `plataforma.*` jamais pode entrar nela.
 */
export const PERMISSOES_EMPRESA = [
  "usuarios.ver",
  "usuarios.gerenciar",
  "auditoria.ver",
  "config.gerenciar",
  "pdv.vender",
  "dav.criar",
  "dav.faturar",
  "venda.cancelar",
  "caixa.abrir",
  "caixa.movimentar",
  "caixa.fechar",
  "caixa.reabrir",
  "caixa.ajustar",
  "caixa.relatorio_todos",
  "caixa.homologar",
  "caixa.auditoria",
  "documentos.ver",
  "documentos.exportar_xml",
  "fiscal.eventos",
  "cadastros.produtos",
  "cadastros.clientes",
  "estoque.ajustar",
  "financeiro.gerenciar",
] as const;

/** Compatibilidade: nome histórico da lista de permissões da empresa. */
export const PERMISSOES_ACAO = PERMISSOES_EMPRESA;

/** Permissão de ação da EMPRESA (cadastro, caixa, fiscal...). Não inclui a área técnica da plataforma. */
export type PermissaoAcao = (typeof PERMISSOES_EMPRESA)[number];

/**
 * Perfis INTERNOS da equipe da plataforma. Não aparecem nos seletores do contratante,
 * não podem ser atribuídos por tela (`perfilValido()` os recusa) e só existem por
 * atribuição direta no banco (ver VERCEL_SUPABASE.md).
 */
export const PERFIS_INTERNOS = ["desenvolvedor", "financeiro", "suporte"] as const;
export type PerfilInterno = (typeof PERFIS_INTERNOS)[number];

export const ROTULO_PERFIL_INTERNO: Record<PerfilInterno, string> = { desenvolvedor: "Desenvolvedor", financeiro: "Financeiro (plataforma)", suporte: "Suporte técnico" };

/**
 * Permissões da ÁREA TÉCNICA da plataforma (`/plataforma`): financeiro de todas as empresas,
 * atrasos, modo demonstração e bloqueio por falta de pagamento. Lista SEPARADA de
 * `PERMISSOES_EMPRESA`: o administrador de uma empresa não herda nenhuma delas.
 */
export const PERMISSOES_PLATAFORMA = ["plataforma.ver", "plataforma.notas", "plataforma.comercial", "plataforma.bloquear", "plataforma.contratos"] as const;
export type PermissaoPlataforma = (typeof PERMISSOES_PLATAFORMA)[number];

/** Qualquer permissão checável por `temPermissao()`. */
export type PermissaoQualquer = PermissaoAcao | PermissaoPlataforma;

export function ehPerfilInterno(papel: string | null | undefined): papel is PerfilInterno {
  return (PERFIS_INTERNOS as readonly string[]).includes(String(papel ?? "").trim().toLowerCase());
}

export function ehPermissaoPlataforma(acao: string): acao is PermissaoPlataforma {
  return (PERMISSOES_PLATAFORMA as readonly string[]).includes(acao);
}

export const CATALOGO_PERMISSOES: {
  acao: PermissaoAcao;
  grupo: string;
  rotulo: string;
}[] = [
  { acao: "usuarios.ver", grupo: "Usuários e Auditoria", rotulo: "Visualizar usuários e perfis" },
  { acao: "usuarios.gerenciar", grupo: "Usuários e Auditoria", rotulo: "Cadastrar, editar, ativar/desativar e atribuir perfil" },
  { acao: "auditoria.ver", grupo: "Usuários e Auditoria", rotulo: "Consultar trilha de auditoria da empresa" },
  { acao: "config.gerenciar", grupo: "Configurações", rotulo: "Alterar dados da empresa, fiscal, certificado A1 e plano" },
  { acao: "pdv.vender", grupo: "PDV e Vendas", rotulo: "Emitir venda fiscal na frente de caixa" },
  { acao: "dav.criar", grupo: "PDV e Vendas", rotulo: "Criar DAV / orçamento de pré-venda" },
  { acao: "dav.faturar", grupo: "PDV e Vendas", rotulo: "Faturar DAV em documento fiscal" },
  { acao: "venda.cancelar", grupo: "PDV e Vendas", rotulo: "Cancelar / estornar venda ou documento" },
  { acao: "caixa.abrir", grupo: "Caixa", rotulo: "Abrir sessão de caixa com saldo inicial" },
  { acao: "caixa.movimentar", grupo: "Caixa", rotulo: "Registrar suprimento e sangria no caixa aberto" },
  { acao: "caixa.fechar", grupo: "Caixa", rotulo: "Conferir valores e fechar sessão de caixa" },
  { acao: "caixa.reabrir", grupo: "Caixa", rotulo: "Reabrir sessão de caixa fechada (com justificativa)" },
  { acao: "caixa.ajustar", grupo: "Caixa", rotulo: "Ajustar conferência de caixa fechado (com justificativa)" },
  { acao: "caixa.relatorio_todos", grupo: "Caixa", rotulo: "Consultar histórico de caixa de todos os operadores" },
  { acao: "caixa.homologar", grupo: "Caixa", rotulo: "Homologar quebra de caixa com PIN/senha de gerente" },
  { acao: "caixa.auditoria", grupo: "Caixa", rotulo: "Ver, na Auditoria de Caixa, a situação de homologação e as quebras (esperado × declarado)" },
  { acao: "documentos.ver", grupo: "Documentos Fiscais", rotulo: "Consultar documentos de venda e DANFE" },
  { acao: "documentos.exportar_xml", grupo: "Documentos Fiscais", rotulo: "Exportar XML fiscal (individual e lote ZIP)" },
  { acao: "fiscal.eventos", grupo: "Documentos Fiscais", rotulo: "Inutilização, carta de correção, MDF-e e DF-e" },
  { acao: "cadastros.produtos", grupo: "Cadastros e Estoque", rotulo: "Criar/editar produtos e manutenção de preços" },
  { acao: "cadastros.clientes", grupo: "Cadastros e Estoque", rotulo: "Cadastrar e atualizar clientes e fornecedores" },
  { acao: "estoque.ajustar", grupo: "Cadastros e Estoque", rotulo: "Ajustes de kardex, inventário, entradas e devoluções" },
  { acao: "financeiro.gerenciar", grupo: "Financeiro", rotulo: "Lançar, baixar, reabrir e excluir títulos financeiros" },
];

const MATRIZ: Record<PerfilUsuario, readonly PermissaoAcao[]> = {
  administrador: PERMISSOES_EMPRESA,
  gerente: [
    "usuarios.ver",
    "auditoria.ver",
    "pdv.vender",
    "dav.criar",
    "dav.faturar",
    "venda.cancelar",
    "caixa.abrir",
    "caixa.movimentar",
    "caixa.fechar",
    "caixa.reabrir",
    "caixa.ajustar",
    "caixa.relatorio_todos",
    "caixa.homologar",
    "caixa.auditoria",
    "documentos.ver",
    "documentos.exportar_xml",
    "fiscal.eventos",
    "cadastros.clientes",
    "estoque.ajustar",
    "financeiro.gerenciar",
  ],
  operador: [
    "pdv.vender",
    "dav.criar",
    "dav.faturar",
    "venda.cancelar",
    "caixa.abrir",
    "caixa.movimentar",
    "caixa.fechar",
    "documentos.ver",
    "documentos.exportar_xml",
    "fiscal.eventos",
    "cadastros.clientes",
    "estoque.ajustar",
  ],
  vendedor: [
    "dav.criar",
    "documentos.ver",
    "cadastros.clientes",
  ],
};

/**
 * Normaliza papéis legados sem perder compatibilidade.
 * `gerente` precisa de mapeamento EXPLÍCITO: sem ele, cairia em `operador` e
 * `caixa.homologar` nunca seria concedido.
 */
export function normalizarPerfil(papel: string | null | undefined): PerfilUsuario {
  const p = String(papel ?? "").trim().toLowerCase();
  // Perfil interno: na PRÓPRIA empresa o desenvolvedor opera como administrador (quem recebe o perfil
  // costuma ser o dono da empresa-sede). As permissões `plataforma.*` vêm de MATRIZ_INTERNA, nunca daqui.
  if (p === "owner" || p === "admin" || p === "administrador" || p === "desenvolvedor") return "administrador";
  // perfis internos da equipe: na PRÓPRIA empresa o financeiro supervisiona como gerente e o suporte opera como operador
  if (p === "financeiro") return "gerente";
  if (p === "suporte") return "operador";
  if (p === "gerente" || p === "manager") return "gerente";
  if (p === "vendedor") return "vendedor";
  return "operador";
}

/**
 * Perfis que uma TELA pode atribuir. Perfis internos (`desenvolvedor`) são recusados de propósito:
 * só se aplicam direto no banco.
 */
export function perfilValido(papel: string | null | undefined): papel is PerfilUsuario {
  return PERFIS_USUARIO.includes(String(papel ?? "").trim().toLowerCase() as PerfilUsuario);
}

/**
 * Matriz da equipe da plataforma (mínimo privilégio):
 *  - desenvolvedor: tudo;
 *  - financeiro: ver, notas, comercial, bloquear e contratos;
 *  - suporte (técnico): ver e notas — não bloqueia, não mexe em cortesia/teste e não vê contratos.
 */
const MATRIZ_INTERNA: Record<PerfilInterno, readonly PermissaoPlataforma[]> = {
  desenvolvedor: PERMISSOES_PLATAFORMA,
  financeiro: ["plataforma.ver", "plataforma.notas", "plataforma.comercial", "plataforma.bloquear", "plataforma.contratos"],
  suporte: ["plataforma.ver", "plataforma.notas"],
};

/**
 * Ações que continuam liberadas na empresa em modo SOMENTE LEITURA (pendência financeira):
 * consultar e exportar. Qualquer outra ação de escrita é recusada em `exigirPermissao()`.
 */
export const PERMISSOES_LEITURA: readonly PermissaoAcao[] = [
  "usuarios.ver",
  "auditoria.ver",
  "documentos.ver",
  "documentos.exportar_xml",
  "caixa.relatorio_todos",
  "caixa.auditoria",
];

export function permissoesDoPerfil(papel: string | null | undefined): PermissaoAcao[] {
  const perfil = normalizarPerfil(papel);
  return [...MATRIZ[perfil]];
}

export function temPermissao(papel: string | null | undefined, acao: PermissaoQualquer): boolean {
  if (ehPermissaoPlataforma(acao)) {
    const interno = String(papel ?? "").trim().toLowerCase();
    return ehPerfilInterno(interno) && MATRIZ_INTERNA[interno].includes(acao);
  }
  const perfil = normalizarPerfil(papel);
  return (MATRIZ[perfil] as readonly PermissaoAcao[]).includes(acao);
}

export function rotuloPerfil(papel: string | null | undefined): string {
  const interno = String(papel ?? "").trim().toLowerCase();
  if (ehPerfilInterno(interno)) return ROTULO_PERFIL_INTERNO[interno];
  return ROTULO_PERFIL[normalizarPerfil(papel)].nome;
}
