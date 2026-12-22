import { EmployeeCategory, Golongan, JabatanCategory, SetdaUnit, SkpPredicate } from '../types/tpp';

export interface SkTppRule {
  id: string;
  kelompok: 'Pimpinan & Administrasi Setda' | 'JFT Sekretariat Daerah' | 'CPNS' | 'PPPK';
  kelasJabatan: number;
  jabatanPattern: string;
  besaranTpp: number;
  keterangan: string;
}

export const SK_BESARAN_TPP_SETDA: SkTppRule[] = [
  // 1.A Jabatan Pimpinan Tinggi Pratama, Administrasi & Penyetaraan Setda
  {
    id: 'setda-15',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 15,
    jabatanPattern: 'Sekretaris Daerah',
    besaranTpp: 25000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 1',
  },
  {
    id: 'setda-14',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 14,
    jabatanPattern: 'Asisten',
    besaranTpp: 16000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 2',
  },
  {
    id: 'setda-13',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 13,
    jabatanPattern: 'Staf Ahli',
    besaranTpp: 7750000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 3',
  },
  {
    id: 'setda-12',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 12,
    jabatanPattern: 'Kepala Bagian',
    besaranTpp: 7000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 4',
  },
  {
    id: 'setda-9',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 9,
    jabatanPattern: 'Kepala Subbagian / JF Muda Hasil Penyetaraan (Eselon IV)',
    besaranTpp: 3000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 5',
  },
  {
    id: 'setda-7',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 7,
    jabatanPattern: 'Pelaksana (Kelas 7)',
    besaranTpp: 1750000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 6',
  },
  {
    id: 'setda-6',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 6,
    jabatanPattern: 'Pelaksana (Kelas 6)',
    besaranTpp: 1500000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 7',
  },
  {
    id: 'setda-5',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 5,
    jabatanPattern: 'Pelaksana (Kelas 5)',
    besaranTpp: 1300000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 8',
  },
  {
    id: 'setda-3',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 3,
    jabatanPattern: 'Pelaksana (Kelas 3)',
    besaranTpp: 1250000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 9',
  },
  {
    id: 'setda-1',
    kelompok: 'Pimpinan & Administrasi Setda',
    kelasJabatan: 1,
    jabatanPattern: 'Pelaksana (Kelas 1)',
    besaranTpp: 1200000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.A No. 10',
  },

  // 1.B Jabatan Fungsional Tertentu (JFT) Setda
  {
    id: 'jft-12',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 12,
    jabatanPattern: 'JFT Analis Kebijakan Madya',
    besaranTpp: 3900000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 1',
  },
  {
    id: 'jft-9-pbj',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 9,
    jabatanPattern: 'JFT Muda Pengadaan Barang/Jasa pada Bagian PBJ',
    besaranTpp: 3000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 2',
  },
  {
    id: 'jft-9',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 9,
    jabatanPattern: 'JFT Muda (Non-Penyetaraan / Non-PBJ)',
    besaranTpp: 2000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 3',
  },
  {
    id: 'jft-8-pbj',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 8,
    jabatanPattern: 'JFT Pertama/Penyelia pada Bagian PBJ',
    besaranTpp: 2500000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 4',
  },
  {
    id: 'jft-8',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 8,
    jabatanPattern: 'JFT Pertama/Penyelia',
    besaranTpp: 1850000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 5',
  },
  {
    id: 'jft-7',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 7,
    jabatanPattern: 'JFT Pelaksana Lanjutan/Mahir',
    besaranTpp: 1750000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 6',
  },
  {
    id: 'jft-6',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 6,
    jabatanPattern: 'JFT Pelaksana/Terampil',
    besaranTpp: 1500000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 7',
  },
  {
    id: 'jft-5',
    kelompok: 'JFT Sekretariat Daerah',
    kelasJabatan: 5,
    jabatanPattern: 'JFT Pelaksana Pemula/Pemula',
    besaranTpp: 1300000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 1.B No. 8',
  },

  // 8. CPNS
  {
    id: 'cpns-all',
    kelompok: 'CPNS',
    kelasJabatan: 0,
    jabatanPattern: 'CPNS (Semua Jabatan dan Kelas Jabatan)',
    besaranTpp: 625000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 8',
  },

  // 9. PPPK
  {
    id: 'pppk-9',
    kelompok: 'PPPK',
    kelasJabatan: 9,
    jabatanPattern: 'PPPK Kelas Jabatan 9',
    besaranTpp: 1000000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 9 No. 1',
  },
  {
    id: 'pppk-8',
    kelompok: 'PPPK',
    kelasJabatan: 8,
    jabatanPattern: 'PPPK Kelas Jabatan 8',
    besaranTpp: 750000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 9 No. 2',
  },
  {
    id: 'pppk-7',
    kelompok: 'PPPK',
    kelasJabatan: 7,
    jabatanPattern: 'PPPK Kelas Jabatan 7',
    besaranTpp: 725000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 9 No. 3',
  },
  {
    id: 'pppk-6',
    kelompok: 'PPPK',
    kelasJabatan: 6,
    jabatanPattern: 'PPPK Kelas Jabatan 6',
    besaranTpp: 700000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 9 No. 4',
  },
  {
    id: 'pppk-5',
    kelompok: 'PPPK',
    kelasJabatan: 5,
    jabatanPattern: 'PPPK Kelas Jabatan 5',
    besaranTpp: 700000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 9 No. 5',
  },
  {
    id: 'pppk-4',
    kelompok: 'PPPK',
    kelasJabatan: 4,
    jabatanPattern: 'PPPK Kelas Jabatan 4',
    besaranTpp: 700000,
    keterangan: 'SK Bupati 100.3.3.2/348/BPKAD/2025 Bag. 9 No. 6',
  },
];

export interface DisciplineRateRule {
  key: string;
  code: string;
  label: string;
  ratePercent: number;
  basis: '40%' | '100%';
  per: 'hari' | 'bulan';
  pasalRef: string;
  buktiDukung: string;
}

export const PERBUP_98_DISCIPLINE_RATES: DisciplineRateRule[] = [
  { key: 'tmkLebih12', code: '>12', label: 'TMK Alasan Sah > 12 Hari / Tahun', ratePercent: 3, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 2', buktiDukung: 'Absensi / Form Cuti' },
  { key: 'tk', code: 'TK', label: 'Tidak Masuk Kerja Tanpa Alasan Sah', ratePercent: 5, basis: '100%', per: 'hari', pasalRef: 'Lampiran IV No. 3', buktiDukung: 'Rekap Absensi' },
  { key: 'tmkc', code: 'TMKC', label: 'TMK Sebelum/Sesudah Cuti Bersama & Libur Nasional', ratePercent: 5, basis: '100%', per: 'hari', pasalRef: 'Lampiran IV No. 4', buktiDukung: 'Rekap Absensi' },
  { key: 'apel', code: 'APEL', label: 'Tidak Mengikuti Apel Pagi (Okt 2026: 0,75%; Nov 2026+: 0,50% dari 40%; Jam Masuk SE: 07:46 WITA)', ratePercent: 0.5, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 5', buktiDukung: 'Presensi Elektronik' },
  { key: 'tl1', code: 'TL1', label: 'Terlambat Datang 07:47–08:00 WITA (Jam Masuk 07:46 WITA; tepat waktu ≤ 07:46)', ratePercent: 0.25, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 6', buktiDukung: 'Presensi Elektronik' },
  { key: 'tl2', code: 'TL2', label: 'Terlambat Datang 08.01–08.30 WITA', ratePercent: 1, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 7', buktiDukung: 'Presensi Elektronik' },
  { key: 'tl3', code: 'TL3', label: 'Terlambat Datang 08.31–09.00 WITA', ratePercent: 1.25, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 8', buktiDukung: 'Presensi Elektronik' },
  { key: 'tl4', code: 'TL4', label: 'Terlambat Datang 09.01–10.00 WITA', ratePercent: 1.5, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 9', buktiDukung: 'Presensi Elektronik' },
  { key: 'tl5', code: 'TL5', label: 'Terlambat Datang 10.01–12.00 WITA', ratePercent: 2, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 10', buktiDukung: 'Presensi Elektronik' },
  { key: 'tl6', code: 'TL6', label: 'Terlambat Datang >= 12.01 WITA', ratePercent: 3, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 11', buktiDukung: 'Presensi Elektronik' },
  { key: 'tu', code: 'TU', label: 'Tidak Mengikuti Upacara Paripurna / Hari Besar', ratePercent: 2, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 12', buktiDukung: 'Daftar Hadir Upacara' },
  { key: 'p1', code: 'P1', label: 'PSW1 <= 30 Mnt (Sen–Kam 15.45–16.14 / Jum 16.15–16.44)', ratePercent: 0.5, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 13', buktiDukung: 'Presensi Elektronik' },
  { key: 'p2', code: 'P2', label: 'PSW2 31–60 Mnt (Sen–Kam 15.15–15.44 / Jum 15.45–16.14)', ratePercent: 1, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 14', buktiDukung: 'Presensi Elektronik' },
  { key: 'p3', code: 'P3', label: 'PSW3 61–90 Mnt (Sen–Kam 14.45–15.14 / Jum 15.15–15.44)', ratePercent: 1.25, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 15', buktiDukung: 'Presensi Elektronik' },
  { key: 'p4', code: 'P4', label: 'PSW4 > 90 Mnt (Sen–Kam < 14.45 / Jum < 15.15)', ratePercent: 1.5, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 17', buktiDukung: 'Presensi Elektronik' },
  { key: 'none', code: 'NONE', label: 'Tidak Absen Pulang Tanpa Alasan Sah', ratePercent: 5, basis: '40%', per: 'hari', pasalRef: 'Lampiran IV No. 18', buktiDukung: 'Presensi Elektronik' },
  { key: 'lhk', code: 'LHK', label: 'Belum Menyampaikan LHKPN / LHKASN (> 31 Maret)', ratePercent: 10, basis: '40%', per: 'bulan', pasalRef: 'Lampiran IV No. 19', buktiDukung: 'Form LHKPN' },
  { key: 'srt', code: 'SRT', label: 'Tidak Melaksanakan Sertijab (> 10 Hari SK)', ratePercent: 10, basis: '40%', per: 'bulan', pasalRef: 'Lampiran IV No. 20', buktiDukung: 'Berita Acara Sertijab' },
  { key: 'tpt', code: 'TPT', label: 'Tidak Menindaklanjuti Rekomendasi Majelis TPTGR', ratePercent: 10, basis: '100%', per: 'bulan', pasalRef: 'Lampiran IV No. 21', buktiDukung: 'Keputusan MKD/TPTGR' },
];

export const SKP_WEIGHT_MAP: Record<SkpPredicate, { bobot: number; potonganPersen: number; label: string }> = {
  'SANGAT BAIK': { bobot: 100, potonganPersen: 0, label: 'Sangat Baik (100%)' },
  'BAIK': { bobot: 100, potonganPersen: 0, label: 'Baik (100%)' },
  'BUTUH PERBAIKAN': { bobot: 75, potonganPersen: 25, label: 'Butuh Perbaikan / Cukup (75%)' },
  'KURANG': { bobot: 50, potonganPersen: 50, label: 'Kurang (50%)' },
  'SANGAT KURANG': { bobot: 25, potonganPersen: 75, label: 'Sangat Kurang (25%)' },
  'BELUM DINILAI': { bobot: 0, potonganPersen: 100, label: 'Tidak Menyusun / Belum Dinilai (0%)' },
};

export const SETDA_UNITS: SetdaUnit[] = [
  'Pimpinan & Staf Ahli',
  'Bagian Tata Pemerintahan',
  'Bagian Kesejahteraan Rakyat',
  'Bagian Hukum',
  'Bagian Perekonomian & Adm. Pembangunan',
  'Bagian Pengadaan Barang & Jasa',
  'Bagian Umum',
  'Bagian Protokol & Komunikasi Pimpinan',
  'Bagian Organisasi',
  'Bagian Perencanaan & Keuangan',
];

export const GOLONGAN_OPTIONS: Golongan[] = [
  'IV/e', 'IV/d', 'IV/c', 'IV/b', 'IV/a',
  'III/d', 'III/c', 'III/b', 'III/a',
  'II/d', 'II/c', 'II/b', 'II/a',
  'I/d', 'I/c', 'I/b', 'I/a',
  'IX', 'VII', 'V', 'III',
];

export function getExpectedPph21Rate(golongan: Golongan, kategori: EmployeeCategory): number {
  if (kategori === 'PPPK') return 0;
  if (golongan.startsWith('IV/')) return 15;
  if (golongan.startsWith('III/')) return 5;
  return 0;
}

export function getAllowedSkTppValues(
  kategori: EmployeeCategory,
  kelasJabatan: number,
  unit: SetdaUnit,
  jabatan: string
): { primary: number; alternates: number[]; ruleLabel: string } {
  if (kategori === 'CPNS') {
    return {
      primary: 625000,
      alternates: [],
      ruleLabel: 'CPNS Semua Jabatan & Kelas (SK Bag. 8: Rp 625.000)',
    };
  }
  if (kategori === 'PPPK') {
    const pppkMap: Record<number, number> = {
      9: 1000000,
      8: 750000,
      7: 725000,
      6: 700000,
      5: 700000,
      4: 700000,
    };
    const val = pppkMap[kelasJabatan] ?? 700000;
    const alternates = kelasJabatan === 7 ? [700000] : [];
    return {
      primary: val,
      alternates,
      ruleLabel: `PPPK Kelas ${kelasJabatan} (SK Bag. 9: Rp ${val.toLocaleString('id-ID')})`,
    };
  }

  // PNS Setda
  const jLower = jabatan.toLowerCase();
  const isMadya = jLower.includes('madya');
  const isPbjUnit = unit === 'Bagian Pengadaan Barang & Jasa' || jLower.includes('pengadaan barang');

  if (kelasJabatan === 15) return { primary: 25000000, alternates: [], ruleLabel: 'Sekretaris Daerah Kls 15' };
  if (kelasJabatan === 14) return { primary: 16000000, alternates: [], ruleLabel: 'Asisten Sekda Kls 14' };
  if (kelasJabatan === 13) return { primary: 7750000, alternates: [], ruleLabel: 'Staf Ahli Kls 13' };
  if (kelasJabatan === 12) {
    if (isMadya) return { primary: 3900000, alternates: [7000000], ruleLabel: 'JFT Analis Kebijakan Madya Kls 12' };
    return { primary: 7000000, alternates: [3900000], ruleLabel: 'Kepala Bagian Kls 12 (JFT Madya: 3.9jt)' };
  }
  if (kelasJabatan === 9) {
    // Penyetaraan / Kasubbag / PBJ Muda = 3.000.000, JFT Muda umum = 2.000.000
    return {
      primary: 3000000,
      alternates: [2000000],
      ruleLabel: isPbjUnit
        ? 'Kasubbag / JFT Muda PBJ Kls 9 (Rp 3.000.000)'
        : 'Kasubbag / Penyetaraan Kls 9 (Rp 3.000.000) atau JFT Muda (Rp 2.000.000)',
    };
  }
  if (kelasJabatan === 8) {
    if (isPbjUnit) return { primary: 2500000, alternates: [1850000], ruleLabel: 'JFT Pertama/Penyelia PBJ Kls 8 (Rp 2.500.000)' };
    return { primary: 1850000, alternates: [2500000], ruleLabel: 'JFT Pertama/Penyelia Kls 8 (Rp 1.850.000)' };
  }
  if (kelasJabatan === 7) return { primary: 1750000, alternates: [], ruleLabel: 'Pelaksana / JFT Mahir Kls 7' };
  if (kelasJabatan === 6) return { primary: 1500000, alternates: [], ruleLabel: 'Pelaksana / JFT Terampil Kls 6' };
  if (kelasJabatan === 5) return { primary: 1300000, alternates: [], ruleLabel: 'Pelaksana / JFT Pemula Kls 5' };
  if (kelasJabatan === 4) return { primary: 1250000, alternates: [], ruleLabel: 'Pelaksana Kls 4' };
  if (kelasJabatan === 3) return { primary: 1250000, alternates: [], ruleLabel: 'Pelaksana Kls 3' };
  if (kelasJabatan === 1) return { primary: 1200000, alternates: [], ruleLabel: 'Pelaksana Kls 1' };

  return { primary: 1250000, alternates: [], ruleLabel: `Kelas Jabatan ${kelasJabatan}` };
}

export const JABATAN_CATEGORIES: JabatanCategory[] = ['Struktural', 'JFT', 'JFU'];

export function classifyJabatanCategory(
  jabatan: string,
  kelasJabatan: number
): JabatanCategory {
  const j = (jabatan || '').toLowerCase();
  if (
    j.includes('sekretaris daerah') ||
    j.includes('asisten') ||
    j.includes('staf ahli') ||
    j.includes('kepala bagian') ||
    j.includes('kasubbag') ||
    j.includes('kepala subbagian') ||
    kelasJabatan >= 13
  ) {
    return 'Struktural';
  }
  if (
    j.includes('ahli pertama') ||
    j.includes('ahli muda') ||
    j.includes('ahli madya') ||
    j.includes('penyelia') ||
    j.includes('mahir') ||
    j.includes('terampil') ||
    j.includes('pemula') ||
    j.includes('arsiparis') ||
    j.includes('pranata') ||
    j.includes('perancang') ||
    j.includes('pengelola pengadaan') ||
    j.includes('penggerak swadaya') ||
    j.includes('analis hukum') ||
    j.includes('analis kebijakan') ||
    j.includes('analis sumber daya') ||
    j.includes('analis sdm') ||
    j.includes('penata kelola pemerintahan') ||
    j.includes('fasilitator pemerintahan') ||
    j.includes('perencana') ||
    j.includes('jft')
  ) {
    return 'JFT';
  }
  return 'JFU';
}

export function getCalculatorUnitShort(unit: SetdaUnit, jabatan: string): string {
  const j = (jabatan || '').toLowerCase();
  if (unit === 'Pimpinan & Staf Ahli') {
    if (j.includes('sekretaris daerah')) return 'SEKDA';
    if (j.includes('asisten i') || j.includes('pemerintahan')) return 'ASDA 1';
    if (j.includes('asisten ii') || j.includes('perekonomian')) return 'ASDA 2';
    if (j.includes('asisten iii') || j.includes('administrasi')) return 'ASDA 3';
    if (j.includes('staf ahli')) return 'SAHLI';
    return 'PIMPINAN';
  }
  const map: Record<SetdaUnit, string> = {
    'Pimpinan & Staf Ahli': 'SAHLI',
    'Bagian Tata Pemerintahan': 'TAPEM',
    'Bagian Kesejahteraan Rakyat': 'KESRA',
    'Bagian Hukum': 'HUKUM',
    'Bagian Perekonomian & Adm. Pembangunan': 'EKBANG',
    'Bagian Pengadaan Barang & Jasa': 'PBJ',
    'Bagian Umum': 'UMUM',
    'Bagian Protokol & Komunikasi Pimpinan': 'PROKOPIM',
    'Bagian Organisasi': 'ORTAL',
    'Bagian Perencanaan & Keuangan': 'RENKEU',
  };
  return map[unit] || 'SETDA';
}

