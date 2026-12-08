/**
 * NKWAY — régua da Reforma Tributária (LC 214/2025).
 * Módulo puro (sem banco, sem rede): usado pelo emissor fiscal, pelo DANFE/NFC-e e pelos testes.
 * Os percentuais são os de referência da lei; a alíquota efetiva da empresa continua vindo
 * do cadastro do produto/parâmetro fiscal e deve ser confirmada com a contabilidade.
 */

export type FaseReforma = {
  ano: number;
  rotulo: string;
  ibsPct: number;
  cbsPct: number;
  isPct: number;
  pisCofins: boolean;
  icmsIss: boolean;
  nota: string;
};

const IBS_REFERENCIA = 26.5;
const CBS_REFERENCIA = 3.7;
const IS_REFERENCIA = 0.1;

export const FASES: FaseReforma[] = [
  {
    ano: 2026,
    rotulo: "2026 · ano de teste",
    ibsPct: 0.1,
    cbsPct: 0.9,
    isPct: 0,
    pisCofins: true,
    icmsIss: true,
    nota: "IBS 0,1% e CBS 0,9% destacados no documento e compensáveis com PIS/COFINS.",
  },
  {
    ano: 2027,
    rotulo: "2027 · CBS cheia e IS",
    ibsPct: 0.1,
    cbsPct: CBS_REFERENCIA,
    isPct: IS_REFERENCIA,
    pisCofins: false,
    icmsIss: true,
    nota: "PIS/COFINS substituídos pela CBS; Imposto Seletivo passa a existir. IBS segue em 0,1%.",
  },
  {
    ano: 2028,
    rotulo: "2028 · consolidação",
    ibsPct: 0.1,
    cbsPct: CBS_REFERENCIA,
    isPct: IS_REFERENCIA,
    pisCofins: false,
    icmsIss: true,
    nota: "Mesma estrutura de 2027, sem novas alíquotas.",
  },
  {
    ano: 2029,
    rotulo: "2029 · início da transição do IBS",
    ibsPct: 2.65,
    cbsPct: CBS_REFERENCIA,
    isPct: IS_REFERENCIA,
    pisCofins: false,
    icmsIss: true,
    nota: "IBS em 10% da referência; ICMS/ISS caem na mesma proporção.",
  },
  { ano: 2030, rotulo: "2030 · IBS 20%", ibsPct: 5.3, cbsPct: CBS_REFERENCIA, isPct: IS_REFERENCIA, pisCofins: false, icmsIss: true, nota: "IBS em 20% da referência." },
  { ano: 2031, rotulo: "2031 · IBS 30%", ibsPct: 7.95, cbsPct: CBS_REFERENCIA, isPct: IS_REFERENCIA, pisCofins: false, icmsIss: true, nota: "IBS em 30% da referência." },
  { ano: 2032, rotulo: "2032 · IBS 40%", ibsPct: 10.6, cbsPct: CBS_REFERENCIA, isPct: IS_REFERENCIA, pisCofins: false, icmsIss: true, nota: "Último ano de ICMS/ISS." },
  {
    ano: 2033,
    rotulo: "2033 · sistema novo",
    ibsPct: IBS_REFERENCIA,
    cbsPct: CBS_REFERENCIA,
    isPct: IS_REFERENCIA,
    pisCofins: false,
    icmsIss: false,
    nota: "ICMS/ISS extintos; IBS assume a competência estadual/municipal.",
  },
];

export function faseDaReforma(ano: number, mes = 1): FaseReforma {
  const referencia = Number.isFinite(ano) && ano > 2000 ? ano : new Date().getFullYear();
  void mes;
  const exata = FASES.find((f) => f.ano === referencia);
  if (exata) return exata;
  if (referencia < FASES[0].ano) return FASES[0];
  return FASES[FASES.length - 1];
}

export function faseHoje(base = new Date()): FaseReforma {
  return faseDaReforma(base.getFullYear(), base.getMonth() + 1);
}

export type AvisoTributo = { codigo: string; mensagem: string };

/** Confere o cadastro contra a fase vigente. Não bloqueia: devolve avisos para revisão contábil. */
export function conferirAliquotasDaFase(
  cadastro: { ibsAliq?: number | null; cbsAliq?: number | null; pisAliq?: number | null; cofinsAliq?: number | null },
  ano = new Date().getFullYear(),
): AvisoTributo[] {
  const fase = faseDaReforma(ano);
  const avisos: AvisoTributo[] = [];
  const ibs = Number(cadastro.ibsAliq ?? 0);
  const cbs = Number(cadastro.cbsAliq ?? 0);
  const pis = Number(cadastro.pisAliq ?? 0);
  const cofins = Number(cadastro.cofinsAliq ?? 0);

  if (!(ibs > 0) && !(cbs > 0)) {
    avisos.push({
      codigo: "NKWAY-REFORMA-AUSENTE",
      mensagem: `Em ${fase.ano} (${fase.rotulo}) o documento deve destacar IBS ${fase.ibsPct}% e CBS ${fase.cbsPct}%. Nenhuma alíquota foi encontrada no cadastro.`,
    });
  }
  if (!fase.pisCofins && (pis > 0 || cofins > 0)) {
    avisos.push({
      codigo: "NKWAY-REFORMA-PISCOFINS",
      mensagem: `A partir de ${fase.ano} o PIS/COFINS é substituído pela CBS. Revise as alíquotas de PIS/COFINS (${pis}% / ${cofins}%) com a contabilidade.`,
    });
  }
  if (fase.ano >= 2027 && cbs > 0 && cbs < fase.cbsPct - 0.01) {
    avisos.push({
      codigo: "NKWAY-REFORMA-CBS",
      mensagem: `A CBS cadastrada (${cbs}%) é a alíquota de teste de 2026. Em ${fase.ano} a referência é ${fase.cbsPct}%.`,
    });
  }
  return avisos;
}
