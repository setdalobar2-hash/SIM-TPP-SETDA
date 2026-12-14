import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth as getSecondaryAuth,
  sendEmailVerification,
  signOut as signOutSecondary,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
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
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AuditLogEntry,
  DailyAttendanceCell,
  DeadlineConfig,
  EmployeeRecord,
  PaguAnggaranConfig,
  PeriodReport,
  SignatoryConfig,
} from '../types/tpp';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';

export interface UserProfileContext {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'OPERATOR' | 'ADMIN BAGIAN UMUM';
}

export interface RegisteredFirebaseAdmin {
  uid: string;
  displayName: string;
  email: string;
  role: 'OPERATOR' | 'ADMIN BAGIAN UMUM';
  grantedBy?: string;
  createdAt: string;
  isCurrent: boolean;
  isPrimaryRoot?: boolean;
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
  return Math.min(31, Math.round(n));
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

const ALLOWED_SKP = new Set([
  'SANGAT BAIK',
  'BAIK',
  'BUTUH PERBAIKAN',
  'KURANG',
  'SANGAT KURANG',
  'BELUM DINILAI',
]);

function sanitizeSkp(val: unknown): EmployeeRecord['skp'] {
  const str = String(val || 'BAIK').trim().toUpperCase();
  return (ALLOWED_SKP.has(str) ? str : 'BAIK') as EmployeeRecord['skp'];
}

function sanitizeEmployeeFields(
  ownerId: string,
  periodId: string,
  emp: EmployeeRecord,
  forcedId?: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ownerId,
    periodId,
    id: forcedId || safeId(emp.id, 'emp'),
    no: Math.max(1, Math.min(5000, Math.round(Number(emp.no) || 1))),
    nama: String(emp.nama || 'Pegawai').trim().slice(0, 160) || 'Pegawai',
    nip: String(emp.nip || '').trim().slice(0, 40),
    golongan: String(emp.golongan || 'III/a').trim().slice(0, 20) || 'III/a',
    kategori: emp.kategori === 'CPNS' || emp.kategori === 'PPPK' ? emp.kategori : 'PNS',
    unit: String(emp.unit || 'Bagian Umum').trim().slice(0, 120) || 'Bagian Umum',
    jabatan: String(emp.jabatan || 'Staf').trim().slice(0, 200) || 'Staf',
    kelasJabatan: Math.max(1, Math.min(17, Math.round(Number(emp.kelasJabatan) || 5))),
    tppDasar: Math.max(0, Math.min(200_000_000, Number(emp.tppDasar) || 0)),
    skp: sanitizeSkp(emp.skp),
    penalties: sanitizePenalties(emp.penalties),
    tptgr: Math.max(0, Math.min(200_000_000, Number(emp.tptgr) || 0)),
  };

  if (typeof emp.pph21TarifOverride === 'number' && Number.isFinite(emp.pph21TarifOverride)) {
    payload.pph21TarifOverride = Math.max(0, Math.min(100, emp.pph21TarifOverride));
  }
  if (emp.plt) {
    payload.plt = {
      jabatanPlt: String(emp.plt.jabatanPlt || '').slice(0, 200),
      kelasPlt: Math.max(1, Math.min(17, Math.round(Number(emp.plt.kelasPlt) || 1))),
      tppPltDasar: Math.max(0, Math.min(200_000_000, Number(emp.plt.tppPltDasar) || 0)),
      skpPlt: sanitizeSkp(emp.plt.skpPlt),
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
    const dayNum = Math.max(1, Math.min(31, Math.round(Number(cell?.day ?? key) || 1)));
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

  if (isBootstrappedAdmin) {
    const adminDocPath = `admins/${uid}`;
    const adminRef = doc(db, 'admins', uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          grantedBy: uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn(`Non-fatal admin registry sync warning (${adminDocPath}):`, err);
    }
  }

  return {
    uid,
    displayName,
    email,
    photoURL,
    role: resolvedRole,
  };
}

export async function listRegisteredFirebaseAdmins(
  currentUser: UserProfileContext
): Promise<RegisteredFirebaseAdmin[]> {
  const results = new Map<string, RegisteredFirebaseAdmin>();

  results.set(currentUser.uid, {
    uid: currentUser.uid,
    displayName: currentUser.displayName,
    email: currentUser.email,
    role: currentUser.role,
    createdAt: new Date().toISOString(),
    isCurrent: true,
    isPrimaryRoot: currentUser.email.toLowerCase() === 'setdalobar2@gmail.com',
  });

  if (currentUser.role !== 'ADMIN BAGIAN UMUM') {
    return Array.from(results.values());
  }

  try {
    const adminsSnap = await getDocs(collection(db, 'admins'));
    await Promise.all(
      adminsSnap.docs.map(async (adminDoc) => {
        const targetUid = String(adminDoc.data()?.uid || adminDoc.id);
        if (!targetUid) return;
        const grantedBy =
          typeof adminDoc.data()?.grantedBy === 'string' ? adminDoc.data().grantedBy : undefined;
        const adminCreatedAt =
          typeof adminDoc.data()?.createdAt?.toDate === 'function'
            ? adminDoc.data().createdAt.toDate().toISOString()
            : new Date().toISOString();

        try {
          const [userSnap, privSnap] = await Promise.all([
            getDoc(doc(db, 'users', targetUid)),
            getDoc(doc(db, 'users', targetUid, 'private', 'info')).catch(() => null),
          ]);
          const uData = userSnap.exists() ? userSnap.data() : null;
          const pData = privSnap && privSnap.exists() ? privSnap.data() : null;
          const email =
            typeof pData?.email === 'string'
              ? pData.email
              : targetUid === currentUser.uid
                ? currentUser.email
                : '';
          results.set(targetUid, {
            uid: targetUid,
            displayName: String(
              uData?.displayName ||
                (email ? email.split('@')[0] : '') ||
                (targetUid === currentUser.uid ? currentUser.displayName : 'Admin Terdaftar')
            ),
            email,
            role:
              uData?.role === 'OPERATOR' || uData?.role === 'ADMIN BAGIAN UMUM'
                ? uData.role
                : 'ADMIN BAGIAN UMUM',
            grantedBy,
            createdAt:
              typeof uData?.createdAt?.toDate === 'function'
                ? uData.createdAt.toDate().toISOString()
                : adminCreatedAt,
            isCurrent: targetUid === currentUser.uid,
            isPrimaryRoot: email.toLowerCase() === 'setdalobar2@gmail.com',
          });
        } catch {
          results.set(targetUid, {
            uid: targetUid,
            displayName:
              targetUid === currentUser.uid ? currentUser.displayName : `Admin (${targetUid.slice(0, 8)})`,
            email: targetUid === currentUser.uid ? currentUser.email : '',
            role: 'ADMIN BAGIAN UMUM',
            grantedBy,
            createdAt: adminCreatedAt,
            isCurrent: targetUid === currentUser.uid,
          });
        }
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }

  return Array.from(results.values()).sort((a, b) =>
    a.isCurrent === b.isCurrent ? a.displayName.localeCompare(b.displayName) : a.isCurrent ? -1 : 1
  );
}

export async function registerFirebaseAdminAccount(
  currentUser: UserProfileContext,
  input: {
    displayName: string;
    email: string;
    password: string;
    role: 'ADMIN BAGIAN UMUM' | 'OPERATOR';
  }
): Promise<RegisteredFirebaseAdmin> {
  if (currentUser.role !== 'ADMIN BAGIAN UMUM') {
    throw new Error('Hanya ADMIN BAGIAN UMUM yang dapat mendaftarkan akun admin baru.');
  }

  const cleanEmail = input.email.trim().toLowerCase().slice(0, 200);
  const cleanName = input.displayName.trim().slice(0, 120) || cleanEmail.split('@')[0] || 'Admin Baru';
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Alamat email admin tidak valid.');
  }
  if (input.password.length < 6) {
    throw new Error('Kata sandi minimal 6 karakter.');
  }

  const secondaryApp = initializeApp(
    firebaseConfig,
    `siptpp-admin-reg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const secondaryAuth = getSecondaryAuth(secondaryApp);
  let newUid = '';

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, input.password);
    newUid = cred.user.uid;
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    await sendEmailVerification(cred.user).catch(() => {});
  } finally {
    await signOutSecondary(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }

  if (!newUid) {
    throw new Error('Gagal membuat akun autentikasi Firebase.');
  }

  const userPath = `users/${newUid}`;
  try {
    await setDoc(doc(db, 'users', newUid), {
      uid: newUid,
      displayName: cleanName,
      role: input.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, userPath);
  }

  const privatePath = `users/${newUid}/private/info`;
  try {
    await setDoc(doc(db, 'users', newUid, 'private', 'info'), {
      uid: newUid,
      email: cleanEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, privatePath);
  }

  if (input.role === 'ADMIN BAGIAN UMUM') {
    const adminPath = `admins/${newUid}`;
    try {
      await setDoc(doc(db, 'admins', newUid), {
        uid: newUid,
        grantedBy: currentUser.uid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, adminPath);
    }
  }

  return {
    uid: newUid,
    displayName: cleanName,
    email: cleanEmail,
    role: input.role,
    grantedBy: currentUser.uid,
    createdAt: new Date().toISOString(),
    isCurrent: false,
  };
}

export async function revokeFirebaseAdminAccount(
  currentUser: UserProfileContext,
  targetUid: string
): Promise<void> {
  if (currentUser.role !== 'ADMIN BAGIAN UMUM') {
    throw new Error('Hanya ADMIN BAGIAN UMUM yang dapat menghapus akses admin.');
  }
  if (targetUid === currentUser.uid) {
    throw new Error('Akun yang sedang aktif digunakan tidak dapat dihapus.');
  }
  const adminPath = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, adminPath);
  }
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
        employeeId: 'pem-2026-10-13',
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

const periodWriteQueues = new Map<string, Promise<unknown>>();
const activePeriodLockCounts = new Map<string, number>();

export function isPeriodPersisting(uid: string, periodId: string): boolean {
  const pid = safeId(periodId, 'period');
  return (activePeriodLockCounts.get(`${uid}:${pid}`) ?? 0) > 0;
}

async function runWithPeriodLock<T>(
  uid: string,
  periodId: string,
  task: () => Promise<T>
): Promise<T> {
  const pid = safeId(periodId, 'period');
  const lockKey = `${uid}:${pid}`;
  const prev = periodWriteQueues.get(lockKey) ?? Promise.resolve();
  activePeriodLockCounts.set(lockKey, (activePeriodLockCounts.get(lockKey) ?? 0) + 1);
  const next = prev.catch(() => undefined).then(task);
  periodWriteQueues.set(lockKey, next);
  try {
    return await next;
  } finally {
    const remaining = (activePeriodLockCounts.get(lockKey) ?? 1) - 1;
    if (remaining <= 0) {
      activePeriodLockCounts.delete(lockKey);
    } else {
      activePeriodLockCounts.set(lockKey, remaining);
    }
    if (periodWriteQueues.get(lockKey) === next) {
      periodWriteQueues.delete(lockKey);
    }
  }
}

async function ensureUserDocOnServer(uid: string): Promise<void> {
  const userRef = doc(db, 'users', uid);
  const userPath = `users/${uid}`;
  try {
    const userSnap = await getDocFromServer(userRef);
    if (!userSnap.exists()) {
      const current = auth.currentUser;
      const email = (current?.email || '').trim().slice(0, 200);
      const displayName =
        (current?.displayName || email.split('@')[0] || 'Operator Bagian Umum')
          .trim()
          .slice(0, 120);
      const isBootstrappedAdmin =
        email.toLowerCase() === 'setdalobar2@gmail.com' && Boolean(current?.emailVerified);
      await setDoc(userRef, {
        uid,
        displayName,
        ...(current?.photoURL ? { photoURL: current.photoURL.slice(0, 500) } : {}),
        role: isBootstrappedAdmin ? 'ADMIN BAGIAN UMUM' : 'OPERATOR',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await getDocFromServer(userRef);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

async function commitEmployeeWritesLocked(
  uid: string,
  pid: string,
  empEntries: Array<[string, EmployeeRecord]>,
  existingEmpIds: Set<string>
): Promise<void> {
  if (empEntries.length === 0) return;
  const CHUNK_SIZE = 10;
  for (let i = 0; i < empEntries.length; i += CHUNK_SIZE) {
    const chunk = empEntries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const [eid, emp] of chunk) {
      const empRef = doc(db, 'users', uid, 'periods', pid, 'employees', eid);
      const fields = sanitizeEmployeeFields(uid, pid, emp, eid);
      if (existingEmpIds.has(eid)) {
        const { ownerId: _o, periodId: _p, id: _i, ...mutable } = fields;
        batch.update(empRef, { ...mutable, updatedAt: serverTimestamp() });
      } else {
        batch.set(empRef, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch {
      // Fallback per-doc: create directly when not in existingEmpIds, or reconcile via server doc
      for (const [eid, emp] of chunk) {
        const empDocPath = `users/${uid}/periods/${pid}/employees/${eid}`;
        const empRef = doc(db, 'users', uid, 'periods', pid, 'employees', eid);
        const fields = sanitizeEmployeeFields(uid, pid, emp, eid);
        let stepOp: OperationType = OperationType.WRITE;

        try {
          if (!existingEmpIds.has(eid)) {
            stepOp = OperationType.CREATE;
            try {
              await setDoc(empRef, {
                ...fields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              continue;
            } catch (createErr) {
              // Check whether an unindexed/orphan doc already occupies this ID
              let snapExists = false;
              try {
                const snap = await getDocFromServer(empRef);
                snapExists = snap.exists();
              } catch {
                // Keep original createErr below if get also fails or doc doesn't exist
              }
              if (!snapExists) {
                throw createErr;
              }
              stepOp = OperationType.DELETE;
              await deleteDoc(empRef);
              stepOp = OperationType.CREATE;
              await setDoc(empRef, {
                ...fields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              continue;
            }
          }

          stepOp = OperationType.GET;
          const snap = await getDocFromServer(empRef);
          if (snap.exists()) {
            const existingData = snap.data();
            const hasCoreIntegrity =
              existingData?.ownerId === uid &&
              existingData?.periodId === pid &&
              existingData?.id === eid &&
              Boolean(existingData?.createdAt);
            if (hasCoreIntegrity) {
              try {
                stepOp = OperationType.UPDATE;
                const { ownerId: _o, periodId: _p, id: _i, ...mutable } = fields;
                await updateDoc(empRef, { ...mutable, updatedAt: serverTimestamp() });
                continue;
              } catch {
                // Legacy/extra fields on existing doc can violate strict hasOnly() rules on merge update;
                // replace cleanly via delete + set below.
              }
            }
            stepOp = OperationType.DELETE;
            await deleteDoc(empRef);
          }
          stepOp = OperationType.CREATE;
          await setDoc(empRef, {
            ...fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (docErr) {
          let diag = '';
          try {
            const pSnap = await getDocFromServer(doc(db, 'users', uid, 'periods', pid));
            const pData = pSnap.exists() ? pSnap.data() : null;
            let empGetState = 'unknown';
            try {
              const eSnap = await getDocFromServer(empRef);
              empGetState = `ok(exists=${eSnap.exists()})`;
            } catch (gErr) {
              empGetState = `err(${gErr instanceof Error ? gErr.message : String(gErr)})`;
            }
            let paguState = 'unknown';
            try {
              const paguSnap = await getDocFromServer(doc(db, 'users', uid, 'settings', 'pagu'));
              paguState = String(paguSnap.exists());
            } catch (pErr) {
              paguState = `err(${pErr instanceof Error ? pErr.message : String(pErr)})`;
            }
            let octEmpState = 'unknown';
            try {
              const octSnap = await getDocsFromServer(
                query(collection(db, 'users', uid, 'periods', '2026-10', 'employees'), where('ownerId', '==', uid), limit(1))
              );
              octEmpState = String(octSnap.size);
            } catch (oErr) {
              octEmpState = `err(${oErr instanceof Error ? oErr.message : String(oErr)})`;
            }
            let audState = 'unknown';
            try {
              const audSnap = await getDocsFromServer(
                query(collection(db, 'users', uid, 'auditLogs'), where('ownerId', '==', uid), limit(1))
              );
              audState = String(audSnap.size);
            } catch (aErr) {
              audState = `err(${aErr instanceof Error ? aErr.message : String(aErr)})`;
            }
            const pKeys = pData ? Object.keys(pData).join(',') : 'none';
            const sigKeys = pData?.signatories && typeof pData.signatories === 'object' ? Object.keys(pData.signatories as object).join(',') : 'none';
            diag = ` [diag parentExists=${pSnap.exists()} parentOwnerMatch=${pData?.ownerId === uid} empGet=${empGetState} pagu=${paguState} octEmp=${octEmpState} aud=${audState} pKeys=${pKeys} sigKeys=${sigKeys} fields=${JSON.stringify(fields)}]`;
          } catch {
            // ignore diagnostic fetch errors
          }
          const rawErrMsg = docErr instanceof Error ? docErr.message : String(docErr);
          handleFirestoreError(new Error(`${rawErrMsg}${diag}`), stepOp, empDocPath);
        }
      }
    }
  }
}

async function commitDailyLogWritesLocked(
  uid: string,
  pid: string,
  logEntries: Array<[string, Record<number, DailyAttendanceCell>]>,
  existingLogIds: Set<string>
): Promise<void> {
  if (logEntries.length === 0) return;
  const CHUNK_SIZE = 10;
  for (let i = 0; i < logEntries.length; i += CHUNK_SIZE) {
    const chunk = logEntries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const [eid, daysMap] of chunk) {
      const logRef = doc(db, 'users', uid, 'periods', pid, 'dailyLogs', eid);
      const days = sanitizeDailyDaysMap(daysMap);
      if (existingLogIds.has(eid)) {
        batch.update(logRef, { days, updatedAt: serverTimestamp() });
      } else {
        batch.set(logRef, {
          ownerId: uid,
          periodId: pid,
          employeeId: eid,
          days,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch {
      for (const [eid, daysMap] of chunk) {
        const logDocPath = `users/${uid}/periods/${pid}/dailyLogs/${eid}`;
        const logRef = doc(db, 'users', uid, 'periods', pid, 'dailyLogs', eid);
        const days = sanitizeDailyDaysMap(daysMap);
        let stepOp: OperationType = OperationType.WRITE;

        try {
          if (!existingLogIds.has(eid)) {
            stepOp = OperationType.CREATE;
            try {
              await setDoc(logRef, {
                ownerId: uid,
                periodId: pid,
                employeeId: eid,
                days,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              continue;
            } catch (createErr) {
              let snapExists = false;
              try {
                const snap = await getDocFromServer(logRef);
                snapExists = snap.exists();
              } catch {
                // Keep original createErr
              }
              if (!snapExists) {
                throw createErr;
              }
              stepOp = OperationType.DELETE;
              await deleteDoc(logRef);
              stepOp = OperationType.CREATE;
              await setDoc(logRef, {
                ownerId: uid,
                periodId: pid,
                employeeId: eid,
                days,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              continue;
            }
          }

          stepOp = OperationType.GET;
          const snap = await getDocFromServer(logRef);
          if (snap.exists()) {
            const existingData = snap.data();
            const hasCoreIntegrity =
              existingData?.ownerId === uid &&
              existingData?.periodId === pid &&
              existingData?.employeeId === eid &&
              Boolean(existingData?.createdAt);
            if (hasCoreIntegrity) {
              try {
                stepOp = OperationType.UPDATE;
                await updateDoc(logRef, { days, updatedAt: serverTimestamp() });
                continue;
              } catch {
                // Replace malformed legacy log doc cleanly below
              }
            }
            stepOp = OperationType.DELETE;
            await deleteDoc(logRef);
          }
          stepOp = OperationType.CREATE;
          await setDoc(logRef, {
            ownerId: uid,
            periodId: pid,
            employeeId: eid,
            days,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (docErr) {
          handleFirestoreError(docErr, stepOp, logDocPath);
        }
      }
    }
  }
}

async function executePersistFullPeriodLocked(
  uid: string,
  period: PeriodReport,
  pruneRemovedDocs = false
): Promise<void> {
  const pid = safeId(period.id, 'period');
  const periodPath = `users/${uid}/periods/${pid}`;
  const periodRef = doc(db, 'users', uid, 'periods', pid);
  const cleanSignatories = sanitizeSignatories(period.signatories);
  const cleanLabel = String(period.label || pid).trim().slice(0, 60) || pid;

  try {
    const existingPeriodSnap = await getDocFromServer(periodRef);
    if (!existingPeriodSnap.exists()) {
      await ensureUserDocOnServer(uid);
      await setDoc(periodRef, {
        ownerId: uid,
        id: pid,
        bulan: Math.max(1, Math.min(12, Math.round(period.bulan))),
        tahun: Math.max(2020, Math.min(2100, Math.round(period.tahun))),
        label: cleanLabel,
        signatories: cleanSignatories,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await getDocFromServer(periodRef);
    } else {
      const existingMeta = existingPeriodSnap.data();
      const allowedTopKeys = new Set([
        'ownerId',
        'id',
        'bulan',
        'tahun',
        'label',
        'signatories',
        'createdAt',
        'updatedAt',
      ]);
      const allowedSigKeys = new Set([
        'kota',
        'tanggalSurat',
        'sekdaNama',
        'sekdaNip',
        'sekdaJabatan',
        'bkpsdmNama',
        'bkpsdmNip',
        'bkpsdmJabatan',
        'verifikatorNama',
        'verifikatorNip',
        'statusValidasiBkpsdm',
      ]);
      const metaKeys = existingMeta ? Object.keys(existingMeta) : [];
      const sigObj =
        existingMeta?.signatories && typeof existingMeta.signatories === 'object'
          ? (existingMeta.signatories as Record<string, unknown>)
          : null;
      const sigKeys = sigObj ? Object.keys(sigObj) : [];
      const hasValidHeaderShape =
        existingMeta?.ownerId === uid &&
        existingMeta?.id === pid &&
        Boolean(existingMeta?.createdAt) &&
        Boolean(existingMeta?.updatedAt) &&
        metaKeys.length === allowedTopKeys.size &&
        metaKeys.every((k) => allowedTopKeys.has(k)) &&
        sigKeys.length === allowedSigKeys.size &&
        sigKeys.every((k) => allowedSigKeys.has(k));

      if (!hasValidHeaderShape) {
        await deleteDoc(periodRef);
        await ensureUserDocOnServer(uid);
        await setDoc(periodRef, {
          ownerId: uid,
          id: pid,
          bulan: Math.max(1, Math.min(12, Math.round(period.bulan))),
          tahun: Math.max(2020, Math.min(2100, Math.round(period.tahun))),
          label: cleanLabel,
          signatories: cleanSignatories,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await getDocFromServer(periodRef);
      } else {
        const metadataChanged =
          existingMeta?.label !== cleanLabel ||
          JSON.stringify(existingMeta?.signatories || {}) !== JSON.stringify(cleanSignatories);
        if (metadataChanged) {
          await updateDoc(periodRef, {
            label: cleanLabel,
            signatories: cleanSignatories,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, periodPath);
  }

  const empColPath = `users/${uid}/periods/${pid}/employees`;
  const logColPath = `users/${uid}/periods/${pid}/dailyLogs`;
  const existingEmpIds = new Set<string>();
  const existingLogIds = new Set<string>();

  try {
    const existingEmpSnap = await getDocsFromServer(
      query(collection(db, 'users', uid, 'periods', pid, 'employees'), where('ownerId', '==', uid))
    );
    for (const d of existingEmpSnap.docs) existingEmpIds.add(d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, empColPath);
  }

  try {
    const existingLogSnap = await getDocsFromServer(
      query(collection(db, 'users', uid, 'periods', pid, 'dailyLogs'), where('ownerId', '==', uid))
    );
    for (const d of existingLogSnap.docs) existingLogIds.add(d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, logColPath);
  }

  // Deduplicate employees & daily logs by sanitized doc ID so no doc ref is written twice
  const uniqueEmployees = new Map<string, EmployeeRecord>();
  const uniqueLogs = new Map<string, Record<number, DailyAttendanceCell>>();
  for (const emp of period.employees) {
    const eid = safeId(emp.id, 'emp');
    if (!uniqueEmployees.has(eid)) {
      uniqueEmployees.set(eid, emp);
    }
    const logs = period.dailyLogs?.[emp.id];
    if (logs && Object.keys(logs).length > 0 && !uniqueLogs.has(eid)) {
      uniqueLogs.set(eid, logs);
    }
  }

  if (pruneRemovedDocs) {
    const staleEmpIds = Array.from(existingEmpIds).filter((id) => !uniqueEmployees.has(id));
    const staleLogIds = Array.from(existingLogIds).filter((id) => !uniqueEmployees.has(id));
    const CHUNK_SIZE = 5;

    for (let i = 0; i < staleEmpIds.length; i += CHUNK_SIZE) {
      const chunk = staleEmpIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const eid of chunk) {
        batch.delete(doc(db, 'users', uid, 'periods', pid, 'employees', eid));
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, empColPath);
      }
      for (const eid of chunk) existingEmpIds.delete(eid);
    }

    for (let i = 0; i < staleLogIds.length; i += CHUNK_SIZE) {
      const chunk = staleLogIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const eid of chunk) {
        batch.delete(doc(db, 'users', uid, 'periods', pid, 'dailyLogs', eid));
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, logColPath);
      }
      for (const eid of chunk) existingLogIds.delete(eid);
    }
  }

  await commitEmployeeWritesLocked(uid, pid, Array.from(uniqueEmployees.entries()), existingEmpIds);
  await commitDailyLogWritesLocked(uid, pid, Array.from(uniqueLogs.entries()), existingLogIds);
}

async function ensurePeriodExistsLocked(uid: string, period: PeriodReport): Promise<void> {
  const pid = safeId(period.id, 'period');
  const path = `users/${uid}/periods/${pid}`;
  let snapValid = false;
  try {
    const snap = await getDocFromServer(doc(db, 'users', uid, 'periods', pid));
    const data = snap.exists() ? snap.data() : null;
    snapValid =
      snap.exists() &&
      data?.ownerId === uid &&
      data?.id === pid &&
      Boolean(data?.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
  if (!snapValid) {
    await executePersistFullPeriodLocked(uid, period);
  }
}

export async function persistFullPeriodToFirestore(
  uid: string,
  period: PeriodReport
): Promise<void> {
  await runWithPeriodLock(uid, period.id, () => executePersistFullPeriodLocked(uid, period, false));
}

export async function replacePeriodRosterInFirestore(
  uid: string,
  period: PeriodReport
): Promise<void> {
  await runWithPeriodLock(uid, period.id, () => executePersistFullPeriodLocked(uid, period, true));
}

export async function ensurePeriodInFirestore(
  uid: string,
  period: PeriodReport
): Promise<void> {
  await runWithPeriodLock(uid, period.id, () => ensurePeriodExistsLocked(uid, period));
}

export async function upsertEmployeeDoc(
  uid: string,
  period: PeriodReport,
  emp: EmployeeRecord,
  dailyDays?: Record<number, DailyAttendanceCell>
): Promise<void> {
  await runWithPeriodLock(uid, period.id, async () => {
    await ensurePeriodExistsLocked(uid, period);
    const pid = safeId(period.id, 'period');
    const eid = safeId(emp.id, 'emp');
    const empPath = `users/${uid}/periods/${pid}/employees/${eid}`;
    const empRef = doc(db, 'users', uid, 'periods', pid, 'employees', eid);

    try {
      const snap = await getDocFromServer(empRef);
      const fields = sanitizeEmployeeFields(uid, pid, emp, eid);
      if (!snap.exists()) {
        await setDoc(empRef, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingData = snap.data();
        const hasCoreIntegrity =
          existingData?.ownerId === uid &&
          existingData?.periodId === pid &&
          existingData?.id === eid &&
          Boolean(existingData?.createdAt);
        let updated = false;
        if (hasCoreIntegrity) {
          try {
            const { ownerId: _o, periodId: _p, id: _i, ...mutableFields } = fields;
            await updateDoc(empRef, {
              ...mutableFields,
              updatedAt: serverTimestamp(),
            });
            updated = true;
          } catch {
            // Fall through to clean delete + recreate for legacy/schema-mismatched docs
          }
        }
        if (!updated) {
          await deleteDoc(empRef);
          await setDoc(empRef, {
            ...fields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, empPath);
    }

    if (dailyDays) {
      const logPath = `users/${uid}/periods/${pid}/dailyLogs/${eid}`;
      const logRef = doc(db, 'users', uid, 'periods', pid, 'dailyLogs', eid);
      try {
        const snap = await getDocFromServer(logRef);
        const days = sanitizeDailyDaysMap(dailyDays);
        if (!snap.exists()) {
          await setDoc(logRef, {
            ownerId: uid,
            periodId: pid,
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
  });
}

export async function deleteEmployeeDoc(
  uid: string,
  periodId: string,
  employeeId: string
): Promise<void> {
  await runWithPeriodLock(uid, periodId, async () => {
    const pid = safeId(periodId, 'period');
    const eid = safeId(employeeId, 'emp');
    const empPath = `users/${uid}/periods/${pid}/employees/${eid}`;
    try {
      const empRef = doc(db, 'users', uid, 'periods', pid, 'employees', eid);
      const snap = await getDocFromServer(empRef);
      if (snap.exists()) {
        await deleteDoc(empRef);
      }
      const logRef = doc(db, 'users', uid, 'periods', pid, 'dailyLogs', eid);
      const logSnap = await getDocFromServer(logRef);
      if (logSnap.exists()) {
        await deleteDoc(logRef);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, empPath);
    }
  });
}

export async function upsertDailyLogDoc(
  uid: string,
  period: PeriodReport,
  employeeId: string,
  daysMap: Record<number, DailyAttendanceCell>
): Promise<void> {
  await runWithPeriodLock(uid, period.id, async () => {
    await ensurePeriodExistsLocked(uid, period);
    const pid = safeId(period.id, 'period');
    const eid = safeId(employeeId, 'emp');
    const logPath = `users/${uid}/periods/${pid}/dailyLogs/${eid}`;
    const logRef = doc(db, 'users', uid, 'periods', pid, 'dailyLogs', eid);

    try {
      const snap = await getDocFromServer(logRef);
      const days = sanitizeDailyDaysMap(daysMap);
      if (!snap.exists()) {
        await setDoc(logRef, {
          ownerId: uid,
          periodId: pid,
          employeeId: eid,
          days,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingData = snap.data();
        const hasCoreIntegrity =
          existingData?.ownerId === uid &&
          existingData?.periodId === pid &&
          existingData?.employeeId === eid &&
          Boolean(existingData?.createdAt);
        let updated = false;
        if (hasCoreIntegrity) {
          try {
            await updateDoc(logRef, {
              days,
              updatedAt: serverTimestamp(),
            });
            updated = true;
          } catch {
            // Fall through to clean delete + recreate for legacy/schema-mismatched docs
          }
        }
        if (!updated) {
          await deleteDoc(logRef);
          await setDoc(logRef, {
            ownerId: uid,
            periodId: pid,
            employeeId: eid,
            days,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, logPath);
    }
  });
}

export async function batchUpdatePeriodEmployeesAndLogs(
  uid: string,
  period: PeriodReport,
  employeesToWrite: EmployeeRecord[],
  logsToWrite?: Array<{ employeeId: string; days: Record<number, DailyAttendanceCell> }>
): Promise<void> {
  await runWithPeriodLock(uid, period.id, async () => {
    await ensurePeriodExistsLocked(uid, period);
    const pid = safeId(period.id, 'period');
    const empColPath = `users/${uid}/periods/${pid}/employees`;
    const logColPath = `users/${uid}/periods/${pid}/dailyLogs`;

    const existingEmpIds = new Set<string>();
    if (employeesToWrite.length > 0) {
      try {
        const existingEmpSnap = await getDocsFromServer(
          query(collection(db, 'users', uid, 'periods', pid, 'employees'), where('ownerId', '==', uid))
        );
        for (const d of existingEmpSnap.docs) existingEmpIds.add(d.id);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, empColPath);
      }
    }

    const existingLogIds = new Set<string>();
    if (logsToWrite && logsToWrite.length > 0) {
      try {
        const existingLogSnap = await getDocsFromServer(
          query(collection(db, 'users', uid, 'periods', pid, 'dailyLogs'), where('ownerId', '==', uid))
        );
        for (const d of existingLogSnap.docs) existingLogIds.add(d.id);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, logColPath);
      }
    }

    const uniqueEmpMap = new Map<string, EmployeeRecord>();
    for (const emp of employeesToWrite) {
      uniqueEmpMap.set(safeId(emp.id, 'emp'), emp);
    }
    const uniqueLogMap = new Map<string, Record<number, DailyAttendanceCell>>();
    if (logsToWrite) {
      for (const l of logsToWrite) {
        uniqueLogMap.set(safeId(l.employeeId, 'emp'), l.days);
      }
    }

    await commitEmployeeWritesLocked(uid, pid, Array.from(uniqueEmpMap.entries()), existingEmpIds);
    await commitDailyLogWritesLocked(uid, pid, Array.from(uniqueLogMap.entries()), existingLogIds);
  });
}

export async function updatePeriodSignatoriesDoc(
  uid: string,
  period: PeriodReport,
  signatories: SignatoryConfig
): Promise<void> {
  await runWithPeriodLock(uid, period.id, async () => {
    await ensurePeriodExistsLocked(uid, period);
    const pid = safeId(period.id, 'period');
    const path = `users/${uid}/periods/${pid}`;
    try {
      await updateDoc(doc(db, 'users', uid, 'periods', pid), {
        signatories: sanitizeSignatories(signatories),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  });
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
  const rawCutoff = String(next.cutoffTime || '').trim().slice(0, 5);
  const safeCutoff = /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(rawCutoff) ? rawCutoff : '16:00';
  const clean: DeadlineConfig = {
    deadlineDay: Math.max(1, Math.min(31, Math.round(next.deadlineDay))),
    cycleMode: next.cycleMode,
    warningDays: Math.max(0, Math.min(30, Math.round(next.warningDays))),
    cutoffTime: safeCutoff,
    note: next.note.trim().slice(0, 240) || 'Batas akhir pengajuan TPP bulanan',
    updatedAt: new Date().toISOString(),
    updatedBy: actorLabel.trim().slice(0, 120) || 'Operator Bagian Umum',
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
    actorRole: String(entry.actorRole || 'OPERATOR').trim().slice(0, 60) || 'OPERATOR',
    actorName: String(entry.actorName || 'Operator').trim().slice(0, 120) || 'Operator',
    employeeName: String(entry.employeeName || 'Sistem').trim().slice(0, 160) || 'Sistem',
    periodLabel: String(entry.periodLabel || 'Periode').trim().slice(0, 60) || 'Periode',
    action: entry.action,
    fieldSummary: String(entry.fieldSummary || '-').trim().slice(0, 400) || '-',
    createdAt: serverTimestamp(),
  };

  if (entry.employeeId && entry.employeeId.trim().length > 0) {
    docPayload.employeeId = String(entry.employeeId).trim().slice(0, 128);
  }
  if (entry.nip && entry.nip.trim().length > 0) {
    docPayload.nip = String(entry.nip).trim().slice(0, 40);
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
  onData: (periods: Array<Omit<PeriodReport, 'employees' | 'dailyLogs'>>) => void,
  onError?: (err: unknown) => void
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
      console.warn(`Firestore listener warning (${path}):`, error);
      onError?.(error);
    }
  );
}

export function subscribePeriodDetails(
  uid: string,
  periodId: string,
  onEmployees: (employees: EmployeeRecord[]) => void,
  onDailyLogs: (logs: Record<string, Record<number, DailyAttendanceCell>>) => void,
  onCloudSynced?: (hasEmployees: boolean) => void
): Unsubscribe {
  const empPath = `users/${uid}/periods/${periodId}/employees`;
  const logPath = `users/${uid}/periods/${periodId}/dailyLogs`;

  const unsubEmp = onSnapshot(
    query(
      collection(db, 'users', uid, 'periods', periodId, 'employees'),
      where('ownerId', '==', uid)
    ),
    (snapshot) => {
      if (snapshot.empty) {
        onCloudSynced?.(false);
        return;
      }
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
      onCloudSynced?.(true);
    },
    (error) => {
      console.warn(`Firestore listener warning (${empPath}):`, error);
      onCloudSynced?.(false);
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
      console.warn(`Firestore listener warning (${logPath}):`, error);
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
      console.warn(`Firestore listener warning (${path}):`, error);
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
      console.warn(`Firestore listener warning (${path}):`, error);
    }
  );
}
