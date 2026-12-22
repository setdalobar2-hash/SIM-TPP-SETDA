export type SkpPredicate =
  | 'SANGAT BAIK'
  | 'BAIK'
  | 'BUTUH PERBAIKAN'
  | 'KURANG'
  | 'SANGAT KURANG'
  | 'BELUM DINILAI';

export type EmployeeCategory = 'PNS' | 'CPNS' | 'PPPK';

export type Golongan =
  | 'IV/e'
  | 'IV/d'
  | 'IV/c'
  | 'IV/b'
  | 'IV/a'
  | 'III/d'
  | 'III/c'
  | 'III/b'
  | 'III/a'
  | 'II/d'
  | 'II/c'
  | 'II/b'
  | 'II/a'
  | 'I/d'
  | 'I/c'
  | 'I/b'
  | 'I/a'
  | 'IX'
  | 'VII'
  | 'V'
  | 'III';

export type SetdaUnit =
  | 'Pimpinan & Staf Ahli'
  | 'Bagian Tata Pemerintahan'
  | 'Bagian Kesejahteraan Rakyat'
  | 'Bagian Hukum'
  | 'Bagian Perekonomian & Adm. Pembangunan'
  | 'Bagian Pengadaan Barang & Jasa'
  | 'Bagian Umum'
  | 'Bagian Protokol & Komunikasi Pimpinan'
  | 'Bagian Organisasi'
  | 'Bagian Perencanaan & Keuangan';

export interface AttendancePenalties {
  tmkLebih12: number; // >12 hari alasan sah (3% per hari dari 40%)
  tk: number;         // Tanpa keterangan (5% per hari dari 100%)
  tmkc: number;       // TMK sebelum/sesudah cuti bersama (5% per hari dari 100%)
  apel: number;       // Tidak apel pagi / ketidakhadiran apel (Okt 2026: 0.75%, Nov 2026+: 0.50% per hari dari 40%; SE: Masuk 07:46 WITA)
  tl1: number;        // 07:47-08:00 (tepat waktu <= 07:46; 0.25% per hari dari 40%)
  tl2: number;        // 08.01-08.30 (1% per hari dari 40%)
  tl3: number;        // 08.31-09.00 (1.25% per hari dari 40%)
  tl4: number;        // 09.01-10.00 (1.5% per hari dari 40%)
  tl5: number;        // 10.01-12.00 (2% per hari dari 40%)
  tl6: number;        // >= 12.01 (3% per hari dari 40%)
  p1: number;         // PSW <= 30 mnt sblm 16.15 Sen-Kam / 16.45 Jum (0.5% per hari dari 40%)
  p2: number;         // PSW 31-60 mnt sblm 16.15 Sen-Kam / 16.45 Jum (1% per hari dari 40%)
  p3: number;         // PSW 61-90 mnt sblm 16.15 Sen-Kam / 16.45 Jum (1.25% per hari dari 40%)
  p4: number;         // PSW > 90 mnt sblm 16.15 Sen-Kam / 16.45 Jum (1.5% per hari dari 40%)
  none: number;       // Tidak absen pulang tanpa alasan sah (5% per hari dari 40%)
  tu: number;         // Tidak upacara (2% per hari dari 40%)
  lhk: number;        // Belum lapor LHKPN/LHKASN (10% per bulan dari 40%)
  srt: number;        // Belum Sertijab > 10 hari (10% per bulan dari 40%)
  tpt: number;        // Tidak tindaklanjut TPTGR (10% per bulan dari 100%)
}

export interface PltInfo {
  jabatanPlt: string;
  kelasPlt: number;
  tppPltDasar: number;
  skpPlt: SkpPredicate;
  potPltPersen: number;
}

export interface EmployeeRecord {
  id: string;
  no: number;
  nama: string;
  nip: string;
  golongan: Golongan;
  kategori: EmployeeCategory;
  unit: SetdaUnit;
  jabatan: string;
  kelasJabatan: number;
  tppDasar: number;
  skp: SkpPredicate;
  penalties: AttendancePenalties;
  plt?: PltInfo | null;
  pph21TarifOverride?: number;
  tptgr: number;
  isJftMudaNonPenyetaraan?: boolean;
  isJftMadya?: boolean;
  isJftPbj?: boolean;
  catatan?: string;
}

export interface CalculatedEmployeeTPP extends EmployeeRecord {
  kinerjaMax: number;       // 60% of tppDasar
  disiplinMax: number;      // 40% of tppDasar
  potDisiplin: number;      // Rp
  potProduktivitas: number; // Rp
  pot100: number;           // Rp
  jmlPotTpp: number;        // Capped at tppDasar
  totalPot: number;
  definitif: number;        // tppDasar - jmlPotTpp
  plt20: number;            // 20% of tppPltDasar
  potPlt: number;
  pltBersih: number;
  bruto: number;            // definitif + pltBersih
  expectedPph21Tarif: number;
  pph21Tarif: number;
  pph21: number;
  bpjs: number;             // 1% of bruto
  jmlPotonganPajak: number; // pph21 + bpjs + tptgr
  jumlahTerima: number;     // bruto - jmlPotonganPajak
  verificationIssues: VerificationIssue[];
  isVerified: boolean;
}

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface VerificationIssue {
  id: string;
  employeeId: string;
  employeeName: string;
  nip: string;
  golongan: string;
  code:
    | 'PPH_GOLONGAN_MISMATCH'
    | 'TPP_SK_MISMATCH'
    | 'PASAL_19_27_FULL_CUT'
    | 'DUPLICATE_NIP'
    | 'INVALID_NIP_FORMAT'
    | 'SKP_POTONGAN_ALERT';
  severity: IssueSeverity;
  title: string;
  description: string;
  autoFixable: boolean;
  expectedValue?: string;
  actualValue?: string;
}

export interface DailyAttendanceCell {
  day: number;
  inTime: string;  // 'HH:MM' or ''
  outTime: string; // 'HH:MM' or 'None' or ''
}

export interface EmployeeDailyLog {
  employeeId: string;
  nama: string;
  nip: string;
  unit: SetdaUnit;
  kategori: EmployeeCategory;
  days: Record<number, DailyAttendanceCell>; // day 1..31
}

export interface SignatoryConfig {
  kota: string;
  tanggalSurat: string;
  sekdaNama: string;
  sekdaNip: string;
  sekdaJabatan: string;
  bkpsdmNama: string;
  bkpsdmNip: string;
  bkpsdmJabatan: string;
  verifikatorNama: string;
  verifikatorNip: string;
  statusValidasiBkpsdm: 'SESUAI' | 'TIDAK_SESUAI' | 'MENUNGGU';
}

export interface PeriodReport {
  id: string;
  bulan: number; // 1..12
  tahun: number;
  label: string; // e.g. 'Oktober 2026'
  employees: EmployeeRecord[];
  dailyLogs: Record<string, Record<number, DailyAttendanceCell>>;
  signatories: SignatoryConfig;
  updatedAt: string;
}

export type JabatanCategory = 'Struktural' | 'JFT' | 'JFU';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorRole: 'ADMIN BAGIAN UMUM';
  actorName: string;
  employeeId?: string;
  employeeName: string;
  nip?: string;
  periodLabel: string;
  action:
    | 'CREATE'
    | 'UPDATE'
    | 'DELETE'
    | 'SYNC_ABSENSI'
    | 'AUTO_FIX'
    | 'CONFIG_PAGU'
    | 'CONFIG_DEADLINE'
    | 'VALIDASI_BKPSDM';
  fieldSummary: string;
  checksum?: string;
}

export interface PaguAnggaranConfig {
  monthlyPagu: number;
  yearlyPagu: number;
  updatedAt: string;
  updatedBy: string;
}

export interface DeadlineConfig {
  deadlineDay: number;
  cycleMode: 'NEXT_MONTH' | 'CURRENT_MONTH' | 'ROLLING_TODAY';
  warningDays: number;
  cutoffTime: string;
  note: string;
  updatedAt: string;
  updatedBy: string;
}

export type ActiveTab =
  | 'dashboard'
  | 'validasi'
  | 'validasi-cetak'
  | 'kalkulator'
  | 'sihawa'
  | 'verifikasi'
  | 'regulasi'
  | 'ekspor';


