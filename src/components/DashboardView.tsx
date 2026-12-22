import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  ShieldCheck,
  Calculator,
  SlidersHorizontal,
  History,
  TrendingUp,
  BarChart3,
  Search,
  Save,
  X,
  Clock,
  CalendarClock,
  Printer,
  Activity,
  Globe,
  RefreshCw,
  ExternalLink,
  Users,
  UserPlus,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  UserCheck,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  ZAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import {
  ActiveTab,
  AuditLogEntry,
  CalculatedEmployeeTPP,
  DeadlineConfig,
  PaguAnggaranConfig,
  PeriodReport,
} from '../types/tpp';
import { calculateAllEmployees, formatRupiah, formatRupiahPrefix } from '../utils/tppCalculator';
import { classifyDayCell, getMonthCalendar } from '../utils/attendanceCalculator';
import { SETDA_UNITS } from '../data/regulasiData';
import { exportRekapitulasiPDF } from '../utils/exportReports';
import { fetchSihawaDashboardApi } from '../services/sihawaApi';
import type { SihawaDashboardPayload } from '../types/sihawa';
import {
  createServerAdminAccount,
  deleteServerAdminAccount,
  fetchServerAdminAccounts,
  type RegisteredAdminAccount,
} from '../services/adminAuthApi';
import {
  listRegisteredFirebaseAdmins,
  registerFirebaseAdminAccount,
  revokeFirebaseAdminAccount,
  type RegisteredFirebaseAdmin,
  type UserProfileContext,
} from '../services/firestoreService';

interface DashboardViewProps {
  period: PeriodReport;
  periods: PeriodReport[];
  calculated: CalculatedEmployeeTPP[];
  auditLogs: AuditLogEntry[];
  paguSettings: PaguAnggaranConfig;
  deadlineSettings: DeadlineConfig;
  sessionMode?: 'firebase' | 'server' | null;
  serverToken?: string | null;
  userProfile?: UserProfileContext | null;
  onRecordAudit?: (payload: {
    employeeId?: string;
    employeeName: string;
    nip?: string;
    periodLabel: string;
    action: AuditLogEntry['action'];
    fieldSummary: string;
  }) => Promise<void> | void;
  onUpdatePaguSettings: (next: { monthlyPagu: number; yearlyPagu: number }) => Promise<void> | void;
  onUpdateDeadlineSettings: (next: {
    deadlineDay: number;
    cycleMode: DeadlineConfig['cycleMode'];
    warningDays: number;
    cutoffTime: string;
    note: string;
  }) => Promise<void> | void;
  onNavigate: (tab: ActiveTab) => void;
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const MONTH_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function formatMillionsShort(val: number): string {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}M`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(0)}jt`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(0)}rb`;
  return String(val);
}

function buildClampedDeadlineDate(
  year: number,
  month1To12: number,
  deadlineDay: number,
  hh: number,
  mm: number
): Date {
  const maxDay = new Date(year, month1To12, 0).getDate();
  const clampedDay = Math.min(Math.max(1, deadlineDay), maxDay);
  return new Date(year, month1To12 - 1, clampedDay, hh, mm, 0, 0);
}

function computeSubmissionDeadline(
  period: PeriodReport,
  settings: Pick<DeadlineConfig, 'deadlineDay' | 'cycleMode' | 'warningDays' | 'cutoffTime'>,
  nowDate: Date
) {
  const [hhRaw, mmRaw] = (settings.cutoffTime || '16:00').split(':');
  const hh = Number.isFinite(Number(hhRaw)) ? Math.min(23, Math.max(0, Number(hhRaw))) : 16;
  const mm = Number.isFinite(Number(mmRaw)) ? Math.min(59, Math.max(0, Number(mmRaw))) : 0;
  const dayVal = Math.min(31, Math.max(1, Math.round(settings.deadlineDay || 30)));

  let targetDate: Date;
  if (settings.cycleMode === 'CURRENT_MONTH') {
    targetDate = buildClampedDeadlineDate(period.tahun, period.bulan, dayVal, hh, mm);
  } else if (settings.cycleMode === 'ROLLING_TODAY') {
    const curYear = nowDate.getFullYear();
    const curMonth = nowDate.getMonth() + 1;
    const candidate = buildClampedDeadlineDate(curYear, curMonth, dayVal, hh, mm);
    if (candidate.getTime() < nowDate.getTime()) {
      const nextMonth = curMonth === 12 ? 1 : curMonth + 1;
      const nextYear = curMonth === 12 ? curYear + 1 : curYear;
      targetDate = buildClampedDeadlineDate(nextYear, nextMonth, dayVal, hh, mm);
    } else {
      targetDate = candidate;
    }
  } else {
    // Default NEXT_MONTH: pengajuan TPP bulan berjalan disetor pada bulan berikutnya
    const nextMonth = period.bulan === 12 ? 1 : period.bulan + 1;
    const nextYear = period.bulan === 12 ? period.tahun + 1 : period.tahun;
    targetDate = buildClampedDeadlineDate(nextYear, nextMonth, dayVal, hh, mm);
  }

  const todayMidnight = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate()
  ).getTime();
  const targetMidnight = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate()
  ).getTime();

  const calendarDaysLeft = Math.round((targetMidnight - todayMidnight) / 86_400_000);
  const msRemaining = targetDate.getTime() - nowDate.getTime();
  const absMinutesTotal = Math.floor(Math.abs(msRemaining) / 60_000);
  const absHoursTotal = Math.floor(absMinutesTotal / 60);
  const daysExact = Math.floor(absHoursTotal / 24);
  const remHours = absHoursTotal % 24;
  const remMinutes = absMinutesTotal % 60;

  const status: 'NORMAL' | 'WARNING' | 'OVERDUE' =
    msRemaining < 0 || calendarDaysLeft < 0
      ? 'OVERDUE'
      : calendarDaysLeft <= settings.warningDays
        ? 'WARNING'
        : 'NORMAL';

  const targetLabel = `${targetDate.getDate()} ${MONTH_FULL[targetDate.getMonth()]} ${targetDate.getFullYear()}`;
  const formattedTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  return {
    targetDate,
    targetLabel,
    formattedTime,
    calendarDaysLeft,
    msRemaining,
    daysExact,
    remHours,
    remMinutes,
    status,
  };
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  period,
  periods,
  calculated,
  auditLogs,
  paguSettings,
  deadlineSettings,
  sessionMode,
  serverToken,
  userProfile,
  onRecordAudit,
  onUpdatePaguSettings,
  onUpdateDeadlineSettings,
  onNavigate,
}) => {
  const [showPaguModal, setShowPaguModal] = useState(false);
  const [monthlyPaguInput, setMonthlyPaguInput] = useState(String(paguSettings.monthlyPagu));
  const [yearlyPaguInput, setYearlyPaguInput] = useState(String(paguSettings.yearlyPagu));
  const [isSavingPagu, setIsSavingPagu] = useState(false);

  const [showDeadlineModal, setShowDeadlineModal] = useState(false);
  const [deadlineDayInput, setDeadlineDayInput] = useState(String(deadlineSettings.deadlineDay));
  const [cycleModeInput, setCycleModeInput] = useState<DeadlineConfig['cycleMode']>(
    deadlineSettings.cycleMode
  );
  const [cutoffTimeInput, setCutoffTimeInput] = useState(deadlineSettings.cutoffTime);
  const [warningDaysInput, setWarningDaysInput] = useState(String(deadlineSettings.warningDays));
  const [deadlineNoteInput, setDeadlineNoteInput] = useState(deadlineSettings.note);
  const [isSavingDeadline, setIsSavingDeadline] = useState(false);
  const [deadlineError, setDeadlineError] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isPrintingPdf, setIsPrintingPdf] = useState(false);

  const [perfMetricMode, setPerfMetricMode] = useState<'NETTO' | 'RASIO'>('NETTO');
  const [perfQuadrantFilter, setPerfQuadrantFilter] = useState<
    'ALL' | 'ANOMALI_RENDAH' | 'ANOMALI_TINGGI' | 'OPTIMAL' | 'PEMBINAAN'
  >('ALL');
  const [perfUnitFilter, setPerfUnitFilter] = useState<string>('ALL');
  const [perfSearch, setPerfSearch] = useState('');
  const [perfSort, setPerfSort] = useState<
    'ANOMALY' | 'ATT_ASC' | 'ATT_DESC' | 'TPP_DESC' | 'TPP_ASC'
  >('ANOMALY');

  const [auditSearch, setAuditSearch] = useState('');
  const [sihawaLive, setSihawaLive] = useState<SihawaDashboardPayload | null>(null);
  const [sihawaLoading, setSihawaLoading] = useState<boolean>(false);
  const [sihawaError, setSihawaError] = useState<string | null>(null);

  // Daftar & Registrasi Akun Admin (dipindahkan dari menu Login Admin ke Dasbor)
  const [serverAccounts, setServerAccounts] = useState<RegisteredAdminAccount[]>([]);
  const [firebaseAdmins, setFirebaseAdmins] = useState<RegisteredFirebaseAdmin[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [accountsNotice, setAccountsNotice] = useState<string | null>(null);
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<string | null>(null);
  const [deletingAccountId, setDeletingAccountId] = useState<string | null>(null);

  const [showRegisterAdminModal, setShowRegisterAdminModal] = useState(false);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminUnit, setNewAdminUnit] = useState('Bagian Umum Setda');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'ADMIN BAGIAN UMUM' | 'OPERATOR'>(
    'ADMIN BAGIAN UMUM'
  );
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminPasswordConfirm, setNewAdminPasswordConfirm] = useState('');
  const [showNewAdminPassword, setShowNewAdminPassword] = useState(false);
  const [registerModalError, setRegisterModalError] = useState<string | null>(null);
  const [isRegisteringAdmin, setIsRegisteringAdmin] = useState(false);

  const loadAdminAccounts = async () => {
    setAccountsLoading(true);
    setAccountsError(null);
    try {
      if (sessionMode === 'server' && serverToken) {
        const list = await fetchServerAdminAccounts(serverToken);
        setServerAccounts(list);
      } else if (sessionMode === 'firebase' && userProfile) {
        const list = await listRegisteredFirebaseAdmins(userProfile);
        setFirebaseAdmins(list);
      }
    } catch (err) {
      setAccountsError(
        err instanceof Error ? err.message : 'Gagal memuat daftar akun admin terdaftar.'
      );
    } finally {
      setAccountsLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminAccounts();
  }, [sessionMode, serverToken, userProfile?.uid]);

  const handleOpenRegisterAdminModal = () => {
    setNewAdminName('');
    setNewAdminUnit('Bagian Umum Setda');
    setNewAdminEmail('');
    setNewAdminRole('ADMIN BAGIAN UMUM');
    setNewAdminPassword('');
    setNewAdminPasswordConfirm('');
    setShowNewAdminPassword(false);
    setRegisterModalError(null);
    setShowRegisterAdminModal(true);
  };

  const handleRegisterAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterModalError(null);
    setAccountsNotice(null);

    const cleanName = newAdminName.trim();
    if (cleanName.length < 2) {
      setRegisterModalError('Nama Admin / Operator minimal 2 karakter.');
      return;
    }
    if (newAdminPassword.length < 6) {
      setRegisterModalError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (newAdminPassword !== newAdminPasswordConfirm) {
      setRegisterModalError('Konfirmasi kata sandi tidak sama.');
      return;
    }

    setIsRegisteringAdmin(true);
    try {
      if (sessionMode === 'server' && serverToken) {
        const created = await createServerAdminAccount(serverToken, {
          adminName: cleanName,
          unit: newAdminUnit.trim() || 'Bagian Umum Setda',
          password: newAdminPassword,
        });
        setShowRegisterAdminModal(false);
        setAccountsNotice(
          `Akun admin "${created.adminName}" berhasil didaftarkan dan kini muncul pada menu Login Admin.`
        );
        await loadAdminAccounts();
        void onRecordAudit?.({
          employeeName: `Akun Admin: ${created.adminName}`,
          periodLabel: period.label,
          action: 'CREATE',
          fieldSummary: `Pendaftaran akun admin baru (${created.unit || 'Bagian Umum Setda'}) dari Dasbor`,
        });
      } else if (sessionMode === 'firebase' && userProfile) {
        const cleanEmail = newAdminEmail.trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) {
          setRegisterModalError('Alamat email admin wajib diisi dengan format yang valid.');
          setIsRegisteringAdmin(false);
          return;
        }
        const created = await registerFirebaseAdminAccount(userProfile, {
          displayName: cleanName,
          email: cleanEmail,
          password: newAdminPassword,
          role: newAdminRole,
        });
        setShowRegisterAdminModal(false);
        setAccountsNotice(
          `Akun "${created.displayName}" (${created.email}) berhasil didaftarkan. Email verifikasi telah dikirim ke alamat tersebut.`
        );
        await loadAdminAccounts();
        void onRecordAudit?.({
          employeeName: `Akun Admin: ${created.displayName}`,
          periodLabel: period.label,
          action: 'CREATE',
          fieldSummary: `Pendaftaran akun ${created.role} (${created.email}) dari Dasbor`,
        });
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        setRegisterModalError('Alamat email tersebut sudah terdaftar di Firebase Authentication.');
      } else if (code === 'auth/operation-not-allowed') {
        setRegisterModalError('Provider Email/Password belum diaktifkan di Firebase Console.');
      } else {
        setRegisterModalError(
          err instanceof Error ? err.message : 'Gagal mendaftarkan akun admin baru.'
        );
      }
    } finally {
      setIsRegisteringAdmin(false);
    }
  };

  const handleDeleteAdminAccount = async (targetId: string, targetLabel: string) => {
    setAccountsError(null);
    setAccountsNotice(null);
    setDeletingAccountId(targetId);
    try {
      if (sessionMode === 'server' && serverToken) {
        await deleteServerAdminAccount(serverToken, targetId);
        setAccountsNotice(`Akun admin "${targetLabel}" berhasil dihapus dari daftar login.`);
      } else if (sessionMode === 'firebase' && userProfile) {
        await revokeFirebaseAdminAccount(userProfile, targetId);
        setAccountsNotice(`Hak akses admin "${targetLabel}" berhasil dicabut.`);
      }
      setConfirmDeleteAccountId(null);
      await loadAdminAccounts();
      void onRecordAudit?.({
        employeeName: `Akun Admin: ${targetLabel}`,
        periodLabel: period.label,
        action: 'DELETE',
        fieldSummary: `Penghapusan/pencabutan akun admin dari daftar Dasbor`,
      });
    } catch (err) {
      setAccountsError(
        err instanceof Error ? err.message : 'Gagal menghapus akun admin.'
      );
    } finally {
      setDeletingAccountId(null);
    }
  };

  const loadSihawaLive = async (forceRefresh = false) => {
    setSihawaLoading(true);
    setSihawaError(null);
    try {
      const payload = await fetchSihawaDashboardApi('1', '1', forceRefresh);
      setSihawaLive(payload);
    } catch (err) {
      setSihawaError(
        err instanceof Error ? err.message : 'Gagal memuat data SIHAWA Lombok Barat.'
      );
    } finally {
      setSihawaLoading(false);
    }
  };

  useEffect(() => {
    void loadSihawaLive(false);
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const pnsList = calculated.filter((e) => e.kategori !== 'PPPK');
  const pppkList = calculated.filter((e) => e.kategori === 'PPPK');

  const totalPaguDasar = calculated.reduce((s, e) => s + e.tppDasar, 0);
  const totalPotonganTpp = calculated.reduce((s, e) => s + e.jmlPotTpp, 0);
  const totalPltBersih = calculated.reduce((s, e) => s + e.pltBersih, 0);
  const totalBruto = calculated.reduce((s, e) => s + e.bruto, 0);
  const totalPph21 = calculated.reduce((s, e) => s + e.pph21, 0);
  const totalBpjs = calculated.reduce((s, e) => s + e.bpjs, 0);
  const totalNetto = calculated.reduce((s, e) => s + e.jumlahTerima, 0);

  const errorIssues = calculated.flatMap((e) =>
    e.verificationIssues.filter((i) => i.severity === 'error' || i.severity === 'warning')
  );
  const verifiedCount = calculated.filter((e) => e.isVerified).length;

  // Proyeksi TPP vs Pagu Anggaran Manual
  const estimasiAnggaranBulanIni = totalBruto; // Beban APBD bruto sebelum potongan pajak/BPJS
  const selisihPaguBulanan = paguSettings.monthlyPagu - estimasiAnggaranBulanIni;
  const serapanBulananPct =
    paguSettings.monthlyPagu > 0
      ? (estimasiAnggaranBulanIni / paguSettings.monthlyPagu) * 100
      : 0;
  const isOverPagu = selisihPaguBulanan < 0;

  // BarChart Data: Distribusi Nominal TPP berdasarkan Kelas Jabatan
  const kelasChartData = useMemo(() => {
    const map = new Map<
      number,
      { kelas: number; label: string; asnCount: number; paguDasar: number; netto: number }
    >();
    for (const emp of calculated) {
      const k = emp.kelasJabatan;
      const existing = map.get(k) || {
        kelas: k,
        label: `Kls ${k}`,
        asnCount: 0,
        paguDasar: 0,
        netto: 0,
      };
      existing.asnCount += 1;
      existing.paguDasar += emp.tppDasar;
      existing.netto += emp.jumlahTerima;
      map.set(k, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.kelas - b.kelas);
  }, [calculated]);

  // LineChart Data: Perbandingan Realisasi TPP Bulan ke Bulan dalam Tahun Fiskal Aktif
  const fiscalLineData = useMemo(() => {
    const sameYearPeriods = periods
      .filter((p) => p.tahun === period.tahun)
      .sort((a, b) => a.bulan - b.bulan);

    return sameYearPeriods.map((p) => {
      const calcList =
        p.id === period.id ? calculated : calculateAllEmployees(p.employees, { periodId: p.id });
      const brutoSum = calcList.reduce((s, e) => s + e.bruto, 0);
      const nettoSum = calcList.reduce((s, e) => s + e.jumlahTerima, 0);
      const potSum = calcList.reduce((s, e) => s + e.jmlPotTpp, 0);
      return {
        bulanLabel: MONTH_SHORT[p.bulan - 1] || p.label,
        fullLabel: p.label,
        realisasiBruto: brutoSum,
        realisasiNetto: nettoSum,
        potonganDisiplin: potSum,
        paguBulanan: paguSettings.monthlyPagu,
      };
    });
  }, [periods, period.id, period.tahun, calculated, paguSettings.monthlyPagu]);

  const totalAkumulasiFiskalBruto = useMemo(
    () => fiscalLineData.reduce((s, m) => s + m.realisasiBruto, 0),
    [fiscalLineData]
  );

  const unitBreakdown = SETDA_UNITS.map((unit) => {
    const members = calculated.filter((e) => e.unit === unit);
    const pagu = members.reduce((s, e) => s + e.tppDasar, 0);
    const netto = members.reduce((s, e) => s + e.jumlahTerima, 0);
    const potTpp = members.reduce((s, e) => s + e.jmlPotTpp, 0);
    return {
      unit,
      count: members.length,
      pagu,
      netto,
      potTpp,
      sharePct: totalNetto > 0 ? (netto / totalNetto) * 100 : 0,
    };
  }).filter((u) => u.count > 0);

  const golBreakdown = [
    { label: 'Golongan IV (PPh 15%)', list: calculated.filter((e) => e.golongan.startsWith('IV/')) },
    { label: 'Golongan III (PPh 5%)', list: calculated.filter((e) => e.golongan.startsWith('III/')) },
    {
      label: 'Golongan II & I (PPh 0%)',
      list: calculated.filter((e) => e.golongan.startsWith('II/') || e.golongan.startsWith('I/')),
    },
    { label: 'PPPK (PPh 0%)', list: pppkList },
  ];

  // Perbandingan Kinerja Pegawai: Persentase Kehadiran vs Realisasi TPP Individu
  const performanceComparison = useMemo(() => {
    const workingDays = getMonthCalendar(period.bulan, period.tahun).filter(
      (d) => !d.isWeekend
    );
    const totalWorkingDays = workingDays.length || 22;

    const rawRows = calculated.map((emp) => {
      const empLogs = period.dailyLogs?.[emp.id];
      let tkDays = emp.penalties.tk;
      if (empLogs && Object.keys(empLogs).length > 0) {
        let logTk = 0;
        for (const dayInfo of workingDays) {
          if (classifyDayCell(empLogs[dayInfo.day], dayInfo).status === 'TK') {
            logTk += 1;
          }
        }
        tkDays = logTk;
      }

      const hadirDays = Math.max(0, totalWorkingDays - tkDays);
      const kehadiranPct =
        totalWorkingDays > 0
          ? Math.max(0, Math.min(100, (hadirDays / totalWorkingDays) * 100))
          : 100;
      const realisasiRatioPct =
        emp.tppDasar > 0 ? (emp.jumlahTerima / emp.tppDasar) * 100 : 0;
      const tlCount =
        emp.penalties.tl1 +
        emp.penalties.tl2 +
        emp.penalties.tl3 +
        emp.penalties.tl4 +
        emp.penalties.tl5 +
        emp.penalties.tl6;
      const pswCount =
        emp.penalties.p1 + emp.penalties.p2 + emp.penalties.p3 + emp.penalties.p4;
      const apelCount = emp.penalties.apel;
      const noneCount = emp.penalties.none;
      const pelanggaranTotal = tkDays + tlCount + pswCount + apelCount + noneCount;

      return {
        id: emp.id,
        nip: emp.nip,
        nama: emp.nama,
        jabatan: emp.jabatan,
        unit: emp.unit,
        golongan: emp.golongan,
        kelasJabatan: emp.kelasJabatan,
        kategori: emp.kategori,
        skp: emp.skp,
        tppDasar: emp.tppDasar,
        jmlPotTpp: emp.jmlPotTpp,
        jumlahTerima: emp.jumlahTerima,
        hadirDays,
        totalWorkingDays,
        tkDays,
        tlCount,
        pswCount,
        apelCount,
        noneCount,
        pelanggaranTotal,
        kehadiranPct: Number(kehadiranPct.toFixed(1)),
        realisasiRatioPct: Number(realisasiRatioPct.toFixed(1)),
      };
    });

    const avgAttendancePct =
      rawRows.length > 0
        ? Number(
            (
              rawRows.reduce((s, r) => s + r.kehadiranPct, 0) / rawRows.length
            ).toFixed(1)
          )
        : 95;

    const sortedNetto = [...rawRows]
      .map((r) => r.jumlahTerima)
      .sort((a, b) => a - b);
    const medianNetto =
      sortedNetto.length > 0
        ? sortedNetto[Math.floor(sortedNetto.length / 2)]
        : 0;

    const sortedRatio = [...rawRows]
      .map((r) => r.realisasiRatioPct)
      .sort((a, b) => a - b);
    const medianRatioPct =
      sortedRatio.length > 0
        ? sortedRatio[Math.floor(sortedRatio.length / 2)]
        : 80;

    const yThreshold = perfMetricMode === 'NETTO' ? medianNetto : medianRatioPct;

    const enriched = rawRows.map((row) => {
      const yVal =
        perfMetricMode === 'NETTO' ? row.jumlahTerima : row.realisasiRatioPct;
      const highAtt = row.kehadiranPct >= avgAttendancePct;
      const highTpp = yVal >= yThreshold;

      const quadrant: 'OPTIMAL' | 'ANOMALI_RENDAH' | 'ANOMALI_TINGGI' | 'PEMBINAAN' =
        highAtt && highTpp
          ? 'OPTIMAL'
          : highAtt && !highTpp
            ? 'ANOMALI_RENDAH'
            : !highAtt && highTpp
              ? 'ANOMALI_TINGGI'
              : 'PEMBINAAN';

      const normAtt = (row.kehadiranPct - avgAttendancePct) / 10;
      const normY =
        yThreshold > 0 ? (yVal - yThreshold) / yThreshold : 0;
      const contrastScore = Math.abs(normAtt - normY);

      return {
        ...row,
        yVal,
        quadrant,
        contrastScore,
      };
    });

    const minAttendancePct =
      enriched.length > 0
        ? Math.max(0, Math.floor(Math.min(...enriched.map((r) => r.kehadiranPct)) - 5))
        : 0;

    return {
      rows: enriched,
      avgAttendancePct,
      medianNetto,
      medianRatioPct,
      yThreshold,
      minAttendancePct,
      totalWorkingDays,
    };
  }, [calculated, period.bulan, period.tahun, period.dailyLogs, perfMetricMode]);

  const perfUnitScopedRows = useMemo(() => {
    const q = perfSearch.trim().toLowerCase();
    return performanceComparison.rows.filter((r) => {
      if (perfUnitFilter !== 'ALL' && r.unit !== perfUnitFilter) return false;
      if (q) {
        const match =
          r.nama.toLowerCase().includes(q) ||
          (r.nip || '').toLowerCase().includes(q) ||
          r.jabatan.toLowerCase().includes(q) ||
          r.unit.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [performanceComparison.rows, perfUnitFilter, perfSearch]);

  const perfCounts = useMemo(() => {
    let optimal = 0;
    let anomaliRendah = 0;
    let anomaliTinggi = 0;
    let pembinaan = 0;
    for (const r of perfUnitScopedRows) {
      if (r.quadrant === 'OPTIMAL') optimal += 1;
      else if (r.quadrant === 'ANOMALI_RENDAH') anomaliRendah += 1;
      else if (r.quadrant === 'ANOMALI_TINGGI') anomaliTinggi += 1;
      else pembinaan += 1;
    }
    return {
      total: perfUnitScopedRows.length,
      optimal,
      anomaliRendah,
      anomaliTinggi,
      pembinaan,
    };
  }, [perfUnitScopedRows]);

  const perfFilteredRows = useMemo(() => {
    const base =
      perfQuadrantFilter === 'ALL'
        ? perfUnitScopedRows
        : perfUnitScopedRows.filter((r) => r.quadrant === perfQuadrantFilter);

    const sorted = [...base];
    if (perfSort === 'ATT_ASC') {
      sorted.sort((a, b) => a.kehadiranPct - b.kehadiranPct || b.jumlahTerima - a.jumlahTerima);
    } else if (perfSort === 'ATT_DESC') {
      sorted.sort((a, b) => b.kehadiranPct - a.kehadiranPct || a.jumlahTerima - b.jumlahTerima);
    } else if (perfSort === 'TPP_DESC') {
      sorted.sort((a, b) => b.yVal - a.yVal);
    } else if (perfSort === 'TPP_ASC') {
      sorted.sort((a, b) => a.yVal - b.yVal);
    } else {
      // ANOMALY: utamakan Disiplin Tinggi TPP Rendah & Disiplin Rendah TPP Tinggi berdasarkan selisih kontras
      const priority = (q: string) =>
        q === 'ANOMALI_RENDAH' || q === 'ANOMALI_TINGGI' ? 0 : 1;
      sorted.sort(
        (a, b) =>
          priority(a.quadrant) - priority(b.quadrant) ||
          b.contrastScore - a.contrastScore
      );
    }
    return sorted;
  }, [perfUnitScopedRows, perfQuadrantFilter, perfSort]);

  const perfScatterSeries = useMemo(() => {
    return {
      optimal: perfFilteredRows.filter((r) => r.quadrant === 'OPTIMAL'),
      anomaliRendah: perfFilteredRows.filter((r) => r.quadrant === 'ANOMALI_RENDAH'),
      anomaliTinggi: perfFilteredRows.filter((r) => r.quadrant === 'ANOMALI_TINGGI'),
      pembinaan: perfFilteredRows.filter((r) => r.quadrant === 'PEMBINAAN'),
    };
  }, [perfFilteredRows]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs.slice(0, 25);
    return auditLogs
      .filter(
        (l) =>
          l.employeeName.toLowerCase().includes(q) ||
          (l.nip || '').includes(q) ||
          l.actorName.toLowerCase().includes(q) ||
          l.fieldSummary.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [auditLogs, auditSearch]);

  const deadlineInfo = useMemo(
    () => computeSubmissionDeadline(period, deadlineSettings, new Date(nowMs)),
    [period, deadlineSettings, nowMs]
  );

  const deadlinePreview = useMemo(
    () =>
      computeSubmissionDeadline(
        period,
        {
          deadlineDay: parseInt(deadlineDayInput || '30', 10) || 30,
          cycleMode: cycleModeInput,
          warningDays: parseInt(warningDaysInput || '5', 10) || 5,
          cutoffTime: cutoffTimeInput || '16:00',
        },
        new Date(nowMs)
      ),
    [period, deadlineDayInput, cycleModeInput, warningDaysInput, cutoffTimeInput, nowMs]
  );

  const handleOpenPaguSettings = () => {
    setMonthlyPaguInput(String(paguSettings.monthlyPagu));
    setYearlyPaguInput(String(paguSettings.yearlyPagu));
    setShowPaguModal(true);
  };

  const handleSavePagu = async (e: React.FormEvent) => {
    e.preventDefault();
    const monthly = Math.max(0, parseInt(monthlyPaguInput || '0', 10) || 0);
    const yearly = Math.max(0, parseInt(yearlyPaguInput || '0', 10) || 0);
    setIsSavingPagu(true);
    try {
      await onUpdatePaguSettings({ monthlyPagu: monthly, yearlyPagu: yearly });
      setShowPaguModal(false);
    } finally {
      setIsSavingPagu(false);
    }
  };

  const handleOpenDeadlineSettings = () => {
    setDeadlineDayInput(String(deadlineSettings.deadlineDay));
    setCycleModeInput(deadlineSettings.cycleMode);
    setCutoffTimeInput(deadlineSettings.cutoffTime);
    setWarningDaysInput(String(deadlineSettings.warningDays));
    setDeadlineNoteInput(deadlineSettings.note);
    setDeadlineError('');
    setShowDeadlineModal(true);
  };

  const handleSaveDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    const dayNum = parseInt(deadlineDayInput, 10);
    const warnNum = parseInt(warningDaysInput, 10);
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
      setDeadlineError('Tanggal batas pengajuan harus antara 1 sampai 31.');
      return;
    }
    if (!Number.isInteger(warnNum) || warnNum < 0 || warnNum > 30) {
      setDeadlineError('Ambang pengingat (H-) harus antara 0 sampai 30 hari.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(cutoffTimeInput)) {
      setDeadlineError('Format jam batas pengajuan harus HH:MM (contoh 16:00).');
      return;
    }
    setDeadlineError('');
    setIsSavingDeadline(true);
    try {
      await onUpdateDeadlineSettings({
        deadlineDay: dayNum,
        cycleMode: cycleModeInput,
        warningDays: warnNum,
        cutoffTime: cutoffTimeInput,
        note: deadlineNoteInput.trim(),
      });
      setShowDeadlineModal(false);
    } catch (err) {
      setDeadlineError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan deadline.');
    } finally {
      setIsSavingDeadline(false);
    }
  };

  const handlePrintSummaryPDF = async () => {
    if (isPrintingPdf) return;
    setIsPrintingPdf(true);
    try {
      await exportRekapitulasiPDF(period, calculated, 'SEPARATE');
    } finally {
      setIsPrintingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Architectural Hero Banner with Kantor Bupati Lombok Barat */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200/80 bg-slate-900 shadow-xs">
        <img
          src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
          alt="Kantor Bupati Kabupaten Lombok Barat"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-75"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-900/78 to-sky-950/40"
          aria-hidden="true"
        />

        <div className="relative z-10 px-6 py-7 sm:px-8 sm:py-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="flex items-center gap-3 text-xs font-medium text-sky-200">
              <span>Pemerintah Kabupaten Lombok Barat</span>
              <span aria-hidden="true">·</span>
              <span>Periode {period.label}</span>
              <span aria-hidden="true">·</span>
              <span>{calculated.length} ASN Terdaftar</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance">
              Dasbor Rekapitulasi TPP ASN Sekretariat Daerah
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed max-w-xl">
              Perhitungan disiplin kerja, produktivitas SKP, tunjangan Plt/Plh, dan pemotongan pajak golongan terintegrasi dengan Perbup No. 98 Tahun 2025 serta SK Perubahan No. 100.3.3.2/348/BPKAD/2025.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handlePrintSummaryPDF}
              disabled={isPrintingPdf}
              title={`Unduh laporan PDF ringkasan rekapitulasi TPP ${period.label}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-600 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" />
              <span>{isPrintingPdf ? 'Menyiapkan PDF...' : 'Cetak Laporan'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('validasi')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4 text-sky-700" />
              <span>Buka Form Validasi</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('kalkulator')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-700 text-white text-sm font-medium hover:bg-sky-600 transition-colors whitespace-nowrap shrink-0"
            >
              <Calculator className="h-4 w-4" />
              <span>Kalkulator Absensi</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column KPI Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Pagu TPP Dasar ({calculated.length} ASN)</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatRupiahPrefix(totalPaguDasar)}
          </p>
          <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            PNS/CPNS: {pnsList.length} · PPPK: {pppkList.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Realisasi Bruto (+ PLT/PLH)</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatRupiahPrefix(totalBruto)}
          </p>
          <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            Tambahan PLT 20%: {formatRupiahPrefix(totalPltBersih)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Akumulasi Potongan Disiplin &amp; Pajak</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-amber-700 font-mono tabular-nums">
            {formatRupiahPrefix(totalPotonganTpp + totalPph21 + totalBpjs)}
          </p>
          <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            Pot. TPP: {formatRupiahPrefix(totalPotonganTpp)} · Pajak/JKN: {formatRupiahPrefix(totalPph21 + totalBpjs)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Jumlah Akhir Diterima (Netto)</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-sky-800 font-mono tabular-nums">
            {formatRupiahPrefix(totalNetto)}
          </p>
          <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            Siap salur non-tunai rekening ASN
          </p>
        </div>
      </section>

      {/* Proyeksi TPP & Pengingat Deadline Pengajuan Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        {/* Widget Ringkasan 'Proyeksi TPP' vs Pagu Anggaran Manual */}
        <section className="xl:col-span-2 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Proyeksi TPP &amp; Serapan Pagu Anggaran ({period.label})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan estimasi kebutuhan anggaran TPP bulan berjalan terhadap pagu anggaran yang ditetapkan di pengaturan
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenPaguSettings}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-700" />
              <span>Atur Pagu Anggaran</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 items-start">
            <div>
              <p className="text-xs text-slate-500">Estimasi Anggaran Bulan Berjalan</p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                {formatRupiahPrefix(estimasiAnggaranBulanIni)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                Akumulasi TA {period.tahun}: {formatRupiahPrefix(totalAkumulasiFiskalBruto)}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-500">Pagu Anggaran Bulanan (DPA)</p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-sky-800">
                {formatRupiahPrefix(paguSettings.monthlyPagu)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                Pagu Tahunan: {formatRupiahPrefix(paguSettings.yearlyPagu)}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-500">
                {isOverPagu ? 'Defisit / Melebihi Pagu' : 'Sisa Pagu Bulan Ini'}
              </p>
              <p
                className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                  isOverPagu ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {isOverPagu ? '-' : '+'}
                {formatRupiahPrefix(Math.abs(selisihPaguBulanan))}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {isOverPagu
                  ? 'Perlu penyesuaian pagu atau pergeseran DPA'
                  : 'Masih dalam batas pagu DPA bulanan'}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-slate-600">Tingkat Penyerapan</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    isOverPagu ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {serapanBulananPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    isOverPagu ? 'bg-rose-600' : serapanBulananPct > 90 ? 'bg-amber-600' : 'bg-sky-700'
                  }`}
                  style={{ width: `${Math.min(100, serapanBulananPct)}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400 truncate">
                Diperbarui oleh: {paguSettings.updatedBy}
              </p>
            </div>
          </div>
        </section>

        {/* Modul Pengingat 'Deadline Pengajuan' Countdown Harian */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">Deadline Pengajuan</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Batas penyampaian berkas periode {period.label}
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenDeadlineSettings}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarClock className="h-3.5 w-3.5 text-sky-700" />
                <span>Atur Deadline</span>
              </button>
            </div>

            <div className="pt-4 space-y-2.5">
              <div
                className={`flex items-center gap-1.5 text-xs font-semibold ${
                  deadlineInfo.status === 'OVERDUE'
                    ? 'text-rose-700'
                    : deadlineInfo.status === 'WARNING'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {deadlineInfo.status === 'OVERDUE' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                ) : deadlineInfo.status === 'WARNING' ? (
                  <Clock className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {deadlineInfo.status === 'OVERDUE'
                    ? 'Melewati Batas Pengajuan'
                    : deadlineInfo.status === 'WARNING'
                      ? 'Mendekati Batas Pengajuan'
                      : 'Jadwal Pengajuan Aman'}
                </span>
              </div>

              <p
                className={`text-3xl font-bold tracking-tight font-mono tabular-nums ${
                  deadlineInfo.status === 'OVERDUE'
                    ? 'text-rose-700'
                    : deadlineInfo.status === 'WARNING'
                      ? 'text-amber-700'
                      : 'text-slate-900'
                }`}
              >
                {deadlineInfo.msRemaining < 0
                  ? deadlineInfo.calendarDaysLeft < 0
                    ? `Terlambat ${Math.abs(deadlineInfo.calendarDaysLeft)} Hari`
                    : `Lewat ${deadlineInfo.remHours}j ${deadlineInfo.remMinutes}m`
                  : deadlineInfo.calendarDaysLeft === 0
                    ? 'Hari Ini Batas Akhir'
                    : `${deadlineInfo.calendarDaysLeft} Hari Lagi`}
              </p>

              <p className="text-xs text-slate-600 font-mono tabular-nums">
                {deadlineInfo.msRemaining >= 0
                  ? `Sisa ${deadlineInfo.daysExact}h ${deadlineInfo.remHours}j ${deadlineInfo.remMinutes}m · Batas ${deadlineInfo.targetLabel} (${deadlineInfo.formattedTime} WITA)`
                  : `Jatuh tempo pada ${deadlineInfo.targetLabel} pukul ${deadlineInfo.formattedTime} WITA`}
              </p>

              {deadlineSettings.note && (
                <p className="text-xs text-slate-500 leading-relaxed pt-1">
                  {deadlineSettings.note}
                </p>
              )}
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-mono tabular-nums">
              Pengingat H-{deadlineSettings.warningDays} · Tgl {deadlineSettings.deadlineDay}
            </span>
            <span className="truncate text-slate-400">
              Oleh: {deadlineSettings.updatedBy}
            </span>
          </div>
        </section>
      </div>

      {/* Live SIHAWA Lombok Barat Monitoring Widget */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Globe className="h-3.5 w-3.5 text-sky-700" />
              <span>Integrasi Langsung SIHAWA Pemkab Lombok Barat</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">SEKRETARIAT DAERAH (Penerima TPP)</span>
            </div>
            <h2 className="text-base font-bold text-slate-900 mt-1">
              Pantauan Kehadiran Real-Time SIHAWA
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadSihawaLive(true)}
              disabled={sihawaLoading}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${sihawaLoading ? 'animate-spin' : ''}`} />
              <span>{sihawaLoading ? 'Memuat...' : 'Segarkan'}</span>
            </button>
            <a
              href="https://sihawa.lombokbaratkab.go.id/dashboard/?division=1&tpp=1"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 text-sky-700" />
              <span>Portal SIHAWA</span>
            </a>
            <button
              type="button"
              onClick={() => onNavigate('sihawa')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 whitespace-nowrap"
            >
              <span>Buka Integrasi Lengkap</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {sihawaError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-center justify-between gap-3">
            <span>{sihawaError}</span>
            <button
              type="button"
              onClick={() => void loadSihawaLive(true)}
              className="font-semibold underline shrink-0"
            >
              Coba lagi
            </button>
          </div>
        )}

        {sihawaLive ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 pt-1">
            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Pegawai Setda (SIHAWA)</p>
              <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {sihawaLive.summary.totalPegawai}{' '}
                <span className="text-xs font-normal text-slate-500">ASN</span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {sihawaLive.statusComposition.map((s) => `${s.label}: ${s.count}`).join(' · ')}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Presensi Hari Ini</p>
              <p className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700">
                {sihawaLive.summary.presensiHariIni}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({sihawaLive.summary.tingkatKehadiranPct.toFixed(1).replace('.', ',')}%)
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500 truncate">
                {sihawaLive.summary.tingkatKehadiranDelta || 'Hari kerja berjalan'}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Terlambat Hari Ini</p>
              <p className="mt-1 text-lg font-bold font-mono tabular-nums text-amber-700">
                {sihawaLive.summary.terlambat}{' '}
                <span className="text-xs font-normal text-slate-500">ASN</span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500 truncate">
                {sihawaLive.summary.rataTerlambatMenit || 'Rata-rata keterlambatan'}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Paling Awal Hadir</p>
              <p className="mt-1 text-xs font-bold text-slate-900 truncate">
                {sihawaLive.earliestToday[0]?.nama || '-'}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700 font-mono tabular-nums">
                {sihawaLive.earliestToday[0]?.waktu
                  ? `Scan ${sihawaLive.earliestToday[0].waktu} WITA`
                  : 'Belum ada data'}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3.5 col-span-2 lg:col-span-1">
              <p className="text-[11px] font-medium text-slate-500">Terlambat Terbanyak</p>
              <p className="mt-1 text-xs font-bold text-slate-900 truncate">
                {sihawaLive.lateByUnit[0]?.unit || '-'}
              </p>
              <p className="mt-1 text-[11px] text-amber-700 font-mono tabular-nums">
                {sihawaLive.lateByUnit[0]
                  ? `${sihawaLive.lateByUnit[0].count} pegawai terlambat`
                  : 'Nihil keterlambatan'}
              </p>
            </div>
          </div>
        ) : (
          !sihawaError && (
            <p className="text-xs text-slate-500">
              Menghubungkan ke sihawa.lombokbaratkab.go.id untuk data Sekretariat Daerah...
            </p>
          )
        )}
      </section>

      {/* Recharts Analytics Grid: BarChart (Kelas Jabatan) + LineChart (Tren Tahun Fiskal) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* BarChart: Distribusi Nominal TPP berdasarkan Kelas Jabatan */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-sky-700 shrink-0" />
                <span>Distribusi Nominal TPP per Kelas Jabatan</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan total Pagu Dasar vs Realisasi Netto berdasarkan kelas jabatan ({period.label})
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={kelasChartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatMillionsShort}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `Rp ${formatRupiah(Number(value || 0))}`,
                    String(name),
                  ]}
                  labelFormatter={(label: unknown, payload: ReadonlyArray<{ payload?: { asnCount?: number } }>) => {
                    const cnt = payload?.[0]?.payload?.asnCount;
                    return `${String(label)}${cnt ? ` (${cnt} ASN)` : ''}`;
                  }}
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="paguDasar"
                  name="Pagu Dasar"
                  fill="#0369a1"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="netto"
                  name="Realisasi Netto"
                  fill="#0ea5e9"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* LineChart: Realisasi TPP Bulan ke Bulan Tahun Fiskal */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-sky-700 shrink-0" />
                <span>Tren Penyerapan TPP Tahun Fiskal {period.tahun}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Fluktuasi realisasi Bruto &amp; Netto dari bulan ke bulan terhadap garis batas Pagu Bulanan
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={fiscalLineData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="bulanLabel"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatMillionsShort}
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `Rp ${formatRupiah(Number(value || 0))}`,
                    String(name),
                  ]}
                  labelFormatter={(label: unknown, payload: ReadonlyArray<{ payload?: { fullLabel?: string } }>) =>
                    payload?.[0]?.payload?.fullLabel || String(label)
                  }
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                {paguSettings.monthlyPagu > 0 && (
                  <ReferenceLine
                    y={paguSettings.monthlyPagu}
                    stroke="#d97706"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Pagu',
                      position: 'insideTopRight',
                      fill: '#b45309',
                      fontSize: 11,
                    }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="realisasiBruto"
                  name="Realisasi Bruto"
                  stroke="#0f172a"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#0f172a' }}
                  activeDot={{ r: 5 }}
                />
                <Line
                  type="monotone"
                  dataKey="realisasiNetto"
                  name="Diterima Netto"
                  stroke="#0284c7"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#0284c7' }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Perbandingan Kinerja Pegawai: Persentase Kehadiran vs Realisasi TPP Individu */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-700 shrink-0" />
              <span>Perbandingan Kinerja Pegawai: Kehadiran vs Realisasi TPP</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              Identifikasi kontras disiplin &amp; TPP · Batas hadir: rata-rata {performanceComparison.avgAttendancePct.toFixed(1)}% ({performanceComparison.totalWorkingDays} hari kerja) · Batas {perfMetricMode === 'NETTO' ? `median Netto ${formatRupiahPrefix(performanceComparison.medianNetto)}` : `median Rasio ${performanceComparison.medianRatioPct.toFixed(1)}%`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPerfMetricMode('NETTO')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  perfMetricMode === 'NETTO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nominal Netto (Rp)
              </button>
              <button
                type="button"
                onClick={() => setPerfMetricMode('RASIO')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  perfMetricMode === 'RASIO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Rasio Realisasi (% Pagu)
              </button>
            </div>

            <select
              value={perfUnitFilter}
              onChange={(e) => setPerfUnitFilter(e.target.value)}
              aria-label="Filter unit kerja perbandingan kinerja"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="ALL">Semua Bagian ({calculated.length} ASN)</option>
              {SETDA_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 5-Tab Flat Quadrant Filter Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/60">
          <button
            type="button"
            onClick={() => setPerfQuadrantFilter('ALL')}
            className={`px-4 py-3 text-left transition-colors ${
              perfQuadrantFilter === 'ALL'
                ? 'bg-white border-b-2 border-b-sky-700'
                : 'hover:bg-slate-100/70'
            }`}
          >
            <p className="text-[11px] font-medium text-slate-500">Semua Kuadran</p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {perfCounts.total} ASN
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPerfQuadrantFilter('ANOMALI_RENDAH')}
            className={`px-4 py-3 text-left transition-colors ${
              perfQuadrantFilter === 'ANOMALI_RENDAH'
                ? 'bg-white border-b-2 border-b-amber-600'
                : 'hover:bg-slate-100/70'
            }`}
          >
            <p className="text-[11px] font-medium text-amber-700 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-amber-600 shrink-0" />
              <span>Disiplin Tinggi, TPP Rendah</span>
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {perfCounts.anomaliRendah} ASN
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPerfQuadrantFilter('ANOMALI_TINGGI')}
            className={`px-4 py-3 text-left transition-colors ${
              perfQuadrantFilter === 'ANOMALI_TINGGI'
                ? 'bg-white border-b-2 border-b-rose-600'
                : 'hover:bg-slate-100/70'
            }`}
          >
            <p className="text-[11px] font-medium text-rose-700 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-rose-600 shrink-0" />
              <span>Disiplin Rendah, TPP Tinggi</span>
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {perfCounts.anomaliTinggi} ASN
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPerfQuadrantFilter('OPTIMAL')}
            className={`px-4 py-3 text-left transition-colors ${
              perfQuadrantFilter === 'OPTIMAL'
                ? 'bg-white border-b-2 border-b-sky-600'
                : 'hover:bg-slate-100/70'
            }`}
          >
            <p className="text-[11px] font-medium text-sky-700 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-sky-600 shrink-0" />
              <span>Optimal (Hadir &amp; TPP Tinggi)</span>
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {perfCounts.optimal} ASN
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPerfQuadrantFilter('PEMBINAAN')}
            className={`px-4 py-3 text-left transition-colors ${
              perfQuadrantFilter === 'PEMBINAAN'
                ? 'bg-white border-b-2 border-b-slate-600'
                : 'hover:bg-slate-100/70'
            }`}
          >
            <p className="text-[11px] font-medium text-slate-600 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-slate-500 shrink-0" />
              <span>Perlu Pembinaan</span>
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {perfCounts.pembinaan} ASN
            </p>
          </button>
        </div>

        {/* ScatterChart Area */}
        <div className="p-5 border-b border-slate-200">
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 14, right: 20, left: 6, bottom: 14 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  type="number"
                  dataKey="kehadiranPct"
                  name="Kehadiran"
                  unit="%"
                  domain={[performanceComparison.minAttendancePct, 100]}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickFormatter={(v: number) => `${v}%`}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="yVal"
                  name={perfMetricMode === 'NETTO' ? 'Realisasi Netto' : 'Rasio Realisasi'}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickFormatter={(v: number) =>
                    perfMetricMode === 'NETTO' ? formatMillionsShort(v) : `${v}%`
                  }
                  domain={perfMetricMode === 'NETTO' ? ['auto', 'auto'] : [0, 'auto']}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <ZAxis range={[48, 48]} />
                <ReferenceLine
                  x={performanceComparison.avgAttendancePct}
                  stroke="#64748b"
                  strokeDasharray="4 4"
                  label={{
                    value: `Rata-rata Hadir ${performanceComparison.avgAttendancePct.toFixed(1)}%`,
                    position: 'insideTopLeft',
                    fill: '#475569',
                    fontSize: 11,
                  }}
                />
                <ReferenceLine
                  y={performanceComparison.yThreshold}
                  stroke="#64748b"
                  strokeDasharray="4 4"
                  label={{
                    value:
                      perfMetricMode === 'NETTO'
                        ? `Median ${formatMillionsShort(performanceComparison.medianNetto)}`
                        : `Median ${performanceComparison.medianRatioPct.toFixed(1)}%`,
                    position: 'insideTopRight',
                    fill: '#475569',
                    fontSize: 11,
                  }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#94a3b8' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const item = payload[0]?.payload as
                      | (typeof perfFilteredRows)[number]
                      | undefined;
                    if (!item) return null;
                    const qLabel =
                      item.quadrant === 'ANOMALI_RENDAH'
                        ? 'Disiplin Tinggi, TPP Rendah'
                        : item.quadrant === 'ANOMALI_TINGGI'
                          ? 'Disiplin Rendah, TPP Tinggi'
                          : item.quadrant === 'OPTIMAL'
                            ? 'Optimal (Disiplin & TPP Tinggi)'
                            : 'Perlu Pembinaan';
                    const qColor =
                      item.quadrant === 'ANOMALI_RENDAH'
                        ? 'text-amber-700'
                        : item.quadrant === 'ANOMALI_TINGGI'
                          ? 'text-rose-700'
                          : item.quadrant === 'OPTIMAL'
                            ? 'text-sky-700'
                            : 'text-slate-600';

                    return (
                      <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-md text-xs space-y-1.5 max-w-xs">
                        <div>
                          <p className="font-bold text-slate-900">{item.nama}</p>
                          <p className="text-[11px] text-slate-500">
                            {item.unit} · Kls {item.kelasJabatan} ({item.golongan})
                          </p>
                        </div>
                        <p className={`text-[11px] font-semibold ${qColor}`}>{qLabel}</p>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 border-t border-slate-100 font-mono tabular-nums">
                          <span className="text-slate-500">Kehadiran:</span>
                          <span className="text-right font-semibold text-slate-900">
                            {item.kehadiranPct.toFixed(1)}% ({item.hadirDays}/{item.totalWorkingDays}h)
                          </span>
                          <span className="text-slate-500">Pelanggaran:</span>
                          <span className="text-right text-slate-700">
                            TK {item.tkDays} · TL {item.tlCount} · PSW {item.pswCount}
                          </span>
                          <span className="text-slate-500">SKP:</span>
                          <span className="text-right text-slate-700">
                            {item.skp}
                          </span>
                          <span className="text-slate-500">Netto Diterima:</span>
                          <span className="text-right font-semibold text-sky-800">
                            {formatRupiahPrefix(item.jumlahTerima)}
                          </span>
                          <span className="text-slate-500">Rasio vs Pagu:</span>
                          <span className="text-right font-semibold text-slate-900">
                            {item.realisasiRatioPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Scatter
                  name="Disiplin Tinggi, TPP Rendah"
                  data={perfScatterSeries.anomaliRendah}
                  fill="#d97706"
                />
                <Scatter
                  name="Disiplin Rendah, TPP Tinggi"
                  data={perfScatterSeries.anomaliTinggi}
                  fill="#dc2626"
                />
                <Scatter
                  name="Optimal (Hadir & TPP Tinggi)"
                  data={perfScatterSeries.optimal}
                  fill="#0284c7"
                />
                <Scatter
                  name="Perlu Pembinaan"
                  data={perfScatterSeries.pembinaan}
                  fill="#64748b"
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Search & Sort Controls + Individual Comparison Table */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={perfSearch}
              onChange={(e) => setPerfSearch(e.target.value)}
              placeholder="Cari nama pegawai, NIP, atau jabatan..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-xs focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <span className="text-slate-500 whitespace-nowrap">Urutkan:</span>
            <select
              value={perfSort}
              onChange={(e) =>
                setPerfSort(
                  e.target.value as
                    | 'ANOMALY'
                    | 'ATT_ASC'
                    | 'ATT_DESC'
                    | 'TPP_DESC'
                    | 'TPP_ASC'
                )
              }
              aria-label="Urutkan daftar perbandingan kinerja"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="ANOMALY">Soroti Kontras / Anomali</option>
              <option value="ATT_ASC">Kehadiran Terendah</option>
              <option value="ATT_DESC">Kehadiran Tertinggi</option>
              <option value="TPP_DESC">TPP Netto Terbesar</option>
              <option value="TPP_ASC">TPP Netto Terkecil</option>
            </select>
            <span className="text-slate-500 font-mono tabular-nums whitespace-nowrap">
              {perfFilteredRows.length} ASN
            </span>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
              <tr>
                <th className="py-2.5 px-4">Pegawai &amp; Bagian</th>
                <th className="py-2.5 px-3 text-center">Kls / Gol</th>
                <th className="py-2.5 px-3 text-right">Kehadiran</th>
                <th className="py-2.5 px-3 text-right">Pelanggaran</th>
                <th className="py-2.5 px-3 text-right">SKP</th>
                <th className="py-2.5 px-4 text-right">Pagu Dasar</th>
                <th className="py-2.5 px-4 text-right">Netto Diterima</th>
                <th className="py-2.5 px-3 text-right">Rasio</th>
                <th className="py-2.5 px-4">Kategori Kinerja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {perfFilteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Tidak ada pegawai yang sesuai dengan filter perbandingan kinerja.
                  </td>
                </tr>
              ) : (
                perfFilteredRows.map((row) => {
                  const qMeta =
                    row.quadrant === 'ANOMALI_RENDAH'
                      ? {
                          label: 'Disiplin Tinggi, TPP Rendah',
                          textClass: 'text-amber-700',
                          dotClass: 'bg-amber-600',
                        }
                      : row.quadrant === 'ANOMALI_TINGGI'
                        ? {
                            label: 'Disiplin Rendah, TPP Tinggi',
                            textClass: 'text-rose-700',
                            dotClass: 'bg-rose-600',
                          }
                        : row.quadrant === 'OPTIMAL'
                          ? {
                              label: 'Optimal',
                              textClass: 'text-sky-700',
                              dotClass: 'bg-sky-600',
                            }
                          : {
                              label: 'Perlu Pembinaan',
                              textClass: 'text-slate-600',
                              dotClass: 'bg-slate-500',
                            };

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-slate-900">{row.nama}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.unit} · {row.jabatan}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        Kls {row.kelasJabatan} · {row.golongan}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            row.kehadiranPct >= performanceComparison.avgAttendancePct
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {row.kehadiranPct.toFixed(1)}%
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          {row.hadirDays}/{row.totalWorkingDays} hari
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.pelanggaranTotal === 0 ? (
                          <span className="text-emerald-700">Nihil</span>
                        ) : (
                          <span>
                            TK {row.tkDays} · TL {row.tlCount} · P {row.pswCount}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                        {row.skp}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatRupiahPrefix(row.tppDasar)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatRupiahPrefix(row.jumlahTerima)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-700">
                        {row.realisasiRatioPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${qMeta.textClass}`}
                        >
                          <span className={`h-2 w-2 rounded-xs ${qMeta.dotClass} shrink-0`} />
                          <span>{qMeta.label}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Main Split: Unit Breakdown + Verification & Golongan Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Left 2 Columns: Rekapitulasi Per Bagian */}
        <section className="xl:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Rekapitulasi per Bagian / Unit Kerja
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribusi pagu TPP, potongan disiplin/kinerja, dan realisasi netto bulan {period.label}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('validasi')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-800 whitespace-nowrap shrink-0"
            >
              <span>Lihat Detail ASN</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Bagian / Unit Kerja</th>
                  <th className="py-2.5 px-3 text-right">ASN</th>
                  <th className="py-2.5 px-4 text-right">Pagu Dasar</th>
                  <th className="py-2.5 px-4 text-right">Pot. TPP</th>
                  <th className="py-2.5 px-4 text-right">Netto Diterima</th>
                  <th className="py-2.5 px-4 w-28">Porsi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unitBreakdown.map((u) => (
                  <tr key={u.unit} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-medium text-slate-800">{u.unit}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {u.count}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiahPrefix(u.pagu)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                      {u.potTpp > 0 ? formatRupiahPrefix(u.potTpp) : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatRupiahPrefix(u.netto)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-sky-700 rounded-full"
                            style={{ width: `${Math.min(100, u.sharePct)}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-500 w-10 text-right">
                          {u.sharePct.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Column: Verifikasi Otomatis + Rekap Golongan */}
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Status Verifikasi Otomatis</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Validasi Golongan, PPh 21, dan SK Perubahan 2025
                </p>
              </div>
              <ShieldCheck className="h-5 w-5 text-sky-700 shrink-0" />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Data Sesuai</span>
                </div>
                <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
                  {verifiedCount} ASN
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Temuan Cek</span>
                </div>
                <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
                  {errorIssues.length} Item
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('verifikasi')}
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              <span>Periksa &amp; Verifikasi Otomatis</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Ringkasan per Golongan &amp; Pajak</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tarif PPh 21 (Gol IV: 15%, Gol III: 5%, Gol II/I/PPPK: 0%)
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {golBreakdown.map((g) => {
                const brutoSum = g.list.reduce((s, e) => s + e.bruto, 0);
                const pphSum = g.list.reduce((s, e) => s + e.pph21, 0);
                const nettoSum = g.list.reduce((s, e) => s + e.jumlahTerima, 0);
                return (
                  <div key={g.label} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{g.label}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {g.list.length} ASN · Bruto {formatRupiahPrefix(brutoSum)}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <p className="text-sm font-semibold text-slate-900">
                        {formatRupiahPrefix(nettoSum)}
                      </p>
                      <p className="text-xs text-slate-500">PPh: {formatRupiahPrefix(pphSum)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Audit Trail / Log Riwayat Perubahan Data Pegawai */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <History className="h-4 w-4 text-sky-700 shrink-0" />
              <span>Log Riwayat Perubahan Data (Audit Trail)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Jejak waktu, petugas (ADMIN BAGIAN UMUM), dan rincian perubahan nominal atau presensi TPP ASN
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Cari nama pegawai, NIP, atau aksi..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                <th className="py-2.5 px-4 whitespace-nowrap">Waktu Perubahan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Admin / Operator</th>
                <th className="py-2.5 px-4">Pegawai / Sasaran</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Aksi</th>
                <th className="py-2.5 px-4">Ringkasan Perubahan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Periode</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAuditLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Tidak ada log perubahan yang cocok dengan kata kunci pencarian.
                  </td>
                </tr>
              ) : (
                filteredAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('id-ID', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <p className="font-semibold text-slate-900">{log.actorRole}</p>
                      <p className="text-[11px] text-slate-500">{log.actorName}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{log.employeeName}</p>
                      {log.nip && (
                        <p className="font-mono text-[11px] text-slate-500">{log.nip}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-sky-800 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{log.fieldSummary}</td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {log.periodLabel}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Daftar & Pendaftaran Akun Admin (Dipindahkan dari Login Admin ke Dasbor) */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-sky-700 shrink-0" />
              <span>Daftar Akun Admin Terdaftar</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {sessionMode === 'server'
                ? 'Hanya akun pada daftar ini yang ditampilkan dan dapat masuk melalui menu Login Admin.'
                : 'Daftar akun administrator terdaftar pada workspace Cloud Firestore (hanya akun terdaftar yang dapat masuk).'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAdminAccounts()}
              disabled={accountsLoading}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${accountsLoading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            {(sessionMode === 'server' ||
              (sessionMode === 'firebase' && userProfile?.role === 'ADMIN BAGIAN UMUM')) && (
              <button
                type="button"
                onClick={handleOpenRegisterAdminModal}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 transition-colors"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Daftar Akun Admin</span>
              </button>
            )}
          </div>
        </div>

        {(accountsNotice || accountsError) && (
          <div className="px-5 pt-4">
            {accountsNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>{accountsNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAccountsNotice(null)}
                  className="text-emerald-700 hover:text-emerald-900"
                  aria-label="Tutup pemberitahuan"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {accountsError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 flex items-center justify-between gap-2">
                <span>{accountsError}</span>
                <button
                  type="button"
                  onClick={() => setAccountsError(null)}
                  className="text-rose-700 hover:text-rose-900"
                  aria-label="Tutup pesan galat"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          {sessionMode === 'server' ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Nama Admin / Operator</th>
                  <th className="py-2.5 px-4">Bagian / Unit</th>
                  <th className="py-2.5 px-4">Otoritas</th>
                  <th className="py-2.5 px-4">Terdaftar</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountsLoading && serverAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      Memuat daftar akun admin terdaftar...
                    </td>
                  </tr>
                ) : serverAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      Belum ada akun admin terdaftar.
                    </td>
                  </tr>
                ) : (
                  serverAccounts.map((acc) => {
                    const canDelete =
                      !acc.isEnv &&
                      !acc.isCurrent &&
                      serverAccounts.filter((item) => !item.isEnv).length > 1;
                    return (
                      <tr key={acc.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2">
                            <UserCheck className="h-4 w-4 text-sky-700 shrink-0" />
                            <div>
                              <p className="font-semibold text-slate-900">{acc.adminName}</p>
                              {acc.isCurrent && (
                                <p className="text-[11px] font-medium text-emerald-700">
                                  Sedang Aktif
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          {acc.unit || 'Bagian Umum Setda'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-sky-800">
                          {acc.role}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500">
                          <p className="font-mono tabular-nums">
                            {acc.isEnv
                              ? 'Konfigurasi Server'
                              : new Date(acc.createdAt).toLocaleDateString('id-ID', {
                                  dateStyle: 'medium',
                                })}
                          </p>
                          {acc.createdBy && (
                            <p className="text-[11px] text-slate-400">Oleh: {acc.createdBy}</p>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {canDelete ? (
                            confirmDeleteAccountId === acc.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingAccountId === acc.id}
                                  onClick={() => void handleDeleteAdminAccount(acc.id, acc.adminName)}
                                  className="px-2.5 py-1 rounded bg-rose-600 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                                >
                                  {deletingAccountId === acc.id ? 'Menghapus...' : 'Yakin Hapus'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAccountId(null)}
                                  className="px-2 py-1 rounded border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAccountId(acc.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Hapus</span>
                              </button>
                            )
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {acc.isCurrent ? 'Sesi Aktif' : 'Akun Utama'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Nama Admin / Operator</th>
                  <th className="py-2.5 px-4">Email Terdaftar</th>
                  <th className="py-2.5 px-4">Otoritas</th>
                  <th className="py-2.5 px-4">Terdaftar</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountsLoading && firebaseAdmins.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      Memuat daftar akun admin Cloud Firestore...
                    </td>
                  </tr>
                ) : firebaseAdmins.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      Belum ada daftar akun admin yang dimuat.
                    </td>
                  </tr>
                ) : (
                  firebaseAdmins.map((acc) => {
                    const canRevoke =
                      userProfile?.role === 'ADMIN BAGIAN UMUM' &&
                      !acc.isCurrent &&
                      !acc.isPrimaryRoot;
                    return (
                      <tr key={acc.uid} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2">
                            <UserCheck className="h-4 w-4 text-sky-700 shrink-0" />
                            <div>
                              <p className="font-semibold text-slate-900">{acc.displayName}</p>
                              {acc.isCurrent && (
                                <p className="text-[11px] font-medium text-emerald-700">
                                  Sedang Aktif
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-700">
                          {acc.email || '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-sky-800">
                          {acc.role}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                          {new Date(acc.createdAt).toLocaleDateString('id-ID', {
                            dateStyle: 'medium',
                          })}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {canRevoke ? (
                            confirmDeleteAccountId === acc.uid ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingAccountId === acc.uid}
                                  onClick={() =>
                                    void handleDeleteAdminAccount(acc.uid, acc.displayName)
                                  }
                                  className="px-2.5 py-1 rounded bg-rose-600 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                                >
                                  {deletingAccountId === acc.uid ? 'Memproses...' : 'Yakin Cabut'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAccountId(null)}
                                  className="px-2 py-1 rounded border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAccountId(acc.uid)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Cabut Admin</span>
                              </button>
                            )
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {acc.isCurrent ? 'Sesi Aktif' : 'Admin Utama'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Modal Pendaftaran Akun Admin Baru (Dipindahkan dari Menu Login) */}
      {showRegisterAdminModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Daftarkan Akun Admin Baru
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {sessionMode === 'server'
                    ? 'Akun baru akan muncul pada pilihan akun terdaftar di menu Login Admin'
                    : 'Akun baru didaftarkan ke Firebase Authentication & Cloud Firestore tanpa keluar dari sesi Anda'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterAdminModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                aria-label="Tutup form pendaftaran akun admin"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRegisterAdminSubmit} className="p-5 space-y-4">
              {registerModalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {registerModalError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Admin / Operator
                </label>
                <input
                  type="text"
                  required
                  maxLength={sessionMode === 'server' ? 60 : 120}
                  value={newAdminName}
                  onChange={(e) => setNewAdminName(e.target.value)}
                  placeholder="Contoh: Operator Bagian Keuangan"
                  className="w-full h-10 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              {sessionMode === 'server' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bagian / Unit Kerja
                  </label>
                  <select
                    value={newAdminUnit}
                    onChange={(e) => setNewAdminUnit(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="Bagian Umum Setda">Bagian Umum Setda</option>
                    {SETDA_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Alamat Email Admin
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        required
                        value={newAdminEmail}
                        onChange={(e) => setNewAdminEmail(e.target.value)}
                        placeholder="admin.setda@lombokbaratkab.go.id"
                        className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 text-sm focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Otoritas Akun
                    </label>
                    <select
                      value={newAdminRole}
                      onChange={(e) =>
                        setNewAdminRole(e.target.value as 'ADMIN BAGIAN UMUM' | 'OPERATOR')
                      }
                      className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-sky-600 focus:outline-none"
                    >
                      <option value="ADMIN BAGIAN UMUM">ADMIN BAGIAN UMUM</option>
                      <option value="OPERATOR">OPERATOR</option>
                    </select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi (Minimal 6 Karakter)
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showNewAdminPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full h-10 pl-9 pr-10 rounded-lg border border-slate-200 text-sm focus:border-sky-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewAdminPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showNewAdminPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                  >
                    {showNewAdminPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showNewAdminPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newAdminPasswordConfirm}
                    onChange={(e) => setNewAdminPasswordConfirm(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 text-sm focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRegisterAdminModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isRegisteringAdmin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{isRegisteringAdmin ? 'Mendaftarkan...' : 'Daftarkan Akun'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pengaturan Pagu Anggaran Manual */}
      {showPaguModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pengaturan Pagu Anggaran TPP
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Digunakan sebagai pembanding pada Proyeksi TPP &amp; Grafik Fiskal
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaguModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                aria-label="Tutup pengaturan pagu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePagu} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pagu Anggaran Bulanan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000000}
                  required
                  value={monthlyPaguInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMonthlyPaguInput(val);
                    const n = parseInt(val || '0', 10) || 0;
                    setYearlyPaguInput(String(n * 12));
                  }}
                  className="w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pagu Anggaran Tahunan DPA (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000000}
                  required
                  value={yearlyPaguInput}
                  onChange={(e) => setYearlyPaguInput(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPaguModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingPagu}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{isSavingPagu ? 'Menyimpan...' : 'Simpan Pagu'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pengaturan Deadline Pengajuan TPP Bulanan */}
      {showDeadlineModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pengaturan Deadline Pengajuan TPP
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Menentukan tanggal batas penyampaian berkas &amp; countdown harian
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDeadlineModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                aria-label="Tutup pengaturan deadline"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDeadline} className="p-5 space-y-4">
              {deadlineError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {deadlineError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Batas (1–31)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    required
                    value={deadlineDayInput}
                    onChange={(e) => setDeadlineDayInput(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jam Batas (WITA)
                  </label>
                  <input
                    type="time"
                    required
                    value={cutoffTimeInput}
                    onChange={(e) => setCutoffTimeInput(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Siklus Jatuh Tempo
                  </label>
                  <select
                    value={cycleModeInput}
                    onChange={(e) =>
                      setCycleModeInput(e.target.value as DeadlineConfig['cycleMode'])
                    }
                    className="w-full h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="NEXT_MONTH">Bulan Berikutnya (N+1)</option>
                    <option value="CURRENT_MONTH">Bulan Periode Aktif</option>
                    <option value="ROLLING_TODAY">Tanggal Terdekat Berjalan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pengingat Aktif (H-)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    required
                    value={warningDaysInput}
                    onChange={(e) => setWarningDaysInput(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan / Instruksi Pengajuan
                </label>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={deadlineNoteInput}
                  onChange={(e) => setDeadlineNoteInput(e.target.value)}
                  placeholder="Contoh: Batas akhir unggah Form Validasi & SPTJM ke BKPSDM/BPKAD"
                  className="w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none resize-none"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                Pratinjau periode <span className="font-semibold text-slate-900">{period.label}</span>:{' '}
                <span className="font-mono font-semibold text-sky-800">
                  {deadlinePreview.targetLabel} ({deadlinePreview.formattedTime} WITA)
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDeadlineModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingDeadline}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{isSavingDeadline ? 'Menyimpan...' : 'Simpan Deadline'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
