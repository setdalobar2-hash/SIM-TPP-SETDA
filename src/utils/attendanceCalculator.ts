import { AttendancePenalties, DailyAttendanceCell } from '../types/tpp';

export interface WorkingDayInfo {
  day: number;
  weekdayIndex: number; // 0=Sun..6=Sat
  weekdayLabel: string; // SEN, SEL, RAB, KAM, JUM, SAB, MIN
  isWeekend: boolean;
  isHoliday: boolean;
}

const WEEKDAY_SHORT = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'];

export function getMonthCalendar(bulan: number, tahun: number, holidays: number[] = []): WorkingDayInfo[] {
  const daysInMonth = new Date(tahun, bulan, 0).getDate();
  const result: WorkingDayInfo[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(tahun, bulan - 1, d);
    const w = date.getDay();
    result.push({
      day: d,
      weekdayIndex: w,
      weekdayLabel: WEEKDAY_SHORT[w],
      isWeekend: w === 0 || w === 6,
      isHoliday: holidays.includes(d),
    });
  }
  return result;
}

function parseMinutes(timeStr: string): number | null {
  const clean = (timeStr || '').trim();
  if (!clean || clean === '-' || clean.toLowerCase() === 'none') return null;
  const match = clean.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!match) return null;
  const hh = parseInt(match[1], 10);
  const mm = parseInt(match[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

const EXCUSED_CODES = new Set([
  'CUTI',
  'SAKIT',
  'IZIN',
  'DL',
  'TB',
  'DISPENSASI',
  'CT',
  'CB',
  'CS',
  'CAP',
]);

export interface DayClassification {
  status: 'HADIR' | 'APEL' | 'TERLAMBAT' | 'PSW' | 'NONE' | 'TK' | 'IZIN' | 'LIBUR';
  tags: string[];
}

export const WORKING_HOURS_SE_2026 = {
  seNumber: '000.8/12/SETDA/ORG/IX/2026',
  perbupRef: 'Perbup No. 81 Tahun 2026 (Perubahan Perbup No. 9 Tahun 2024)',
  effectiveDateLabel: '1 Oktober 2026',
  weeklyHoursLabel: '37 jam 30 menit / minggu',
  monThu: {
    label: 'Senin – Kamis',
    inTime: '07:47',
    breakTime: '12:00 – 13:00',
    outTime: '16:15',
  },
  fri: {
    label: 'Jumat',
    inTime: '07:45',
    breakTime: '11:30 – 13:00',
    outTime: '16:45',
  },
} as const;

export function classifyDayCell(
  cell: DailyAttendanceCell | undefined,
  dayInfo: WorkingDayInfo
): DayClassification {
  if (dayInfo.isWeekend || dayInfo.isHoliday) {
    return { status: 'LIBUR', tags: [] };
  }

  const inRaw = (cell?.inTime || '').trim();
  const outRaw = (cell?.outTime || '').trim();
  const inUpper = inRaw.toUpperCase();

  if (EXCUSED_CODES.has(inUpper)) {
    return { status: 'IZIN', tags: [inUpper] };
  }

  if (
    inUpper === 'TK' ||
    inUpper === 'ALPA' ||
    ((!inRaw || inRaw === '-') && (!outRaw || outRaw === '-'))
  ) {
    return { status: 'TK', tags: ['TK'] };
  }

  const tags: string[] = [];
  const inMin = parseMinutes(inRaw);
  const outMin = parseMinutes(outRaw);

  // SE Sekda No. 000.8/12/SETDA/ORG/IX/2026 & Perbup No. 81 Tahun 2026 (berlaku 1 Oktober 2026):
  // Jam Masuk 5 Hari Kerja: Senin-Kamis <= 07.47 WITA, Jumat <= 07.45 WITA
  // TL1: 07.48-08.00 WITA (Sen-Kam) / 07.46-08.00 WITA (Jumat)
  // TL2: 08.01 - 08.30 WITA
  // TL3: 08.31 - 09.00 WITA
  // TL4: 09.01 - 10.00 WITA
  // TL5: 10.01 - 12.00 WITA
  // TL6: >= 12.01 WITA
  if (inMin !== null) {
    const targetIn = dayInfo.weekdayIndex === 5 ? 7 * 60 + 45 : 7 * 60 + 47;
    if (inMin > targetIn && inMin <= 8 * 60) {
      tags.push('TL1');
    } else if (inMin >= 8 * 60 + 1 && inMin <= 8 * 60 + 30) {
      tags.push('TL2');
    } else if (inMin >= 8 * 60 + 31 && inMin <= 9 * 60) {
      tags.push('TL3');
    } else if (inMin >= 9 * 60 + 1 && inMin <= 10 * 60) {
      tags.push('TL4');
    } else if (inMin >= 10 * 60 + 1 && inMin <= 12 * 60) {
      tags.push('TL5');
    } else if (inMin >= 12 * 60 + 1) {
      tags.push('TL6');
    }
  } else {
    // Only outTime exists, treat missing check-in as None edge case
    tags.push('NONE');
  }

  // Check-out classification (5 hari kerja Setda per SE 000.8/12/SETDA/ORG/IX/2026:
  // Senin-Kamis 16.15 WITA, Jumat 16.45 WITA)
  if (!outRaw || outRaw.toLowerCase() === 'none' || outRaw === '-') {
    if (inMin !== null) {
      tags.push('NONE');
    }
  } else if (outMin !== null) {
    const targetOut = dayInfo.weekdayIndex === 5 ? 16 * 60 + 45 : 16 * 60 + 15;
    const earlyDiff = targetOut - outMin;
    if (earlyDiff > 0) {
      if (earlyDiff <= 30) tags.push('P1');
      else if (earlyDiff <= 60) tags.push('P2');
      else if (earlyDiff <= 90) tags.push('P3');
      else tags.push('P4');
    }
  }

  let status: DayClassification['status'] = 'HADIR';
  if (tags.includes('TK')) status = 'TK';
  else if (tags.includes('NONE')) status = 'NONE';
  else if (tags.some((t) => t.startsWith('TL'))) status = 'TERLAMBAT';
  else if (tags.some((t) => t.startsWith('P'))) status = 'PSW';
  else if (tags.includes('APEL')) status = 'APEL';

  return { status, tags };
}

export function aggregateAttendancePenalties(
  daysMap: Record<number, DailyAttendanceCell> | undefined,
  calendar: WorkingDayInfo[],
  existingManual?: Partial<AttendancePenalties>
): AttendancePenalties {
  const result: AttendancePenalties = {
    tmkLebih12: existingManual?.tmkLebih12 ?? 0,
    tk: 0,
    tmkc: existingManual?.tmkc ?? 0,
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
    tu: existingManual?.tu ?? 0,
    lhk: existingManual?.lhk ?? 0,
    srt: existingManual?.srt ?? 0,
    tpt: existingManual?.tpt ?? 0,
  };

  for (const dayInfo of calendar) {
    if (dayInfo.isWeekend || dayInfo.isHoliday) continue;
    const cell = daysMap?.[dayInfo.day];
    const classified = classifyDayCell(cell, dayInfo);
    for (const tag of classified.tags) {
      if (tag === 'TK') result.tk += 1;
      else if (tag === 'APEL') result.apel += 1;
      else if (tag === 'TL1') result.tl1 += 1;
      else if (tag === 'TL2') result.tl2 += 1;
      else if (tag === 'TL3') result.tl3 += 1;
      else if (tag === 'TL4') result.tl4 += 1;
      else if (tag === 'TL5') result.tl5 += 1;
      else if (tag === 'TL6') result.tl6 += 1;
      else if (tag === 'P1') result.p1 += 1;
      else if (tag === 'P2') result.p2 += 1;
      else if (tag === 'P3') result.p3 += 1;
      else if (tag === 'P4') result.p4 += 1;
      else if (tag === 'NONE') result.none += 1;
    }
  }

  return result;
}

export function generateSampleMonthlyLogsFromPenalties(
  penalties: AttendancePenalties,
  calendar: WorkingDayInfo[]
): Record<number, DailyAttendanceCell> {
  const workingDays = calendar.filter((d) => !d.isWeekend && !d.isHoliday);
  const logs: Record<number, DailyAttendanceCell> = {};

  // Fill all working days with compliant times per SE 000.8/12/SETDA/ORG/IX/2026
  // Masuk <= 07.47 (Sen-Kam) / <= 07.45 (Jum), Pulang Senin-Kamis >= 16.15, Jumat >= 16.45
  for (const d of workingDays) {
    logs[d.day] = {
      day: d.day,
      inTime: '07:35',
      outTime: d.weekdayIndex === 5 ? '16:50' : '16:20',
    };
  }

  let cursor = 0;
  const nextDay = () => {
    if (cursor < workingDays.length) return workingDays[cursor++];
    return null;
  };

  for (let i = 0; i < penalties.tk; i++) {
    const d = nextDay();
    if (d) logs[d.day] = { day: d.day, inTime: '-', outTime: '-' };
  }
  for (let i = 0; i < penalties.tl6; i++) {
    const d = nextDay();
    if (d) logs[d.day].inTime = '12:15';
  }
  for (let i = 0; i < penalties.tl5; i++) {
    const d = nextDay();
    if (d) logs[d.day].inTime = '10:30';
  }
  for (let i = 0; i < penalties.tl4; i++) {
    const d = nextDay();
    if (d) logs[d.day].inTime = '09:15';
  }
  for (let i = 0; i < penalties.tl3; i++) {
    const d = nextDay();
    if (d) logs[d.day].inTime = '08:42';
  }
  for (let i = 0; i < penalties.tl2; i++) {
    const d = nextDay();
    if (d) logs[d.day].inTime = '08:12';
  }
  for (let i = 0; i < penalties.tl1; i++) {
    const d = nextDay();
    if (d) logs[d.day].inTime = '07:52';
  }

  // Apply NONE and PSW on remaining or non-TK days
  const nonTkDays = workingDays.filter((d) => logs[d.day]?.inTime !== '-');
  let outCursor = nonTkDays.length - 1;
  const nextOutDay = () => {
    if (outCursor >= 0) return nonTkDays[outCursor--];
    return null;
  };

  for (let i = 0; i < penalties.none; i++) {
    const d = nextOutDay();
    if (d) logs[d.day].outTime = 'None';
  }
  for (let i = 0; i < penalties.p4; i++) {
    const d = nextOutDay();
    if (d) logs[d.day].outTime = d.weekdayIndex === 5 ? '14:40' : '14:15';
  }
  for (let i = 0; i < penalties.p3; i++) {
    const d = nextOutDay();
    if (d) logs[d.day].outTime = d.weekdayIndex === 5 ? '15:30' : '15:00';
  }
  for (let i = 0; i < penalties.p2; i++) {
    const d = nextOutDay();
    if (d) logs[d.day].outTime = d.weekdayIndex === 5 ? '16:00' : '15:30';
  }
  for (let i = 0; i < penalties.p1; i++) {
    const d = nextOutDay();
    if (d) logs[d.day].outTime = d.weekdayIndex === 5 ? '16:30' : '16:00';
  }

  return logs;
}

export function areDailyLogsEqual(
  a: Record<number, DailyAttendanceCell> | undefined,
  b: Record<number, DailyAttendanceCell> | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    const dayNum = Number(k);
    const cellA = a[dayNum];
    const cellB = b[dayNum];
    if (!cellB) return false;
    if ((cellA?.inTime || '') !== (cellB?.inTime || '')) return false;
    if ((cellA?.outTime || '') !== (cellB?.outTime || '')) return false;
  }
  return true;
}
