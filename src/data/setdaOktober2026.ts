import {
  AttendancePenalties,
  EmployeeCategory,
  EmployeeRecord,
  Golongan,
  PeriodReport,
  SetdaUnit,
  SignatoryConfig,
  SkpPredicate,
} from '../types/tpp';
import { EMPTY_PENALTIES } from '../utils/tppCalculator';
import { getAllowedSkTppValues } from './regulasiData';
import { generateSampleMonthlyLogsFromPenalties, getMonthCalendar } from '../utils/attendanceCalculator';

type PemetaanRawRow = [
  no: number,
  nama: string,
  nip: string,
  golongan: Golongan,
  kategori: EmployeeCategory,
  unit: SetdaUnit,
  jabatan: string,
  kelasJabatan: number,
  tppOverride?: number,
  plt?: EmployeeRecord['plt'],
  catatan?: string
];

type OktoberOfficialRawRow = [
  no: number,
  nama: string,
  nip: string,
  golongan: Golongan,
  kategori: EmployeeCategory,
  unit: SetdaUnit,
  jabatan: string,
  kelasJabatan: number,
  tppDasar: number,
  skp: SkpPredicate,
  penalties?: Partial<AttendancePenalties>,
  plt?: EmployeeRecord['plt'],
  tptgr?: number
];

// Dataset Resmi Form Validasi Oktober 2026 (FORM_VALIDASI_SETDA_OKTOBER_2026.pdf)
// Lembar 1: PNS & CPNS (111 ASN)
const RAW_OKTOBER_2026_PNS: OktoberOfficialRawRow[] = [
  [1, 'H. SAEPUL AKHKAM, S.Ag., M.Hum', '197306162006041008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Pj. Sekretaris Daerah', 15, 25000000, 'SANGAT BAIK'],
  [2, 'H. MUHAMAD FAJAR TAUFIK, S.H.,M.Ed', '196810041993031008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Pemerintahan Hukum dan Politik', 13, 7750000, 'BAIK'],
  [3, 'Hj. DAMAYANTI WIDYANINGRUM, S.P.,M.Si', '197105181998032005', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Ekonomi, Keuangan dan Pembangunan', 13, 7750000, 'SANGAT BAIK', { tl1: 1, p1: 1 }],
  [4, 'H. SUBARDI, S.K.M., M.Kes', '197412312000031021', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Kemasyarakatan dan Sumber Daya Manusia', 13, 7750000, 'BAIK'],
  [5, 'H. SAEPUL AKHKAM, S.Ag., M.Hum', '197306162006041008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Pemerintahan dan Kesejahteraan Rakyat (ASISTEN I)', 14, 16000000, 'BAIK'],

  // Bagian Tata Pemerintahan (6..16)
  [6, 'ROSARIA INDAH, SSTP.', '198012191999122001', 'III/d', 'PNS', 'Bagian Tata Pemerintahan', 'Kepala Bagian Tata Pemerintahan', 12, 7000000, 'BAIK', { tl1: 2 }],
  [7, 'FITRI SOFIAWATI, S.T', '198309022010012016', 'III/d', 'PNS', 'Bagian Tata Pemerintahan', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK'],
  [8, 'AYU PRADITA, SSTP', '199305052015072002', 'III/c', 'PNS', 'Bagian Tata Pemerintahan', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK', { apel: 1, tl1: 1 }],
  [9, 'HENNI RAHMAWATI, A.Md', '197904282010012006', 'III/b', 'PNS', 'Bagian Tata Pemerintahan', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tl2: 1, none: 1 }],
  [10, 'ABDUL HAKIM, S.IP', '197603012008011015', 'III/b', 'PNS', 'Bagian Tata Pemerintahan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tk: 1 }],
  [11, 'SABRI', '197412312007011099', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl2: 1 }],
  [12, 'HENDRY PERMADIYANTO', '198002062007011008', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { none: 1 }],
  [13, 'IVAN RENALDI SUDARSO, S.Tr.IP', '200007162022081002', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Penata Kelola Pemerintahan', 7, 1750000, 'BAIK', { tl1: 7, tl2: 5, tl3: 3, p1: 1 }],
  [14, 'I GUSTI AYU DEA KANIA UTAMI, S.Tr.I.P', '200209132025102001', 'III/a', 'CPNS', 'Bagian Tata Pemerintahan', 'Fasilitator Pemerintahan', 3, 625000, 'BAIK', { tl1: 2 }],
  [15, 'MUSTAPA', '197412312009011045', 'II/d', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK'],
  [16, 'MARZUKI', '198202112009011008', 'II/d', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2, tl2: 2 }],

  // Bagian Kesejahteraan Rakyat (17..24)
  [17, "Dr. MUTMA'INNAH, S.Pd.,M.P.Mat", '198102252003122000', 'IV/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Kepala Bagian Kesejahteraan Rakyat', 12, 7000000, 'BAIK'],
  [18, 'NELLIFANI, S.Pd', '198207292010012005', 'III/d', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl2: 2 }],
  [19, 'BAIQ MEGASARI, S.Adm', '196812312007012384', 'III/b', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK'],
  [20, 'MURSIDIN, S.Adm', '197903282000031002', 'III/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, tl2: 1, tl3: 2, tl4: 1, none: 2 }],
  [21, 'ABDI MANAF', '196908182002121007', 'III/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Operator Layanan Operasional', 3, 1250000, 'BAIK'],
  [22, 'INDRA FAUZI, S.E', '198006092010011009', 'II/d', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tl4: 4 }],
  [23, 'AHMAD, S.IP', '197412312012121021', 'II/c', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, tl2: 2, tl4: 1, none: 1 }],
  [24, 'SAIPUL', '197112312007011132', 'II/b', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK'],

  // Bagian Hukum (25..32)
  [25, 'H. BAGUS DWIPAYANA, S.H.,M.H', '197109202000031006', 'IV/b', 'PNS', 'Bagian Hukum', 'Kepala Bagian Hukum', 12, 7000000, 'BAIK', { tl1: 1 }],
  [26, 'ANISA WINDRADINI, S.H', '198010072006042026', 'III/d', 'PNS', 'Bagian Hukum', 'Perancang Peraturan Perundang-undangan Ahli Muda', 9, 3000000, 'BAIK', { tl1: 1, tl2: 2 }],
  [27, 'DAHLIA NUR, S.H', '198005012010012019', 'III/c', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Muda', 9, 3000000, 'BAIK', { tl1: 4, tl2: 3 }],
  [28, 'AGUS WAHYUDI, S.H', '198508092011011005', 'III/d', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Muda', 9, 3000000, 'BAIK'],
  [29, 'PRIJONO MUGIBASKORO, S.H.', '197602281999031006', 'III/c', 'PNS', 'Bagian Hukum', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 1, p1: 1 }],
  [30, 'SUHARTA WIJAYA, S.H', '197008142009011006', 'III/b', 'PNS', 'Bagian Hukum', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tk: 4, tl2: 4, tl3: 7 }],
  [31, 'HESTI LESTARI, S.H', '199709042025052007', 'III/a', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Pertama', 7, 1750000, 'BAIK', { tl1: 4, p1: 1 }],
  [32, 'FAIZAH', '197810122008012022', 'II/c', 'PNS', 'Bagian Hukum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 3, tl2: 5, tl3: 2 }],

  // Asisten Daerah II (33)
  [33, 'H. AKHMAD SAIKHU, S.E. M.M', '196708201997031004', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Perekonomian dan Pembangunan (ASISTEN II)', 14, 16000000, 'BAIK', { p1: 1 }],

  // Bagian Perekonomian dan Adm. Pembangunan (34..43)
  [34, 'ABUBAKAR, S.E.,M.M', '197001091993031012', 'IV/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Kepala Bagian Perekonomian dan Adm. Pembangunan', 12, 7000000, 'BAIK'],
  [35, 'SUSI AGUSTINA, S.E', '198305162005012009', 'III/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK'],
  [36, 'EKA SUPRIHASTINI, S.E.,M.Ak', '198503242010012022', 'III/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK', { tl1: 2, tl2: 1 }],
  [37, 'HERNAWATI, S.E', '197802282010012004', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, none: 1 }],
  [38, 'ISMAYATI', '198105162003122008', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 3, tl2: 2, tl3: 1 }],
  [39, 'NI NENGAH SUTIARTINI', '197006222007012023', 'III/a', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 1, none: 1 }],
  [40, 'LALU ASRI WIJAYA', '198112062008011012', 'III/a', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'KURANG', { apel: 2, tl1: 2, tl2: 4, p1: 1 }],
  [41, 'RUSTAMAJI', '197705252007011020', 'II/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2, tl2: 1 }],
  [42, 'YUSNIDAR PRIHARTOMO, S.Adm', '198311162002121008', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 5, tl2: 1, none: 2 }],
  [43, 'Hj. ZULAIPAH, S.Adm', '198012312008012052', 'II/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tk: 1, tl1: 2, tl2: 2, none: 3 }],

  // Bagian Pengadaan Barang & Jasa (44..59)
  [44, 'YUNG SAVITRI, S.T.,M.T', '197804022008012036', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kepala Bagian Pengadaan Barang / Jasa', 12, 7000000, 'BAIK', { tl1: 1, p1: 1 }],
  [45, 'PRAMURTI DEWI UTAMI, S.T., M.Sc', '198105222008012022', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kasubbag. Pengelolaan Pengadaan Barang Jasa', 9, 3000000, 'BAIK'],
  [46, 'WIDYA PERMANA, S.T., M.Ak', '198304302008032001', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kasubbag. Pengelolaan LPSE Barang Jasa', 9, 3000000, 'BAIK'],
  [47, 'I MADE DWI KARIYANA, S.STP', '199605302018081002', 'III/c', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kasubbag. Pembinaan Advokasi Pengadaan Barang Jasa', 9, 3000000, 'BAIK', { tl1: 3, tl2: 1 }],
  [48, 'I MADE HATA SATRYAWAN, S.Si', '197609241996031003', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK', { tk: 1 }],
  [49, 'FAIZAH, S.T', '198209242010012027', 'III/c', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK', { tk: 4, tl1: 6, tl2: 1 }],
  [50, 'I GUSTI NGURAH WIDYANTARA, S.T., M.Sc', '198409152009011003', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK', { tl1: 1 }],
  [51, 'DEDY RIFABI, S.T., M.T', '198006142011011008', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK'],
  [52, 'IDA AYU KOMANG. ENDANG C, S.T', '198309262011012016', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK'],
  [53, 'ANANG NUGROHO, S.K.M', '197312151998031009', 'III/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK'],
  [54, 'ROBBY HAMORIS, S.P', '198203172010011025', 'III/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9, 3000000, 'BAIK', { p1: 2 }],
  [55, 'LALU SUKARMA, S.IP', '198007172007011012', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Pertama', 8, 2500000, 'BAIK', { tl1: 5, tl2: 1 }],
  [56, 'ROHMAD ZAENURI, A.Md', '198308032011011014', 'III/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pranata Komputer Mahir', 7, 1750000, 'BAIK', { tl1: 2 }, null, 1],
  [57, 'IRWANTO', '197904062002121002', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 14, apel: 12, tl1: 1, tl2: 2, tl3: 3, tl4: 1, tl5: 1, tl6: 1, p1: 1, tu: 1 }],
  [58, 'LIA SINTYA KAESAL VINIA, S.A.P', '198508092010012030', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { none: 1 }],
  [59, 'ZAENUDIN', '198207092012121005', 'II/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2, tl2: 2 }],

  // Asisten Daerah III (60)
  [60, 'Drs. H. FAUZAN HUSNIADI, M.M', '197408161994021002', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Administrasi Umum (ASISTEN III)', 14, 16000000, 'SANGAT BAIK'],

  // Bagian Umum (61..85)
  [
    61,
    'LALU RIFHANDANI, S.IP',
    '198807132007011001',
    'IV/a',
    'PNS',
    'Bagian Umum',
    'Kepala Bagian Umum',
    12,
    7000000,
    'BAIK',
    undefined,
    {
      jabatanPlt: 'Plt. Kepala Bagian Protokol dan Komunikasi Pimpinan',
      kelasPlt: 12,
      tppPltDasar: 7000000,
      skpPlt: 'BAIK',
      potPltPersen: 0,
    },
  ],
  [62, 'LALU ILING SWAPRANA, A.Md', '198005152005011021', 'III/c', 'PNS', 'Bagian Umum', 'Kasubbag. Perlengkapan', 9, 3000000, 'BAIK', { tl1: 4, tl2: 1, tl3: 1, p1: 1 }],
  [63, 'BAIQ TRIA RURIN PRIHATINI, S.STP', '199211302015072001', 'III/d', 'PNS', 'Bagian Umum', 'Kasubbag. Rumah Tangga', 9, 3000000, 'BAIK'],
  [64, 'SURACHMAD ENDRA BACHREYSI, S.STP', '199212162016091001', 'III/c', 'PNS', 'Bagian Umum', 'Kasubbag TU Pimpinan, Staf Ahli dan Kepegawaian', 9, 3000000, 'BAIK', { tl2: 1, tl3: 3, tl4: 1 }],
  [65, 'NI KOMANG MURTINI', '197203211994022004', 'III/b', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2, tl5: 1, none: 5 }],
  [66, 'MUHAMMAD', '197312311999021001', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2 }],
  [67, 'BAIQ HENDAYANI, S.A.P', '198210062007012012', 'III/a', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK'],
  [68, 'NETTY HERAWATI', '196912232007012020', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 1, tl2: 2, none: 1 }],
  [69, 'BAIQ WINDRAWATI', '197310172007012017', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK'],
  [70, 'ROHANIA, S.Adm', '197812312009012020', 'II/d', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { p1: 1 }],
  [71, 'ANDRI FRESTIANTO', '198105312009011006', 'II/d', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { apel: 1, tl1: 12, tl3: 1 }],
  [72, 'MAISUR', '197112312007011130', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 1, p1: 7, p2: 2, none: 1 }],
  [73, 'ZUL FIKRI, S.Adm', '198108172010011033', 'II/d', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK'],
  [74, 'WIWIK', '198409272010012005', 'II/d', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 1 }],
  [75, 'BAIQ ANJAR SRI KATON, S.I.Kom', '198502262010012025', 'II/d', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { p1: 1, p2: 1 }],
  [76, 'YULIAWATI, S.H', '198606082010012033', 'II/d', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { apel: 2, tl1: 5, tl2: 4 }],
  [77, 'YUNG INDRA JAYA', '197811012010011004', 'II/d', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 1, tl2: 1, none: 1 }],
  [78, 'NIRWAN MAHSAN', '198212312012121011', 'II/c', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional', 5, 1300000, 'BAIK', { p1: 1 }],
  [79, 'SITI ROHANAH', '197612312007012056', 'II/c', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { none: 1 }],
  [80, 'SAHWAN', '197812312007011043', 'II/c', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional', 5, 1300000, 'BAIK'],
  [81, 'MUHAMMAD TAUFIK', '198404102009011008', 'II/b', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional', 5, 1300000, 'BAIK', { tl1: 3, tl2: 1 }],
  [82, 'I GUSTI AYU DINDA LISTIANINGTYAS, A.Md.Kom', '199906102025052006', 'II/c', 'PNS', 'Bagian Umum', 'Pranata Komputer Terampil', 6, 1500000, 'BAIK', { tl1: 2 }],
  [83, 'HARIAWAN', '197212312010011042', 'II/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 1 }],
  [84, 'SUANDI YUSUF', '197312312010011041', 'II/b', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional', 5, 1300000, 'BAIK', { tl1: 2, tl2: 1, p1: 1, none: 1 }],
  [85, 'I MADE TEGES', '197312312007011111', 'II/a', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional', 3, 1250000, 'BAIK', { tk: 3, tl3: 1, none: 6 }],

  // Bagian Organisasi (86..97)
  [86, 'SULISTIONO PRIHARTONO, S.STP', '197808281996121002', 'IV/a', 'PNS', 'Bagian Organisasi', 'Kepala Bagian Organisasi', 12, 7000000, 'BAIK', { none: 1 }],
  [87, 'SAFIANTO, S.Sos.', '197007141990031008', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis Sumber Daya Manusia Aparatur Ahli Muda', 9, 3000000, 'BAIK', { none: 1 }],
  [88, 'AGUS SURYAWAN, S.E', '197408172008011024', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK', { tl1: 3, tl2: 3 }],
  [89, 'BAIQ TIA SASMITHA RAMADHANI, S.STP, M.M', '199103192012062001', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK'],
  [90, 'M. FAHMI, S.T.', '197910022006041009', 'III/c', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tk: 19, apel: 15, tu: 1 }],
  [91, 'ENDANG CAHYANI, A.Md', '198012302008012014', 'III/c', 'PNS', 'Bagian Organisasi', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tl1: 1, none: 1 }],
  [92, 'LALU AZIS FITRIADI, S.Adm', '197410022007011007', 'III/c', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 1 }],
  [93, 'RISKA YULIANTI, S.Kom', '199607092019032005', 'III/a', 'PNS', 'Bagian Organisasi', 'Pranata Komputer Ahli Pertama', 8, 1850000, 'BAIK', { tl1: 3, tl2: 1, p2: 1 }],
  [94, 'LALU ARYSMAN', '196903101994021002', 'III/b', 'PNS', 'Bagian Organisasi', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 3, none: 2 }],
  [95, 'SUHAINIYAH, S.Pd', '197903012009012004', 'III/a', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK'],
  [96, 'SABARIANI', '197702132007012023', 'II/c', 'PNS', 'Bagian Organisasi', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { none: 1 }],
  [97, 'MARZUKI', '196812312007011267', 'II/a', 'PNS', 'Bagian Organisasi', 'Pengelola Umum Operasional', 3, 1250000, 'BAIK', { tk: 1, tl2: 1, p2: 1 }],

  // Bagian Protokol & Komunikasi Pimpinan (98..102)
  [98, 'RULLY MAHENDRA, S.E.', '197510162009011005', 'III/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pranata Hubungan Masyarakat Ahli Muda', 9, 3000000, 'BAIK'],
  [99, 'MUZAFFAR MAULIDI, S.Pd', '197603132002121005', 'III/b', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { none: 1 }],
  [100, 'DEWI KOMALA SARI, S.E.', '198510182009012004', 'III/b', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 1 }],
  [101, 'LALU BUDI DARMA, S.I.Kom', '197907282009011007', 'II/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, none: 1 }],
  [102, 'NURMAYANI, S.Adm', '198104072009012005', 'II/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 1, p1: 1 }],

  // Bagian Perencanaan & Keuangan (103..111)
  [103, 'ZIARATURRAHMAN BUHAIRI, S.Sos', '197301071992031001', 'IV/b', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kepala Bagian Perencanaan dan Keuangan', 12, 7000000, 'BAIK'],
  [104, 'BAIQ SOEHARTINI, S.M', '197212121997032010', 'III/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kasubbag. Pelaporan', 9, 3000000, 'BAIK'],
  [105, 'IMAS ANGGRAENI, S.T', '198109272006042011', 'III/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kasubbag. Perencanaan', 9, 3000000, 'BAIK'],
  [106, 'LALU MARADIAN KURNIAWAN, A.Md', '198210132009011008', 'III/b', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kasubbag. Keuangan', 9, 3000000, 'BAIK', { p1: 1 }],
  [107, 'LALU MAHFUZ SURYADI, S.Adm', '198011122009011008', 'II/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2 }],
  [108, 'RATU MAS DITY WINARNO, S.Tr.Pa', '199701022025052001', 'III/a', 'PNS', 'Bagian Perencanaan & Keuangan', 'Fasilitator Pemerintahan', 7, 1750000, 'BAIK', { tl1: 1 }],
  [109, 'JON ERWIN GIGIH PUTRA', '198101242010011013', 'II/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK'],
  [110, 'MUHAMMAD MUSTAAN, S.Adm', '197404282005011009', 'II/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK'],
  [111, 'ABDUL RAHMAN', '197712312010011013', 'II/c', 'PNS', 'Bagian Perencanaan & Keuangan', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tl1: 3 }],
];

// Lembar 2: PPPK (18 ASN)
const RAW_OKTOBER_2026_PPPK: OktoberOfficialRawRow[] = [
  [1, 'LALU AGUS AWALUDIN, S.E', '198308012023211015', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Ahli Pertama Perencana', 8, 750000, 'BAIK'],
  [2, 'TINA YULIA, S.Adm', '199808222023212010', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Sumber Daya Manusia Aparatur', 8, 750000, 'BAIK', { tl1: 1, p1: 1 }],
  [3, 'IDA EKAWATI, S.Adm.', '197812092024212002', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK', { tl1: 2 }],
  [4, 'KURNIAWAN, S.HI', '198004022024211005', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Ahli Pertama Pranata Hubungan Masyarakat', 8, 750000, 'BAIK', { tl1: 2, tl2: 1 }],
  [5, 'MUH.HIDAYAT, S.H', '198208262024211002', 'IX', 'PPPK', 'Bagian Hukum', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [6, 'NIRMALASARI, S.Adm.', '199303062024212042', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Sumber Daya Manusia Aparatur', 8, 750000, 'BAIK'],
  [7, 'YATI HANDAYANI, S.Sos.', '198403152024212023', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [8, 'YULIANA ANGRRAENI, S.T', '198411012024212018', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Ahli Pertama Penggerak Swadaya Masyarakat', 8, 750000, 'BAIK'],
  [9, 'DEDI IRAWAN, S.IP.', '198503302024211002', 'IX', 'PPPK', 'Bagian Tata Pemerintahan', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [10, 'SULFAS TRIANI RAMBIATI, S.E.', '198506102024212031', 'IX', 'PPPK', 'Bagian Perencanaan & Keuangan', 'Ahli Pertama Perencana', 8, 750000, 'BAIK', { tl1: 2 }],
  [11, 'HARY SUHARMAN, S.I.P', '198601312021211003', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Sumber Daya Manusia Aparatur', 8, 750000, 'BAIK', { tl1: 1, tl2: 2, tl3: 3, tl4: 1, p1: 2, p2: 3, p3: 1 }],
  [12, 'MAHMUD HURRY, S.Adm', '199103012024211009', 'IX', 'PPPK', 'Bagian Pengadaan Barang & Jasa', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK', { tl1: 2, none: 3 }],
  [13, 'GITAMAYA TRI HAPSARI, S.T.', '199303062024212042', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Ahli Pertama Penggerak Swadaya Masyarakat', 8, 750000, 'BAIK'],
  [14, 'ANANG NUGROHO, S.Kom', '199502132024211005', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [15, 'RAHMATULLAH ADI SAPUTRA, S.Kom', '199603152024211006', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [16, 'FARIS DENANDA ADITYA FIRDAUS, S.Kom', '199703242024211018', 'IX', 'PPPK', 'Bagian Perencanaan & Keuangan', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK', { tk: 2, tl1: 3, none: 2 }],
  [17, 'ERA REFORMASIANTI, S.Pt', '199806052024212044', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Ahli Pertama Pranata Hubungan Masyarakat', 8, 750000, 'BAIK', { tl1: 4 }],
  [18, 'SAPIURAHMAN, A.Md', '198207082024211003', 'VII', 'PPPK', 'Bagian Umum', 'Arsiparis Terampil', 7, 700000, 'BAIK'],
];

// Urutan resmi Pemetaan Jabatan ASN Sekretariat Daerah Kab. Lombok Barat per 01 November 2026
// Catatan: 3 jabatan Plt (#71 Plt. Asisten III -> #1 Sekda, #119 Plt. Kabag Prokopim -> #72 Kabag Umum,
// #121 Plt. Kasubbag. Protokol -> #122 Muzaffar Maulidi) digabungkan pada field `plt` pegawai definitifnya
// agar tidak terjadi duplikasi NIP / pembayaran TPP induk ganda sesuai Perbup No. 98/2025.
const RAW_PEMETAAN_NOV_2026: PemetaanRawRow[] = [
  // Pimpinan & Staf Ahli (1..5)
  [
    1,
    'Drs. H. FAUZAN HUSNIADI, M.M',
    '197408161994021002',
    'IV/c',
    'PNS',
    'Pimpinan & Staf Ahli',
    'Sekretaris Daerah',
    15,
    25000000,
    {
      jabatanPlt: 'Plt. Asisten Administrasi Umum (ASISTEN DAERAH III)',
      kelasPlt: 14,
      tppPltDasar: 16000000,
      skpPlt: 'BAIK',
      potPltPersen: 0,
    },
    'Dilantik tgl. 04 November 2026',
  ],
  [2, 'Hj. DAMAYANTI WIDYANINGRUM, S.P.,M.Si', '197105181998032005', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Ekonomi, Keuangan dan Pembangunan', 13],
  [3, 'H. SUBARDI, S.K.M., M.Kes', '197412312000031021', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Kemasyarakatan dan Sumber Daya Manusia', 13],
  [4, 'H. MUHAMAD FAJAR TAUFIK, S.H.,M.Ed', '196810041993031008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Pemerintahan Hukum dan Politik', 13],
  [5, 'H. SAEPUL AKHKAM, S.Ag., M.Hum', '197306162006041008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Pemerintahan dan Kesejahteraan Rakyat (ASISTEN DAERAH I)', 14],

  // Bagian Tata Pemerintahan (6..19)
  [6, 'ROSARIA INDAH, SSTP.', '198012191999122001', 'IV/a', 'PNS', 'Bagian Tata Pemerintahan', 'Kepala Bagian Tata Pemerintahan', 12],
  [7, 'FITRI SOFIAWATI, S.T', '198309022010012016', 'III/d', 'PNS', 'Bagian Tata Pemerintahan', 'Analis Kebijakan Ahli Muda', 9],
  [8, 'AYU PRADITA, SSTP', '199305052015072002', 'III/d', 'PNS', 'Bagian Tata Pemerintahan', 'Analis Kebijakan Ahli Muda', 9],
  [9, 'HENNI RAHMAWATI, A.Md', '197904282010012006', 'III/c', 'PNS', 'Bagian Tata Pemerintahan', 'Pengolah Data dan Informasi', 6],
  [10, 'ABDUL HAKIM, S.IP', '197603012008011015', 'III/b', 'PNS', 'Bagian Tata Pemerintahan', 'Penelaah Teknis Kebijakan', 7],
  [11, 'SABRI', '197412312007011099', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5],
  [12, 'HENDRY PERMADIYANTO', '198002062007011008', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5],
  [13, 'IVAN RENALDI SUDARSO, S.Tr.IP', '200007162022081002', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Penata Kelola Pemerintahan', 7],
  [14, 'I GUSTI AYU DEA KANIA UTAMI, S.Tr.I.P', '200209132025102001', 'III/a', 'PNS', 'Bagian Tata Pemerintahan', 'Fasilitator Pemerintahan', 7, undefined, null, 'Pelantikan sebagai PNS 20/05/2026'],
  [15, 'MUSTAPA', '197412312009011045', 'II/d', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5],
  [16, 'MARZUKI', '198202112009011008', 'II/d', 'PNS', 'Bagian Tata Pemerintahan', 'Pengadministrasi Perkantoran', 5],
  [17, 'DEDI IRAWAN, S.IP.', '198503302024211002', 'IX', 'PPPK', 'Bagian Tata Pemerintahan', 'Analis Kebijakan Ahli Pertama', 7],
  [18, 'SUSAN MINARNI, S.E.', '198210252025212016', 'IX', 'PPPK', 'Bagian Tata Pemerintahan', 'Penata Layanan Operasional', 7],
  [19, 'ULFA RUKMAYANTI, A.Md', '199608102025212035', 'VII', 'PPPK', 'Bagian Tata Pemerintahan', 'Pengelola Layanan Operasional', 6],

  // Bagian Kesejahteraan Rakyat (20..30)
  [20, "Dr. MUTMA'INNAH, S.Pd.,M.P.Mat", '198102252003122000', 'IV/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Kepala Bagian Kesejahteraan Rakyat', 12],
  [21, 'NELLIFANI, S.Pd', '198207292010012005', 'III/d', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7],
  [22, 'BAIQ MEGASARI, S.Adm', '196812312007012384', 'III/c', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7],
  [23, 'MURSIDIN, S.Adm', '197903282000031002', 'III/b', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7],
  [24, 'ABDI MANAF', '196908182002121007', 'III/b', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengolah Data dan Informasi', 6],
  [25, 'INDRA FAUZI, S.E', '198006092010011009', 'III/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengolah Data dan Informasi', 6],
  [26, 'AHMAD, S.IP', '197412312012121021', 'III/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7],
  [27, 'SAIPUL', '197112312007011132', 'II/c', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengadministrasi Perkantoran', 5],
  [28, 'RAHMATULLAH ADI SAPUTRA, S.Kom', '199603152024211006', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Analis Kebijakan Ahli Pertama', 7],
  [29, 'YULIANA ANGRRAENI, S.T', '198411012024212018', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Penggerak Swadaya Masyarakat Ahli Pertama', 7],
  [30, 'GITAMAYA TRI HAPSARI, S.T.', '199303062024212042', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Penggerak Swadaya Masyarakat Ahli Pertama', 7],

  // Bagian Hukum (31..39)
  [31, 'H. BAGUS DWIPAYANA, S.H.,M.H', '197109202000031006', 'IV/b', 'PNS', 'Bagian Hukum', 'Kepala Bagian Hukum', 12],
  [32, 'AGUS WAHYUDI, S.H', '198508092011011005', 'III/d', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Muda', 9],
  [33, 'ANISA WINDRADINI, S.H', '198010072006042026', 'III/d', 'PNS', 'Bagian Hukum', 'Perancang Peraturan Perundang-undangan Ahli Muda', 9],
  [34, 'DAHLIA NUR, S.H', '198005012010012019', 'III/d', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Muda', 9],
  [35, 'PRIJONO MUGIBASKORO, S.H.', '197602281999031006', 'III/c', 'PNS', 'Bagian Hukum', 'Penelaah Teknis Kebijakan', 7],
  [36, 'SUHARTA WIJAYA, S.H', '197008142009011006', 'III/b', 'PNS', 'Bagian Hukum', 'Penelaah Teknis Kebijakan', 7],
  [37, 'HESTI LESTARI, S.H', '199709042025052007', 'III/a', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Pertama', 7, undefined, null, 'Pelantikan sebagai PNS 20/05/2026'],
  [38, 'FAIZAH', '197810122008012022', 'II/c', 'PNS', 'Bagian Hukum', 'Pengadministrasi Perkantoran', 5],
  [39, 'MUH.HIDAYAT, S.H', '198208262024211002', 'IX', 'PPPK', 'Bagian Hukum', 'Analis Kebijakan Ahli Pertama', 7],

  // Asisten Daerah II (40)
  [40, 'H. AKHMAD SAIKHU, S.E. M.M', '196708201997031004', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Perekonomian dan Pembangunan (ASISTEN DAERAH II)', 14],

  // Bagian Perekonomian & Adm. Pembangunan (41..53)
  [41, 'ABUBAKAR, S.E.,M.M', '197001091993031012', 'IV/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Kepala Bagian Perekonomian dan Adm. Pembangunan', 12],
  [42, 'SUSI AGUSTINA, S.E', '198305162005012009', 'III/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Muda', 9],
  [43, 'EKA SUPRIHASTINI, S.E.,M.Ak', '198503242010012022', 'III/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Muda', 9],
  [44, 'ISMAYATI', '198105162003122008', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5],
  [45, 'HERNAWATI, S.E', '197802282010012004', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Penelaah Teknis Kebijakan', 7],
  [46, 'YUSNIDAR PRIHARTOMO, S.Adm', '198311162002121008', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Penelaah Teknis Kebijakan', 7],
  [47, 'NI NENGAH SUTIARTINI', '197006222007012023', 'III/a', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5],
  [48, 'LALU ASRI WIJAYA', '198112062008011012', 'III/a', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5],
  [49, 'Hj. ZULAIPAH, S.Adm', '198012312008012052', 'II/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengolah Data dan Informasi', 6],
  [50, 'RUSTAMAJI', '197705252007011020', 'II/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5],
  [51, 'LALU AGUS AWALUDIN, S.E', '198308012023211015', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Perencana Ahli Pertama', 7],
  [52, 'ANANG NUGROHO, S.Kom', '199502132024211005', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Pertama', 7],
  [53, 'IDA EKAWATI, S.Adm.', '197812092024212002', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Pertama', 7],

  // Bagian Pengadaan Barang & Jasa (54..70)
  [54, 'YUNG SAVITRI, S.T.,M.T', '197804022008012036', 'IV/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kepala Bagian Pengadaan Barang/Jasa', 12],
  [55, 'I MADE DWI KARIYANA, S.STP', '199605302018081002', 'III/c', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kasubbag Pembinaan Advokasi Pengadaan Barang Jasa', 9],
  [56, 'PRAMURTI DEWI UTAMI, S.T., M.Sc', '198105222008012022', 'IV/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kasubbag. Pengelolaan Pengadaan Barang Jasa', 9],
  [57, 'WIDYA PERMANA, S.T., M.Ak', '198304302008032001', 'IV/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kasubbag Pengelolaan LPSE Barang Jasa', 9],
  [58, 'I MADE HATA SATRYAWAN, S.Si', '197609241996031003', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9],
  [59, 'IDA AYU KOMANG. ENDANG C, S.T', '198309262011012016', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9],
  [60, 'FAIZAH, S.T', '198209242010012027', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9],
  [61, 'I GUSTI NGURAH WIDYANTARA, S.T., M.Sc', '198409152009011003', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9],
  [62, 'DEDY RIFABI, S.T., M.T', '198006142011011008', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9],
  [63, 'ANANG NUGROHO, S.K.M', '197312151998031009', 'III/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Muda', 9],
  [64, 'ROBBY HAMORIS, S.P', '198203172010011025', 'III/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Pertama', 7],
  [65, 'ROHMAD ZAENURI, A.Md', '198308032011011014', 'III/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pranata Komputer Mahir pada Subbag. Pembinaan dan Advokasi', 7],
  [66, 'IRWANTO', '197904062002121002', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengadministrasi Perkantoran', 5],
  [67, 'LALU SUKARMA, S.IP', '198007172007011012', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengelola Pengadaan Barang dan Jasa Ahli Pertama', 7],
  [68, 'LIA SINTYA KAESAL VINIA, S.A.P', '198508092010012030', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Penelaah Teknis Kebijakan Pada Subbag. Pembinaan Advokasi', 7],
  [69, 'ZAENUDIN', '198207092012121005', 'II/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengadministrasi Perkantoran', 5],
  [70, 'MAHMUD HURRY, S.Adm', '199103012024211009', 'IX', 'PPPK', 'Bagian Pengadaan Barang & Jasa', 'Analis Kebijakan Ahli Pertama', 7],

  // Bagian Umum (71..101)
  [
    71,
    'LALU RIFHANDANI, S.IP',
    '198807132007011001',
    'IV/a',
    'PNS',
    'Bagian Umum',
    'Kepala Bagian Umum',
    12,
    7000000,
    {
      jabatanPlt: 'Plt. Kepala Bagian Protokol dan Komunikasi Pimpinan',
      kelasPlt: 12,
      tppPltDasar: 7000000,
      skpPlt: 'BAIK',
      potPltPersen: 0,
    },
  ],
  [72, 'BAIQ TRIA RURIN PRIHATINI, S.STP', '199211302015072001', 'III/d', 'PNS', 'Bagian Umum', 'Kasubbag. Rumah Tangga', 9],
  [73, 'SURACHMAD ENDRA BACHREYSI, S.STP', '199212162016091001', 'III/c', 'PNS', 'Bagian Umum', 'Kasubbag TU Pimpinan, Staf Ahli dan Kepegawaian', 9],
  [74, 'LALU ILING SWAPRANA, A.Md', '198005152005011021', 'III/c', 'PNS', 'Bagian Umum', 'Kasubbag. Perlengkapan', 9],
  [75, 'MUHAMMAD', '197312311999021001', 'III/b', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [76, 'NI KOMANG MURTINI', '197203211994022004', 'III/b', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [77, 'NETTY HERAWATI', '196912232007012020', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 5],
  [78, 'BAIQ WINDRAWATI', '197310172007012017', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 5],
  [79, 'BAIQ HENDAYANI, S.A.P', '198210062007012012', 'III/a', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi Pada Subbag. Rumah Tangga', 6],
  [80, 'MAISUR', '197112312007011130', 'III/a', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional Pada Subbag. Rumah Tangga', 5],
  [81, 'ROHANIA, S.Adm', '197812312009012020', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 5],
  [82, 'ANDRI FRESTIANTO', '198105312009011006', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [83, 'BAIQ ANJAR SRI KATON, S.I.Kom', '198502262010012025', 'III/a', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 6],
  [84, 'YULIAWATI, S.H', '198606082010012033', 'III/a', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 6],
  [85, 'WIWIK', '198409272010012005', 'III/a', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [86, 'ZUL FIKRI, S.Adm', '198108172010011033', 'III/a', 'PNS', 'Bagian Umum', 'Pengolah Data dan Informasi Pada Subbag. Rumah Tangga', 6],
  [87, 'YUNG INDRA JAYA', '197811012010011004', 'II/d', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [88, 'I GUSTI AYU DINDA LISTIANINGTYAS, A.Md.Kom', '199906102025052006', 'II/c', 'PNS', 'Bagian Umum', 'Pranata Komputer Terampil Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 6, undefined, null, 'Pelantikan sebagai PNS 20/05/2026'],
  [89, 'SITI ROHANAH', '197612312007012056', 'II/c', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 5],
  [90, 'NIRWAN MAHSAN', '198212312012121011', 'II/c', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional Pada Subbag. Perlengkapan', 5],
  [91, 'SAHWAN', '197812312007011043', 'II/c', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional Pada Subbag. Perlengkapan', 5],
  [92, 'HARIAWAN', '197212312010011042', 'II/b', 'PNS', 'Bagian Umum', 'Pengadministrasi Perkantoran Pada Subbag. TU Pimpinan, Staf Ahli dan Kepegawaian', 5],
  [93, 'SUANDI YUSUF', '197312312010011041', 'II/b', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional Pada Subbag. Perlengkapan', 5],
  [94, 'MUHAMMAD TAUFIK', '198404102009011008', 'II/b', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional Pada Subbag. Perlengkapan', 5],
  [95, 'I MADE TEGES', '197312312007011111', 'II/a', 'PNS', 'Bagian Umum', 'Operator Layanan Operasional Pada Subbag. Perlengkapan', 5],
  [96, 'BAGUS SABDA ALAM, S.P.', '198508092025211032', 'IX', 'PPPK', 'Bagian Umum', 'Penata Layanan Operasional', 7],
  [97, 'SAPIURAHMAN, A.Md', '198207082024211003', 'VII', 'PPPK', 'Bagian Umum', 'Arsiparis Terampil', 6],
  [98, 'RUSANDI', '199004192025211024', 'V', 'PPPK', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [99, 'BAIQ DYAH ISYANA KUSUMAWARDANI', '198504182025212018', 'V', 'PPPK', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [100, 'GITA JUN ANGRIAWAN', '198511052025211022', 'V', 'PPPK', 'Bagian Umum', 'Pengadministrasi Perkantoran', 5],
  [101, 'MARDI', '198412312025211058', 'III', 'PPPK', 'Bagian Umum', 'Pengelola Umum Operasional', 4],

  // Bagian Organisasi (102..117)
  [102, 'SULISTIONO PRIHARTONO, S.STP', '197808281996121002', 'IV/a', 'PNS', 'Bagian Organisasi', 'Kepala Bagian Organisasi', 12],
  [103, 'AGUS SURYAWAN, S.E', '197408172008011024', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis SDM Aparatur Ahli Muda', 9],
  [104, 'SAFIANTO, S.Sos.', '197007141990031008', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis SDM Aparatur Ahli Muda', 9],
  [105, 'BAIQ TIA SASMITHA RAMADHANI, S.STP, M.M', '199103192012062001', 'III/c', 'PNS', 'Bagian Organisasi', 'Analis Kebijakan Ahli Muda', 9],
  [106, 'M. FAHMI, S.T.', '197910022006041009', 'III/c', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7],
  [107, 'LALU AZIS FITRIADI, S.Adm', '197410022007011007', 'III/c', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7],
  [108, 'ENDANG CAHYANI, A.Md', '198012302008012014', 'III/c', 'PNS', 'Bagian Organisasi', 'Pengolah Data dan Informasi', 6],
  [109, 'LALU ARYSMAN', '196903101994021002', 'III/b', 'PNS', 'Bagian Organisasi', 'Pengadministrasi Perkantoran', 5],
  [110, 'RISKA YULIANTI, S.Kom', '199607092019032005', 'III/a', 'PNS', 'Bagian Organisasi', 'Pranata Komputer Ahli Pertama', 7],
  [111, 'SUHAINIYAH, S.Pd', '197903012009012004', 'III/a', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7],
  [112, 'SABARIANI', '197702132007012023', 'II/c', 'PNS', 'Bagian Organisasi', 'Pengadministrasi Perkantoran', 5],
  [113, 'MARZUKI', '196812312007011267', 'II/a', 'PNS', 'Bagian Organisasi', 'Pengelola Umum Operasional', 4],
  [114, 'TINA YULIA, S.Adm', '199808222023212010', 'IX', 'PPPK', 'Bagian Organisasi', 'Analis SDM Aparatur Ahli Pertama', 7],
  [115, 'YATI HANDAYANI, S.Sos.', '198403152024212023', 'IX', 'PPPK', 'Bagian Organisasi', 'Analis Kebijakan Ahli Pertama', 7],
  [116, 'NIRMALASARI, S.Adm.', '199303062024212042', 'IX', 'PPPK', 'Bagian Organisasi', 'Analis SDM Aparatur Ahli Pertama', 7],
  [117, 'HARY SUHARMAN, S.I.P', '198601312021211003', 'IX', 'PPPK', 'Bagian Organisasi', 'Analis SDM Aparatur Ahli Pertama', 7],

  // Bagian Protokol & Komunikasi Pimpinan (118..126)
  [118, 'RULLY MAHENDRA, S.E.', '197510162009011005', 'III/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pranata Hubungan Masyarakat Ahli Muda', 9],
  [
    119,
    'MUZAFFAR MAULIDI, S.Pd',
    '197603132002121005',
    'III/b',
    'PNS',
    'Bagian Protokol & Komunikasi Pimpinan',
    'Penelaah Teknis Kebijakan subbag. Protokol',
    7,
    1750000,
    {
      jabatanPlt: 'Plt. Kasubbag. Protokol (TGL. 1/9/2026 s/d 1/12/2026)',
      kelasPlt: 9,
      tppPltDasar: 3000000,
      skpPlt: 'BAIK',
      potPltPersen: 0,
    },
  ],
  [120, 'DEWI KOMALA SARI, S.E.', '198510182009012004', 'III/b', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7],
  [121, 'MUHAMMAD BUSYAIRI, S.IP.,MPubAdmin(Pol)', '198302132011011010', 'III/c', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pranata Hubungan Masyarakat Ahli Muda', 9],
  [122, 'NURMAYANI, S.Adm', '198104072009012005', 'III/a', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pengadministrasi Perkantoran', 5],
  [123, 'LALU BUDI DARMA, S.I.Kom', '197907282009011007', 'III/a', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7],
  [124, 'ERA REFORMASIANTI, S.Pt', '199806052024212044', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Pranata Hub Masyarakat Ahli Pertama', 7],
  [125, 'KURNIAWAN, S.HI', '198004022024211005', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Pranata Hub Masyarakat Ahli Pertama', 7],
  [126, 'AFFIYAN ANWARI, S.S.', '199804072025211016', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Penata Layanan Operasional', 7],

  // Bagian Perencanaan & Keuangan (127..137)
  [127, 'ZIARATURRAHMAN BUHAIRI, S.Sos', '197301071992031001', 'IV/b', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kepala Bagian Perencanaan dan Keuangan', 12],
  [128, 'IMAS ANGGRAENI, S.T', '198109272006042011', 'III/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kasubbag. Perencanaan', 9],
  [129, 'BAIQ SOEHARTINI, S.M', '197212121997032010', 'III/d', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kasubbag. Pelaporan', 9],
  [130, 'LALU MARADIAN KURNIAWAN, A.Md', '198210132009011008', 'III/c', 'PNS', 'Bagian Perencanaan & Keuangan', 'Kasubbag. Keuangan', 9],
  [131, 'RATU MAS DITY WINARNO, S.Tr.Pa', '199701022025052001', 'III/a', 'PNS', 'Bagian Perencanaan & Keuangan', 'Fasilitator Pemerintahan', 7, undefined, null, 'Pelantikan sebagai PNS 20/05/2026'],
  [132, 'MUHAMMAD MUSTAAN, S.Adm', '197404282005011009', 'III/a', 'PNS', 'Bagian Perencanaan & Keuangan', 'Penelaah Teknis Kebijakan', 7],
  [133, 'LALU MAHFUZ SURYADI, S.Adm', '198011122009011008', 'III/a', 'PNS', 'Bagian Perencanaan & Keuangan', 'Penelaah Teknis Kebijakan', 7],
  [134, 'JON ERWIN GIGIH PUTRA', '198101242010011013', 'III/a', 'PNS', 'Bagian Perencanaan & Keuangan', 'Pengadministrasi Perkantoran', 5],
  [135, 'ABDUL RAHMAN', '197712312010011013', 'II/c', 'PNS', 'Bagian Perencanaan & Keuangan', 'Pengolah Data dan Informasi', 6],
  [136, 'FARIS DENANDA ADITYA FIRDAUS, S.Kom', '199703242024211018', 'IX', 'PPPK', 'Bagian Perencanaan & Keuangan', 'Analis Kebijakan Ahli Pertama', 7],
  [137, 'SULFAS TRIANI RAMBIATI, S.E.', '198506102024212031', 'IX', 'PPPK', 'Bagian Perencanaan & Keuangan', 'Perencana Ahli Pertama', 7],
];

// Potongan Kedisiplinan & Kepatuhan Resmi Form Validasi November 2026
// (FORM_VALIDASI_TPP_SETDA_NOVEMBER_2026.pdf: 111 PNS + 26 PPPK = 137 ASN)
const RAW_NOVEMBER_2026_PENALTIES: Record<number, Partial<AttendancePenalties>> = {
  3: { tl1: 1 }, // H. SUBARDI, S.K.M., M.Kes (PNS)
  4: { tl2: 1 }, // H. MUHAMAD FAJAR TAUFIK, S.H.,M.Ed (PNS)
  6: { tk: 1 }, // ROSARIA INDAH, SSTP. (PNS)
  7: { tk: 2 }, // FITRI SOFIAWATI, S.T (PNS)
  8: { tl1: 4, tl3: 1 }, // AYU PRADITA, SSTP (PNS)
  11: { tk: 1 }, // SABRI (PNS)
  12: { none: 1 }, // HENDRY PERMADIYANTO (PNS)
  13: { tl1: 2, tl2: 3, tl3: 1 }, // IVAN RENALDI SUDARSO, S.Tr.IP (PNS)
  14: { tl1: 1 }, // I GUSTI AYU DEA KANIA UTAMI, S.Tr.I.P (PNS)
  16: { tl1: 4, tl2: 3 }, // MARZUKI (PNS)
  20: { tk: 2 }, // Dr. MUTMA'INNAH, S.Pd.,M.P.Mat (PNS)
  21: { tl2: 3 }, // NELLIFANI, S.Pd (PNS)
  23: { tk: 1, tl1: 2, none: 1 }, // MURSIDIN, S.Adm (PNS)
  25: { tl2: 1, tl3: 2 }, // INDRA FAUZI, S.E (PNS)
  26: { tk: 2, tl1: 1, tl2: 1 }, // AHMAD, S.IP (PNS)
  28: { tk: 2 }, // RAHMATULLAH ADI SAPUTRA, S.Kom (PPPK)
  33: { tl1: 1 }, // ANISA WINDRADINI, S.H (PNS)
  34: { tl1: 1, tl2: 1, tl3: 2 }, // DAHLIA NUR, S.H (PNS)
  36: { tl1: 2, tl2: 6, tl3: 4, p2: 1 }, // SUHARTA WIJAYA, S.H (PNS)
  37: { tl1: 3, tl2: 1 }, // HESTI LESTARI, S.H (PNS)
  38: { tl2: 1, tl3: 1, p1: 1 }, // FAIZAH (PNS)
  39: { tl1: 1 }, // MUH.HIDAYAT, S.H (PPPK)
  43: { tl1: 1 }, // EKA SUPRIHASTINI, S.E.,M.Ak (PNS)
  44: { tl1: 4, p1: 1 }, // ISMAYATI (PNS)
  45: { tl1: 1 }, // HERNAWATI, S.E (PNS)
  46: { tl1: 2 }, // YUSNIDAR PRIHARTOMO, S.Adm (PNS)
  47: { tl1: 3 }, // NI NENGAH SUTIARTINI (PNS)
  48: { tl2: 1, tl3: 1, none: 1 }, // LALU ASRI WIJAYA (PNS)
  49: { tl1: 2, none: 3 }, // Hj. ZULAIPAH, S.Adm (PNS)
  50: { tl1: 1 }, // RUSTAMAJI (PNS)
  52: { tl1: 1, tl3: 1 }, // ANANG NUGROHO, S.Kom (PPPK)
  53: { tl1: 3 }, // IDA EKAWATI, S.Adm. (PPPK)
  55: { tl1: 2, tl2: 2, none: 1 }, // I MADE DWI KARIYANA, S.STP (PNS)
  57: { none: 1 }, // WIDYA PERMANA, S.T., M.Ak (PNS)
  58: { tk: 1 }, // I MADE HATA SATRYAWAN, S.Si (PNS)
  59: { tl2: 1 }, // IDA AYU KOMANG. ENDANG C, S.T (PNS)
  60: { tl1: 7 }, // FAIZAH, S.T (PNS)
  65: { tl1: 2 }, // ROHMAD ZAENURI, A.Md (PNS)
  66: { tk: 3, tl1: 1, tl2: 2, tl3: 1, none: 3 }, // IRWANTO (PNS)
  67: { tl1: 1, tl2: 3, tl3: 1 }, // LALU SUKARMA, S.IP (PNS)
  69: { tl1: 3, tl2: 2 }, // ZAENUDIN (PNS)
  70: { tl1: 2, none: 2 }, // MAHMUD HURRY, S.Adm (PPPK)
  72: { tl1: 1 }, // BAIQ TRIA RURIN PRIHATINI, S.STP (PNS)
  73: { tl1: 5, tl2: 1 }, // SURACHMAD ENDRA BACHREYSI, S.STP (PNS)
  74: { tk: 1, tl2: 1, tl3: 1, none: 2 }, // LALU ILING SWAPRANA, A.Md (PNS)
  76: { tl1: 1, tl2: 1, tl5: 1 }, // NI KOMANG MURTINI (PNS)
  77: { tl1: 1, tl2: 1, none: 1 }, // NETTY HERAWATI (PNS)
  80: { tk: 1, tl2: 1, p1: 6, p2: 1, none: 2 }, // MAISUR (PNS)
  81: { none: 1 }, // ROHANIA, S.Adm (PNS)
  82: { tl1: 5, none: 3 }, // ANDRI FRESTIANTO (PNS)
  83: { p1: 2 }, // BAIQ ANJAR SRI KATON, S.I.Kom (PNS)
  84: { tl1: 8 }, // YULIAWATI, S.H (PNS)
  85: { tl1: 1 }, // WIWIK (PNS)
  87: { tl3: 1 }, // YUNG INDRA JAYA (PNS)
  89: { tl2: 1, p1: 1 }, // SITI ROHANAH (PNS)
  93: { tl2: 2, p1: 1 }, // SUANDI YUSUF (PNS)
  94: { tl1: 2, p1: 2 }, // MUHAMMAD TAUFIK (PNS)
  95: { tk: 5, tl5: 1, none: 3 }, // I MADE TEGES (PNS)
  97: { tl1: 3 }, // SAPIURAHMAN, A.Md (PPPK)
  102: { tk: 3 }, // SULISTIONO PRIHARTONO, S.STP (PNS)
  103: { tl1: 2, tl2: 2 }, // AGUS SURYAWAN, S.E (PNS)
  106: { tk: 13, none: 2 }, // M. FAHMI, S.T. (PNS)
  107: { tl1: 1 }, // LALU AZIS FITRIADI, S.Adm (PNS)
  109: { none: 3 }, // LALU ARYSMAN (PNS)
  110: { tl1: 2, tl2: 2, tl3: 3 }, // RISKA YULIANTI, S.Kom (PNS)
  113: { tk: 1, p1: 3, p2: 1 }, // MARZUKI (PNS)
  114: { tk: 2 }, // TINA YULIA, S.Adm (PPPK)
  115: { p1: 1 }, // YATI HANDAYANI, S.Sos. (PPPK)
  117: { tl1: 1, p2: 1, p3: 1, none: 1 }, // HARY SUHARMAN, S.I.P (PPPK)
  118: { none: 1 }, // RULLY MAHENDRA, S.E. (PNS)
  119: { tl3: 1 }, // MUZAFFAR MAULIDI, S.Pd (PNS)
  122: { tl1: 1 }, // NURMAYANI, S.Adm (PNS)
  124: { tl1: 3 }, // ERA REFORMASIANTI, S.Pt (PPPK)
  125: { none: 1 }, // KURNIAWAN, S.HI (PPPK)
  130: { p1: 3 }, // LALU MARADIAN KURNIAWAN, A.Md (PNS)
  136: { tl1: 1, tl2: 1 }, // FARIS DENANDA ADITYA FIRDAUS, S.Kom (PPPK)
  137: { tl1: 2 }, // SULFAS TRIANI RAMBIATI, S.E. (PPPK)
};

function makeOktoberOfficialRecord(
  periodPrefix: string,
  row: OktoberOfficialRawRow,
  sheetKey: 'pns' | 'pppk'
): EmployeeRecord {
  const [no, nama, nip, golongan, kategori, unit, jabatan, kelasJabatan, tppDasar, skp, penalties, plt, tptgr] = row;
  const mergedPenalties: AttendancePenalties = {
    ...EMPTY_PENALTIES,
    ...(penalties || {}),
  };

  return {
    id: `${periodPrefix}-${sheetKey}-${no}`,
    no,
    nama,
    nip,
    golongan,
    kategori,
    unit,
    jabatan,
    kelasJabatan,
    tppDasar,
    skp,
    penalties: mergedPenalties,
    plt: plt ?? null,
    tptgr: tptgr ?? 0,
  };
}

function makePemetaanRecord(
  periodPrefix: string,
  row: PemetaanRawRow,
  override?: {
    skp?: SkpPredicate;
    penalties?: Partial<AttendancePenalties>;
    plt?: EmployeeRecord['plt'];
    pph21TarifOverride?: number;
    tptgr?: number;
  }
): EmployeeRecord {
  const [no, nama, nip, golongan, kategori, unit, jabatan, kelasJabatan, tppOverride, defaultPlt, catatan] = row;
  const tppDasar =
    tppOverride ?? getAllowedSkTppValues(kategori, kelasJabatan, unit, jabatan).primary;
  const mergedPenalties: AttendancePenalties = {
    ...EMPTY_PENALTIES,
    ...(override?.penalties || {}),
    apel: 0, // Kolom Apel Pagi dikosongkan pada Form Validasi November 2026+
  };

  return {
    id: `${periodPrefix}-pem-${no}`,
    no,
    nama,
    nip,
    golongan,
    kategori,
    unit,
    jabatan,
    kelasJabatan,
    tppDasar,
    skp: override?.skp || 'BAIK',
    penalties: mergedPenalties,
    plt: override?.plt !== undefined ? override.plt : defaultPlt || null,
    tptgr: override?.tptgr ?? 0,
    ...(typeof override?.pph21TarifOverride === 'number'
      ? { pph21TarifOverride: override.pph21TarifOverride }
      : {}),
    ...(catatan ? { catatan } : {}),
  };
}

export function buildOktober2026OfficialEmployees(periodPrefix = 'okt-2026-10'): EmployeeRecord[] {
  const pnsRows = RAW_OKTOBER_2026_PNS.map((r) => makeOktoberOfficialRecord(periodPrefix, r, 'pns'));
  const pppkRows = RAW_OKTOBER_2026_PPPK.map((r) => makeOktoberOfficialRecord(periodPrefix, r, 'pppk'));
  return [...pnsRows, ...pppkRows];
}

export function isMatchesOktober2026Official(employees: EmployeeRecord[]): boolean {
  const expectedTotal = RAW_OKTOBER_2026_PNS.length + RAW_OKTOBER_2026_PPPK.length;
  if (employees.length !== expectedTotal) return false;

  const matchesRow = (emp: EmployeeRecord | undefined, target: OktoberOfficialRawRow, isPppk: boolean): boolean => {
    if (!emp || emp.no !== target[0]) return false;
    if (isPppk ? emp.kategori !== 'PPPK' : emp.kategori !== target[4]) return false;
    if (emp.nama.trim() !== target[1].trim()) return false;
    if (emp.nip.replace(/\D/g, '') !== target[2].replace(/\D/g, '')) return false;
    if (emp.golongan !== target[3]) return false;
    if (emp.jabatan.trim() !== target[6].trim()) return false;
    if (emp.kelasJabatan !== target[7]) return false;
    if (emp.tppDasar !== target[8]) return false;
    if (emp.skp !== target[9]) return false;
    if ((emp.tptgr ?? 0) !== (target[12] ?? 0)) return false;

    const expPen: AttendancePenalties = { ...EMPTY_PENALTIES, ...(target[10] || {}) };
    for (const key of Object.keys(EMPTY_PENALTIES) as Array<keyof AttendancePenalties>) {
      if ((emp.penalties?.[key] ?? 0) !== expPen[key]) return false;
    }

    const expPlt = target[11] ?? null;
    if (Boolean(emp.plt) !== Boolean(expPlt)) return false;
    if (emp.plt && expPlt) {
      if (
        emp.plt.jabatanPlt !== expPlt.jabatanPlt ||
        emp.plt.tppPltDasar !== expPlt.tppPltDasar ||
        emp.plt.skpPlt !== expPlt.skpPlt ||
        emp.plt.potPltPersen !== expPlt.potPltPersen
      ) {
        return false;
      }
    }
    return true;
  };

  for (let i = 0; i < RAW_OKTOBER_2026_PNS.length; i++) {
    if (!matchesRow(employees[i], RAW_OKTOBER_2026_PNS[i], false)) return false;
  }
  for (let i = 0; i < RAW_OKTOBER_2026_PPPK.length; i++) {
    if (!matchesRow(employees[RAW_OKTOBER_2026_PNS.length + i], RAW_OKTOBER_2026_PPPK[i], true)) {
      return false;
    }
  }
  return true;
}

export function needsOktoberOfficialMigration(period: PeriodReport): boolean {
  const { employees, signatories } = period;
  const expectedTotal = RAW_OKTOBER_2026_PNS.length + RAW_OKTOBER_2026_PPPK.length;
  if (employees.length !== expectedTotal) return true;
  if (
    employees.some(
      (e) => e.id.startsWith('pem-2026-10-') || e.id.startsWith('2026-10-')
    )
  ) {
    return true;
  }

  // Repair stale signatories or core identity/official dataset markers (e.g. wiped apel or missing tptgr)
  if (
    signatories?.tanggalSurat !== 'Oktober 2026' ||
    signatories?.sekdaNama !== DEFAULT_SIGNATORIES.sekdaNama ||
    signatories?.sekdaNip !== DEFAULT_SIGNATORIES.sekdaNip
  ) {
    return true;
  }

  for (let i = 0; i < RAW_OKTOBER_2026_PNS.length; i++) {
    const emp = employees[i];
    const target = RAW_OKTOBER_2026_PNS[i];
    if (
      !emp ||
      emp.no !== target[0] ||
      emp.nama.trim() !== target[1].trim() ||
      emp.kategori !== target[4] ||
      emp.nip.replace(/\D/g, '') !== target[2].replace(/\D/g, '') ||
      emp.golongan !== target[3] ||
      emp.jabatan.trim() !== target[6].trim() ||
      emp.kelasJabatan !== target[7] ||
      emp.tppDasar !== target[8]
    ) {
      return true;
    }
  }
  for (let i = 0; i < RAW_OKTOBER_2026_PPPK.length; i++) {
    const emp = employees[RAW_OKTOBER_2026_PNS.length + i];
    const target = RAW_OKTOBER_2026_PPPK[i];
    if (
      !emp ||
      emp.no !== target[0] ||
      emp.nama.trim() !== target[1].trim() ||
      emp.kategori !== 'PPPK' ||
      emp.nip.replace(/\D/g, '') !== target[2].replace(/\D/g, '') ||
      emp.golongan !== target[3] ||
      emp.jabatan.trim() !== target[6].trim() ||
      emp.kelasJabatan !== target[7] ||
      emp.tppDasar !== target[8]
    ) {
      return true;
    }
  }

  const rohmad = employees.find((e) => e.no === 56 && e.kategori !== 'PPPK');
  const irwanto = employees.find((e) => e.no === 57 && e.kategori !== 'PPPK');
  const fahmi = employees.find((e) => e.no === 90 && e.kategori !== 'PPPK');
  if (!rohmad || rohmad.tptgr !== 1) return true;
  if (!irwanto || irwanto.penalties.apel !== 12 || irwanto.penalties.tk !== 14) return true;
  if (!fahmi || fahmi.penalties.apel !== 15 || fahmi.penalties.tk !== 19) return true;

  return false;
}

export function isMatchesPemetaanOrder(employees: EmployeeRecord[]): boolean {
  if (employees.length !== RAW_PEMETAAN_NOV_2026.length) return false;
  for (let i = 0; i < RAW_PEMETAAN_NOV_2026.length; i++) {
    const emp = employees[i];
    const target = RAW_PEMETAAN_NOV_2026[i];
    if (!emp || emp.no !== target[0]) return false;
    if (emp.nama.trim() !== target[1].trim()) return false;
    if (emp.nip.replace(/\D/g, '') !== target[2].replace(/\D/g, '')) return false;
    if (emp.golongan !== target[3]) return false;
    if (emp.kategori !== target[4]) return false;
    if (emp.jabatan.trim() !== target[6].trim()) return false;
    if (emp.kelasJabatan !== target[7]) return false;
    if ((emp.penalties?.apel ?? 0) !== 0) return false;
  }
  return true;
}

function normalizeMatchName(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function buildPemetaanEmployeesForPeriod(
  periodId: string,
  existingEmployees: EmployeeRecord[] = [],
  preserveNonApelData = true
): {
  employees: EmployeeRecord[];
  idMap: Map<string, string>;
} {
  const byId = new Map<string, EmployeeRecord>();
  const byNipAndName = new Map<string, EmployeeRecord>();
  const byUniqueNip = new Map<string, EmployeeRecord>();
  const nipCountsExisting = new Map<string, number>();

  for (const e of existingEmployees) {
    byId.set(e.id, e);
    const cleanNip = e.nip.replace(/\D/g, '');
    if (!cleanNip) continue;
    nipCountsExisting.set(cleanNip, (nipCountsExisting.get(cleanNip) ?? 0) + 1);
    const compKey = `${cleanNip}::${normalizeMatchName(e.nama)}`;
    if (!byNipAndName.has(compKey)) {
      byNipAndName.set(compKey, e);
    }
    if (!byUniqueNip.has(cleanNip)) {
      byUniqueNip.set(cleanNip, e);
    }
  }

  const nipCountsTarget = new Map<string, number>();
  for (const row of RAW_PEMETAAN_NOV_2026) {
    const cleanNip = row[2].replace(/\D/g, '');
    if (cleanNip) {
      nipCountsTarget.set(cleanNip, (nipCountsTarget.get(cleanNip) ?? 0) + 1);
    }
  }

  const idMap = new Map<string, string>();
  const prefix = `pem-${periodId}`;

  const employees = RAW_PEMETAAN_NOV_2026.map((row) => {
    const targetId = `${prefix}-pem-${row[0]}`;
    const cleanNip = row[2].replace(/\D/g, '');
    const compKey = `${cleanNip}::${normalizeMatchName(row[1])}`;
    let existing: EmployeeRecord | undefined;

    if (preserveNonApelData) {
      const byExactId = byId.get(targetId);
      if (byExactId && byExactId.nip.replace(/\D/g, '') === cleanNip) {
        existing = byExactId;
      } else if (byNipAndName.has(compKey)) {
        existing = byNipAndName.get(compKey);
      } else if (
        (nipCountsExisting.get(cleanNip) ?? 0) === 1 &&
        (nipCountsTarget.get(cleanNip) ?? 0) === 1
      ) {
        existing = byUniqueNip.get(cleanNip);
      }
    }

    const nextRec = makePemetaanRecord(
      prefix,
      row,
      existing
        ? {
            skp: existing.skp,
            penalties: { ...existing.penalties, apel: 0 },
            pph21TarifOverride: existing.pph21TarifOverride,
            tptgr: existing.tptgr,
            plt: row[9] ?? existing.plt ?? null,
          }
        : undefined
    );
    if (existing) {
      idMap.set(existing.id, nextRec.id);
    }
    return nextRec;
  });

  return { employees, idMap };
}

export const DEFAULT_SIGNATORIES: SignatoryConfig = {
  kota: 'Gerung',
  tanggalSurat: 'November 2026',
  sekdaNama: 'Drs. H. FAUZAN HUSNIADI, M.M',
  sekdaNip: '19740816 199402 1 002',
  sekdaJabatan: 'SEKRETARIS DAERAH KABUPATEN LOMBOK BARAT',
  bkpsdmNama: 'MUJIYANTO, SH.',
  bkpsdmNip: '19711006 199203 1 008',
  bkpsdmJabatan: 'KEPALA BIDANG PENILAIAN KINERJA APARATUR & PENGHARGAAN BKPSDM KAB. LOMBOK BARAT',
  verifikatorNama: '',
  verifikatorNip: '',
  statusValidasiBkpsdm: 'MENUNGGU',
};

function buildDailyLogsMap(
  employees: EmployeeRecord[],
  bulan: number,
  tahun: number
): Record<string, Record<number, any>> {
  const calendar = getMonthCalendar(bulan, tahun);
  const logs: Record<string, Record<number, any>> = {};
  for (const emp of employees) {
    logs[emp.id] = generateSampleMonthlyLogsFromPenalties(emp.penalties, calendar);
  }
  return logs;
}

const FISCAL_MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export function buildNovember2026OfficialEmployees(periodPrefix = 'pem-2026-11'): EmployeeRecord[] {
  return RAW_PEMETAAN_NOV_2026.map((row) =>
    makePemetaanRecord(periodPrefix, row, {
      skp: 'BAIK',
      penalties: RAW_NOVEMBER_2026_PENALTIES[row[0]] || {},
      plt: row[9] ?? null,
      tptgr: 0,
    })
  );
}

export function isMatchesNovember2026Official(employees: EmployeeRecord[]): boolean {
  if (employees.length !== RAW_PEMETAAN_NOV_2026.length) return false;
  for (let i = 0; i < RAW_PEMETAAN_NOV_2026.length; i++) {
    const emp = employees[i];
    const row = RAW_PEMETAAN_NOV_2026[i];
    if (!emp || emp.no !== row[0]) return false;
    if (emp.nama.trim() !== row[1].trim()) return false;
    if (emp.nip.replace(/\D/g, '') !== row[2].replace(/\D/g, '')) return false;
    if (emp.golongan !== row[3]) return false;
    if (emp.kategori !== row[4]) return false;
    if (emp.jabatan.trim() !== row[6].trim()) return false;
    if (emp.kelasJabatan !== row[7]) return false;
    const expectedTpp =
      row[8] ?? getAllowedSkTppValues(row[4], row[7], row[5], row[6]).primary;
    if (emp.tppDasar !== expectedTpp) return false;
    if (emp.skp !== 'BAIK') return false;
    if ((emp.tptgr ?? 0) !== 0) return false;

    const expPen: AttendancePenalties = {
      ...EMPTY_PENALTIES,
      ...(RAW_NOVEMBER_2026_PENALTIES[row[0]] || {}),
      apel: 0,
    };
    for (const key of Object.keys(EMPTY_PENALTIES) as Array<keyof AttendancePenalties>) {
      if ((emp.penalties?.[key] ?? 0) !== expPen[key]) return false;
    }

    const expPlt = row[9] ?? null;
    if (Boolean(emp.plt) !== Boolean(expPlt)) return false;
    if (emp.plt && expPlt) {
      if (
        emp.plt.jabatanPlt !== expPlt.jabatanPlt ||
        emp.plt.tppPltDasar !== expPlt.tppPltDasar ||
        emp.plt.skpPlt !== expPlt.skpPlt ||
        emp.plt.potPltPersen !== expPlt.potPltPersen
      ) {
        return false;
      }
    }
  }
  return true;
}

export function needsNovemberOfficialMigration(period: PeriodReport): boolean {
  const { employees, signatories } = period;
  if (!isMatchesPemetaanOrder(employees)) return true;
  if (
    signatories?.tanggalSurat !== 'November 2026' ||
    signatories?.sekdaNama !== DEFAULT_SIGNATORIES.sekdaNama ||
    signatories?.sekdaNip !== DEFAULT_SIGNATORIES.sekdaNip
  ) {
    return true;
  }

  // Pastikan setiap baris memiliki nominal TPP Dasar & PLT resmi serta seluruh Lembar PPPK (26 ASN)
  // benar-benar identik dengan Form Validasi November 2026 (mencegah data lama Firestore tetap bertahan).
  const penaltyKeys = Object.keys(EMPTY_PENALTIES) as Array<keyof AttendancePenalties>;
  for (let i = 0; i < RAW_PEMETAAN_NOV_2026.length; i++) {
    const emp = employees[i];
    const row = RAW_PEMETAAN_NOV_2026[i];
    const expectedTpp =
      row[8] ?? getAllowedSkTppValues(row[4], row[7], row[5], row[6]).primary;
    if (emp.tppDasar !== expectedTpp) return true;

    const expPlt = row[9] ?? null;
    if (Boolean(emp.plt) !== Boolean(expPlt)) return true;
    if (emp.plt && expPlt) {
      if (
        emp.plt.jabatanPlt !== expPlt.jabatanPlt ||
        emp.plt.tppPltDasar !== expPlt.tppPltDasar ||
        emp.plt.skpPlt !== expPlt.skpPlt ||
        emp.plt.potPltPersen !== expPlt.potPltPersen
      ) {
        return true;
      }
    }

    if (row[4] === 'PPPK') {
      if (emp.skp !== 'BAIK' || (emp.tptgr ?? 0) !== 0) return true;
      const expPen: AttendancePenalties = {
        ...EMPTY_PENALTIES,
        ...(RAW_NOVEMBER_2026_PENALTIES[row[0]] || {}),
        apel: 0,
      };
      for (const k of penaltyKeys) {
        if ((emp.penalties?.[k] ?? 0) !== expPen[k]) return true;
      }
    }
  }

  // Deteksi sisa potongan kloningan Oktober / pra-resmi pada PNS penanda utama November 2026
  const irwanto = employees.find((e) => e.no === 66 && e.kategori === 'PNS');
  const fahmi = employees.find((e) => e.no === 106 && e.kategori === 'PNS');
  const muzaffar = employees.find((e) => e.no === 119 && e.kategori === 'PNS');
  if (!irwanto || irwanto.penalties.tk !== 3 || irwanto.penalties.none !== 3) return true;
  if (!fahmi || fahmi.penalties.tk !== 13 || fahmi.penalties.none !== 2) return true;
  if (!muzaffar || muzaffar.penalties.tl3 !== 1) return true;

  return false;
}

export function createInitialPeriods(): PeriodReport[] {
  const novEmployees: EmployeeRecord[] = buildNovember2026OfficialEmployees('pem-2026-11');

  const oktEmployees: EmployeeRecord[] = buildOktober2026OfficialEmployees('okt-2026-10');

  const sepEmployees: EmployeeRecord[] = oktEmployees.map((emp) => {
    const cleanPen = { ...EMPTY_PENALTIES };
    if (emp.penalties.tk > 0 || emp.penalties.tl3 > 0) {
      cleanPen.tl1 = 2;
      cleanPen.tl2 = 1;
    } else if (emp.penalties.none > 0) {
      cleanPen.tl1 = 1;
    }
    return {
      ...emp,
      id: emp.id.replace('okt-2026-10-', 'okt-2026-09-'),
      skp: 'BAIK',
      penalties: { ...cleanPen, apel: 0 },
    };
  });

  const historicalMonths: Array<{ bulan: number; penaltyScale: number; tkEvery: number; noneEvery: number }> = [
    { bulan: 8, penaltyScale: 0.7, tkEvery: 29, noneEvery: 9 },
    { bulan: 7, penaltyScale: 0.55, tkEvery: 34, noneEvery: 11 },
    { bulan: 6, penaltyScale: 0.9, tkEvery: 24, noneEvery: 7 },
    { bulan: 5, penaltyScale: 0.65, tkEvery: 31, noneEvery: 10 },
    { bulan: 4, penaltyScale: 0.8, tkEvery: 26, noneEvery: 8 },
    { bulan: 3, penaltyScale: 0.5, tkEvery: 38, noneEvery: 12 },
    { bulan: 2, penaltyScale: 0.45, tkEvery: 42, noneEvery: 14 },
    { bulan: 1, penaltyScale: 0.6, tkEvery: 35, noneEvery: 10 },
  ];

  const earlierPeriods: PeriodReport[] = historicalMonths.map((cfg) => {
    const monthStr = String(cfg.bulan).padStart(2, '0');
    const label = `${FISCAL_MONTH_NAMES[cfg.bulan - 1]} 2026`;
    const prefix = `2026-${monthStr}`;
    const employees: EmployeeRecord[] = oktEmployees.map((emp, idx) => {
      const scaled = { ...EMPTY_PENALTIES };
      if ((idx + cfg.bulan) % cfg.tkEvery === 0) scaled.tk = 1;
      if ((idx + cfg.bulan) % cfg.noneEvery === 0) scaled.none = 1;
      if (emp.penalties.tl1 > 0) scaled.tl1 = Math.max(0, Math.round(emp.penalties.tl1 * cfg.penaltyScale));
      if (emp.penalties.tl2 > 0) scaled.tl2 = Math.max(0, Math.round(emp.penalties.tl2 * cfg.penaltyScale));
      return {
        ...emp,
        id: `${prefix}-${emp.kategori === 'PPPK' ? 'pppk' : 'pns'}-${emp.no}`,
        skp: idx % 45 === 0 && cfg.bulan % 2 === 0 ? 'BUTUH PERBAIKAN' : 'BAIK',
        penalties: { ...scaled, apel: 0 },
      };
    });

    return {
      id: prefix,
      bulan: cfg.bulan,
      tahun: 2026,
      label,
      employees,
      dailyLogs: {},
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: label },
      updatedAt: `2026-${monthStr}-28T16:00:00Z`,
    };
  });

  return [
    {
      id: '2026-11',
      bulan: 11,
      tahun: 2026,
      label: 'November 2026',
      employees: novEmployees,
      dailyLogs: buildDailyLogsMap(novEmployees, 11, 2026),
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: 'November 2026', statusValidasiBkpsdm: 'SESUAI' },
      updatedAt: '2026-11-30T10:00:00Z',
    },
    {
      id: '2026-10',
      bulan: 10,
      tahun: 2026,
      label: 'Oktober 2026',
      employees: oktEmployees,
      dailyLogs: buildDailyLogsMap(oktEmployees, 10, 2026),
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: 'Oktober 2026', statusValidasiBkpsdm: 'MENUNGGU' },
      updatedAt: '2026-11-26T21:41:00Z',
    },
    {
      id: '2026-09',
      bulan: 9,
      tahun: 2026,
      label: 'September 2026',
      employees: sepEmployees,
      dailyLogs: buildDailyLogsMap(sepEmployees, 9, 2026),
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: 'September 2026', statusValidasiBkpsdm: 'SESUAI' },
      updatedAt: '2026-10-07T10:00:00Z',
    },
    ...earlierPeriods,
  ];
}
