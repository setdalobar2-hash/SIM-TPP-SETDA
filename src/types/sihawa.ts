export interface SihawaDivisionOption {
  id: string;
  name: string;
}

export interface SihawaDashboardSummary {
  totalPegawai: number;
  divisionLabel: string;
  userAktif: number;
  presensiHariIni: number;
  tingkatKehadiranPct: number;
  tingkatKehadiranDelta: string;
  izinSakit: number;
  terlambat: number;
  rataTerlambatMenit: string;
}

export interface SihawaWeeklyTrendItem {
  day: string;
  dayId: string;
  dateLabel: string;
  hadir: number;
  izin: number;
  terlambat: number;
  persentase: number;
}

export interface SihawaChartSlice {
  label: string;
  count: number;
}

export interface SihawaLateUnitItem {
  unit: string;
  count: number;
}

export interface SihawaUnitAttendanceRow {
  unit: string;
  total: number;
  hadir: number;
  persentase: number;
  status: string;
}

export interface SihawaEarliestEmployee {
  rank: number;
  nama: string;
  unit: string;
  waktu: string;
}

export interface SihawaRoleSummaryRow {
  role: string;
  userAktif: number;
  hadir: number;
  persentase: number;
}

export interface SihawaDomTableInfo {
  id: string;
  className: string;
  hasThead: boolean;
  hasTbody: boolean;
  rawTrCount: number;
  headers: string[];
  emptyStateText?: string;
  sampleFirstRowCells?: string[];
}

export interface SihawaDomStructureLog {
  hxSelectSelectors: string[];
  hxTargetSelectors: string[];
  hxSwapDirectives: string[];
  hxIncludeSelectors: string[];
  activeHxSelect: string;
  hxSelectMatchedInDom: boolean;
  hxSelectElementTag?: string;
  containerIds: string[];
  tables: SihawaDomTableInfo[];
  hasDataTablePlugin: boolean;
  hasHtmxScript: boolean;
}

export interface SihawaDashboardPayload {
  sourceUrl: string;
  fetchedAt: string;
  cached: boolean;
  division: string;
  divisionName: string;
  tppFilter: '' | '0' | '1';
  divisions: SihawaDivisionOption[];
  summary: SihawaDashboardSummary;
  weeklyTrend: SihawaWeeklyTrendItem[];
  statusComposition: SihawaChartSlice[];
  arrivalSummary: SihawaChartSlice[];
  arrivalBuckets: SihawaChartSlice[];
  lateByUnit: SihawaLateUnitItem[];
  shiftSummary: SihawaChartSlice[];
  deviceSummary: SihawaChartSlice[];
  unitAttendance: SihawaUnitAttendanceRow[];
  earliestToday: SihawaEarliestEmployee[];
  roleSummary: SihawaRoleSummaryRow[];
  domStructure?: SihawaDomStructureLog;
}

export interface SihawaOperatorChallenge {
  challengeId: string;
  captchaImageDataUrl: string;
  expiresInSeconds: number;
}

export interface SihawaOperatorSessionInfo {
  sessionId: string;
  username: string;
  displayName: string;
  connectedAt: string;
}

export type SihawaAbsenceStatus =
  | 'HADIR'
  | 'TERLAMBAT'
  | 'PSW'
  | 'TK'
  | 'IZIN'
  | 'SAKIT'
  | 'CUTI'
  | 'DL'
  | 'TB'
  | 'NONE'
  | 'LIBUR';

export interface SihawaParsedDailyRow {
  nip: string;
  nama: string;
  unit: string;
  tanggal: string;
  day: number;
  inTime: string;
  outTime: string;
  statusText: string;
  sourceCategory: 'PNS' | 'PPPK';
  absenceStatus?: SihawaAbsenceStatus;
  evidenceStatus?: string;
  evidenceNote?: string;
  tkCount?: number;
  sourceEndpoint?: string;
}

export type SihawaSyncMode =
  | 'AUTO'
  | 'DAILY_UNIT'
  | 'REDUCE_PRESENCE'
  | 'HISTORY_CURRENT'
  | 'HISTORY_PREVIOUS'
  | 'HISTORY_EVIDENCE'
  | 'MONTHLY_FULL';

export interface SihawaEndpointDiagnostic {
  path: string;
  finalPath: string;
  statusCode: number;
  pageTitle: string;
  tableCount: number;
  rowCount: number;
  headersSample: string[];
  detectedAjaxUrls: string[];
  formFields?: string[];
  bodySnippet?: string;
  ajaxPreview?: string;
  zeroRowReason?: string;
  domStructure?: SihawaDomStructureLog;
}

export interface SihawaDailySyncResult {
  fetchedAt: string;
  targetUrl: string;
  category: 'PNS' | 'PPPK' | 'ALL';
  syncScope: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | 'EMPTY';
  syncMode?: SihawaSyncMode;
  month?: number;
  year?: number;
  workdaysTotal?: number;
  workdaysWithData?: number;
  uniqueEmployees?: number;
  rows: SihawaParsedDailyRow[];
  detectedDateLabel: string;
  availablePaths: string[];
  diagnostics: SihawaEndpointDiagnostic[];
  notice?: string;
}
