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
import { generateSampleMonthlyLogsFromPenalties, getMonthCalendar } from '../utils/attendanceCalculator';

type RawRow = [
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
  pen?: Partial<AttendancePenalties>,
  plt?: EmployeeRecord['plt'],
  tptgr?: number
];

function makeRecord(prefix: string, r: RawRow): EmployeeRecord {
  return {
    id: `${prefix}-${r[0]}`,
    no: r[0],
    nama: r[1],
    nip: r[2],
    golongan: r[3],
    kategori: r[4],
    unit: r[5],
    jabatan: r[6],
    kelasJabatan: r[7],
    tppDasar: r[8],
    skp: r[9],
    penalties: { ...EMPTY_PENALTIES, ...(r[10] || {}) },
    plt: r[11] || null,
    tptgr: r[12] || 0,
  };
}

const RAW_PNS_OKT_2026: RawRow[] = [
  [1, 'H. SAEPUL AKHKAM, S.Ag., M.Hum', '197306162006041008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Pj. Sekretaris Daerah', 15, 25000000, 'SANGAT BAIK'],
  [2, 'H. MUHAMAD FAJAR TAUFIK, S.H., M.Ed', '196810041993031008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Pemerintahan Hukum dan Politik', 13, 7750000, 'BAIK'],
  [3, 'Hj. DAMAYANTI WIDYANINGRUM, S.P., M.Si', '197105181998032005', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Ekonomi, Keuangan dan Pembangunan', 13, 7750000, 'SANGAT BAIK', { tl1: 1, p1: 1 }],
  [4, 'H. SUBARDI, S.K.M., M.Kes', '197412312000031021', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Staf Ahli Bidang Kemasyarakatan dan Sumber Daya Manusia', 13, 7750000, 'BAIK'],
  [5, 'H. SAEPUL AKHKAM, S.Ag., M.Hum', '197306162006041008', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Pemerintahan dan Kesejahteraan Rakyat (ASISTEN I)', 14, 16000000, 'BAIK'],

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

  [17, "Dr. MUTMA'INNAH, S.Pd., M.P.Mat", '198102252003122000', 'IV/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Kepala Bagian Kesejahteraan Rakyat', 12, 7000000, 'BAIK'],
  [18, 'NELLIFANI, S.Pd', '198207292010012005', 'III/d', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl2: 2 }],
  [19, 'BAIQ MEGASARI, S.Adm', '196812312007012384', 'III/b', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK'],
  [20, 'MURSIDIN, S.Adm', '197903282000031002', 'III/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, tl2: 1, tl3: 2, tl4: 1, none: 2 }],
  [21, 'ABDI MANAF', '196908182002121007', 'III/a', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Operator Layanan Operasional', 3, 1250000, 'BAIK'],
  [22, 'INDRA FAUZI, S.E', '198006092010011009', 'II/d', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tl4: 4 }],
  [23, 'AHMAD, S.IP', '197412312012121021', 'II/c', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, tl2: 2, tl4: 1, none: 1 }],
  [24, 'SAIPUL', '197112312007011132', 'II/b', 'PNS', 'Bagian Kesejahteraan Rakyat', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK'],

  [25, 'H. BAGUS DWIPAYANA, S.H., M.H', '197109202000031006', 'IV/b', 'PNS', 'Bagian Hukum', 'Kepala Bagian Hukum', 12, 7000000, 'BAIK', { tl1: 1 }],
  [26, 'ANISA WINDRADINI, S.H', '198010072006042026', 'III/d', 'PNS', 'Bagian Hukum', 'Perancang Peraturan Perundang-undangan Ahli Muda', 9, 3000000, 'BAIK', { tl1: 1, tl2: 2 }],
  [27, 'DAHLIA NUR, S.H', '198005012010012019', 'III/c', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Muda', 9, 3000000, 'BAIK', { tl1: 4, tl2: 3 }],
  [28, 'AGUS WAHYUDI, S.H', '198508092011011005', 'III/d', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Muda', 9, 3000000, 'BAIK'],
  [29, 'PRIJONO MUGIBASKORO, S.H.', '197602281999031006', 'III/c', 'PNS', 'Bagian Hukum', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 1, p1: 1 }],
  [30, 'SUHARTA WIJAYA, S.H', '197008142009011006', 'III/b', 'PNS', 'Bagian Hukum', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tk: 4, tl2: 4, tl3: 7 }],
  [31, 'HESTI LESTARI, S.H', '199709042025052007', 'III/a', 'PNS', 'Bagian Hukum', 'Analis Hukum Ahli Pertama', 7, 1750000, 'BAIK', { tl1: 4, p1: 1 }],
  [32, 'FAIZAH', '197810122008012022', 'II/c', 'PNS', 'Bagian Hukum', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 3, tl2: 5, tl3: 2 }],

  [33, 'H. AKHMAD SAIKHU, S.E., M.M', '196708201997031004', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Perekonomian dan Pembangunan (ASISTEN II)', 14, 16000000, 'BAIK', { p1: 1 }],
  [34, 'ABUBAKAR, S.E., M.M', '197001091993031012', 'IV/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Kepala Bagian Perekonomian dan Adm. Pembangunan', 12, 7000000, 'BAIK'],
  [35, 'SUSI AGUSTINA, S.E', '198305162005012009', 'III/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK'],
  [36, 'EKA SUPRIHASTINI, S.E., M.Ak', '198503242010012022', 'III/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK', { tl1: 2, tl2: 1 }],
  [37, 'HERNAWATI, S.E', '197802282010012004', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, none: 1 }],
  [38, 'ISMAYATI', '198105162003122008', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 3, tl2: 2, tl3: 1 }],
  [39, 'NI NENGAH SUTIARTINI', '197006222007012023', 'III/a', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 1, none: 1 }],
  [40, 'LALU ASRI WIJAYA', '198112062008011012', 'III/a', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'KURANG', { apel: 2, tl1: 2, tl2: 4, p1: 1 }],
  [41, 'RUSTAMAJI', '197705252007011020', 'II/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2, tl2: 1 }],
  [42, 'YUSNIDAR PRIHARTOMO, S.Adm', '198311162002121008', 'III/b', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 5, tl2: 1, none: 2 }],
  [43, 'Hj. ZULAIPAH, S.Adm', '198012312008012052', 'II/d', 'PNS', 'Bagian Perekonomian & Adm. Pembangunan', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tk: 1, tl1: 2, tl2: 2, none: 3 }],

  [44, 'YUNG SAVITRI, S.T., M.T', '197804022008012036', 'III/d', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Kepala Bagian Pengadaan Barang / Jasa', 12, 7000000, 'BAIK', { tl1: 1, p1: 1 }],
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
  [57, 'IRWANTO', '197904062002121002', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 14, apel: 12, tl1: 1, tl2: 2, tl3: 3, tl4: 1, tl5: 1, tl6: 1, p1: 1 }],
  [58, 'LIA SINTYA KAESAL VINIA, S.A.P', '198508092010012030', 'III/a', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { none: 1 }],
  [59, 'ZAENUDIN', '198207092012121005', 'II/b', 'PNS', 'Bagian Pengadaan Barang & Jasa', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 2, tl2: 2 }],

  [60, 'Drs. H. FAUZAN HUSNIADI, M.M.', '197408161994021002', 'IV/c', 'PNS', 'Pimpinan & Staf Ahli', 'Asisten Administrasi Umum (ASISTEN III)', 14, 16000000, 'SANGAT BAIK'],
  [61, 'LALU RIFHANDANI, S.IP', '198807132007011001', 'IV/a', 'PNS', 'Bagian Umum', 'Kepala Bagian Umum', 12, 7000000, 'BAIK', {}, { jabatanPlt: 'Plt. Kepala Bagian Protokol dan Komunikasi Pimpinan', kelasPlt: 12, tppPltDasar: 7000000, skpPlt: 'BAIK', potPltPersen: 0 }],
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

  [86, 'SULISTIONO PRIHARTONO, S.STP', '197808281996121002', 'IV/a', 'PNS', 'Bagian Organisasi', 'Kepala Bagian Organisasi', 12, 7000000, 'BAIK', { none: 1 }],
  [87, 'SAFIANTO, S.Sos.', '197007141990031008', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis Sumber Daya Manusia Aparatur Ahli Muda', 9, 3000000, 'BAIK', { none: 1 }],
  [88, 'AGUS SURYAWAN, S.E', '197408172008011024', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK', { tl1: 3, tl2: 3 }],
  [89, 'BAIQ TIA SASMITHA RAMADHANI, S.STP, M.M', '199103192012062001', 'III/d', 'PNS', 'Bagian Organisasi', 'Analis Kebijakan Ahli Muda', 9, 3000000, 'BAIK'],
  [90, 'M. FAHMI, S.T.', '197910022006041009', 'III/c', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tk: 19, apel: 15, tl1: 1 }],
  [91, 'ENDANG CAHYANI, A.Md', '198012302008012014', 'III/c', 'PNS', 'Bagian Organisasi', 'Pengolah Data dan Informasi', 6, 1500000, 'BAIK', { tl1: 1, none: 1 }],
  [92, 'LALU AZIS FITRIADI, S.Adm', '197410022007011007', 'III/c', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 1 }],
  [93, 'RISKA YULIANTI, S.Kom', '199607092019032005', 'III/a', 'PNS', 'Bagian Organisasi', 'Pranata Komputer Ahli Pertama', 8, 1850000, 'BAIK', { tl1: 3, tl2: 1, p2: 1 }],
  [94, 'LALU ARYSMAN', '196903101994021002', 'III/b', 'PNS', 'Bagian Organisasi', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tk: 3, none: 2 }],
  [95, 'SUHAINIYAH, S.Pd', '197903012009012004', 'III/a', 'PNS', 'Bagian Organisasi', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK'],
  [96, 'SABARIANI', '197702132007012023', 'II/c', 'PNS', 'Bagian Organisasi', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { none: 1 }],
  [97, 'MARZUKI', '196812312007011267', 'II/a', 'PNS', 'Bagian Organisasi', 'Pengelola Umum Operasional', 3, 1250000, 'BAIK', { tk: 1, tl2: 1, p2: 1 }],

  [98, 'RULLY MAHENDRA, S.E.', '197510162009011005', 'III/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pranata Hubungan Masyarakat Ahli Muda', 9, 3000000, 'BAIK'],
  [99, 'MUZAFFAR MAULIDI, S.Pd', '197603132002121005', 'III/b', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { none: 1 }],
  [100, 'DEWI KOMALA SARI, S.E.', '198510182009012004', 'III/b', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 1 }],
  [101, 'LALU BUDI DARMA, S.I.Kom', '197907282009011007', 'II/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Penelaah Teknis Kebijakan', 7, 1750000, 'BAIK', { tl1: 2, none: 1 }],
  [102, 'NURMAYANI, S.Adm', '198104072009012005', 'II/d', 'PNS', 'Bagian Protokol & Komunikasi Pimpinan', 'Pengadministrasi Perkantoran', 5, 1300000, 'BAIK', { tl1: 1, p1: 1 }],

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

const RAW_PPPK_OKT_2026: RawRow[] = [
  [1, 'LALU AGUS AWALUDIN, S.E', '198308012023211015', 'IX', 'PPPK', 'Bagian Perencanaan & Keuangan', 'Ahli Pertama Perencana', 8, 750000, 'BAIK'],
  [2, 'TINA YULIA, S.Adm', '199808222023212010', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Sumber Daya Manusia Aparatur', 8, 750000, 'BAIK', { tl1: 1, p1: 1 }],
  [3, 'IDA EKAWATI, S.Adm.', '197812092024212002', 'IX', 'PPPK', 'Bagian Tata Pemerintahan', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK', { tl1: 2 }],
  [4, 'KURNIAWAN, S.HI', '198004022024211005', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Ahli Pertama Pranata Hubungan Masyarakat', 8, 750000, 'BAIK', { tl1: 2, tl2: 1 }],
  [5, 'MUH. HIDAYAT, S.H', '198208262024211002', 'IX', 'PPPK', 'Bagian Hukum', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [6, 'NIRMALASARI, S.Adm.', '199303062024212042', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Sumber Daya Manusia Aparatur', 8, 750000, 'BAIK'],
  [7, 'YATI HANDAYANI, S.Sos.', '198403152024212023', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [8, 'YULIANA ANGGRAENI, S.T', '198411012024212018', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Ahli Pertama Penggerak Swadaya Masyarakat', 8, 750000, 'BAIK'],
  [9, 'DEDI IRAWAN, S.IP.', '198503302024211002', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [10, 'SULFAS TRIANI RAMBIATI, S.E.', '198506102024212031', 'IX', 'PPPK', 'Bagian Perencanaan & Keuangan', 'Ahli Pertama Perencana', 8, 750000, 'BAIK', { tl1: 2 }],
  [11, 'HARY SUHARMAN, S.I.P', '198601312021211003', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Sumber Daya Manusia Aparatur', 8, 750000, 'BAIK', { tl1: 1, tl2: 2, tl3: 3, tl4: 1, p1: 2, p2: 3, p3: 1 }],
  [12, 'MAHMUD HURRY, S.Adm', '199103012024211009', 'IX', 'PPPK', 'Bagian Kesejahteraan Rakyat', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK', { tl1: 2, none: 3 }],
  [13, 'GITAMAYA TRI HAPSARI, S.T.', '199303062024212042', 'IX', 'PPPK', 'Bagian Perekonomian & Adm. Pembangunan', 'Ahli Pertama Penggerak Swadaya Masyarakat', 8, 750000, 'BAIK'],
  [14, 'ANANG NUGROHO, S.Kom', '199502132024211005', 'IX', 'PPPK', 'Bagian Pengadaan Barang & Jasa', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [15, 'RAHMATULLAH ADI SAPUTRA, S.Kom', '199603152024211006', 'IX', 'PPPK', 'Bagian Organisasi', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK'],
  [16, 'FARIS DENANDA ADITYA FIRDAUS, S.Kom', '199703242024211018', 'IX', 'PPPK', 'Bagian Pengadaan Barang & Jasa', 'Ahli Pertama Analis Kebijakan', 8, 750000, 'BAIK', { tk: 2, tl1: 3, none: 2 }],
  [17, 'ERA REFORMASIANTI, S.Pt', '199806052024212044', 'IX', 'PPPK', 'Bagian Protokol & Komunikasi Pimpinan', 'Ahli Pertama Pranata Hubungan Masyarakat', 8, 750000, 'BAIK', { tl1: 4 }],
  [18, 'SAPIURAHMAN, A.Md', '198207082024211003', 'VII', 'PPPK', 'Bagian Umum', 'Arsiparis Terampil', 7, 700000, 'BAIK'],
];

export const DEFAULT_SIGNATORIES: SignatoryConfig = {
  kota: 'Gerung',
  tanggalSurat: 'Oktober 2026',
  sekdaNama: 'Drs. H. FAUZAN HUSNIADI, MM',
  sekdaNip: '19740816 199402 1 002',
  sekdaJabatan: 'SEKRETARIS DAERAH KABUPATEN LOMBOK BARAT',
  bkpsdmNama: 'MUJIYANTO, SH.',
  bkpsdmNip: '19711006 199203 1 008',
  bkpsdmJabatan: 'KEPALA BIDANG PENILAIAN KINERJA APARATUR & PENGHARGAAN BKPSDM KAB. LOMBOK BARAT',
  verifikatorNama: 'Tim Verifikator BKPSDM Kab. Lombok Barat',
  verifikatorNip: '',
  statusValidasiBkpsdm: 'SESUAI',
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

export function createInitialPeriods(): PeriodReport[] {
  const oktEmployees: EmployeeRecord[] = [
    ...RAW_PNS_OKT_2026.map((r) => makeRecord('okt-pns', r)),
    ...RAW_PPPK_OKT_2026.map((r) => makeRecord('okt-pppk', r)),
  ];

  // September 2026 (Form Absensi Validasi Setda Bln September sebagai perbandingan periode sebelumnya)
  const sepEmployees: EmployeeRecord[] = oktEmployees.map((emp) => {
    const cleanPen = { ...EMPTY_PENALTIES };
    if (emp.no === 13 || emp.no === 30 || emp.no === 49) {
      cleanPen.tl1 = 2;
      cleanPen.tl2 = 1;
    } else if (emp.penalties.none > 0) {
      cleanPen.tl1 = 1;
    }
    return {
      ...emp,
      id: emp.id.replace('okt-', 'sep-'),
      skp: 'BAIK',
      penalties: cleanPen,
    };
  });

  // Historical Fiscal Year 2026 (Januari - Agustus 2026) for monthly absorption trend LineChart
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
      if (emp.penalties.apel > 0) scaled.apel = Math.max(0, Math.round(emp.penalties.apel * cfg.penaltyScale));
      return {
        ...emp,
        id: `${prefix}-${emp.kategori.toLowerCase()}-${emp.no}`,
        skp: idx % 45 === 0 && cfg.bulan % 2 === 0 ? 'BUTUH PERBAIKAN' : 'BAIK',
        penalties: scaled,
      };
    });

    return {
      id: prefix,
      bulan: cfg.bulan,
      tahun: 2026,
      label,
      employees,
      dailyLogs: {}, // Dibangun otomatis saat tab Kalkulator dibuka agar penyimpanan tetap ringan
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: label },
      updatedAt: `2026-${monthStr}-28T16:00:00Z`,
    };
  });

  return [
    {
      id: '2026-10',
      bulan: 10,
      tahun: 2026,
      label: 'Oktober 2026',
      employees: oktEmployees,
      dailyLogs: buildDailyLogsMap(oktEmployees, 10, 2026),
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: 'Oktober 2026' },
      updatedAt: '2026-11-26T21:41:00Z',
    },
    {
      id: '2026-09',
      bulan: 9,
      tahun: 2026,
      label: 'September 2026',
      employees: sepEmployees,
      dailyLogs: buildDailyLogsMap(sepEmployees, 9, 2026),
      signatories: { ...DEFAULT_SIGNATORIES, tanggalSurat: 'September 2026' },
      updatedAt: '2026-10-07T10:00:00Z',
    },
    ...earlierPeriods,
  ];
}

