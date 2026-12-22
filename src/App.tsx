import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut } from 'firebase/auth';
import {
  ActiveTab,
  AuditLogEntry,
  DailyAttendanceCell,
  DeadlineConfig,
  EmployeeRecord,
  PaguAnggaranConfig,
  PeriodReport,
  SignatoryConfig,
  VerificationIssue,
} from './types/tpp';
import {
  DEFAULT_SIGNATORIES,
  buildNovember2026OfficialEmployees,
  buildOktober2026OfficialEmployees,
  buildPemetaanEmployeesForPeriod,
  createInitialPeriods,
  isMatchesPemetaanOrder,
  needsNovemberOfficialMigration,
  needsOktoberOfficialMigration,
} from './data/setdaOktober2026';
import { getAllowedSkTppValues, getExpectedPph21Rate } from './data/regulasiData';
import { EMPTY_PENALTIES, calculateAllEmployees, formatRupiah } from './utils/tppCalculator';
import {
  aggregateAttendancePenalties,
  generateSampleMonthlyLogsFromPenalties,
  getMonthCalendar,
} from './utils/attendanceCalculator';
import { exportToExcel } from './utils/exportReports';
import { auth } from './lib/firebase';
import {
  appendAuditLogDoc,
  batchUpdatePeriodEmployeesAndLogs,
  deleteEmployeeDoc,
  ensureWorkspaceInitialized,
  isPeriodPersisting,
  persistFullPeriodToFirestore,
  replacePeriodRosterInFirestore,
  saveDeadlineSettingDoc,
  savePaguSettingDoc,
  subscribeAuditLogs,
  subscribePeriodDetails,
  subscribeWorkspacePeriods,
  subscribeWorkspaceSettings,
  syncUserProfile,
  updatePeriodSignatoriesDoc,
  upsertDailyLogDoc,
  upsertEmployeeDoc,
  type UserProfileContext,
} from './services/firestoreService';
import {
  fetchServerAuditLogs,
  fetchServerDeadlineSettings,
  fetchServerPaguSettings,
  logoutServerAdmin,
  postServerAuditLog,
  updateServerDeadlineSettings,
  updateServerPaguSettings,
  type ServerLoginResponse,
} from './services/adminAuthApi';
import { AdminLoginView } from './components/AdminLoginView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { ValidationFormView } from './components/ValidationFormView';
import { PrintableValidationFormView } from './components/PrintableValidationFormView';
import { AttendanceCalculatorView } from './components/AttendanceCalculatorView';
import { VerificationView } from './components/VerificationView';
import { RegulationView } from './components/RegulationView';
import { ExportView } from './components/ExportView';
import { SihawaIntegrationView } from './components/SihawaIntegrationView';

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function getDefaultActivePeriodId(list: PeriodReport[]): string {
  return (
    list.find((p) => p.id === '2026-11')?.id ||
    list.find((p) => p.id === '2026-10')?.id ||
    list[0]?.id ||
    '2026-11'
  );
}

function cloneEmployeesForNewPeriod(
  sourceEmployees: EmployeeRecord[],
  targetId: string
): EmployeeRecord[] {
  const seenIds = new Set<string>();
  return sourceEmployees.map((e, idx) => {
    const baseId = `${targetId}-${e.no}-${e.kategori.toLowerCase()}`;
    let uniqueId = baseId;
    if (seenIds.has(uniqueId)) {
      uniqueId = `${baseId}-${idx + 1}`;
    }
    seenIds.add(uniqueId);
    return {
      ...e,
      id: uniqueId,
      penalties: { ...EMPTY_PENALTIES },
      skp: 'BAIK',
    };
  });
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfileContext | null>(null);
  const [sessionMode, setSessionMode] = useState<'firebase' | 'server' | null>(null);
  const [serverToken, setServerToken] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [isWorkspaceSyncing, setIsWorkspaceSyncing] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [periods, setPeriods] = useState<PeriodReport[]>(() => createInitialPeriods());
  const [persistedPeriodIds, setPersistedPeriodIds] = useState<Set<string>>(() => new Set());
  const [cloudPeriodsHeadersReady, setCloudPeriodsHeadersReady] = useState(false);
  const [cloudSyncedPeriodIds, setCloudSyncedPeriodIds] = useState<Set<string>>(() => new Set());
  const [cloudEmptyPeriodIds, setCloudEmptyPeriodIds] = useState<Set<string>>(() => new Set());
  const [persistSyncTick, setPersistSyncTick] = useState(0);
  const [activePeriodId, setActivePeriodId] = useState<string>(() =>
    getDefaultActivePeriodId(createInitialPeriods())
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const migratedPeriodKeysRef = useRef<Set<string>>(new Set());

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [paguSettings, setPaguSettings] = useState<PaguAnggaranConfig>({
    monthlyPagu: 360000000,
    yearlyPagu: 4320000000,
    updatedAt: new Date().toISOString(),
    updatedBy: 'ADMIN BAGIAN UMUM',
  });
  const [deadlineSettings, setDeadlineSettings] = useState<DeadlineConfig>({
    deadlineDay: 30,
    cycleMode: 'NEXT_MONTH',
    warningDays: 5,
    cutoffTime: '16:00',
    note: 'Batas akhir unggah Form Validasi & SPTJM ke BKPSDM/BPKAD',
    updatedAt: new Date().toISOString(),
    updatedBy: 'ADMIN BAGIAN UMUM',
  });

  // Listen to Firebase Auth state and bootstrap user profile + Firestore workspace
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        setPendingVerificationEmail(null);
        setSessionMode((prev) => {
          if (prev === 'server') return prev;
          setUserProfile(null);
          setPersistedPeriodIds(new Set());
          setCloudPeriodsHeadersReady(false);
          setCloudSyncedPeriodIds(new Set());
          setCloudEmptyPeriodIds(new Set());
          migratedPeriodKeysRef.current.clear();
          setPeriods(createInitialPeriods());
          setAuditLogs([]);
          return null;
        });
        setIsWorkspaceSyncing(false);
        setAuthReady(true);
        return;
      }

      if (!fbUser.emailVerified) {
        if (!active) return;
        setUserProfile(null);
        setSessionMode(null);
        setPendingVerificationEmail(fbUser.email || 'akun-anda');
        setAuthNotice(null);
        setIsWorkspaceSyncing(false);
        setAuthReady(true);
        return;
      }

      setPendingVerificationEmail(null);
      setServerToken(null);
      setIsWorkspaceSyncing(true);
      setAuthReady(true);
      setAuthError(null);
      try {
        const profile = await syncUserProfile(fbUser);
        if (!active) return;
        setAuthNotice(null);
        setSessionMode('firebase');
        setUserProfile(profile);
        setIsWorkspaceSyncing(false);

        const baseline = createInitialPeriods();
        void ensureWorkspaceInitialized(profile.uid, profile.displayName, baseline).catch(
          (initErr) => {
            console.error('Background workspace initialization error:', initErr);
          }
        );
      } catch (err) {
        console.error('Auth profile sync error:', err);
        const rawMsg = err instanceof Error ? err.message : String(err);
        let readable = rawMsg;
        try {
          const parsed = JSON.parse(rawMsg) as { error?: string; path?: string };
          if (parsed?.error) {
            readable = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
          }
        } catch {
          // keep plain text
        }
        if (!active) return;
        setAuthError(
          `Login berhasil, namun sinkronisasi profil Firestore gagal: ${readable}`
        );
        setSessionMode(null);
        setUserProfile(null);
        setIsWorkspaceSyncing(false);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Attach Firestore real-time listeners only after Firebase Auth is ready & authenticated
  useEffect(() => {
    if (!authReady || !userProfile || sessionMode !== 'firebase') return;
    const uid = userProfile.uid;

    const unsubPeriods = subscribeWorkspacePeriods(
      uid,
      (cloudHeaders) => {
        setPersistedPeriodIds(new Set(cloudHeaders.map((h) => h.id)));
        setCloudPeriodsHeadersReady(true);
        if (cloudHeaders.length === 0) return;

        setPeriods((prevList) => {
          const prevMap = new Map(prevList.map((p) => [p.id, p]));
          for (const h of cloudHeaders) {
            const existing = prevMap.get(h.id);
            if (existing) {
              prevMap.set(h.id, {
                ...existing,
                label: h.label,
                signatories: h.signatories,
                updatedAt: h.updatedAt,
              });
            } else {
              prevMap.set(h.id, {
                id: h.id,
                bulan: h.bulan,
                tahun: h.tahun,
                label: h.label,
                employees: [],
                dailyLogs: {},
                signatories: h.signatories,
                updatedAt: h.updatedAt,
              });
            }
          }
          return Array.from(prevMap.values()).sort((a, b) =>
            a.tahun !== b.tahun ? b.tahun - a.tahun : b.bulan - a.bulan
          );
        });
      },
      () => {
        setCloudPeriodsHeadersReady(true);
      }
    );

    const unsubSettings = subscribeWorkspaceSettings(
      uid,
      (nextPagu) => setPaguSettings(nextPagu),
      (nextDeadline) => setDeadlineSettings(nextDeadline)
    );

    const unsubAudit = subscribeAuditLogs(uid, (logs) => setAuditLogs(logs));

    return () => {
      unsubPeriods();
      unsubSettings();
      unsubAudit();
    };
  }, [authReady, userProfile, sessionMode]);

  // Subscribe to employees and dailyLogs of the currently active period when persisted in Firestore
  const isActivePeriodPersisted = persistedPeriodIds.has(activePeriodId);
  useEffect(() => {
    if (!authReady || !userProfile || sessionMode !== 'firebase' || !isActivePeriodPersisted) return;
    const uid = userProfile.uid;

    const unsubDetails = subscribePeriodDetails(
      uid,
      activePeriodId,
      (cloudEmployees) => {
        if (isPeriodPersisting(uid, activePeriodId)) return;
        setPeriods((prevList) =>
          prevList.map((p) =>
            p.id === activePeriodId ? { ...p, employees: cloudEmployees } : p
          )
        );
      },
      (cloudDailyLogs) => {
        if (isPeriodPersisting(uid, activePeriodId)) return;
        setPeriods((prevList) =>
          prevList.map((p) =>
            p.id === activePeriodId ? { ...p, dailyLogs: cloudDailyLogs } : p
          )
        );
      },
      (hasEmployees) => {
        setCloudSyncedPeriodIds((prev) => {
          if (prev.has(activePeriodId)) return prev;
          const next = new Set(prev);
          next.add(activePeriodId);
          return next;
        });
        setCloudEmptyPeriodIds((prev) => {
          const has = prev.has(activePeriodId);
          if (hasEmployees && !has) return prev;
          if (!hasEmployees && has) return prev;
          const next = new Set(prev);
          if (hasEmployees) next.delete(activePeriodId);
          else next.add(activePeriodId);
          return next;
        });
      }
    );

    return () => {
      unsubDetails();
    };
  }, [authReady, userProfile, sessionMode, activePeriodId, isActivePeriodPersisted, persistSyncTick]);

  const activePeriod = useMemo(
    () => periods.find((p) => p.id === activePeriodId) || periods[0],
    [periods, activePeriodId]
  );

  const calculated = useMemo(
    () => calculateAllEmployees(activePeriod.employees, { periodId: activePeriod.id }),
    [activePeriod.employees, activePeriod.id]
  );

  const blockingIssueCount = useMemo(
    () =>
      calculated.reduce(
        (acc, e) =>
          acc +
          e.verificationIssues.filter((i) => i.severity === 'error' || i.severity === 'warning')
            .length,
        0
      ),
    [calculated]
  );

  const handleServerLoginSuccess = useCallback((session: ServerLoginResponse) => {
    setAuthError(null);
    setAuthNotice(null);
    setPendingVerificationEmail(null);
    setServerToken(session.token);
    setSessionMode('server');
    setUserProfile({
      uid: 'admin-server',
      displayName: session.adminName || 'Operator Bagian Umum',
      email: '',
      role: 'ADMIN BAGIAN UMUM',
    });
    setAuthReady(true);

    void Promise.all([
      fetchServerAuditLogs(session.token).catch(() => []),
      fetchServerPaguSettings(session.token).catch(() => null),
      fetchServerDeadlineSettings(session.token).catch(() => null),
    ]).then(([logs, pagu, deadline]) => {
      if (logs.length > 0) setAuditLogs(logs);
      if (pagu) setPaguSettings(pagu);
      if (deadline) setDeadlineSettings(deadline);
    });
  }, []);

  const recordAudit = useCallback(
    async (payload: {
      employeeId?: string;
      employeeName: string;
      nip?: string;
      periodLabel: string;
      action: AuditLogEntry['action'];
      fieldSummary: string;
    }) => {
      if (!userProfile) return;
      const entryPayload: Omit<AuditLogEntry, 'id' | 'timestamp'> = {
        actorRole: 'ADMIN BAGIAN UMUM',
        actorName: userProfile.displayName,
        employeeId: payload.employeeId,
        employeeName: payload.employeeName,
        nip: payload.nip,
        periodLabel: payload.periodLabel,
        action: payload.action,
        fieldSummary: payload.fieldSummary,
      };
      if (sessionMode === 'firebase') {
        try {
          await appendAuditLogDoc(userProfile.uid, entryPayload);
        } catch (err) {
          console.warn('Background audit write failed:', err);
        }
        return;
      }
      if (sessionMode === 'server' && serverToken) {
        try {
          const created = await postServerAuditLog(serverToken, entryPayload);
          setAuditLogs((prev) => [created, ...prev].slice(0, 500));
        } catch {
          // fallback local entry if server audit write fails
          setAuditLogs((prev) => [
            {
              ...entryPayload,
              id: `aud-${Date.now()}`,
              timestamp: new Date().toISOString(),
            },
            ...prev,
          ]);
        }
      }
    },
    [userProfile, sessionMode, serverToken]
  );

  const handleLogout = async () => {
    if (sessionMode === 'server' && serverToken) {
      await logoutServerAdmin(serverToken);
    }
    if (auth.currentUser) {
      await signOut(auth);
    }
    setServerToken(null);
    setSessionMode(null);
    setUserProfile(null);
    setCloudPeriodsHeadersReady(false);
    setCloudSyncedPeriodIds(new Set());
    setCloudEmptyPeriodIds(new Set());
    migratedPeriodKeysRef.current.clear();
    setPendingVerificationEmail(null);
    setAuditLogs([]);
    setActiveTab('dashboard');
    setIsMobileMenuOpen(false);
    setAuthNotice('Anda telah berhasil keluar dari sesi SIP-TPP Setda.');
  };

  const updateActivePeriod = (updater: (prev: PeriodReport) => PeriodReport) => {
    setPeriods((prevList) =>
      prevList.map((p) =>
        p.id === activePeriod.id
          ? { ...updater(p), updatedAt: new Date().toISOString() }
          : p
      )
    );
  };

  const handleSaveEmployee = (record: EmployeeRecord) => {
    const existing = activePeriod.employees.find((e) => e.id === record.id);
    const cal = getMonthCalendar(activePeriod.bulan, activePeriod.tahun);
    const nextLogsForEmp =
      activePeriod.dailyLogs[record.id] ||
      generateSampleMonthlyLogsFromPenalties(record.penalties, cal);

    updateActivePeriod((p) => {
      const exists = p.employees.some((e) => e.id === record.id);
      const nextEmployees = exists
        ? p.employees.map((e) => (e.id === record.id ? record : e))
        : [...p.employees, record];

      const nextLogs = { ...p.dailyLogs };
      if (!nextLogs[record.id]) {
        nextLogs[record.id] = nextLogsForEmp;
      }
      return { ...p, employees: nextEmployees, dailyLogs: nextLogs };
    });

    if (userProfile && sessionMode === 'firebase') {
      void upsertEmployeeDoc(
        userProfile.uid,
        activePeriod,
        record,
        activePeriod.dailyLogs[record.id] ? undefined : nextLogsForEmp
      ).catch((err) => console.warn('Background upsertEmployeeDoc failed:', err));
    }

    if (existing) {
      const changes: string[] = [];
      if (existing.tppDasar !== record.tppDasar) {
        changes.push(
          `TPP Dasar: Rp ${formatRupiah(existing.tppDasar)} -> Rp ${formatRupiah(record.tppDasar)}`
        );
      }
      if (existing.skp !== record.skp) {
        changes.push(`SKP: ${existing.skp} -> ${record.skp}`);
      }
      if (existing.penalties.tk !== record.penalties.tk) {
        changes.push(`TK: ${existing.penalties.tk} -> ${record.penalties.tk}`);
      }
      if (existing.penalties.none !== record.penalties.none) {
        changes.push(`None: ${existing.penalties.none} -> ${record.penalties.none}`);
      }
      if (existing.tptgr !== record.tptgr) {
        changes.push(
          `TPTGR: Rp ${formatRupiah(existing.tptgr)} -> Rp ${formatRupiah(record.tptgr)}`
        );
      }
      const summary =
        changes.length > 0
          ? changes.join(' | ')
          : `Pembaruan data jabatan/disiplin (${record.jabatan})`;

      void recordAudit({
        employeeId: record.id,
        employeeName: record.nama,
        nip: record.nip,
        periodLabel: activePeriod.label,
        action: 'UPDATE',
        fieldSummary: summary,
      });
    } else {
      void recordAudit({
        employeeId: record.id,
        employeeName: record.nama,
        nip: record.nip,
        periodLabel: activePeriod.label,
        action: 'CREATE',
        fieldSummary: `Penambahan ASN baru (${record.jabatan}, Kelas ${record.kelasJabatan}, TPP Rp ${formatRupiah(record.tppDasar)})`,
      });
    }
  };

  const handleDeleteEmployee = (id: string) => {
    const target = activePeriod.employees.find((e) => e.id === id);
    const renumbered = activePeriod.employees
      .filter((e) => e.id !== id)
      .map((e, i) => ({ ...e, no: i + 1 }));

    updateActivePeriod((p) => ({
      ...p,
      employees: renumbered,
    }));

    if (userProfile && sessionMode === 'firebase') {
      void deleteEmployeeDoc(userProfile.uid, activePeriod.id, id)
        .then(() =>
          batchUpdatePeriodEmployeesAndLogs(
            userProfile.uid,
            { ...activePeriod, employees: renumbered },
            renumbered
          )
        )
        .catch((err) => console.warn('Background deleteEmployeeDoc failed:', err));
    }

    if (target) {
      void recordAudit({
        employeeId: target.id,
        employeeName: target.nama,
        nip: target.nip,
        periodLabel: activePeriod.label,
        action: 'DELETE',
        fieldSummary: `Menghapus data ASN (${target.jabatan}) dari periode ${activePeriod.label}`,
      });
    }
  };

  const handleUpdateDayCell = (employeeId: string, day: number, cell: DailyAttendanceCell) => {
    const target = activePeriod.employees.find((e) => e.id === employeeId);
    const cal = getMonthCalendar(activePeriod.bulan, activePeriod.tahun);
    const existingEmpLogs =
      activePeriod.dailyLogs[employeeId] ||
      (target ? generateSampleMonthlyLogsFromPenalties(target.penalties, cal) : {});
    const updatedEmpLogs = {
      ...existingEmpLogs,
      [day]: cell,
    };

    updateActivePeriod((p) => ({
      ...p,
      dailyLogs: {
        ...p.dailyLogs,
        [employeeId]: updatedEmpLogs,
      },
    }));

    if (userProfile && sessionMode === 'firebase') {
      void upsertDailyLogDoc(userProfile.uid, activePeriod, employeeId, updatedEmpLogs).catch(
        (err) => console.warn('Background upsertDailyLogDoc failed:', err)
      );
    }

    if (target) {
      void recordAudit({
        employeeId: target.id,
        employeeName: target.nama,
        nip: target.nip,
        periodLabel: activePeriod.label,
        action: 'SYNC_ABSENSI',
        fieldSummary: `Ubah presensi tanggal ${day}: Masuk ${cell.inTime || '-'} / Pulang ${cell.outTime || '-'}`,
      });
    }
  };

  const handleApplyPemetaanRoster = useCallback(
    (preservePenalties = true, targetPeriod?: PeriodReport) => {
      const target = targetPeriod || activePeriod;
      if (!target) return;

      const cal = getMonthCalendar(target.bulan, target.tahun);
      const { employees: nextEmployees, idMap } = buildPemetaanEmployeesForPeriod(
        target.id,
        target.employees,
        preservePenalties
      );

      const nextLogs: Record<string, Record<number, DailyAttendanceCell>> = {};
      for (const [oldId, newId] of idMap.entries()) {
        if (target.dailyLogs[oldId]) {
          nextLogs[newId] = target.dailyLogs[oldId];
        }
      }
      const hadAnyLogs = Object.keys(target.dailyLogs).length > 0 || target.id === activePeriod?.id;
      for (const emp of nextEmployees) {
        if (!nextLogs[emp.id] && target.dailyLogs[emp.id]) {
          nextLogs[emp.id] = target.dailyLogs[emp.id];
        } else if (!nextLogs[emp.id] && hadAnyLogs) {
          nextLogs[emp.id] = generateSampleMonthlyLogsFromPenalties(emp.penalties, cal);
        }
      }

      const updatedPeriod: PeriodReport = {
        ...target,
        employees: nextEmployees,
        dailyLogs: nextLogs,
        updatedAt: new Date().toISOString(),
      };

      setPeriods((prevList) =>
        prevList.map((p) => (p.id === updatedPeriod.id ? updatedPeriod : p))
      );

      if (userProfile && sessionMode === 'firebase') {
        void replacePeriodRosterInFirestore(userProfile.uid, updatedPeriod)
          .catch((err) => console.warn('Background replacePeriodRosterInFirestore failed:', err))
          .finally(() => setPersistSyncTick((t) => t + 1));
      }

      if (!targetPeriod) {
        void recordAudit({
          employeeName: `Form Validasi (${nextEmployees.length} ASN)`,
          periodLabel: updatedPeriod.label,
          action: 'UPDATE',
          fieldSummary:
            'Penyesuaian penuh urutan dan daftar pegawai Form Validasi sesuai Pemetaan Setda November 2026 (kolom Apel Pagi dikosongkan)',
        });
      }
    },
    [activePeriod, userProfile, sessionMode, recordAudit]
  );

  const handleRestoreOktoberOfficial = useCallback(
    (targetPeriod?: PeriodReport) => {
      const target = targetPeriod || activePeriod;
      if (!target) return;

      const cal = getMonthCalendar(target.bulan, target.tahun);
      const nextEmployees = buildOktober2026OfficialEmployees('okt-2026-10');
      const nextLogs: Record<string, Record<number, DailyAttendanceCell>> = {};
      for (const emp of nextEmployees) {
        nextLogs[emp.id] = generateSampleMonthlyLogsFromPenalties(emp.penalties, cal);
      }

      const updatedPeriod: PeriodReport = {
        ...target,
        employees: nextEmployees,
        dailyLogs: nextLogs,
        signatories: {
          ...DEFAULT_SIGNATORIES,
          tanggalSurat: target.label || 'Oktober 2026',
          statusValidasiBkpsdm:
            target.signatories?.statusValidasiBkpsdm || 'MENUNGGU',
        },
        updatedAt: new Date().toISOString(),
      };

      setPeriods((prevList) =>
        prevList.map((p) => (p.id === updatedPeriod.id ? updatedPeriod : p))
      );

      if (userProfile && sessionMode === 'firebase') {
        void replacePeriodRosterInFirestore(userProfile.uid, updatedPeriod)
          .catch((err) => console.warn('Background replacePeriodRosterInFirestore failed:', err))
          .finally(() => setPersistSyncTick((t) => t + 1));
      }

      if (!targetPeriod) {
        void recordAudit({
          employeeName: `Form Validasi (${nextEmployees.length} ASN)`,
          periodLabel: updatedPeriod.label,
          action: 'UPDATE',
          fieldSummary:
            'Penyesuaian data & urutan Form Validasi Oktober 2026 sesuai dokumen resmi Setda (111 PNS/CPNS + 18 PPPK)',
        });
      }
    },
    [activePeriod, userProfile, sessionMode, recordAudit]
  );

  const handleRestoreNovemberOfficial = useCallback(
    (targetPeriod?: PeriodReport) => {
      const target = targetPeriod || activePeriod;
      if (!target) return;

      const cal = getMonthCalendar(target.bulan, target.tahun);
      const nextEmployees = buildNovember2026OfficialEmployees('nov-2026-11');
      const nextLogs: Record<string, Record<number, DailyAttendanceCell>> = {};
      for (const emp of nextEmployees) {
        nextLogs[emp.id] = generateSampleMonthlyLogsFromPenalties(emp.penalties, cal);
      }

      const updatedPeriod: PeriodReport = {
        ...target,
        employees: nextEmployees,
        dailyLogs: nextLogs,
        signatories: {
          ...DEFAULT_SIGNATORIES,
          tanggalSurat: target.label || 'November 2026',
          statusValidasiBkpsdm: 'SESUAI',
        },
        updatedAt: new Date().toISOString(),
      };

      setPeriods((prevList) =>
        prevList.map((p) => (p.id === updatedPeriod.id ? updatedPeriod : p))
      );

      if (userProfile && sessionMode === 'firebase') {
        void replacePeriodRosterInFirestore(userProfile.uid, updatedPeriod)
          .catch((err) => console.warn('Background replacePeriodRosterInFirestore failed:', err))
          .finally(() => setPersistSyncTick((t) => t + 1));
      }

      if (!targetPeriod) {
        void recordAudit({
          employeeName: `Form Validasi (${nextEmployees.length} ASN)`,
          periodLabel: updatedPeriod.label,
          action: 'UPDATE',
          fieldSummary:
            'Penyesuaian data & potongan Form Validasi November 2026 sesuai dokumen resmi Setda (110 PNS + 18 PPPK = 128 ASN penerima TPP)',
        });
      }
    },
    [activePeriod, userProfile, sessionMode, recordAudit]
  );

  // Otomatis menyelaraskan periode 2026-10 ke dataset resmi Oktober 2026 (129 ASN),
  // periode 2026-11 ke dataset resmi November 2026 (110 PNS + 18 PPPK = 128 ASN penerima TPP),
  // dan periode 2026-12+ ke urutan Pemetaan Setda November 2026 (137 ASN)
  useEffect(() => {
    if (!authReady || !userProfile || !activePeriod) return;
    if (sessionMode === 'firebase') {
      if (isPeriodPersisting(userProfile.uid, activePeriod.id)) return;
      if (!cloudPeriodsHeadersReady) return;
      if (persistedPeriodIds.has(activePeriod.id) && !cloudSyncedPeriodIds.has(activePeriod.id)) {
        return;
      }
    }

    const needsEmptyCloudRecovery =
      sessionMode === 'firebase' && cloudEmptyPeriodIds.has(activePeriod.id);
    if (activePeriod.employees.length === 0 && !needsEmptyCloudRecovery) return;

    const migKey = `${sessionMode || 'local'}:${activePeriod.id}`;
    if (migratedPeriodKeysRef.current.has(migKey)) return;

    if (activePeriod.id === '2026-10') {
      if (needsOktoberOfficialMigration(activePeriod) || needsEmptyCloudRecovery) {
        migratedPeriodKeysRef.current.add(migKey);
        handleRestoreOktoberOfficial(activePeriod);
      }
      return;
    }

    if (activePeriod.id === '2026-11') {
      if (needsNovemberOfficialMigration(activePeriod) || needsEmptyCloudRecovery) {
        migratedPeriodKeysRef.current.add(migKey);
        handleRestoreNovemberOfficial(activePeriod);
      }
      return;
    }

    if (activePeriod.id >= '2026-12') {
      const needsOrderMigration = !isMatchesPemetaanOrder(activePeriod.employees);
      if (needsOrderMigration || needsEmptyCloudRecovery) {
        migratedPeriodKeysRef.current.add(migKey);
        handleApplyPemetaanRoster(true, activePeriod);
      }
    } else if (needsEmptyCloudRecovery) {
      migratedPeriodKeysRef.current.add(migKey);
      handleRestoreOktoberOfficial(activePeriod);
    }
  }, [
    authReady,
    userProfile,
    sessionMode,
    activePeriod,
    cloudPeriodsHeadersReady,
    persistedPeriodIds,
    cloudSyncedPeriodIds,
    cloudEmptyPeriodIds,
    handleApplyPemetaanRoster,
    handleRestoreNovemberOfficial,
    handleRestoreOktoberOfficial,
  ]);

  const handleSyncCalculatorToValidation = (holidays: number[]) => {
    const calendar = getMonthCalendar(activePeriod.bulan, activePeriod.tahun, holidays);
    const shouldClearApel = activePeriod.id >= '2026-12';
    const nextEmployees = activePeriod.employees.map((emp) => {
      const daysMap = activePeriod.dailyLogs[emp.id];
      if (!daysMap) return emp;
      const agg = aggregateAttendancePenalties(daysMap, calendar, emp.penalties);
      return {
        ...emp,
        penalties: {
          ...agg,
          ...(shouldClearApel ? { apel: 0 } : {}),
        },
      };
    });

    updateActivePeriod((p) => ({ ...p, employees: nextEmployees }));

    if (userProfile && sessionMode === 'firebase') {
      void batchUpdatePeriodEmployeesAndLogs(userProfile.uid, activePeriod, nextEmployees).catch(
        (err) => console.warn('Background batchUpdatePeriodEmployeesAndLogs failed:', err)
      );
    }

    void recordAudit({
      employeeName: `Seluruh ASN (${activePeriod.employees.length} Pegawai)`,
      periodLabel: activePeriod.label,
      action: 'SYNC_ABSENSI',
      fieldSummary: `Sinkronisasi massal kalkulator absensi harian (${holidays.length} hari libur nasional${shouldClearApel ? ', Apel Pagi dikosongkan' : ''})`,
    });
  };

  const handleBulkImportLogs = (
    parsed: Array<{ nip: string; day: number; inTime: string; outTime: string }>,
    targetPeriod?: { bulan: number; tahun: number },
    alsoSyncPenalties = false,
    tkOverrides?: Array<{ nip: string; tkCount: number }>
  ) => {
    const resolvedBulan = targetPeriod?.bulan ?? activePeriod.bulan;
    const resolvedTahun = targetPeriod?.tahun ?? activePeriod.tahun;
    const targetId = `${resolvedTahun}-${String(resolvedBulan).padStart(2, '0')}`;
    const targetLabel = `${MONTH_NAMES[resolvedBulan - 1]} ${resolvedTahun}`;

    const tkOverrideMap = new Map<string, number>();
    if (tkOverrides && tkOverrides.length > 0) {
      for (const ov of tkOverrides) {
        const cleanNip = ov.nip.replace(/\D/g, '');
        if (!cleanNip) continue;
        const prevVal = tkOverrideMap.get(cleanNip) ?? 0;
        if (ov.tkCount > prevVal) {
          tkOverrideMap.set(cleanNip, ov.tkCount);
        }
      }
    }

    const applyLogsToPeriod = (p: PeriodReport): PeriodReport => {
      const nextLogs = { ...p.dailyLogs };
      const cal = getMonthCalendar(p.bulan, p.tahun);
      const touchedEmpIds = new Set<string>();
      for (const item of parsed) {
        const cleanItemNip = item.nip.replace(/\D/g, '');
        const emp = p.employees.find((e) => e.nip.replace(/\D/g, '') === cleanItemNip);
        if (emp) {
          touchedEmpIds.add(emp.id);
          const baseLogs =
            nextLogs[emp.id] || generateSampleMonthlyLogsFromPenalties(emp.penalties, cal);
          nextLogs[emp.id] = {
            ...baseLogs,
            [item.day]: { day: item.day, inTime: item.inTime, outTime: item.outTime },
          };
        }
      }

      if (alsoSyncPenalties && tkOverrideMap.size > 0) {
        for (const emp of p.employees) {
          const cleanNip = emp.nip.replace(/\D/g, '');
          if (tkOverrideMap.has(cleanNip)) {
            touchedEmpIds.add(emp.id);
          }
        }
      }

      const nextEmployees = alsoSyncPenalties
        ? p.employees.map((emp) => {
            if (!touchedEmpIds.has(emp.id)) return emp;
            const daysMap =
              nextLogs[emp.id] || generateSampleMonthlyLogsFromPenalties(emp.penalties, cal);
            const agg = aggregateAttendancePenalties(daysMap, cal, emp.penalties);
            const overrideTk = tkOverrideMap.get(emp.nip.replace(/\D/g, ''));
            const finalTk =
              typeof overrideTk === 'number' && overrideTk > agg.tk
                ? Math.min(31, overrideTk)
                : agg.tk;
            return {
              ...emp,
              penalties: {
                ...agg,
                tk: finalTk,
                apel: p.id >= '2026-12' ? 0 : agg.apel,
              },
            };
          })
        : p.employees;

      return {
        ...p,
        employees: nextEmployees,
        dailyLogs: nextLogs,
        updatedAt: new Date().toISOString(),
      };
    };

    const existingTarget = periods.find((p) => p.id === targetId);
    let updatedOrCreatedPeriod: PeriodReport;

    if (existingTarget) {
      updatedOrCreatedPeriod = applyLogsToPeriod(existingTarget);
      setPeriods((prevList) =>
        prevList.map((p) => (p.id === targetId ? updatedOrCreatedPeriod : p))
      );
      if (userProfile && sessionMode === 'firebase') {
        const touchedIds = new Set<string>();
        for (const item of parsed) {
          const cleanItemNip = item.nip.replace(/\D/g, '');
          const matchedEmp = updatedOrCreatedPeriod.employees.find(
            (e) => e.nip.replace(/\D/g, '') === cleanItemNip
          );
          if (matchedEmp) touchedIds.add(matchedEmp.id);
        }
        if (alsoSyncPenalties && tkOverrideMap.size > 0) {
          for (const emp of updatedOrCreatedPeriod.employees) {
            if (tkOverrideMap.has(emp.nip.replace(/\D/g, ''))) {
              touchedIds.add(emp.id);
            }
          }
        }
        const logsToWrite = Array.from(touchedIds)
          .filter((employeeId) => Boolean(updatedOrCreatedPeriod.dailyLogs[employeeId]))
          .map((employeeId) => ({
            employeeId,
            days: updatedOrCreatedPeriod.dailyLogs[employeeId],
          }));
        const employeesToWrite = alsoSyncPenalties
          ? updatedOrCreatedPeriod.employees.filter((emp) => touchedIds.has(emp.id))
          : [];
        void batchUpdatePeriodEmployeesAndLogs(
          userProfile.uid,
          updatedOrCreatedPeriod,
          employeesToWrite,
          logsToWrite
        ).catch((err) => console.warn('Background batchUpdatePeriodEmployeesAndLogs failed:', err));
      }
    } else {
      const populatedPeriods = periods.filter((p) => p.employees.length > 0);
      const latest = [...(populatedPeriods.length > 0 ? populatedPeriods : periods)].sort((a, b) =>
        a.tahun !== b.tahun ? b.tahun - a.tahun : b.bulan - a.bulan
      )[0];
      const cal = getMonthCalendar(resolvedBulan, resolvedTahun);
      const nextEmployees = cloneEmployeesForNewPeriod(latest.employees, targetId);
      const baseLogs: Record<string, Record<number, DailyAttendanceCell>> = {};
      for (const emp of nextEmployees) {
        baseLogs[emp.id] = generateSampleMonthlyLogsFromPenalties(emp.penalties, cal);
      }
      updatedOrCreatedPeriod = applyLogsToPeriod({
        id: targetId,
        bulan: resolvedBulan,
        tahun: resolvedTahun,
        label: targetLabel,
        employees: nextEmployees,
        dailyLogs: baseLogs,
        signatories: {
          ...latest.signatories,
          tanggalSurat: targetLabel,
          statusValidasiBkpsdm: 'MENUNGGU',
        },
        updatedAt: new Date().toISOString(),
      });
      setPeriods((prevList) =>
        [updatedOrCreatedPeriod, ...prevList].sort((a, b) =>
          a.tahun !== b.tahun ? b.tahun - a.tahun : b.bulan - a.bulan
        )
      );
      if (userProfile && sessionMode === 'firebase') {
        void persistFullPeriodToFirestore(userProfile.uid, updatedOrCreatedPeriod)
          .catch((err) => console.warn('Background persistFullPeriodToFirestore failed:', err))
          .finally(() => setPersistSyncTick((t) => t + 1));
      }
    }

    if (targetId !== activePeriod.id) {
      setActivePeriodId(targetId);
    }

    void recordAudit({
      employeeName: alsoSyncPenalties
        ? 'Sinkronisasi Presensi SIHAWA & Kalkulator'
        : 'Impor Presensi Kalkulator (Excel/CSV)',
      periodLabel: targetLabel,
      action: 'SYNC_ABSENSI',
      fieldSummary: alsoSyncPenalties
        ? `Mengimpor ${parsed.length} sel log presensi harian SIHAWA (${tkOverrideMap.size} ringkasan TK) dan menyinkronkan potongan Form Validasi periode ${targetLabel}`
        : `Mengimpor ${parsed.length} sel log presensi harian ke kalkulator periode ${targetLabel}`,
    });
  };

  const applySingleFix = (emp: EmployeeRecord, issue: VerificationIssue): EmployeeRecord => {
    if (issue.code === 'PPH_GOLONGAN_MISMATCH') {
      return {
        ...emp,
        pph21TarifOverride: getExpectedPph21Rate(emp.golongan, emp.kategori),
      };
    }
    if (issue.code === 'TPP_SK_MISMATCH') {
      const sk = getAllowedSkTppValues(emp.kategori, emp.kelasJabatan, emp.unit, emp.jabatan);
      return {
        ...emp,
        tppDasar: sk.primary,
      };
    }
    return emp;
  };

  const handleAutoFixIssue = (issue: VerificationIssue) => {
    const updatedList = activePeriod.employees.map((emp) =>
      emp.id === issue.employeeId ? applySingleFix(emp, issue) : emp
    );
    const updatedEmp = updatedList.find((e) => e.id === issue.employeeId);
    updateActivePeriod((p) => ({ ...p, employees: updatedList }));

    if (userProfile && sessionMode === 'firebase' && updatedEmp) {
      void upsertEmployeeDoc(userProfile.uid, activePeriod, updatedEmp).catch((err) =>
        console.warn('Background upsertEmployeeDoc failed:', err)
      );
    }

    void recordAudit({
      employeeId: issue.employeeId,
      employeeName: issue.employeeName,
      nip: issue.nip,
      periodLabel: activePeriod.label,
      action: 'AUTO_FIX',
      fieldSummary: `Perbaikan otomatis: ${issue.title} (${issue.actualValue || '-'} -> ${issue.expectedValue || 'Sesuai Regulasi'})`,
    });
  };

  const handleAutoFixAll = () => {
    const currentCalc = calculateAllEmployees(activePeriod.employees, {
      periodId: activePeriod.id,
    });
    const fixableCount = currentCalc.reduce(
      (acc, ce) => acc + ce.verificationIssues.filter((i) => i.autoFixable).length,
      0
    );
    const fixMap = new Map<string, VerificationIssue[]>();
    for (const ce of currentCalc) {
      const fixable = ce.verificationIssues.filter((i) => i.autoFixable);
      if (fixable.length > 0) fixMap.set(ce.id, fixable);
    }

    const updatedEmployees = activePeriod.employees.map((emp) => {
      const fixes = fixMap.get(emp.id);
      if (!fixes) return emp;
      return fixes.reduce((acc, iss) => applySingleFix(acc, iss), emp);
    });
    const modifiedOnly = updatedEmployees.filter((emp) => fixMap.has(emp.id));

    updateActivePeriod((p) => ({ ...p, employees: updatedEmployees }));

    if (userProfile && sessionMode === 'firebase' && modifiedOnly.length > 0) {
      void batchUpdatePeriodEmployeesAndLogs(userProfile.uid, activePeriod, modifiedOnly).catch(
        (err) => console.warn('Background batchUpdatePeriodEmployeesAndLogs failed:', err)
      );
    }

    if (fixableCount > 0) {
      void recordAudit({
        employeeName: 'Verifikasi Otomatis Massal',
        periodLabel: activePeriod.label,
        action: 'AUTO_FIX',
        fieldSummary: `Menyesuaikan ${fixableCount} temuan PPh 21 & besaran SK Perubahan 2025`,
      });
    }
  };

  const handleUpdateSignatories = (sig: SignatoryConfig) => {
    updateActivePeriod((p) => ({
      ...p,
      signatories: sig,
    }));
    if (userProfile && sessionMode === 'firebase') {
      void updatePeriodSignatoriesDoc(userProfile.uid, activePeriod, sig).catch((err) =>
        console.warn('Background updatePeriodSignatoriesDoc failed:', err)
      );
    }
  };

  const handleUpdateBkpsdmStatus = (status: 'SESUAI' | 'TIDAK_SESUAI' | 'MENUNGGU') => {
    const nextSig: SignatoryConfig = {
      ...activePeriod.signatories,
      statusValidasiBkpsdm: status,
    };
    updateActivePeriod((p) => ({
      ...p,
      signatories: nextSig,
    }));
    if (userProfile && sessionMode === 'firebase') {
      void updatePeriodSignatoriesDoc(userProfile.uid, activePeriod, nextSig).catch((err) =>
        console.warn('Background updatePeriodSignatoriesDoc failed:', err)
      );
    }
    void recordAudit({
      employeeName: 'Validasi Status BKPSDM',
      periodLabel: activePeriod.label,
      action: 'VALIDASI_BKPSDM',
      fieldSummary: `Status verifikasi BKPSDM diubah menjadi ${status}`,
    });
  };

  const handleSwitchOrCreateMonth = (bulan: number, tahun: number) => {
    const targetId = `${tahun}-${String(bulan).padStart(2, '0')}`;
    if (periods.some((p) => p.id === targetId)) {
      setActivePeriodId(targetId);
      return;
    }
    const populatedPeriods = periods.filter((p) => p.employees.length > 0);
    const latest = [...(populatedPeriods.length > 0 ? populatedPeriods : periods)].sort((a, b) =>
      a.tahun !== b.tahun ? b.tahun - a.tahun : b.bulan - a.bulan
    )[0];
    const targetLabel = `${MONTH_NAMES[bulan - 1]} ${tahun}`;
    const calendar = getMonthCalendar(bulan, tahun);
    const nextEmployees = cloneEmployeesForNewPeriod(latest.employees, targetId);
    const nextLogs: Record<string, Record<number, DailyAttendanceCell>> = {};
    for (const emp of nextEmployees) {
      nextLogs[emp.id] = generateSampleMonthlyLogsFromPenalties(emp.penalties, calendar);
    }

    const newPeriod: PeriodReport = {
      id: targetId,
      bulan,
      tahun,
      label: targetLabel,
      employees: nextEmployees,
      dailyLogs: nextLogs,
      signatories: {
        ...latest.signatories,
        tanggalSurat: targetLabel,
        statusValidasiBkpsdm: 'MENUNGGU',
      },
      updatedAt: new Date().toISOString(),
    };
    setPeriods((prev) =>
      [newPeriod, ...prev].sort((a, b) =>
        a.tahun !== b.tahun ? b.tahun - a.tahun : b.bulan - a.bulan
      )
    );
    setActivePeriodId(targetId);
    if (userProfile && sessionMode === 'firebase') {
      void persistFullPeriodToFirestore(userProfile.uid, newPeriod)
        .catch((err) => console.warn('Background persistFullPeriodToFirestore failed:', err))
        .finally(() => setPersistSyncTick((t) => t + 1));
    }
  };

  const handleCreateNextMonth = () => {
    const latest = [...periods].sort((a, b) =>
      a.tahun !== b.tahun ? b.tahun - a.tahun : b.bulan - a.bulan
    )[0];
    let nextMonth = latest.bulan + 1;
    let nextYear = latest.tahun;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    handleSwitchOrCreateMonth(nextMonth, nextYear);
  };

  const handleUpdatePaguSettings = async (next: { monthlyPagu: number; yearlyPagu: number }) => {
    if (!userProfile) return;
    let saved: PaguAnggaranConfig;
    if (sessionMode === 'firebase') {
      saved = await savePaguSettingDoc(
        userProfile.uid,
        `${userProfile.role} (${userProfile.displayName})`,
        next.monthlyPagu,
        next.yearlyPagu
      );
    } else if (sessionMode === 'server' && serverToken) {
      saved = await updateServerPaguSettings(serverToken, next.monthlyPagu, next.yearlyPagu);
    } else {
      saved = {
        monthlyPagu: Math.round(next.monthlyPagu),
        yearlyPagu: Math.round(next.yearlyPagu),
        updatedAt: new Date().toISOString(),
        updatedBy: userProfile.displayName,
      };
    }
    setPaguSettings(saved);
    void recordAudit({
      employeeName: 'Konfigurasi Pagu Anggaran DPA',
      periodLabel: activePeriod.label,
      action: 'CONFIG_PAGU',
      fieldSummary: `Pagu Bulanan: Rp ${formatRupiah(next.monthlyPagu)} · Tahunan: Rp ${formatRupiah(next.yearlyPagu)}`,
    });
  };

  const handleUpdateDeadlineSettings = async (next: {
    deadlineDay: number;
    cycleMode: DeadlineConfig['cycleMode'];
    warningDays: number;
    cutoffTime: string;
    note: string;
  }) => {
    if (!userProfile) return;
    let saved: DeadlineConfig;
    if (sessionMode === 'firebase') {
      saved = await saveDeadlineSettingDoc(
        userProfile.uid,
        `${userProfile.role} (${userProfile.displayName})`,
        next
      );
    } else if (sessionMode === 'server' && serverToken) {
      saved = await updateServerDeadlineSettings(serverToken, next);
    } else {
      saved = {
        ...next,
        updatedAt: new Date().toISOString(),
        updatedBy: userProfile.displayName,
      };
    }
    setDeadlineSettings(saved);
    void recordAudit({
      employeeName: 'Konfigurasi Deadline Pengajuan TPP',
      periodLabel: activePeriod.label,
      action: 'CONFIG_DEADLINE',
      fieldSummary: `Tanggal batas ke-${next.deadlineDay} (${next.cycleMode === 'NEXT_MONTH' ? 'Bulan Berikutnya' : next.cycleMode === 'CURRENT_MONTH' ? 'Bulan Periode' : 'Siklus Berjalan'}), pukul ${next.cutoffTime} WITA`,
    });
  };

  // Loading gate while Firebase Auth initializes or workspace seeds
  if (!authReady || isWorkspaceSyncing) {
    return (
      <div className="min-h-screen relative flex items-center justify-center bg-slate-950 p-4 overflow-hidden">
        <img
          src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
          alt="Kantor Bupati Kabupaten Lombok Barat"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-60"
        />
        <div
          className="absolute inset-0 bg-gradient-to-br from-slate-950/85 via-slate-900/75 to-sky-950/80"
          aria-hidden="true"
        />
        <div className="relative z-10 rounded-xl border border-white/15 bg-slate-950/80 backdrop-blur-md px-6 py-4 text-slate-100 text-sm font-medium shadow-xl">
          {isWorkspaceSyncing
            ? 'Menyelaraskan database Firestore & sesi Admin...'
            : 'Memeriksa sesi SIP-TPP Setda Lombok Barat...'}
        </div>
      </div>
    );
  }

  // Standard Admin & Email/Password Sign-In Gate (No Authorized Domains)
  if (!userProfile) {
    return (
      <AdminLoginView
        notice={authNotice}
        authError={authError}
        pendingVerificationEmail={pendingVerificationEmail}
        onServerLoginSuccess={handleServerLoginSuccess}
        onResendVerification={async () => {
          if (auth.currentUser) {
            await sendEmailVerification(auth.currentUser);
          }
        }}
        onRecheckVerification={async () => {
          if (!auth.currentUser) return;
          await auth.currentUser.reload();
          if (auth.currentUser.emailVerified) {
            setPendingVerificationEmail(null);
            setIsWorkspaceSyncing(true);
            try {
              const profile = await syncUserProfile(auth.currentUser);
              setSessionMode('firebase');
              setUserProfile(profile);
              const baseline = createInitialPeriods();
              void ensureWorkspaceInitialized(profile.uid, profile.displayName, baseline).catch(
                (err) => console.error('Background workspace initialization error:', err)
              );
            } finally {
              setIsWorkspaceSyncing(false);
            }
          } else {
            setAuthError('Email belum terverifikasi. Klik tautan verifikasi di kotak masuk email Anda terlebih dahulu.');
          }
        }}
        onCancelPendingVerification={async () => {
          await signOut(auth);
          setPendingVerificationEmail(null);
          setAuthError(null);
        }}
      />
    );
  }

  const sectionBannerTitles: Record<Exclude<ActiveTab, 'dashboard'>, { title: string; subtitle: string }> = {
    validasi: {
      title: 'Form Validasi & Daftar Rekapitulasi TPP ASN',
      subtitle: 'Format Rinci 50 Kolom Resmi Setda · Sinkron Kalkulator & SIHAWA',
    },
    'validasi-cetak': {
      title: 'Form Validasi TPP ASN Siap Cetak (Legal Landscape)',
      subtitle: 'Format Cetak Resmi Sekretariat Daerah Kabupaten Lombok Barat',
    },
    kalkulator: {
      title: 'Kalkulator Presensi & Pemotongan Harian ASN',
      subtitle: 'SE 000.8/12/SETDA/ORG/IX/2026 (Sen–Kam 07:46–16:15 · Jum 07:46–16:45 WITA)',
    },
    sihawa: {
      title: 'Integrasi Live Portal SIHAWA Lombok Barat',
      subtitle: 'Sinkronisasi Data Kehadiran Real-Time dari sihawa.lombokbaratkab.go.id',
    },
    verifikasi: {
      title: 'Audit & Verifikasi Kepatuhan Otomatis',
      subtitle: 'Validasi PPh 21 Golongan, Pagu SK Perubahan, & Pasal 19/27 Perbup 98/2025',
    },
    regulasi: {
      title: 'Referensi Regulasi TPP Kabupaten Lombok Barat',
      subtitle: 'Perbup 98/2025, SK 348/2025, Perbup 81/2026 & SE Jam Kerja 000.8/12/SETDA/ORG/IX/2026',
    },
    ekspor: {
      title: 'Pusat Ekspor Laporan Excel, PDF Legal & SPTJM',
      subtitle: 'Unduh Dokumen Rekapitulasi Resmi & Konfigurasi Penandatangan',
    },
  };

  return (
    <div className="min-h-screen relative flex text-slate-900">
      {/* Global Full-Screen Kantor Bupati Lombok Barat Backdrop (hidden when printing) */}
      <div className="fixed inset-0 z-0 pointer-events-none no-print" aria-hidden="true">
        <img
          src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
          alt="Kantor Bupati Kabupaten Lombok Barat"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-slate-100/72 via-sky-50/65 to-slate-200/78 backdrop-blur-[1.5px]" />
      </div>

      <div className="relative z-10 flex w-full min-h-screen">
        <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        issueCount={blockingIssueCount}
        isOpenMobile={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        adminRole={userProfile.role}
        adminName={userProfile.displayName}
        onLogout={handleLogout}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeTab={activeTab}
          periods={periods}
          activePeriodId={activePeriod.id}
          onSelectPeriod={setActivePeriodId}
          onCreateNextMonth={handleCreateNextMonth}
          onQuickExportExcel={() => exportToExcel(activePeriod, calculated)}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          adminRole={userProfile.role}
          adminName={`${userProfile.displayName}${userProfile.email ? ` · ${userProfile.email}` : ''}`}
          onLogout={handleLogout}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {activeTab !== 'dashboard' && (
            <section className="no-print relative overflow-hidden rounded-xl border border-slate-200/80 bg-slate-900 shadow-xs">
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
              <div className="relative z-10 px-5 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[11px] font-medium text-sky-200">
                    <span>Sekretariat Daerah Kabupaten Lombok Barat</span>
                    <span aria-hidden="true">·</span>
                    <span>Periode {activePeriod.label}</span>
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                    {sectionBannerTitles[activeTab].title}
                  </h2>
                  <p className="text-xs text-slate-200">
                    {sectionBannerTitles[activeTab].subtitle}
                  </p>
                </div>
              </div>
            </section>
          )}
          {activeTab === 'dashboard' && (
            <DashboardView
              period={activePeriod}
              periods={periods}
              calculated={calculated}
              auditLogs={auditLogs}
              paguSettings={paguSettings}
              deadlineSettings={deadlineSettings}
              sessionMode={sessionMode}
              serverToken={serverToken}
              userProfile={userProfile}
              onRecordAudit={recordAudit}
              onUpdatePaguSettings={handleUpdatePaguSettings}
              onUpdateDeadlineSettings={handleUpdateDeadlineSettings}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'validasi' && (
            <ValidationFormView
              period={activePeriod}
              calculated={calculated}
              auditLogs={auditLogs}
              onSaveEmployee={handleSaveEmployee}
              onDeleteEmployee={handleDeleteEmployee}
              onSyncFromCalculator={() => handleSyncCalculatorToValidation([])}
              onApplyPemetaanRoster={
                activePeriod.id >= '2026-12'
                  ? () => handleApplyPemetaanRoster(true)
                  : undefined
              }
              onRestoreOktoberOfficial={
                activePeriod.id === '2026-10'
                  ? () => handleRestoreOktoberOfficial()
                  : undefined
              }
              onRestoreNovemberOfficial={
                activePeriod.id === '2026-11'
                  ? () => handleRestoreNovemberOfficial()
                  : undefined
              }
              onUpdateBkpsdmStatus={handleUpdateBkpsdmStatus}
              onNavigate={setActiveTab}
              isLoadingData={
                sessionMode === 'firebase' &&
                isActivePeriodPersisted &&
                activePeriod.employees.length === 0 &&
                !cloudSyncedPeriodIds.has(activePeriodId)
              }
            />
          )}
          {activeTab === 'validasi-cetak' && (
            <PrintableValidationFormView
              period={activePeriod}
              calculated={calculated}
              onSaveEmployee={handleSaveEmployee}
              onDeleteEmployee={handleDeleteEmployee}
              onUpdateSignatories={handleUpdateSignatories}
              onUpdateBkpsdmStatus={handleUpdateBkpsdmStatus}
              onSyncFromCalculator={() => handleSyncCalculatorToValidation([])}
              onNavigate={setActiveTab}
              isLoadingData={
                sessionMode === 'firebase' &&
                isActivePeriodPersisted &&
                activePeriod.employees.length === 0 &&
                !cloudSyncedPeriodIds.has(activePeriodId)
              }
            />
          )}
          {activeTab === 'kalkulator' && (
            <AttendanceCalculatorView
              period={activePeriod}
              periods={periods}
              onSwitchOrCreateMonth={handleSwitchOrCreateMonth}
              onUpdateDayCell={handleUpdateDayCell}
              onSyncAllToValidation={handleSyncCalculatorToValidation}
              onBulkImportLogs={handleBulkImportLogs}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'sihawa' && (
            <SihawaIntegrationView
              period={activePeriod}
              onNavigate={setActiveTab}
              onBulkImportLogs={handleBulkImportLogs}
            />
          )}
          {activeTab === 'verifikasi' && (
            <VerificationView
              period={activePeriod}
              calculated={calculated}
              onAutoFixIssue={handleAutoFixIssue}
              onAutoFixAll={handleAutoFixAll}
              onUpdateBkpsdmStatus={handleUpdateBkpsdmStatus}
            />
          )}
          {activeTab === 'regulasi' && <RegulationView />}
          {activeTab === 'ekspor' && (
            <ExportView
              period={activePeriod}
              calculated={calculated}
              onUpdateSignatories={handleUpdateSignatories}
            />
          )}
        </main>
      </div>
      </div>
    </div>
  );
}
