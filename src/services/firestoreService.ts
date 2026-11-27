import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  AuditLogEntry,
  DailyAttendanceCell,
  DeadlineConfig,
  EmployeeRecord,
  PaguAnggaranConfig,
  PeriodReport,
  SignatoryConfig,
} from '../types/tpp';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export interface UserProfileContext {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'OPERATOR' | 'ADMIN BAGIAN UMUM';
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function safeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 120);
  return VALID_ID_RE.test(cleaned) && cleaned.length > 0
    ? cleaned
    : `${fallbackPrefix}-${Date.now()}`;
}

function sanitizeSignatories(sig: SignatoryConfig): SignatoryConfig {
  const allowedStatus = new Set(['SESUAI', 'TIDAK_SESUAI', 'MENUNGGU']);
  return {
    kota: String(sig.kota || 'Gerung').slice(0, 80),
    tanggalSurat: String(sig.tanggalSurat || '').slice(0, 80),
    sekdaNama: String(sig.sekdaNama || '').slice(0, 160),
    sekdaNip: String(sig.sekdaNip || '').slice(0, 40),
    sekdaJabatan: String(sig.sekdaJabatan || '').slice(0, 160),
    bkpsdmNama: String(sig.bkpsdmNama || '').slice(0, 160),
    bkpsdmNip: String(sig.bkpsdmNip || '').slice(0, 40),
    bkpsdmJabatan: String(sig.bkpsdmJabatan || '').slice(0, 160),
    verifikatorNama: String(sig.verifikatorNama || '').slice(0, 160),
    verifikatorNip: String(sig.verifikatorNip || '').slice(0, 40),
    statusValidasiBkpsdm: allowedStatus.has(sig.statusValidasiBkpsdm)
      ? sig.statusValidasiBkpsdm
      : 'MENUNGGU',
  };
}

function clampPenalty(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(31, n);
}

function sanitizePenalties(pen: EmployeeRecord['penalties']): EmployeeRecord['penalties'] {
  return {
    tmkLebih12: clampPenalty(pen.tmkLebih12),
    tk: clampPenalty(pen.tk),
    tmkc: clampPenalty(pen.tmkc),
    apel: clampPenalty(pen.apel),
    tl1: clampPenalty(pen.tl1),
    tl2: clampPenalty(pen.tl2),
    tl3: clampPenalty(pen.tl3),
    tl4: clampPenalty(pen.tl4),
    tl5: clampPenalty(pen.tl5),
    tl6: clampPenalty(pen.tl6),
    p1: clampPenalty(pen.p1),
    p2: clampPenalty(pen.p2),
    p3: clampPenalty(pen.p3),
    p4: clampPenalty(pen.p4),
    none: clampPenalty(pen.none),
    tu: clampPenalty(pen.tu),
    lhk: clampPenalty(pen.lhk),
    srt: clampPenalty(pen.srt),
    tpt: clampPenalty(pen.tpt),
  };
}

function sanitizeEmployeeFields(
  ownerId: string,
  periodId: string,
  emp: EmployeeRecord
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ownerId,
    periodId,
    id: safeId(emp.id, 'emp'),
    no: Math.max(1, Math.min(5000, Math.round(Number(emp.no) || 1))),
    nama: String(emp.nama || 'Pegawai').trim().slice(0, 160) || 'Pegawai',
    nip: String(emp.nip || '').trim().slice(0, 40),
    golongan: String(emp.golongan || 'III/a').trim().slice(0, 20) || 'III/a',
    kategori: emp.kategori === 'CPNS' || emp.kategori === 'PPPK' ? emp.kategori : 'PNS',
    unit: String(emp.unit || 'Bagian Umum').trim().slice(0, 120) || 'Bagian Umum',
    jabatan: String(emp.jabatan || 'Staf').trim().slice(0, 200) || 'Staf',
    kelasJabatan: Math.max(1, Math.min(17, Math.round(Number(emp.kelasJabatan) || 5))),
    tppDasar: Math.max(0, Math.min(200_000_000, Number(emp.tppDasar) || 0)),
    skp: emp.skp || 'BAIK',
    penalties: sanitizePenalties(emp.penalties),
    tptgr: Math.max(0, Math.min(200_000_000, Number(emp.tptgr) || 0)),
  };

  if (typeof emp.pph21TarifOverride === 'number' && Number.isFinite(emp.pph21TarifOverride)) {
    payload.pph21TarifOverride = Math.max(0, Math.min(1, emp.pph21TarifOverride));
  }
  if (emp.plt) {
    payload.plt = {
      jabatanPlt: String(emp.plt.jabatanPlt || '').slice(0, 200),
      kelasPlt: Math.max(1, Math.min(17, Math.round(Number(emp.plt.kelasPlt) || 1))),
      tppPltDasar: Math.max(0, Math.min(200_000_000, Number(emp.plt.tppPltDasar) || 0)),
      skpPlt: emp.plt.skpPlt || 'BAIK',
      potPltPersen: Math.max(0, Math.min(100, Number(emp.plt.potPltPersen) || 0)),
    };
  }
  if (typeof emp.isJftMudaNonPenyetaraan === 'boolean') {
    payload.isJftMudaNonPenyetaraan = emp.isJftMudaNonPenyetaraan;
  }
  if (typeof emp.isJftMadya === 'boolean') {
    payload.isJftMadya = emp.isJftMadya;
  }
  if (typeof emp.isJftPbj === 'boolean') {
    payload.isJftPbj = emp.isJftPbj;
  }
  if (typeof emp.catatan === 'string' && emp.catatan.trim().length > 0) {
    payload.catatan = emp.catatan.trim().slice(0, 300);
  }
  return payload;
}

function sanitizeDailyDaysMap(
  daysMap: Record<number, DailyAttendanceCell> | undefined
): Record<string, { day: number; inTime: string; outTime: string }> {
  const out: Record<string, { day: number; inTime: string; outTime: string }> = {};
  if (!daysMap) return out;
  const entries = Object.entries(daysMap).slice(0, 31);
  for (const [key, cell] of entries) {
    const dayNum = Math.max(1, Math.min(31, Number(cell?.day ?? key) || 1));
    out[String(dayNum)] = {
      day: dayNum,
      inTime: String(cell?.inTime || '').slice(0, 16),
      outTime: String(cell?.outTime || '').slice(0, 16),
    };
  }
  return out;
}

export async function syncUserProfile(user: User): Promise<UserProfileContext> {
  const uid = user.uid;
  const email = (user.email || '').trim().slice(0, 200);
  const displayName =
    (user.displayName || email.split('@')[0] || 'Operator Bagian Umum').trim().slice(0, 120);
  const photoURL = user.photoURL ? user.photoURL.slice(0, 500) : undefined;
  const isBootstrappedAdmin = email.toLowerCase() === 'setdalobar2@gmail.com' && user.emailVerified;
  const defaultRole: UserProfileContext['role'] = isBootstrappedAdmin
    ? 'ADMIN BAGIAN UMUM'
    : 'OPERATOR';

  const userDocPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  let resolvedRole: UserProfileContext['role'] = defaultRole;

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        role: defaultRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      if (existingData?.role === 'ADMIN BAGIAN UMUM' || isBootstrappedAdmin) {
        resolvedRole = 'ADMIN BAGIAN UMUM';
      } else {
        resolvedRole = 'OPERATOR';
      }
      await updateDoc(userRef, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userDocPath);
  }

  const privatePath = `users/${uid}/private/info`;
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  try {
    const privSnap = await getDoc(privateRef);
    if (!privSnap.exists()) {
      await setDoc(privateRef, {
        uid,
        email: email || 'operator@lombokbaratkab.go.id',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (email && privSnap.data()?.email !== email) {
      await updateDoc(privateRef, {
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, privatePath);
  }

  return {
    uid,
    displayName,
    email,
    photoURL,
    role: resolvedRole,
  };
}

export async function ensureWorkspaceInitialized(
  uid: string,
  actorLabel: string,
  baselinePeriods: PeriodReport[]
): Promise<void> {
  // 1. Settings (pagu & deadline)
  const paguPath = `users/${uid}/settings/pagu`;
  const paguRef = doc(db, 'users', uid, 'settings', 'pagu');
  try {
    const paguSnap = await getDoc(paguRef);
    if (!paguSnap.exists()) {
      await setDoc(paguRef, {
        ownerId: uid,
        monthlyPagu: 360000000,
        yearlyPagu: 4320000000,
        updatedBy: actorLabel.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, paguPath);
  }

  const deadlinePath = `users/${uid}/settings/deadline`;
  const deadlineRef = doc(db, 'users', uid, 'settings', 'deadline');
  try {
    const deadlineSnap = await getDoc(deadlineRef);
    if (!deadlineSnap.exists()) {
      await setDoc(deadlineRef, {
        ownerId: uid,
        deadlineDay: 30,
        cycleMode: 'NEXT_MONTH',
        warningDays: 5,
        cutoffTime: '16:00',
        note: 'Batas akhir unggah Form Validasi & SPTJM ke BKPSDM/BPKAD',
        updatedBy: actorLabel.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, deadlinePath);
  }

  // 2. Check existing periods
  const periodsColPath = `users/${uid}/periods`;
  try {
    const periodsSnap = await getDocs(
      query(collection(db, 'users', uid, 'periods'), where('ownerId', '==', uid), limit(1))
    );
    if (periodsSnap.empty) {
      const targetSeed =
        baselinePeriods.find((p) => p.id === '2026-10') || baselinePeriods[0];
      if (targetSeed) {
        await persistFullPeriodToFirestore(uid, targetSeed);
      }

      // Seed initial audit entry
      const seedLogId = 'aud-init-1';
      await setDoc(doc(db, 'users', uid, 'auditLogs', seedLogId), {
        ownerId: uid,
        id: seedLogId,
        timestamp: new Date().toISOString(),
        actorRole: 'ADMIN BAGIAN UMUM',
        actorName: actorLabel.slice(0, 120),
        employeeId: 'okt-pns-13',
        employeeName: 'Sistem Rekapitulasi TPP Setda',
        periodLabel: targetSeed?.label || 'Oktober 2026',
        action: 'SYNC_ABSENSI',
        fieldSummary: `Inisialisasi database Firestore periode ${targetSeed?.label || 'Oktober 2026'}`,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, periodsColPath);
  }
}

export async function persistFullPeriodToFirestore(
  uid: string,
  period: PeriodReport
): Promise<void> {
  const periodPath = `users/${uid}/periods/${period.id}`;
  try {
    // Write parent period first so Master Gate get()/getAfter() sees it cleanly across all chunks
    await setDoc(doc(db, 'users', uid, 'periods', period.id), {
      ownerId: uid,
      id: safeId(period.id, 'period'),
      bulan: Math.max(1, Math.min(12, Math.round(period.bulan))),
      tahun: Math.max(2020, Math.min(2100, Math.round(period.tahun))),
      label: String(period.label || '').slice(0, 60),
      signatories: sanitizeSignatories(period.signatories),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    type OpItem = { type: 'emp'; emp: EmployeeRecord } | { type: 'log'; empId: string; days: Record<number, DailyAttendanceCell> };
    const ops: OpItem[] = [];
    for (const emp of period.employees) {
      ops.push({ type: 'emp', emp });
      const logs = period.dailyLogs?.[emp.id];
      if (logs && Object.keys(logs).length > 0) {
        ops.push({ type: 'log', empId: emp.id, days: logs });
      }
    }

    const CHUNK_SIZE = 8;
    const batches: Array<ReturnType<typeof writeBatch>> = [];
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      for (const op of chunk) {
        if (op.type === 'emp') {
          const eid = safeId(op.emp.id, 'emp');
          batch.set(doc(db, 'users', uid, 'periods', period.id, 'employees', eid), {
            ...sanitizeEmployeeFields(uid, period.id, op.emp),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const eid = safeId(op.empId, 'emp');
          batch.set(doc(db, 'users', uid, 'periods', period.id, 'dailyLogs', eid), {
            ownerId: uid,
            periodId: period.id,
            employeeId: eid,
            days: sanitizeDailyDaysMap(op.days),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      batches.push(batch);
    }
    for (let i = 0; i < batches.length; i += 6) {
      await Promise.all(batches.slice(i, i + 6).map((b) => b.commit()));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, periodPath);
  }
}

export async function ensurePeriodInFirestore(
  uid: string,
  period: PeriodReport
): Promise<void> {
  const path = `users/${uid}/periods/${period.id}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'periods', period.id));
    if (!snap.exists()) {
      await persistFullPeriodToFirestore(uid, period);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertEmployeeDoc(
  uid: string,
  period: PeriodReport,
  emp: EmployeeRecord,
  dailyDays?: Record<number, DailyAttendanceCell>
): Promise<void> {
  await ensurePeriodInFirestore(uid, period);
  const eid = safeId(emp.id, 'emp');
  const empPath = `users/${uid}/periods/${period.id}/employees/${eid}`;
  const empRef = doc(db, 'users', uid, 'periods', period.id, 'employees', eid);

  try {
    const snap = await getDoc(empRef);
    const fields = sanitizeEmployeeFields(uid, period.id, emp);
    if (!snap.exists()) {
      await setDoc(empRef, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { ownerId: _o, periodId: _p, id: _i, ...mutableFields } = fields;
      await updateDoc(empRef, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, empPath);
  }

  if (dailyDays) {
    await upsertDailyLogDoc(uid, period, eid, dailyDays);
  }
}

export async function deleteEmployeeDoc(
  uid: string,
  periodId: string,
  employeeId: string
): Promise<void> {
  const eid = safeId(employeeId, 'emp');
  const empPath = `users/${uid}/periods/${periodId}/employees/${eid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'periods', periodId, 'employees', eid));
    if (snap.exists()) {
      await deleteDoc(doc(db, 'users', uid, 'periods', periodId, 'employees', eid));
    }
    const logRef = doc(db, 'users', uid, 'periods', periodId, 'dailyLogs', eid);
    const logSnap = await getDoc(logRef);
    if (logSnap.exists()) {
      await deleteDoc(logRef);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, empPath);
  }
}

export async function upsertDailyLogDoc(
  uid: string,
  period: PeriodReport,
  employeeId: string,
  daysMap: Record<number, DailyAttendanceCell>
): Promise<void> {
  await ensurePeriodInFirestore(uid, period);
  const eid = safeId(employeeId, 'emp');
  const logPath = `users/${uid}/periods/${period.id}/dailyLogs/${eid}`;
  const logRef = doc(db, 'users', uid, 'periods', period.id, 'dailyLogs', eid);

  try {
    const snap = await getDoc(logRef);
    const days = sanitizeDailyDaysMap(daysMap);
    if (!snap.exists()) {
      await setDoc(logRef, {
        ownerId: uid,
        periodId: period.id,
        employeeId: eid,
        days,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(logRef, {
        days,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, logPath);
  }
}

export async function batchUpdatePeriodEmployeesAndLogs(
  uid: string,
  period: PeriodReport,
  employeesToWrite: EmployeeRecord[],
  logsToWrite?: Array<{ employeeId: string; days: Record<number, DailyAttendanceCell> }>
): Promise<void> {
  await ensurePeriodInFirestore(uid, period);
  const path = `users/${uid}/periods/${period.id}/employees`;

  try {
    const existingEmpSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'periods', period.id, 'employees'),
        where('ownerId', '==', uid)
      )
    );
    const existingEmpIds = new Set(existingEmpSnap.docs.map((d) => d.id));

    const existingLogSnap = logsToWrite
      ? await getDocs(
          query(
            collection(db, 'users', uid, 'periods', period.id, 'dailyLogs'),
            where('ownerId', '==', uid)
          )
        )
      : null;
    const existingLogIds = new Set(existingLogSnap?.docs.map((d) => d.id) || []);

    type BatchOp =
      | { kind: 'emp'; emp: EmployeeRecord }
      | { kind: 'log'; employeeId: string; days: Record<number, DailyAttendanceCell> };

    const allOps: BatchOp[] = employeesToWrite.map((emp) => ({ kind: 'emp', emp }));
    if (logsToWrite) {
      for (const l of logsToWrite) {
        allOps.push({ kind: 'log', employeeId: l.employeeId, days: l.days });
      }
    }

    const CHUNK = 8;
    const batches: Array<ReturnType<typeof writeBatch>> = [];
    for (let i = 0; i < allOps.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of allOps.slice(i, i + CHUNK)) {
        if (item.kind === 'emp') {
          const eid = safeId(item.emp.id, 'emp');
          const ref = doc(db, 'users', uid, 'periods', period.id, 'employees', eid);
          const fields = sanitizeEmployeeFields(uid, period.id, item.emp);
          if (existingEmpIds.has(eid)) {
            const { ownerId: _o, periodId: _p, id: _i, ...mutable } = fields;
            batch.update(ref, { ...mutable, updatedAt: serverTimestamp() });
          } else {
            batch.set(ref, {
              ...fields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          const eid = safeId(item.employeeId, 'emp');
          const ref = doc(db, 'users', uid, 'periods', period.id, 'dailyLogs', eid);
          const days = sanitizeDailyDaysMap(item.days);
          if (existingLogIds.has(eid)) {
            batch.update(ref, { days, updatedAt: serverTimestamp() });
          } else {
            batch.set(ref, {
              ownerId: uid,
              periodId: period.id,
              employeeId: eid,
              days,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      batches.push(batch);
    }
    for (let i = 0; i < batches.length; i += 6) {
      await Promise.all(batches.slice(i, i + 6).map((b) => b.commit()));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updatePeriodSignatoriesDoc(
  uid: string,
  period: PeriodReport,
  signatories: SignatoryConfig
): Promise<void> {
  await ensurePeriodInFirestore(uid, period);
  const path = `users/${uid}/periods/${period.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'periods', period.id), {
      signatories: sanitizeSignatories(signatories),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function savePaguSettingDoc(
  uid: string,
  actorLabel: string,
  monthlyPagu: number,
  yearlyPagu: number
): Promise<PaguAnggaranConfig> {
  const path = `users/${uid}/settings/pagu`;
  const ref = doc(db, 'users', uid, 'settings', 'pagu');
  const nextObj: PaguAnggaranConfig = {
    monthlyPagu: Math.max(0, Math.round(monthlyPagu)),
    yearlyPagu: Math.max(0, Math.round(yearlyPagu)),
    updatedAt: new Date().toISOString(),
    updatedBy: actorLabel.slice(0, 120),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        monthlyPagu: nextObj.monthlyPagu,
        yearlyPagu: nextObj.yearlyPagu,
        updatedBy: nextObj.updatedBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        monthlyPagu: nextObj.monthlyPagu,
        yearlyPagu: nextObj.yearlyPagu,
        updatedBy: nextObj.updatedBy,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return nextObj;
}

export async function saveDeadlineSettingDoc(
  uid: string,
  actorLabel: string,
  next: {
    deadlineDay: number;
    cycleMode: DeadlineConfig['cycleMode'];
    warningDays: number;
    cutoffTime: string;
    note: string;
  }
): Promise<DeadlineConfig> {
  const path = `users/${uid}/settings/deadline`;
  const ref = doc(db, 'users', uid, 'settings', 'deadline');
  const clean: DeadlineConfig = {
    deadlineDay: Math.max(1, Math.min(31, Math.round(next.deadlineDay))),
    cycleMode: next.cycleMode,
    warningDays: Math.max(0, Math.min(30, Math.round(next.warningDays))),
    cutoffTime: next.cutoffTime.slice(0, 5),
    note: next.note.trim().slice(0, 240) || 'Batas akhir pengajuan TPP bulanan',
    updatedAt: new Date().toISOString(),
    updatedBy: actorLabel.slice(0, 120),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        deadlineDay: clean.deadlineDay,
        cycleMode: clean.cycleMode,
        warningDays: clean.warningDays,
        cutoffTime: clean.cutoffTime,
        note: clean.note,
        updatedBy: clean.updatedBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        deadlineDay: clean.deadlineDay,
        cycleMode: clean.cycleMode,
        warningDays: clean.warningDays,
        cutoffTime: clean.cutoffTime,
        note: clean.note,
        updatedBy: clean.updatedBy,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return clean;
}

export async function appendAuditLogDoc(
  uid: string,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): Promise<AuditLogEntry> {
  const logId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timestamp = new Date().toISOString();
  const path = `users/${uid}/auditLogs/${logId}`;

  const docPayload: Record<string, unknown> = {
    ownerId: uid,
    id: logId,
    timestamp,
    actorRole: String(entry.actorRole || 'OPERATOR').slice(0, 60),
    actorName: String(entry.actorName || 'Operator').slice(0, 120),
    employeeName: String(entry.employeeName || 'Sistem').slice(0, 160),
    periodLabel: String(entry.periodLabel || '').slice(0, 60),
    action: entry.action,
    fieldSummary: String(entry.fieldSummary || '-').slice(0, 400),
    createdAt: serverTimestamp(),
  };

  if (entry.employeeId) {
    docPayload.employeeId = String(entry.employeeId).slice(0, 128);
  }
  if (entry.nip) {
    docPayload.nip = String(entry.nip).slice(0, 40);
  }

  try {
    await setDoc(doc(db, 'users', uid, 'auditLogs', logId), docPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    id: logId,
    timestamp,
    actorRole: entry.actorRole,
    actorName: entry.actorName,
    employeeId: entry.employeeId,
    employeeName: entry.employeeName,
    nip: entry.nip,
    periodLabel: entry.periodLabel,
    action: entry.action,
    fieldSummary: entry.fieldSummary,
  };
}

export function subscribeWorkspacePeriods(
  uid: string,
  onData: (periods: Array<Omit<PeriodReport, 'employees' | 'dailyLogs'>>) => void
): Unsubscribe {
  const path = `users/${uid}/periods`;
  const q = query(collection(db, 'users', uid, 'periods'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          bulan: Number(data.bulan || 1),
          tahun: Number(data.tahun || 2026),
          label: String(data.label || d.id),
          signatories: data.signatories as SignatoryConfig,
          updatedAt:
            typeof data.updatedAt?.toDate === 'function'
              ? data.updatedAt.toDate().toISOString()
              : new Date().toISOString(),
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribePeriodDetails(
  uid: string,
  periodId: string,
  onEmployees: (employees: EmployeeRecord[]) => void,
  onDailyLogs: (logs: Record<string, Record<number, DailyAttendanceCell>>) => void
): Unsubscribe {
  const empPath = `users/${uid}/periods/${periodId}/employees`;
  const logPath = `users/${uid}/periods/${periodId}/dailyLogs`;

  const unsubEmp = onSnapshot(
    query(
      collection(db, 'users', uid, 'periods', periodId, 'employees'),
      where('ownerId', '==', uid)
    ),
    (snapshot) => {
      if (snapshot.empty) return;
      const list: EmployeeRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            no: Number(data.no || 1),
            nama: String(data.nama || ''),
            nip: String(data.nip || ''),
            golongan: data.golongan,
            kategori: data.kategori,
            unit: data.unit,
            jabatan: String(data.jabatan || ''),
            kelasJabatan: Number(data.kelasJabatan || 5),
            tppDasar: Number(data.tppDasar || 0),
            skp: data.skp,
            penalties: data.penalties,
            tptgr: Number(data.tptgr || 0),
            ...(typeof data.pph21TarifOverride === 'number'
              ? { pph21TarifOverride: data.pph21TarifOverride }
              : {}),
            ...(data.plt ? { plt: data.plt } : {}),
            ...(typeof data.isJftMudaNonPenyetaraan === 'boolean'
              ? { isJftMudaNonPenyetaraan: data.isJftMudaNonPenyetaraan }
              : {}),
            ...(typeof data.isJftMadya === 'boolean' ? { isJftMadya: data.isJftMadya } : {}),
            ...(typeof data.isJftPbj === 'boolean' ? { isJftPbj: data.isJftPbj } : {}),
            ...(typeof data.catatan === 'string' ? { catatan: data.catatan } : {}),
          } as EmployeeRecord;
        })
        .sort((a, b) => a.no - b.no);
      onEmployees(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, empPath);
    }
  );

  const unsubLogs = onSnapshot(
    query(
      collection(db, 'users', uid, 'periods', periodId, 'dailyLogs'),
      where('ownerId', '==', uid)
    ),
    (snapshot) => {
      if (snapshot.empty) return;
      const map: Record<string, Record<number, DailyAttendanceCell>> = {};
      for (const d of snapshot.docs) {
        const data = d.data();
        const empId = String(data.employeeId || d.id);
        const rawDays = (data.days || {}) as Record<string, DailyAttendanceCell>;
        const dayMap: Record<number, DailyAttendanceCell> = {};
        for (const [k, cell] of Object.entries(rawDays)) {
          const dayNum = Number(cell?.day ?? k);
          if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 31) {
            dayMap[dayNum] = {
              day: dayNum,
              inTime: String(cell?.inTime || ''),
              outTime: String(cell?.outTime || ''),
            };
          }
        }
        map[empId] = dayMap;
      }
      onDailyLogs(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, logPath);
    }
  );

  return () => {
    unsubEmp();
    unsubLogs();
  };
}

export function subscribeWorkspaceSettings(
  uid: string,
  onPagu: (pagu: PaguAnggaranConfig) => void,
  onDeadline: (deadline: DeadlineConfig) => void
): Unsubscribe {
  const path = `users/${uid}/settings`;
  const q = query(collection(db, 'users', uid, 'settings'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      for (const d of snapshot.docs) {
        const data = d.data();
        const updatedIso =
          typeof data.updatedAt?.toDate === 'function'
            ? data.updatedAt.toDate().toISOString()
            : new Date().toISOString();
        if (d.id === 'pagu') {
          onPagu({
            monthlyPagu: Number(data.monthlyPagu ?? 360000000),
            yearlyPagu: Number(data.yearlyPagu ?? 4320000000),
            updatedAt: updatedIso,
            updatedBy: String(data.updatedBy || 'ADMIN BAGIAN UMUM'),
          });
        } else if (d.id === 'deadline') {
          onDeadline({
            deadlineDay: Number(data.deadlineDay ?? 30),
            cycleMode: data.cycleMode || 'NEXT_MONTH',
            warningDays: Number(data.warningDays ?? 5),
            cutoffTime: String(data.cutoffTime || '16:00'),
            note: String(data.note || ''),
            updatedAt: updatedIso,
            updatedBy: String(data.updatedBy || 'ADMIN BAGIAN UMUM'),
          });
        }
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAuditLogs(
  uid: string,
  onData: (logs: AuditLogEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/auditLogs`;
  const q = query(
    collection(db, 'users', uid, 'auditLogs'),
    where('ownerId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AuditLogEntry[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            timestamp: String(data.timestamp || new Date().toISOString()),
            actorRole: (data.actorRole || 'ADMIN BAGIAN UMUM') as AuditLogEntry['actorRole'],
            actorName: String(data.actorName || 'Operator'),
            employeeId: typeof data.employeeId === 'string' ? data.employeeId : undefined,
            employeeName: String(data.employeeName || ''),
            nip: typeof data.nip === 'string' ? data.nip : undefined,
            periodLabel: String(data.periodLabel || ''),
            action: data.action as AuditLogEntry['action'],
            fieldSummary: String(data.fieldSummary || ''),
          };
        })
        .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
