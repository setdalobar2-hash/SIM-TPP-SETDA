import {
  AttendancePenalties,
  CalculatedEmployeeTPP,
  EmployeeRecord,
  VerificationIssue,
} from '../types/tpp';
import {
  getAllowedSkTppValues,
  getExpectedPph21Rate,
  SKP_WEIGHT_MAP,
} from '../data/regulasiData';

export const EMPTY_PENALTIES: AttendancePenalties = {
  tmkLebih12: 0,
  tk: 0,
  tmkc: 0,
  apel: 0,
  tl1: 0,
  tl2: 0,
  tl3: 0,
  tl4: 0,
  tl5: 0,
  tl6: 0,
  p1: 0,
  p2: 0,
  p3: 0,
  p4: 0,
  none: 0,
  tu: 0,
  lhk: 0,
  srt: 0,
  tpt: 0,
};

export interface CalculateTppOptions {
  periodId?: string;
  apelRatePercent?: number;
}

export function resolveApelRatePercent(
  empId: string,
  options?: CalculateTppOptions
): number {
  if (typeof options?.apelRatePercent === 'number') {
    return options.apelRatePercent;
  }
  if (options?.periodId) {
    return options.periodId >= '2026-11' ? 0.5 : 0.75;
  }
  if (
    empId.startsWith('nov-2026-11-') ||
    empId.startsWith('pem-2026-11-') ||
    empId.startsWith('2026-11-') ||
    empId.startsWith('pem-2026-12-') ||
    empId.startsWith('2026-12-')
  ) {
    return 0.5;
  }
  return 0.75;
}

export function calculateEmployeeTPP(
  emp: EmployeeRecord,
  duplicateNipSet: Set<string> = new Set(),
  options?: CalculateTppOptions
): CalculatedEmployeeTPP {
  const kinerjaMax = Math.round(emp.tppDasar * 0.6);
  const disiplinMax = Math.round(emp.tppDasar * 0.4);
  const apelRate = resolveApelRatePercent(emp.id, options);

  const p = emp.penalties;
  const pctDisiplin =
    p.tmkLebih12 * 3 +
    p.apel * apelRate +
    p.tl1 * 0.25 +
    p.tl2 * 1 +
    p.tl3 * 1.25 +
    p.tl4 * 1.5 +
    p.tl5 * 2 +
    p.tl6 * 3 +
    p.p1 * 0.5 +
    p.p2 * 1 +
    p.p3 * 1.25 +
    p.p4 * 1.5 +
    p.none * 5 +
    p.tu * 2 +
    p.lhk * 10 +
    p.srt * 10;

  // Potongan disiplin dihitung dari 40% TPP Dasar
  const rawPotDisiplin = Math.round((disiplinMax * pctDisiplin) / 100);
  const potDisiplin = Math.min(disiplinMax, rawPotDisiplin);

  // Potongan produktivitas dihitung dari 60% TPP Dasar berdasarkan predikat SKP
  const skpRule = SKP_WEIGHT_MAP[emp.skp] ?? SKP_WEIGHT_MAP['BAIK'];
  const potProduktivitas = Math.round((kinerjaMax * skpRule.potonganPersen) / 100);

  // Potongan 100% TPP: TK (5%), TMKC (5%), TPTGR (10%)
  // Pasal 19 & Pasal 27: jika tidak apel >= 10 hari atau TK >= 10 hari kerja -> TPP tidak dibayarkan (100% dipotong)
  const isFullCutPasal19Or27 = p.tk >= 10 || p.apel >= 10;
  const pct100 = p.tk * 5 + p.tmkc * 5 + p.tpt * 10;
  const rawPot100 = isFullCutPasal19Or27
    ? emp.tppDasar
    : Math.min(emp.tppDasar, Math.round((emp.tppDasar * pct100) / 100));
  const pot100 = rawPot100;

  const jmlPotTpp = isFullCutPasal19Or27
    ? emp.tppDasar
    : Math.min(emp.tppDasar, potDisiplin + potProduktivitas + pot100);

  const totalPot = jmlPotTpp;
  const definitif = Math.max(0, emp.tppDasar - jmlPotTpp);

  // PLT / PLH (Pasal 5 Perbup 98/2025: tambahan 20% dari jabatan yang dirangkap)
  let plt20 = 0;
  let potPlt = 0;
  let pltBersih = 0;
  if (emp.plt && emp.plt.tppPltDasar > 0) {
    plt20 = Math.round(emp.plt.tppPltDasar * 0.2);
    potPlt = Math.round((plt20 * (emp.plt.potPltPersen || 0)) / 100);
    pltBersih = Math.max(0, plt20 - potPlt);
  }

  const bruto = definitif + pltBersih;

  // Pajak PPh 21 & BPJS 1%
  const expectedPph21Tarif = getExpectedPph21Rate(emp.golongan, emp.kategori);
  const pph21Tarif =
    emp.pph21TarifOverride !== undefined ? emp.pph21TarifOverride : expectedPph21Tarif;
  const pph21 = Math.round((bruto * pph21Tarif) / 100);
  const bpjs = Math.round(bruto * 0.01);
  const tptgr = emp.tptgr || 0;
  const jmlPotonganPajak = pph21 + bpjs + tptgr;
  const jumlahTerima = Math.max(0, bruto - jmlPotonganPajak);

  // Automated Verification Checks
  const verificationIssues: VerificationIssue[] = [];

  // 1. PPh 21 vs Golongan check
  if (pph21Tarif !== expectedPph21Tarif) {
    verificationIssues.push({
      id: `pph-${emp.id}`,
      employeeId: emp.id,
      employeeName: emp.nama,
      nip: emp.nip,
      golongan: emp.golongan,
      code: 'PPH_GOLONGAN_MISMATCH',
      severity: 'error',
      title: 'Tarif PPh 21 Tidak Sesuai Golongan',
      description: `Pegawai ${emp.kategori} Golongan ${emp.golongan} seharusnya dikenakan PPh 21 sebesar ${expectedPph21Tarif}%, namun tercatat ${pph21Tarif}%.`,
      autoFixable: true,
      expectedValue: `${expectedPph21Tarif}%`,
      actualValue: `${pph21Tarif}%`,
    });
  }

  // 2. Besaran TPP Dasar vs SK Perubahan 100.3.3.2/348/BPKAD/2025
  const skCheck = getAllowedSkTppValues(emp.kategori, emp.kelasJabatan, emp.unit, emp.jabatan);
  const allowedList = [skCheck.primary, ...skCheck.alternates];
  if (!allowedList.includes(emp.tppDasar)) {
    verificationIssues.push({
      id: `sk-${emp.id}`,
      employeeId: emp.id,
      employeeName: emp.nama,
      nip: emp.nip,
      golongan: emp.golongan,
      code: 'TPP_SK_MISMATCH',
      severity: 'warning',
      title: 'Besaran TPP Dasar Berbeda dengan SK Perubahan 2025',
      description: `Nominal TPP Dasar tercatat Rp ${emp.tppDasar.toLocaleString('id-ID')}, sedangkan acuan ${skCheck.ruleLabel} menetapkan Rp ${skCheck.primary.toLocaleString('id-ID')}.`,
      autoFixable: true,
      expectedValue: `Rp ${skCheck.primary.toLocaleString('id-ID')}`,
      actualValue: `Rp ${emp.tppDasar.toLocaleString('id-ID')}`,
    });
  }

  // 3. Pasal 19 & 27 Full Cut Info
  if (isFullCutPasal19Or27) {
    verificationIssues.push({
      id: `p19-${emp.id}`,
      employeeId: emp.id,
      employeeName: emp.nama,
      nip: emp.nip,
      golongan: emp.golongan,
      code: 'PASAL_19_27_FULL_CUT',
      severity: 'info',
      title: 'Pemotongan 100% Sesuai Pasal 19 / Pasal 27 Perbup 98/2025',
      description: `Tercatat TK = ${p.tk} hari dan Tidak Apel = ${p.apel} hari (>= 10 hari kerja). TPP tidak dibayarkan untuk bulan berkenaan.`,
      autoFixable: false,
      expectedValue: 'Rp 0 (100% Dipotong)',
      actualValue: `Rp ${jumlahTerima.toLocaleString('id-ID')}`,
    });
  }

  // 4. Duplicate NIP check
  const cleanNip = emp.nip.replace(/\s+/g, '');
  if (duplicateNipSet.has(cleanNip)) {
    verificationIssues.push({
      id: `dup-${emp.id}`,
      employeeId: emp.id,
      employeeName: emp.nama,
      nip: emp.nip,
      golongan: emp.golongan,
      code: 'DUPLICATE_NIP',
      severity: 'warning',
      title: 'NIP Terdeteksi Ganda pada Jabatan Definitif',
      description: `NIP ${emp.nip} muncul lebih dari satu baris definitif. Sesuai Pasal 5 Perbup 98/2025, jabatan rangkap Plt/Plh diberikan tambahan 20% pada kolom PLT/PLH.`,
      autoFixable: false,
      expectedValue: '1 Baris Definitif + Kolom PLT/PLH',
      actualValue: 'Terdaftar > 1 Baris',
    });
  }

  // 5. NIP 18 digit format check
  if (cleanNip.length !== 18 || !/^\d+$/.test(cleanNip)) {
    verificationIssues.push({
      id: `nip-${emp.id}`,
      employeeId: emp.id,
      employeeName: emp.nama,
      nip: emp.nip,
      golongan: emp.golongan,
      code: 'INVALID_NIP_FORMAT',
      severity: 'warning',
      title: 'Format NIP Tidak Standar (18 Digit)',
      description: `NIP "${emp.nip}" memiliki panjang ${cleanNip.length} karakter. Harap verifikasi nomor induk kepegawaian ASN.`,
      autoFixable: false,
      expectedValue: '18 Digit Angka',
      actualValue: `${cleanNip.length} Karakter`,
    });
  }

  // 6. SKP Deduction alert
  if (potProduktivitas > 0) {
    verificationIssues.push({
      id: `skp-${emp.id}`,
      employeeId: emp.id,
      employeeName: emp.nama,
      nip: emp.nip,
      golongan: emp.golongan,
      code: 'SKP_POTONGAN_ALERT',
      severity: 'info',
      title: `Pengurangan Produktivitas SKP (${emp.skp})`,
      description: `Predikat SKP "${emp.skp}" mengenakan pemotongan ${skpRule.potonganPersen}% dari komponen kinerja (Rp ${potProduktivitas.toLocaleString('id-ID')}).`,
      autoFixable: false,
      expectedValue: `Bobot ${skpRule.bobot}%`,
      actualValue: `Potongan Rp ${potProduktivitas.toLocaleString('id-ID')}`,
    });
  }

  const hasBlockingErrors = verificationIssues.some(
    (issue) => issue.severity === 'error' || issue.severity === 'warning'
  );

  return {
    ...emp,
    kinerjaMax,
    disiplinMax,
    potDisiplin,
    potProduktivitas,
    pot100,
    jmlPotTpp,
    totalPot,
    definitif,
    plt20,
    potPlt,
    pltBersih,
    bruto,
    expectedPph21Tarif,
    pph21Tarif,
    pph21,
    bpjs,
    jmlPotonganPajak,
    jumlahTerima,
    verificationIssues,
    isVerified: !hasBlockingErrors,
  };
}

export function calculateAllEmployees(
  employees: EmployeeRecord[],
  options?: CalculateTppOptions
): CalculatedEmployeeTPP[] {
  const nipCounts = new Map<string, number>();
  for (const emp of employees) {
    const clean = emp.nip.replace(/\s+/g, '');
    nipCounts.set(clean, (nipCounts.get(clean) || 0) + 1);
  }
  const duplicateNipSet = new Set<string>();
  for (const [nip, count] of nipCounts.entries()) {
    if (count > 1 && nip.length > 0) duplicateNipSet.add(nip);
  }
  return employees.map((emp) => calculateEmployeeTPP(emp, duplicateNipSet, options));
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatRupiahPrefix(amount: number): string {
  return 'Rp ' + formatRupiah(amount);
}
