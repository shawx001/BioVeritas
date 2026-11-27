/**
 * BioVeritas CRDMO OS v2.1 — Pure Deterministic Biopharma Science & Statistics Engine.
 * Zero side effects; 1:1 portable to Python for Codex's FastAPI backend so frontend
 * and backend compute bit-for-bit identical scientific & regulatory figures.
 */

import type {
  BiophysicalProfile,
  MassBalanceInput,
  MassBalanceOutput,
  PpqMetricResult,
  SequenceLiabilityHit,
  SequenceRegion,
  ShewhartControlResult,
  StabilityRegressionResult,
} from '../types/crdmo';

/* Average isotopic amino acid residue masses (Da, water subtracted) */
const AA_RESIDUE_MASS: Record<string, number> = {
  A: 71.0788,
  R: 156.1875,
  N: 114.1038,
  D: 115.0886,
  C: 103.1388,
  E: 129.1155,
  Q: 128.1307,
  G: 57.0519,
  H: 137.1411,
  I: 113.1594,
  L: 113.1594,
  K: 128.1741,
  M: 131.1926,
  F: 147.1766,
  P: 97.1167,
  S: 87.0782,
  T: 101.1051,
  W: 186.2132,
  Y: 163.176,
  V: 99.1326,
};

/* Kyte-Doolittle hydropathy index */
const KYTE_DOOLITTLE: Record<string, number> = {
  I: 4.5,
  V: 4.2,
  L: 3.8,
  F: 2.8,
  C: 2.5,
  M: 1.9,
  A: 1.8,
  G: -0.4,
  T: -0.7,
  S: -0.8,
  W: -0.9,
  Y: -1.3,
  P: -1.6,
  H: -3.2,
  E: -3.5,
  Q: -3.5,
  D: -3.5,
  N: -3.5,
  K: -3.9,
  R: -4.5,
};

/* EMBOSS pKa set */
const PKA = {
  N_TERM: 8.6,
  C_TERM: 3.6,
  D: 3.9,
  E: 4.1,
  H: 6.5,
  C_FREE: 8.5,
  Y: 10.1,
  K: 10.8,
  R: 12.5,
};

/* Canonical human IgG1 Heavy Constant (CH1-Hinge-CH2-CH3, 330 aa) & Kappa CL (107 aa)
   for realistic full-length mAb Mw (~145-148 kDa), pI, and Pace E0.1% calculations. */
const IGG1_HC_CONST =
  'ASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKKVEPKSCDKTHTCPPCPAPELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKGQPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK';
const KAPPA_LC_CONST =
  'RTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGEC';

export function cleanProteinSequence(raw: string): string {
  return raw
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('>'))
    .join('')
    .toUpperCase()
    .replace(/[^ACDEFGHIKLMNPQRSTVWY]/g, '');
}

export function parseFastaInput(raw: string): { vh: string; vl?: string } {
  const blocks = raw
    .split(/^>/m)
    .map((b) => b.trim())
    .filter(Boolean);
  if (blocks.length >= 2) {
    const seqs = blocks.map((b) => {
      const lines = b.split(/\r?\n/);
      return cleanProteinSequence(lines.slice(1).join(''));
    });
    return { vh: seqs[0] || '', vl: seqs[1] || undefined };
  }
  return { vh: cleanProteinSequence(raw) };
}

function isInCdr(pos1Based: number, regions: SequenceRegion[]): boolean {
  return regions.some(
    (r) =>
      (r.name === 'CDR1' || r.name === 'CDR2' || r.name === 'CDR3') &&
      pos1Based >= r.start &&
      pos1Based <= r.end
  );
}

function scanChainLiabilities(
  seq: string,
  chain: 'VH' | 'VL',
  regions: SequenceRegion[]
): SequenceLiabilityHit[] {
  const hits: SequenceLiabilityHit[] = [];

  // 1. Fab N-linked glycosylation motif: N[^P][ST] -> BLOCKER in CDR or FR of variable domain
  for (let i = 0; i <= seq.length - 3; i++) {
    const tri = seq.slice(i, i + 3);
    if (tri[0] === 'N' && tri[1] !== 'P' && (tri[2] === 'S' || tri[2] === 'T')) {
      const pos = i + 1;
      const inCdr = isInCdr(pos, regions) || isInCdr(pos + 2, regions);
      hits.push({
        motif: tri,
        category: 'n_glyc',
        chain,
        position: pos,
        in_cdr: inCdr,
        severity: inCdr ? 'blocker' : 'high',
        downstream_impact: 'Fab 区 N-糖基化导致糖型高度不均一，影响靶点结合并导致放行质量标准失控。',
      });
    }
  }

  // 2. Unpaired Cysteine in CDR (conserved intrachain Cys sits in FR1 ~22 and FR3 ~92-98)
  const cPositions: number[] = [];
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] === 'C') cPositions.push(i + 1);
  }
  for (const pos of cPositions) {
    const inCdr = isInCdr(pos, regions);
    if (inCdr || cPositions.length % 2 !== 0) {
      if (inCdr) {
        hits.push({
          motif: 'C',
          category: 'unpaired_cys',
          chain,
          position: pos,
          in_cdr: true,
          severity: 'blocker',
          downstream_impact: 'CDR 区游离半胱氨酸易形成错配二硫键与共价聚集体，触发成药性硬阻断。',
        });
      }
    }
  }

  // 3. Deamidation (NG/NS/NT/NH), Isomerization (DG/DS/DT/DD), Acid clipping (DP)
  for (let i = 0; i <= seq.length - 2; i++) {
    const di = seq.slice(i, i + 2);
    const pos = i + 1;
    const inCdr = isInCdr(pos, regions) || isInCdr(pos + 1, regions);
    if (!inCdr && di !== 'DP') continue;

    if (di === 'NG' || di === 'NS' || di === 'NT' || di === 'NH') {
      hits.push({
        motif: di,
        category: 'deamidation',
        chain,
        position: pos,
        in_cdr: inCdr,
        severity: di === 'NG' ? 'high' : 'medium',
        downstream_impact: '脱酰胺热点：加速稳定性与长期储存下产生酸性电荷峰漂移，降低结合效价。',
      });
    } else if (di === 'DG' || di === 'DS' || di === 'DT' || di === 'DD') {
      hits.push({
        motif: di,
        category: 'isomerization',
        chain,
        position: pos,
        in_cdr: inCdr,
        severity: di === 'DG' ? 'high' : 'medium',
        downstream_impact: '天冬氨酸异构化热点：影响 CDR 构象稳定性与 icIEF 主峰比例。',
      });
    } else if (di === 'DP') {
      hits.push({
        motif: di,
        category: 'acid_clipping',
        chain,
        position: pos,
        in_cdr: inCdr,
        severity: 'high',
        downstream_impact: '低 pH 酸水解敏感位点：阶段 03 低 pH 病毒灭活（pH ≤ 3.60, 60 min）存在断链风险。',
      });
    }
  }

  // 4. CDR Oxidation (M/W) & positive viscosity patch (RRR/KKK)
  for (let i = 0; i < seq.length; i++) {
    const pos = i + 1;
    if (isInCdr(pos, regions) && seq[i] === 'M') {
      hits.push({
        motif: 'M',
        category: 'oxidation',
        chain,
        position: pos,
        in_cdr: true,
        severity: 'medium',
        downstream_impact: 'CDR 蛋氨酸氧化位点：光照或过氧化物残留易引发氧化降解。',
      });
    }
  }
  for (let i = 0; i <= seq.length - 3; i++) {
    const tri = seq.slice(i, i + 3);
    const pos = i + 1;
    if (isInCdr(pos, regions) && /^[RK]{3}$/.test(tri)) {
      hits.push({
        motif: tri,
        category: 'viscosity_patch',
        chain,
        position: pos,
        in_cdr: true,
        severity: 'medium',
        downstream_impact: '连续正电荷补丁：可能引起高浓度制剂黏度上升与非特异性结合。',
      });
    }
  }

  return hits;
}

function netChargeAtPh(
  counts: Record<string, number>,
  nChains: number,
  freeCysCount: number,
  ph: number
): number {
  const pos =
    nChains / (1 + Math.pow(10, ph - PKA.N_TERM)) +
    (counts.K ?? 0) / (1 + Math.pow(10, ph - PKA.K)) +
    (counts.R ?? 0) / (1 + Math.pow(10, ph - PKA.R)) +
    (counts.H ?? 0) / (1 + Math.pow(10, ph - PKA.H));

  const neg =
    nChains / (1 + Math.pow(10, PKA.C_TERM - ph)) +
    (counts.D ?? 0) / (1 + Math.pow(10, PKA.D - ph)) +
    (counts.E ?? 0) / (1 + Math.pow(10, PKA.E - ph)) +
    freeCysCount / (1 + Math.pow(10, PKA.C_FREE - ph)) +
    (counts.Y ?? 0) / (1 + Math.pow(10, PKA.Y - ph));

  return pos - neg;
}

/**
 * Full deterministic biophysical & liability analysis of a VH + VL antibody sequence.
 * Computes full-length IgG1 (2×(VH+CH) + 2×(VL+CL), 16 S-S bridges) Mw, pI, Z(pH), Pace ε280/E0.1%,
 * and Fv GRAVY / 9-mer hydrophobic patch + CDR liability hits.
 */
export function analyzeAntibodySequence(
  vhRaw: string,
  vlRaw: string,
  vhRegions: SequenceRegion[],
  vlRegions: SequenceRegion[]
): BiophysicalProfile {
  const vh = cleanProteinSequence(vhRaw);
  const vl = cleanProteinSequence(vlRaw);
  const fullHeavy = vh + IGG1_HC_CONST;
  const fullLight = vl + KAPPA_LC_CONST;
  // Standard tetrameric IgG1 = 2H + 2L (4 chains, 16 conserved S-S bonds)
  const fullSeq = fullHeavy + fullHeavy + fullLight + fullLight;
  const nChains = 4;

  const counts: Record<string, number> = {};
  let totalMassDa = nChains * 18.01528;
  for (const ch of fullSeq) {
    counts[ch] = (counts[ch] ?? 0) + 1;
    totalMassDa += AA_RESIDUE_MASS[ch] ?? 110.0;
  }

  const totalCys = counts.C ?? 0;
  const disulfidePairs = Math.floor(totalCys / 2);
  const freeCys = totalCys - disulfidePairs * 2;
  totalMassDa -= disulfidePairs * 2.01588;

  // Pace et al. (1995) molar & 0.1% (1 mg/mL) extinction coefficient at 280 nm
  const eps280 = (counts.W ?? 0) * 5500 + (counts.Y ?? 0) * 1490 + disulfidePairs * 125;
  const e01Percent = totalMassDa > 0 ? eps280 / totalMassDa : 1.4;

  // Bisection solve Z(pI) = 0 on [0, 14]
  let lo = 0.0;
  let hi = 14.0;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    const z = netChargeAtPh(counts, nChains, freeCys, mid);
    if (z > 0) lo = mid;
    else hi = mid;
  }
  const piVal = (lo + hi) / 2;

  const phGrid = [3.0, 4.0, 5.0, 5.5, 6.0, 7.0, 7.4, 8.0, 9.0, 10.0];
  const chargeCurve = phGrid.map((ph) => ({
    ph,
    net_charge: Number(netChargeAtPh(counts, nChains, freeCys, ph).toFixed(2)),
  }));

  // Fv GRAVY & max 9-mer hydrophobic patch in variable domains
  const fvSeq = vh + vl;
  let gravySum = 0;
  for (const ch of fvSeq) gravySum += KYTE_DOOLITTLE[ch] ?? 0;
  const gravy = fvSeq.length > 0 ? gravySum / fvSeq.length : 0;

  let maxPatch = -4.5;
  const scanWindow = (seq: string, regs: SequenceRegion[]) => {
    for (let i = 0; i <= seq.length - 9; i++) {
      // Only consider windows overlapping a CDR
      let touchesCdr = false;
      let winSum = 0;
      for (let k = 0; k < 9; k++) {
        if (isInCdr(i + k + 1, regs)) touchesCdr = true;
        winSum += KYTE_DOOLITTLE[seq[i + k]] ?? 0;
      }
      if (touchesCdr) {
        const avg = winSum / 9;
        if (avg > maxPatch) maxPatch = avg;
      }
    }
  };
  scanWindow(vh, vhRegions);
  scanWindow(vl, vlRegions);
  if (maxPatch < -4.4) maxPatch = gravy;

  const liabilities = [
    ...scanChainLiabilities(vh, 'VH', vhRegions),
    ...scanChainLiabilities(vl, 'VL', vlRegions),
  ];

  return {
    mw_kda: Number((totalMassDa / 1000).toFixed(2)),
    pi_value: Number(piVal.toFixed(2)),
    extinction_coeff_m: Math.round(eps280),
    e01_percent: Number(e01Percent.toFixed(3)),
    gravy: Number(gravy.toFixed(3)),
    max_cdr_hydrophobic_patch: Number(maxPatch.toFixed(2)),
    charge_curve: chargeCurve,
    liabilities,
  };
}

/** Stage 02: End-to-end CMC Mass Balance & Downstream Sizing */
export function computeMassBalance(input: MassBalanceInput): MassBalanceOutput {
  const overallRecovery =
    input.yield_harvest *
    input.yield_proa *
    input.yield_vi *
    input.yield_ciex *
    input.yield_nf *
    input.yield_ufdf;
  const crudeG = input.scale_l * input.titer_g_per_l;
  const postHarvestG = crudeG * input.yield_harvest;
  const netDsKg = (crudeG * overallRecovery) / 1000;
  const proaCycles = Math.max(
    1,
    Math.ceil(postHarvestG / Math.max(1, input.resin_dbc_g_per_l * input.column_vol_l))
  );
  const mgPerVial =
    input.fill_conc_mg_per_ml * input.fill_vol_ml * (1 + input.overfill_pct / 100);
  const theoreticalVials = Math.floor((netDsKg * 1_000_000) / Math.max(0.01, mgPerVial));
  // Rule-of-thumb buffer sizing: ~14 CV per cycle across equilibration, wash, elution, strip + 1.2x UFDF
  const bufferL = Math.round(proaCycles * input.column_vol_l * 14 + input.scale_l * 0.65);

  return {
    crude_protein_kg: Number((crudeG / 1000).toFixed(2)),
    overall_recovery_pct: Number((overallRecovery * 100).toFixed(1)),
    net_ds_kg: Number(netDsKg.toFixed(2)),
    proa_cycles: proaCycles,
    theoretical_vials: theoreticalVials,
    estimated_buffer_l: bufferL,
  };
}

/** Stage 02: Strict NOR nested inside PAR validation */
export function validateNorPar(
  norMin: number,
  norMax: number,
  parMin: number,
  parMax: number
): { valid: boolean; reason?: string } {
  if ([norMin, norMax, parMin, parMax].some((v) => !Number.isFinite(v))) {
    return { valid: false, reason: 'NOR/PAR 边界必须为有效数值。' };
  }
  if (norMin >= norMax) {
    return { valid: false, reason: `NOR 下限 (${norMin}) 必须严格小于上限 (${norMax})。` };
  }
  if (parMin >= parMax) {
    return { valid: false, reason: `PAR 下限 (${parMin}) 必须严格小于上限 (${parMax})。` };
  }
  if (norMin < parMin || norMax > parMax) {
    return {
      valid: false,
      reason: `违反 QbD 嵌套规则：NOR [${norMin}, ${norMax}] 超出 PAR [${parMin}, ${parMax}] 边界。`,
    };
  }
  return { valid: true };
}

/** Stage 03: BOM weighing relative deviation (%) */
export function computeWeighingDeviationPct(targetKg: number, actualKg: number): number {
  if (targetKg <= 0) return 100;
  return Number(((Math.abs(actualKg - targetKg) / targetKg) * 100).toFixed(2));
}

/** Stage 03 / 04: Beer-Lambert A280 protein concentration using Stage 01's locked E0.1% */
export function computeA280Concentration(
  a280: number,
  dilutionFactor: number,
  e01Percent: number,
  pathLengthCm = 1.0
): number {
  if (e01Percent <= 0 || pathLengthCm <= 0) return 0;
  return Number(((a280 * dilutionFactor) / (e01Percent * pathLengthCm)).toFixed(2));
}

/** Stage 04: Shewhart Individual Control Chart + OOT Rule 1 (>3σ) & 6-point Upward Trend */
export function computeShewhartControl(
  history: { lot_id: string; value: number }[],
  specUpper: number
): ShewhartControlResult {
  const vals = history.map((h) => h.value);
  const n = vals.length;
  const mean = n > 0 ? vals.reduce((a, b) => a + b, 0) / n : 0;
  const variance =
    n > 1 ? vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const ucl = mean + 3 * sd;
  const uwl = mean + 2 * sd;
  const lcl = Math.max(0, mean - 3 * sd);

  const rule1Violations: string[] = [];
  for (const h of history) {
    if (h.value > ucl || h.value < lcl) {
      rule1Violations.push(h.lot_id);
    }
  }

  // Western Electric Trend Rule: 6 consecutive strictly increasing points
  let consecUp = 1;
  let trendDetected = false;
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] > vals[i - 1]) {
      consecUp += 1;
      if (consecUp >= 6) trendDetected = true;
    } else {
      consecUp = 1;
    }
  }

  return {
    mean: Number(mean.toFixed(3)),
    sd: Number(sd.toFixed(3)),
    ucl: Number(ucl.toFixed(3)),
    uwl: Number(uwl.toFixed(3)),
    lcl: Number(lcl.toFixed(3)),
    spec_upper: specUpper,
    rule1_violations: rule1Violations,
    six_point_trend_oot: trendDetected,
  };
}

/** Stage 04: ICH Q1A Ordinary Least Squares Stability Regression */
export function computeStabilityRegression(
  points: { month: number; value: number }[],
  usl: number
): StabilityRegressionResult {
  const n = points.length;
  if (n < 2) {
    return { slope_per_month: 0, intercept: points[0]?.value ?? 0, predicted_crossing_months: null };
  }
  const meanT = points.reduce((s, p) => s + p.month, 0) / n;
  const meanY = points.reduce((s, p) => s + p.value, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.month - meanT) * (p.value - meanY);
    den += (p.month - meanT) * (p.month - meanT);
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = meanY - slope * meanT;
  const crossing = slope > 0.0001 ? (usl - intercept) / slope : null;

  return {
    slope_per_month: Number(slope.toFixed(4)),
    intercept: Number(intercept.toFixed(3)),
    predicted_crossing_months: crossing !== null ? Number(crossing.toFixed(1)) : null,
  };
}

/** Stage 05: Final Vial Yield Reconciliation (GMP mandatory 98.0% - 102.0%) */
export function computeYieldReconciliation(
  goodVials: number,
  qcSampleVials: number,
  rejectedVials: number,
  theoreticalVials: number
): { accounted: number; pct: number; pass: boolean } {
  const accounted = goodVials + qcSampleVials + rejectedVials;
  const pct = theoreticalVials > 0 ? Number(((accounted / theoreticalVials) * 100).toFixed(2)) : 0;
  return {
    accounted,
    pct,
    pass: pct >= 98.0 && pct <= 102.0,
  };
}

/** Stage 06: FDA 2011 PV Guidance 3-Batch PPQ Statistical Process Capability (Cpk / Cpu) */
export function computePpqCpk(
  metricName: string,
  unit: string,
  batches: [number, number, number],
  lsl: number | null,
  usl: number,
  id = metricName
): PpqMetricResult {
  const n = batches.length;
  const mean = batches.reduce((a, b) => a + b, 0) / n;
  const variance = batches.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1);
  const sd = Math.sqrt(variance);

  // Guard against zero variance (identical values inside spec)
  const effectiveSd = sd > 1e-6 ? sd : 1e-6;
  const cpu = (usl - mean) / (3 * effectiveSd);
  const cpl = lsl !== null ? (mean - lsl) / (3 * effectiveSd) : Infinity;
  const rawCpk = Math.min(cpu, cpl);
  const cpk = sd <= 1e-6 ? (mean <= usl && (lsl === null || mean >= lsl) ? 9.99 : 0) : Number(rawCpk.toFixed(2));

  return {
    id,
    metric_name: metricName,
    unit,
    batches,
    lsl,
    usl,
    mean: Number(mean.toFixed(2)),
    sd: Number(sd.toFixed(3)),
    cpk,
    grade: cpk >= 1.67 ? 'excellent' : cpk >= 1.33 ? 'pass' : 'fail',
  };
}
