import * as XLSX from 'xlsx';
import {
  AttendancePenalties,
  DailyAttendanceCell,
  EmployeeRecord,
  PeriodReport,
} from '../types/tpp';
import {
  WorkingDayInfo,
  aggregateAttendancePenalties,
} from './attendanceCalculator';
import { calculateEmployeeTPP } from './tppCalculator';
import { getCalculatorUnitShort } from '../data/regulasiData';

const MONTH_NAMES_UPPER = [
  'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
  'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER',
];

const MONTH_SHORT_UPPER = [
  'JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN',
  'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES',
];

export interface ParsedCalculatorImportResult {
  format: 'KALKULATOR_MATRIX' | 'TABULAR_LOG';
  sheetName: string;
  detectedBulan?: number;
  detectedTahun?: number;
  matchedEmployees: number;
  unmatchedRows: string[];
  entries: Array<{ nip: string; day: number; inTime: string; outTime: string }>;
}

/**
 * Ekspor Kalkulator Presensi Harian sesuai format KALKULATOR OKT-26 (PDF/Excel resmi Setda Lobar)
 */
export function exportCalculatorToExcel(
  period: PeriodReport,
  employees: EmployeeRecord[],
  resolvedDailyLogs: Record<string, Record<number, DailyAttendanceCell>>,
  calendar: WorkingDayInfo[]
): void {
  const wb = XLSX.utils.book_new();
  const daysCount = calendar.length;

  // Row 1: Period title
  const row1: Array<string | number> = [`${period.label.toUpperCase()} — JAM KERJA SE 000.8/12/SETDA/ORG/IX/2026 (MASUK 07:46 · PULANG SEN-KAM 16:15 / JUM 16:45 WITA)`];
  // Row 2: B2 (Bulan 1-12) & D2 (Tahun) auto-calendar metadata
  const row2: Array<string | number> = [
    'BULAN',
    period.bulan,
    'TAHUN',
    period.tahun,
    'Ubah B2 (1–12) dan D2 (tahun); kalender & identifikasi mengikuti otomatis (Masuk 07:46 WITA, Pulang Sen-Kam 16:15 / Jum 16:45 WITA).',
  ];

  // Row 3 & 4: Grouped table header
  const row3: Array<string | number> = ['No.', 'Data Pegawai'];
  const row4: Array<string | number> = ['', ''];

  for (const d of calendar) {
    row3.push(d.day);
    row4.push(d.weekdayLabel);
  }

  // Exact column order matching KALKULATOR OKT-26 & SE Jam Kerja 1 Okt 2026
  const idxAfterDays = 2 + daysCount;
  row3.push(
    'TK',
    'TERLAMBAT', '', '', '', '', '',
    'PULANG SBLM WAKTUNYA (SEN-KAM <16.15 / JUM <16.45)', '', '', '',
    'TP KET (NONE)\nSEN-JUM',
    'UNIT',
    'STATUS',
    'APEL\n(MASUK 07:46)',
    'POT. DISIPLIN (Rp)',
    'EST. NETTO (Rp)'
  );
  row4.push(
    '',
    '07:47 sd. 08:00',
    '08.01 sd. 08.30',
    '08.31 sd. 09.00',
    '09.01 sd. 10.00',
    '10.01 sd. 12.00',
    '> 12.01',
    'SD 30 MNT',
    '31 s.d. 60 MNT',
    '61 s.d. 90 MNT',
    'LEBIH DARI 90 MNT',
    '',
    '',
    '',
    '',
    '',
    ''
  );

  const aoa: Array<Array<string | number>> = [row1, row2, row3, row4];
  const rowHeights: XLSX.RowInfo[] = [
    { hpt: 22 },
    { hpt: 20 },
    { hpt: 22 },
    { hpt: 30 },
  ];

  employees.forEach((emp, idx) => {
    const daysMap = resolvedDailyLogs[emp.id] || {};
    const agg: AttendancePenalties = aggregateAttendancePenalties(daysMap, calendar, emp.penalties);
    const liveCalc = calculateEmployeeTPP(
      {
        ...emp,
        penalties: agg,
      },
      undefined,
      { periodId: period.id }
    );
    const unitShort = getCalculatorUnitShort(emp.unit, emp.jabatan);

    const row: Array<string | number> = [
      idx + 1,
      `${emp.nama}\nNIP: ${emp.nip}`,
    ];

    for (const d of calendar) {
      if (d.isWeekend || d.isHoliday) {
        row.push('');
        continue;
      }
      const cell = daysMap[d.day];
      const inStr = (cell?.inTime || '-').trim();
      const outStr = (cell?.outTime || '-').trim();
      if (inStr === '-' && outStr === '-') {
        row.push('-');
      } else {
        row.push(`${inStr}-\n${outStr}`);
      }
    }

    row.push(
      agg.tk,
      agg.tl1,
      agg.tl2,
      agg.tl3,
      agg.tl4,
      agg.tl5,
      agg.tl6,
      agg.p1,
      agg.p2,
      agg.p3,
      agg.p4,
      agg.none,
      unitShort,
      emp.kategori,
      agg.apel,
      liveCalc.jmlPotTpp,
      liveCalc.jumlahTerima
    );

    aoa.push(row);
    rowHeights.push({ hpt: 30 });
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Merge cells for clean grouped header matching PDF
  const merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }, // Period Title
    { s: { r: 1, c: 4 }, e: { r: 1, c: 12 } }, // Note in Row 2
    { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } }, // No.
    { s: { r: 2, c: 1 }, e: { r: 3, c: 1 } }, // Data Pegawai
    { s: { r: 2, c: idxAfterDays }, e: { r: 3, c: idxAfterDays } }, // TK
    { s: { r: 2, c: idxAfterDays + 1 }, e: { r: 2, c: idxAfterDays + 6 } }, // TERLAMBAT
    { s: { r: 2, c: idxAfterDays + 7 }, e: { r: 2, c: idxAfterDays + 10 } }, // PULANG SBLM WAKTUNYA
    { s: { r: 2, c: idxAfterDays + 11 }, e: { r: 3, c: idxAfterDays + 11 } }, // TP KET (NONE)
    { s: { r: 2, c: idxAfterDays + 12 }, e: { r: 3, c: idxAfterDays + 12 } }, // UNIT
    { s: { r: 2, c: idxAfterDays + 13 }, e: { r: 3, c: idxAfterDays + 13 } }, // STATUS
    { s: { r: 2, c: idxAfterDays + 14 }, e: { r: 3, c: idxAfterDays + 14 } }, // APEL
    { s: { r: 2, c: idxAfterDays + 15 }, e: { r: 3, c: idxAfterDays + 15 } }, // POT. DISIPLIN
    { s: { r: 2, c: idxAfterDays + 16 }, e: { r: 3, c: idxAfterDays + 16 } }, // EST. NETTO
  ];
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  ws['!cols'] = [
    { wch: 5 },
    { wch: 36 },
    ...Array(daysCount).fill({ wch: 9 }),
    { wch: 6 }, // TK
    ...Array(6).fill({ wch: 13 }), // TL1-TL6
    ...Array(4).fill({ wch: 15 }), // P1-P4
    { wch: 14 }, // NONE
    { wch: 11 }, // UNIT
    { wch: 8 }, // STATUS
    { wch: 13 }, // APEL
    { wch: 16 }, // POT DISIPLIN
    { wch: 16 }, // EST NETTO
  ];

  const monthShort = MONTH_SHORT_UPPER[period.bulan - 1] || 'BLN';
  const yy = String(period.tahun).slice(-2);
  XLSX.utils.book_append_sheet(wb, ws, `KALKULATOR ${monthShort}-${yy}`);

  // Sheet 2: Rekap Unit & Petunjuk Impor Ulang
  const unitMap = new Map<
    string,
    { unit: string; count: number; tk: number; tl: number; psw: number; none: number; apel: number; potRp: number; nettoRp: number }
  >();
  for (const emp of employees) {
    const unitShort = getCalculatorUnitShort(emp.unit, emp.jabatan);
    const daysMap = resolvedDailyLogs[emp.id] || {};
    const agg = aggregateAttendancePenalties(daysMap, calendar, emp.penalties);
    const liveCalc = calculateEmployeeTPP(
      { ...emp, penalties: agg },
      undefined,
      { periodId: period.id }
    );
    const entry = unitMap.get(unitShort) || {
      unit: unitShort,
      count: 0,
      tk: 0,
      tl: 0,
      psw: 0,
      none: 0,
      apel: 0,
      potRp: 0,
      nettoRp: 0,
    };
    entry.count += 1;
    entry.tk += agg.tk;
    entry.tl += agg.tl1 + agg.tl2 + agg.tl3 + agg.tl4 + agg.tl5 + agg.tl6;
    entry.psw += agg.p1 + agg.p2 + agg.p3 + agg.p4;
    entry.none += agg.none;
    entry.apel += agg.apel;
    entry.potRp += liveCalc.jmlPotTpp;
    entry.nettoRp += liveCalc.jumlahTerima;
    unitMap.set(unitShort, entry);
  }

  const unitRows = Array.from(unitMap.values()).map((u) => ({
    'UNIT KERJA': u.unit,
    'JML ASN': u.count,
    TK: u.tk,
    APEL: u.apel,
    'TOTAL TERLAMBAT (TL1-6)': u.tl,
    'TOTAL PSW (P1-4)': u.psw,
    'TP KET (NONE)': u.none,
    'POT. DISIPLIN (Rp)': u.potRp,
    'EST. NETTO (Rp)': u.nettoRp,
  }));
  const wsUnit = XLSX.utils.json_to_sheet(unitRows);
  wsUnit['!cols'] = [
    { wch: 16 }, { wch: 10 }, { wch: 8 }, { wch: 8 }, { wch: 22 }, { wch: 18 }, { wch: 15 }, { wch: 18 }, { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsUnit, 'Rekap per Unit');

  const safeLabel = period.label.replace(/\s+/g, '_').toUpperCase();
  XLSX.writeFile(wb, `KALKULATOR_TPP_SETDA_${safeLabel}.xlsx`);
}

function normalizeNameKey(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/NIP\s*[:.]?.*$/i, '')
    .replace(/[^A-Z0-9]/g, '');
}

function normalizeTimeToken(raw: string): string | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;
  if (cleaned === '-' || cleaned === '—') return '-';
  if (cleaned.toLowerCase() === 'none') return 'None';
  // Accept HH:MM, H:MM, HH.MM, HH:MM:SS
  const m = cleaned.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function parseAttendanceCellValue(rawVal: unknown): { inTime: string; outTime: string } | null {
  if (rawVal === null || rawVal === undefined) return null;
  const text = String(rawVal).trim();
  if (!text) return null;

  // Dash only -> TK
  if (text === '-' || text === '—') {
    return { inTime: '-', outTime: '-' };
  }

  // Multi-line or hyphen-separated format: "07:13-\n16:22", "07:30-\nNone", "07:13-16:22", "07:13 - 16:22"
  const compact = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();

  // Case 1: two tokens separated by '-' (e.g. "07:13- 16:22" or "07:30- None" or "07:30-")
  if (compact.includes('-')) {
    const parts = compact.split('-').map((p) => p.trim());
    if (parts.length >= 2) {
      const left = normalizeTimeToken(parts[0]) || (parts[0] === '' ? '-' : null);
      const right = normalizeTimeToken(parts[1]) || (parts[1] === '' ? 'None' : null);
      if (left && right) {
        return { inTime: left, outTime: right };
      }
    }
  }

  // Case 2: whitespace separated times (e.g. "07:13 16:22" or "07:30 None")
  const tokens = compact.split(/\s+/);
  if (tokens.length >= 2) {
    const t1 = normalizeTimeToken(tokens[0]);
    const t2 = normalizeTimeToken(tokens[1]);
    if (t1 && t2) {
      return { inTime: t1, outTime: t2 };
    }
  }

  // Case 3: single time only -> treat outTime as None
  const single = normalizeTimeToken(compact);
  if (single && single !== '-' && single !== 'None') {
    return { inTime: single, outTime: 'None' };
  }

  return null;
}

function detectPeriodFromRows(rows: string[][]): { bulan?: number; tahun?: number } {
  let detectedBulan: number | undefined;
  let detectedTahun: number | undefined;

  // Check Row 2 (index 1) B2 and D2 convention from KALKULATOR_OKT-26
  const row2 = rows[1] || [];
  const b2Num = parseInt(String(row2[1] || '').trim(), 10);
  const d2Num = parseInt(String(row2[3] || '').trim(), 10);
  if (b2Num >= 1 && b2Num <= 12) detectedBulan = b2Num;
  if (d2Num >= 2020 && d2Num <= 2099) detectedTahun = d2Num;

  // Also scan first 3 rows for "BULAN: 10", month names, and 4-digit year
  if (!detectedBulan || !detectedTahun) {
    const topText = rows
      .slice(0, 3)
      .flat()
      .map((c) => String(c || '').trim())
      .join(' ')
      .toUpperCase();

    if (!detectedBulan) {
      for (let i = 0; i < MONTH_NAMES_UPPER.length; i++) {
        if (topText.includes(MONTH_NAMES_UPPER[i])) {
          detectedBulan = i + 1;
          break;
        }
      }
    }
    if (!detectedTahun) {
      const yrMatch = topText.match(/\b(202\d|203\d)\b/);
      if (yrMatch) detectedTahun = parseInt(yrMatch[1], 10);
    }
  }

  return { bulan: detectedBulan, tahun: detectedTahun };
}

function resolveEmployeeFromCell(
  cellText: string,
  extraNipText: string,
  employees: EmployeeRecord[]
): EmployeeRecord | null {
  const combined = `${cellText} ${extraNipText}`.trim();

  // 1. Try explicit NIP match (digits after NIP: or standalone 15-18 digit token)
  const nipLabelMatch = combined.match(/NIP\s*[:.]?\s*([0-9\s]{12,24})/i);
  const digitMatch = nipLabelMatch
    ? nipLabelMatch[1].replace(/\D/g, '')
    : (combined.match(/\b(\d{15,18})\b/)?.[1] || '');

  if (digitMatch) {
    const exactNip = employees.find((e) => e.nip.replace(/\D/g, '') === digitMatch);
    if (exactNip) return exactNip;
  }

  // 2. Fallback: normalized name match (handles typos in NIP like row #2 in PDF)
  const nameKey = normalizeNameKey(cellText);
  if (nameKey.length >= 4) {
    const exactName = employees.find((e) => normalizeNameKey(e.nama) === nameKey);
    if (exactName) return exactName;

    // Prefix / inclusion match if titles differ slightly
    const partialName = employees.find((e) => {
      const empKey = normalizeNameKey(e.nama);
      return empKey.length >= 6 && (nameKey.includes(empKey) || empKey.includes(nameKey));
    });
    if (partialName) return partialName;
  }

  return null;
}

export async function parseCalculatorExcelFile(
  file: File,
  employees: EmployeeRecord[]
): Promise<ParsedCalculatorImportResult> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Ukuran file melebihi batas maksimal 10 MB.');
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error('File Excel tidak memiliki lembar kerja (sheet) yang dapat dibaca.');
  }

  // 1. Try finding KALKULATOR MATRIX sheet first
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });

    let headerRowIdx = -1;
    let empColIdx = -1;
    let nipColIdx = -1;
    const dayCols: Array<{ colIdx: number; day: number }> = [];

    for (let r = 0; r < Math.min(15, rows.length); r++) {
      const row = rows[r] || [];
      const foundDays: Array<{ colIdx: number; day: number }> = [];
      let candidateEmpCol = -1;
      let candidateNipCol = -1;

      row.forEach((cellVal, cIdx) => {
        const str = String(cellVal || '').trim();
        const lower = str.toLowerCase();
        if (
          candidateEmpCol === -1 &&
          (lower.includes('data pegawai') || lower === 'nama' || lower === 'nama pegawai')
        ) {
          candidateEmpCol = cIdx;
        }
        if (candidateNipCol === -1 && lower === 'nip') {
          candidateNipCol = cIdx;
        }
        if (/^\d{1,2}$/.test(str)) {
          const d = parseInt(str, 10);
          if (d >= 1 && d <= 31) {
            foundDays.push({ colIdx: cIdx, day: d });
          }
        }
      });

      // Check ascending sequential days (>= 15 days -> matrix sheet!)
      if (foundDays.length >= 15) {
        headerRowIdx = r;
        empColIdx = candidateEmpCol !== -1 ? candidateEmpCol : 1;
        nipColIdx = candidateNipCol;
        dayCols.push(...foundDays);
        break;
      }
    }

    if (headerRowIdx !== -1 && dayCols.length >= 15) {
      const { bulan, tahun } = detectPeriodFromRows(rows);
      const entries: Array<{ nip: string; day: number; inTime: string; outTime: string }> = [];
      const matchedEmpIds = new Set<string>();
      const unmatchedRows: string[] = [];

      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        const empCell = String(row[empColIdx] || '').trim();
        const nipCell = nipColIdx !== -1 ? String(row[nipColIdx] || '').trim() : '';

        // Skip weekday sub-header row (e.g., SEN, SEL, KAM) or empty rows
        if (!empCell && !nipCell) continue;
        const lowerEmp = empCell.toLowerCase();
        if (lowerEmp === 'data pegawai' || lowerEmp === 'nama pegawai') continue;

        const emp = resolveEmployeeFromCell(empCell, nipCell, employees);
        if (!emp) {
          if (empCell.length > 2) {
            unmatchedRows.push(empCell.replace(/\r?\n/g, ' ').slice(0, 70));
          }
          continue;
        }

        matchedEmpIds.add(emp.id);
        const cleanNip = emp.nip.replace(/\s+/g, '');

        for (const dc of dayCols) {
          const parsedCell = parseAttendanceCellValue(row[dc.colIdx]);
          if (parsedCell) {
            entries.push({
              nip: cleanNip,
              day: dc.day,
              inTime: parsedCell.inTime,
              outTime: parsedCell.outTime,
            });
          }
        }
      }

      return {
        format: 'KALKULATOR_MATRIX',
        sheetName,
        detectedBulan: bulan,
        detectedTahun: tahun,
        matchedEmployees: matchedEmpIds.size,
        unmatchedRows,
        entries,
      };
    }
  }

  // 2. Fallback: Check for Tabular Log format (NIP, Tanggal, Jam Masuk, Jam Pulang)
  const firstSheetName = wb.SheetNames[0];
  const firstWs = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<string[]>(firstWs, {
    header: 1,
    raw: false,
    defval: '',
  });

  const entries: Array<{ nip: string; day: number; inTime: string; outTime: string }> = [];
  const matchedEmpIds = new Set<string>();
  const unmatchedRows: string[] = [];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.length < 4) continue;
    const col0 = String(row[0] || '').trim();
    const col1 = String(row[1] || '').trim();
    const col2 = String(row[2] || '').trim();
    const col3 = String(row[3] || '').trim();

    if (!col0 || /nip/i.test(col0)) continue; // skip header row
    const day = parseInt(col1, 10);
    if (!Number.isInteger(day) || day < 1 || day > 31) continue;

    const inNorm = normalizeTimeToken(col2) || '-';
    const outNorm = normalizeTimeToken(col3) || 'None';

    const emp = resolveEmployeeFromCell(col0, col0, employees);
    if (emp) {
      matchedEmpIds.add(emp.id);
      entries.push({
        nip: emp.nip.replace(/\s+/g, ''),
        day,
        inTime: inNorm,
        outTime: outNorm,
      });
    } else {
      unmatchedRows.push(col0.slice(0, 50));
    }
  }

  if (entries.length === 0) {
    throw new Error(
      'Format file tidak dikenali. Pastikan menggunakan file Excel format KALKULATOR (kolom Data Pegawai + tanggal 1–31) atau tabel NIP, Tanggal, Masuk, Pulang.'
    );
  }

  return {
    format: 'TABULAR_LOG',
    sheetName: firstSheetName,
    matchedEmployees: matchedEmpIds.size,
    unmatchedRows,
    entries,
  };
}
