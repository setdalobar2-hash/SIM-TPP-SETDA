import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CalculatedEmployeeTPP, PeriodReport } from '../types/tpp';
import { formatRupiah } from './tppCalculator';
import { SETDA_UNITS } from '../data/regulasiData';

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function mapRowsForExcel(list: CalculatedEmployeeTPP[]) {
  const rows = list.map((e, idx) => ({
    NO: idx + 1,
    'NAMA PEGAWAI': e.nama,
    NIP: e.nip,
    GOL: e.golongan,
    KATEGORI: e.kategori,
    'BAGIAN / UNIT': e.unit,
    JABATAN: e.jabatan,
    KLS: e.kelasJabatan,
    'TPP ASN (Rp)': e.tppDasar,
    'KINERJA 60% (Rp)': e.kinerjaMax,
    'DISIPLIN 40% (Rp)': e.disiplinMax,
    SKP: e.skp,
    '>12': e.penalties.tmkLebih12,
    TK: e.penalties.tk,
    TMKC: e.penalties.tmkc,
    APEL: e.penalties.apel > 0 ? e.penalties.apel : '',
    TL1: e.penalties.tl1,
    TL2: e.penalties.tl2,
    TL3: e.penalties.tl3,
    TL4: e.penalties.tl4,
    TL5: e.penalties.tl5,
    TL6: e.penalties.tl6,
    P1: e.penalties.p1,
    P2: e.penalties.p2,
    P3: e.penalties.p3,
    P4: e.penalties.p4,
    NONE: e.penalties.none,
    TU: e.penalties.tu,
    LHK: e.penalties.lhk,
    SRT: e.penalties.srt,
    TPT: e.penalties.tpt,
    'POT. DISIPLIN (Rp)': e.potDisiplin,
    'POT. PROD (Rp)': e.potProduktivitas,
    'POT. 100% (Rp)': e.pot100,
    'JML POT. TPP (Rp)': e.jmlPotTpp,
    'DEFINITIF (Rp)': e.definitif,
    'JABATAN PLT/PLH': e.plt?.jabatanPlt || '-',
    'TPP PLT 20% (Rp)': e.plt20,
    'POT PLT (Rp)': e.potPlt,
    'PLT BERSIH (Rp)': e.pltBersih,
    'BRUTO (Rp)': e.bruto,
    'TARIF PPH (%)': `${e.pph21Tarif}%`,
    'PPH 21 (Rp)': e.pph21,
    'BPJS 1% (Rp)': e.bpjs,
    'TPTGR (Rp)': e.tptgr,
    'JML POTONGAN (Rp)': e.jmlPotonganPajak,
    'JUMLAH DITERIMA (Rp)': e.jumlahTerima,
    'STATUS VERIFIKASI': e.isVerified ? 'SESUAI' : 'PERLU CEK',
  }));

  const totals = list.reduce(
    (acc, e) => {
      acc.tppDasar += e.tppDasar;
      acc.kinerja += e.kinerjaMax;
      acc.disiplin += e.disiplinMax;
      acc.potDisiplin += e.potDisiplin;
      acc.potProd += e.potProduktivitas;
      acc.pot100 += e.pot100;
      acc.jmlPotTpp += e.jmlPotTpp;
      acc.definitif += e.definitif;
      acc.plt20 += e.plt20;
      acc.potPlt += e.potPlt;
      acc.pltBersih += e.pltBersih;
      acc.bruto += e.bruto;
      acc.pph21 += e.pph21;
      acc.bpjs += e.bpjs;
      acc.tptgr += e.tptgr;
      acc.jmlPotPajak += e.jmlPotonganPajak;
      acc.netto += e.jumlahTerima;
      return acc;
    },
    {
      tppDasar: 0,
      kinerja: 0,
      disiplin: 0,
      potDisiplin: 0,
      potProd: 0,
      pot100: 0,
      jmlPotTpp: 0,
      definitif: 0,
      plt20: 0,
      potPlt: 0,
      pltBersih: 0,
      bruto: 0,
      pph21: 0,
      bpjs: 0,
      tptgr: 0,
      jmlPotPajak: 0,
      netto: 0,
    }
  );

  rows.push({
    NO: '' as any,
    'NAMA PEGAWAI': 'JUMLAH KESELURUHAN',
    NIP: '',
    GOL: '' as any,
    KATEGORI: '' as any,
    'BAGIAN / UNIT': '' as any,
    JABATAN: '',
    KLS: '' as any,
    'TPP ASN (Rp)': totals.tppDasar,
    'KINERJA 60% (Rp)': totals.kinerja,
    'DISIPLIN 40% (Rp)': totals.disiplin,
    SKP: '' as any,
    '>12': '' as any,
    TK: '' as any,
    TMKC: '' as any,
    APEL: '' as any,
    TL1: '' as any,
    TL2: '' as any,
    TL3: '' as any,
    TL4: '' as any,
    TL5: '' as any,
    TL6: '' as any,
    P1: '' as any,
    P2: '' as any,
    P3: '' as any,
    P4: '' as any,
    NONE: '' as any,
    TU: '' as any,
    LHK: '' as any,
    SRT: '' as any,
    TPT: '' as any,
    'POT. DISIPLIN (Rp)': totals.potDisiplin,
    'POT. PROD (Rp)': totals.potProd,
    'POT. 100% (Rp)': totals.pot100,
    'JML POT. TPP (Rp)': totals.jmlPotTpp,
    'DEFINITIF (Rp)': totals.definitif,
    'JABATAN PLT/PLH': '',
    'TPP PLT 20% (Rp)': totals.plt20,
    'POT PLT (Rp)': totals.potPlt,
    'PLT BERSIH (Rp)': totals.pltBersih,
    'BRUTO (Rp)': totals.bruto,
    'TARIF PPH (%)': '',
    'PPH 21 (Rp)': totals.pph21,
    'BPJS 1% (Rp)': totals.bpjs,
    'TPTGR (Rp)': totals.tptgr,
    'JML POTONGAN (Rp)': totals.jmlPotPajak,
    'JUMLAH DITERIMA (Rp)': totals.netto,
    'STATUS VERIFIKASI': '',
  });

  return rows;
}

export function exportToExcel(period: PeriodReport, calculated: CalculatedEmployeeTPP[]): void {
  const wb = XLSX.utils.book_new();
  const pnsList = calculated.filter((e) => e.kategori !== 'PPPK');
  const pppkList = calculated.filter((e) => e.kategori === 'PPPK');

  const baseCols = [
    { wch: 5 }, { wch: 34 }, { wch: 20 }, { wch: 7 }, { wch: 8 }, { wch: 28 }, { wch: 36 }, { wch: 5 },
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 13 },
    ...Array(19).fill({ wch: 5 }),
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 15 },
    { wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 15 },
    { wch: 9 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 16 }, { wch: 15 },
  ];

  // Sheet 1: Semua ASN
  const wsAll = XLSX.utils.json_to_sheet(mapRowsForExcel(calculated));
  wsAll['!cols'] = baseCols;
  XLSX.utils.book_append_sheet(
    wb,
    wsAll,
    period.id <= '2026-11' ? 'Semua ASN' : 'Semua ASN (Pemetaan)'
  );

  // Sheet 2: PNS & CPNS
  const wsPns = XLSX.utils.json_to_sheet(mapRowsForExcel(pnsList));
  wsPns['!cols'] = baseCols;
  XLSX.utils.book_append_sheet(wb, wsPns, 'PNS & CPNS');

  // Sheet 3: PPPK
  const wsPppk = XLSX.utils.json_to_sheet(mapRowsForExcel(pppkList));
  wsPppk['!cols'] = baseCols;
  XLSX.utils.book_append_sheet(wb, wsPppk, 'PPPK');

  // Sheet 3: Ringkasan per Bagian
  const unitRows = SETDA_UNITS.map((unit) => {
    const members = calculated.filter((e) => e.unit === unit);
    return {
      'BAGIAN / UNIT KERJA': unit,
      'JUMLAH ASN': members.length,
      'PAGU TPP DASAR (Rp)': members.reduce((s, e) => s + e.tppDasar, 0),
      'TOTAL POTONGAN TPP (Rp)': members.reduce((s, e) => s + e.jmlPotTpp, 0),
      'TAMBAHAN PLT (Rp)': members.reduce((s, e) => s + e.pltBersih, 0),
      'TOTAL BRUTO (Rp)': members.reduce((s, e) => s + e.bruto, 0),
      'PPH 21 (Rp)': members.reduce((s, e) => s + e.pph21, 0),
      'BPJS 1% (Rp)': members.reduce((s, e) => s + e.bpjs, 0),
      'JUMLAH DITERIMA NETTO (Rp)': members.reduce((s, e) => s + e.jumlahTerima, 0),
    };
  });
  const wsUnit = XLSX.utils.json_to_sheet(unitRows);
  wsUnit['!cols'] = [
    { wch: 38 }, { wch: 12 }, { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsUnit, 'Ringkasan Bagian');

  // Sheet 4: Hasil Verifikasi Otomatis
  const issueRows = calculated.flatMap((e) =>
    e.verificationIssues.map((iss) => ({
      'NAMA PEGAWAI': iss.employeeName,
      NIP: iss.nip,
      GOLONGAN: iss.golongan,
      TINGKAT: iss.severity.toUpperCase(),
      KODE: iss.code,
      TEMUAN: iss.title,
      'NILAI TERCATAT': iss.actualValue || '-',
      'ACUAN REGULASI': iss.expectedValue || '-',
      KETERANGAN: iss.description,
    }))
  );
  const wsVerif = XLSX.utils.json_to_sheet(
    issueRows.length > 0
      ? issueRows
      : [{ KETERANGAN: 'Seluruh data ASN telah sesuai dengan Perbup No. 98/2025 & SK Perubahan 2025.' }]
  );
  wsVerif['!cols'] = [
    { wch: 34 }, { wch: 20 }, { wch: 10 }, { wch: 10 }, { wch: 24 }, { wch: 36 }, { wch: 20 }, { wch: 22 }, { wch: 55 },
  ];
  XLSX.utils.book_append_sheet(wb, wsVerif, 'Verifikasi Otomatis');

  const safeLabel = period.label.replace(/\s+/g, '_').toUpperCase();
  XLSX.writeFile(wb, `REKAP_TPP_SETDA_LOBAR_${safeLabel}.xlsx`);
}

export async function exportRekapitulasiPDF(
  period: PeriodReport,
  calculated: CalculatedEmployeeTPP[],
  scope: 'SEPARATE' | 'ALL' | 'PNS' | 'PPPK' = 'SEPARATE',
  unitSubtitle?: string
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [355.6, 215.9], // Legal Landscape resmi (14 x 8.5 inci) agar kolom NIP memanjang 1 baris
  });

  const logoDataUrl = await loadImageAsDataUrl('/assets/aistudio/logo_lobar_5ed90816.jpg');
  const groups: Array<{ title: string; rows: CalculatedEmployeeTPP[] }> = [];
  if (scope === 'SEPARATE') {
    const pns = calculated.filter((e) => e.kategori !== 'PPPK');
    const pppk = calculated.filter((e) => e.kategori === 'PPPK');
    if (pns.length > 0 || pppk.length === 0) {
      groups.push({ title: `PNS & CPNS (${pns.length} ASN)`, rows: pns });
    }
    if (pppk.length > 0) {
      groups.push({ title: `PPPK (${pppk.length} ASN)`, rows: pppk });
    }
  } else if (scope === 'ALL') {
    groups.push({
      title:
        period.id <= '2026-11'
          ? `PNS, CPNS & PPPK (${calculated.length} ASN)`
          : `PNS, CPNS & PPPK - Urutan Pemetaan (${calculated.length} ASN)`,
      rows: calculated,
    });
  } else if (scope === 'PNS') {
    const pns = calculated.filter((e) => e.kategori !== 'PPPK');
    groups.push({ title: `PNS & CPNS (${pns.length} ASN)`, rows: pns });
  } else if (scope === 'PPPK') {
    const pppk = calculated.filter((e) => e.kategori === 'PPPK');
    groups.push({ title: `PPPK (${pppk.length} ASN)`, rows: pppk });
  }

  const nz = (v: number) => (v > 0 ? String(v) : '');
  const moneyDash = (v: number) => (v > 0 ? formatRupiah(v) : '-');
  const sum = (rows: CalculatedEmployeeTPP[], fn: (e: CalculatedEmployeeTPP) => number) =>
    rows.reduce((s, e) => s + fn(e), 0);

  const BLUE_HDR: [number, number, number] = [0, 112, 192];
  const CYAN_HDR: [number, number, number] = [0, 176, 240];
  const NAVY_HDR: [number, number, number] = [15, 23, 42];
  const RED_HDR: [number, number, number] = [220, 38, 38];
  const YELLOW_HDR: [number, number, number] = [253, 224, 71];
  const LAVENDER_BG: [number, number, number] = [243, 232, 255];
  const CREAM_BG: [number, number, number] = [254, 249, 195];
  const PLT_BG: [number, number, number] = [0, 176, 240];
  const PLAIN_HDR: [number, number, number] = [255, 255, 255];

  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) doc.addPage();

    // Kop Surat Resmi Setda Kabupaten Lombok Barat
    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'JPEG', 8, 6, 14, 18);
      } catch {
        // Ignore image error safely
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text('PEMERINTAH KABUPATEN LOMBOK BARAT', 177.8, 11, { align: 'center' });
    doc.setFontSize(13);
    doc.text('SEKRETARIAT DAERAH', 177.8, 16.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Jalan Soekarno Hatta Giri Menang Kode Pos : 83363 Telp & Fax : (0370) 6183006', 177.8, 21, {
      align: 'center',
    });

    doc.setLineWidth(0.65);
    doc.line(4.5, 25.5, 351.1, 25.5);
    doc.setLineWidth(0.2);
    doc.line(4.5, 26.5, 351.1, 26.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('DAFTAR REKAPITULASI PENERIMAAN TPP ASN KABUPATEN LOMBOK BARAT', 177.8, 31, {
      align: 'center',
    });

    doc.setFontSize(8);
    doc.text(
      `PERANGKAT DAERAH : SEKRETARIAT DAERAH${unitSubtitle ? ` (${unitSubtitle.toUpperCase()})` : ''}`,
      4.5,
      36.5
    );
    doc.text(`BULAN : ${period.label.toUpperCase()}`, 4.5, 40.5);
    doc.text(`LEMBAR : ${group.title}`, 351.1, 40.5, { align: 'right' });

    const bodyRows = group.rows.map((e, i) => [
      String(i + 1), // 1 NO
      e.nama, // 2 NAMA
      e.nip, // 3 NIP
      e.golongan, // 4 GOL.
      e.jabatan, // 5 JABATAN
      String(e.kelasJabatan), // 6 KLS
      formatRupiah(e.tppDasar), // 7 TPP ASN
      formatRupiah(e.kinerjaMax), // 8 KINERJA
      formatRupiah(e.disiplinMax), // 9 DISIPLIN
      e.skp, // 10 SKP
      nz(e.penalties.tmkLebih12), // 11 >12
      nz(e.penalties.tk), // 12 TK
      nz(e.penalties.tmkc), // 13 TMKC
      nz(e.penalties.apel), // 14 APEL
      nz(e.penalties.tl1), // 16 TL1
      nz(e.penalties.tl2), // 17 TL2
      nz(e.penalties.tl3), // 18 TL3
      nz(e.penalties.tl4), // 19 TL4
      nz(e.penalties.tl5), // 20 TL5
      nz(e.penalties.tl6), // 21 TL6
      nz(e.penalties.p1), // 22 P1
      nz(e.penalties.p2), // 23 P2
      nz(e.penalties.p3), // 24 P3
      nz(e.penalties.p4), // 25 P4
      nz(e.penalties.none), // 26 NONE
      nz(e.penalties.tu), // 27 TU
      nz(e.penalties.lhk), // 28 LHK
      nz(e.penalties.srt), // 29 SRT
      nz(e.penalties.tpt), // 30 TPT
      moneyDash(e.potDisiplin), // 54 POT. DISIPLIN
      moneyDash(e.potProduktivitas), // 55 POT. PROD.
      moneyDash(e.pot100), // 56 POT. 100%
      moneyDash(e.jmlPotTpp), // 57 JML POT. TPP
      moneyDash(e.totalPot), // 58 TOTAL POT.
      e.definitif > 0 ? formatRupiah(e.definitif) : '-', // 59 DEFINITIF
      e.plt ? e.plt.skpPlt : '', // 60 KIN
      e.plt ? (e.plt.potPltPersen > 0 ? `${e.plt.potPltPersen}%` : '-') : '', // 61 POT %
      e.plt ? e.plt.jabatanPlt : '', // 62 JAB PLT
      e.plt ? formatRupiah(e.plt.tppPltDasar) : '', // 63 TPP PLT
      e.plt20 > 0 ? formatRupiah(e.plt20) : '-', // 64 20%
      e.potPlt > 0 ? formatRupiah(e.potPlt) : '-', // 65 POT PLT
      e.pltBersih > 0 ? formatRupiah(e.pltBersih) : '-', // 66 BERSIH
      e.bruto > 0 ? formatRupiah(e.bruto) : '-', // 67 BRUTO (Rp)
      e.pph21 > 0 ? formatRupiah(e.pph21) : '-', // 68 PPH 21
      `${e.pph21Tarif}%`, // 69 %
      e.bpjs > 0 ? formatRupiah(e.bpjs) : '-', // 70 BPJS (Rp)
      e.tptgr > 0 ? formatRupiah(e.tptgr) : '-', // 71 TPTGR
      e.jmlPotonganPajak > 0 ? formatRupiah(e.jmlPotonganPajak) : '-', // 72 JML POT.
      e.jumlahTerima > 0 ? formatRupiah(e.jumlahTerima) : '-', // 73 JUMLAH TERIMA
      String(i + 1), // 74 TTD
    ]);

    const tppPltSum = sum(group.rows, (e) => e.plt?.tppPltDasar ?? 0);
    const tptgrSum = sum(group.rows, (e) => e.tptgr);

    const footerRow = [
      { content: 'JUMLAH KESELURUHAN', colSpan: 6, styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
      formatRupiah(sum(group.rows, (e) => e.tppDasar)), // 7
      formatRupiah(sum(group.rows, (e) => e.kinerjaMax)), // 8
      formatRupiah(sum(group.rows, (e) => e.disiplinMax)), // 9
      '', // 10 SKP
      ...Array(19).fill(''), // 11..30
      moneyDash(sum(group.rows, (e) => e.potDisiplin)), // 54
      moneyDash(sum(group.rows, (e) => e.potProduktivitas)), // 55
      moneyDash(sum(group.rows, (e) => e.pot100)), // 56
      moneyDash(sum(group.rows, (e) => e.jmlPotTpp)), // 57
      moneyDash(sum(group.rows, (e) => e.totalPot)), // 58
      formatRupiah(sum(group.rows, (e) => e.definitif)), // 59
      '', // 60 KIN
      '', // 61 POT %
      '', // 62 JAB PLT
      tppPltSum > 0 ? formatRupiah(tppPltSum) : '-', // 63
      moneyDash(sum(group.rows, (e) => e.plt20)), // 64
      moneyDash(sum(group.rows, (e) => e.potPlt)), // 65
      moneyDash(sum(group.rows, (e) => e.pltBersih)), // 66
      formatRupiah(sum(group.rows, (e) => e.bruto)), // 67
      moneyDash(sum(group.rows, (e) => e.pph21)), // 68
      '-', // 69 %
      moneyDash(sum(group.rows, (e) => e.bpjs)), // 70
      tptgrSum > 0 ? formatRupiah(tptgrSum) : '-', // 71
      moneyDash(sum(group.rows, (e) => e.jmlPotonganPajak)), // 72
      formatRupiah(sum(group.rows, (e) => e.jumlahTerima)), // 73
      '', // 74
    ];

    const colIndices = [
      '1', '2', '3', '4', '5', '6', '7', '8', '9', '10',
      '11', '12', '13', '14', '16', '17', '18', '19', '20', '21',
      '22', '23', '24', '25', '26', '27', '28', '29', '30',
      '54', '55', '56', '57', '58', '59', '60', '61', '62', '63',
      '64', '65', '66', '67', '68', '69', '70', '71', '72', '73', '74',
    ];

    autoTable(doc, {
      startY: 42.5,
      margin: { left: 4.5, right: 4.5 },
      theme: 'grid',
      showHead: 'everyPage',
      styles: {
        fontSize: 4.45,
        cellPadding: 0.65,
        valign: 'middle',
        lineColor: [30, 41, 59],
        lineWidth: 0.12,
        textColor: [15, 23, 42],
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: PLAIN_HDR,
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
        fontSize: 4.2,
        cellPadding: 0.55,
      },
      footStyles: {
        fillColor: [255, 255, 255],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 4.6,
        cellPadding: 0.9,
      },
      head: [
        [
          { content: 'NO', rowSpan: 3 },
          { content: 'NAMA/NIP', colSpan: 2, rowSpan: 3 },
          { content: 'GOL.', rowSpan: 3 },
          { content: 'JABATAN', rowSpan: 3 },
          { content: 'KLS', rowSpan: 3 },
          { content: 'TPP ASN\n(Rp.)', rowSpan: 3 },
          { content: 'KINERJA', rowSpan: 3 },
          { content: 'DISIPLIN', rowSpan: 3 },
          { content: 'SKP', rowSpan: 3 },
          {
            content: 'KINERJA, KEDISIPLINAN DAN KEPATUHAN',
            colSpan: 19,
            styles: { fillColor: CYAN_HDR, textColor: [15, 23, 42] },
          },
          { content: 'POT.\nDISIPLIN', rowSpan: 3 },
          { content: 'POT.\nPROD.', rowSpan: 3 },
          { content: 'POT.\n100%', rowSpan: 3, styles: { fillColor: LAVENDER_BG } },
          { content: 'JML POT.\nTPP', rowSpan: 3 },
          { content: 'TOTAL\nPOT.', rowSpan: 3, styles: { fillColor: CREAM_BG } },
          {
            content: 'PEROLEHAN (Rp)',
            colSpan: 8,
            styles: { fillColor: CYAN_HDR, textColor: [15, 23, 42] },
          },
          { content: 'POTONGAN', colSpan: 6 },
          { content: 'JUMLAH\nTERIMA', rowSpan: 3 },
          { content: 'TTD', rowSpan: 3 },
        ],
        [
          { content: 'TMK', colSpan: 4, styles: { fillColor: PLAIN_HDR } },
          { content: 'TERLAMBAT DATANG', colSpan: 6, styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'PULANG SBLM\nWAKTUNYA', colSpan: 5, styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'KEPATUHAN', colSpan: 4, styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'DEFINITIF', rowSpan: 2, styles: { fillColor: PLT_BG } },
          { content: 'PLT/PLH', colSpan: 7, styles: { fillColor: PLT_BG } },
          { content: 'BRUTO (Rp)', rowSpan: 2 },
          { content: 'PPH 21', rowSpan: 2 },
          { content: '%', rowSpan: 2 },
          { content: 'BPJS (Rp)', rowSpan: 2 },
          { content: 'TPTG\nR', rowSpan: 2 },
          { content: 'JML POT.', rowSpan: 2 },
        ],
        [
          { content: '>1\n2', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TK', styles: { fillColor: NAVY_HDR, textColor: [255, 255, 255] } },
          { content: 'T\nM\nK\nC', styles: { fillColor: RED_HDR, textColor: [255, 255, 255] } },
          { content: 'AP\nEL', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TL\n1', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TL\n2', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TL\n3', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TL\n4', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TL\n5', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TL\n6', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'P1', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'P2', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'P3', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'P4', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'NO\nNE', styles: { fillColor: YELLOW_HDR, textColor: [15, 23, 42] } },
          { content: 'TU', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'LH\nK', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'SR\nT', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'TP\nT', styles: { fillColor: BLUE_HDR, textColor: [255, 255, 255] } },
          { content: 'KIN', styles: { fillColor: PLT_BG } },
          { content: 'POT\n%', styles: { fillColor: PLT_BG } },
          { content: 'JAB PLT', styles: { fillColor: PLT_BG } },
          { content: 'TPP PLT', styles: { fillColor: PLT_BG } },
          { content: '20%', styles: { fillColor: PLT_BG } },
          { content: 'POT PLT', styles: { fillColor: PLT_BG } },
          { content: 'BERSIH', styles: { fillColor: PLT_BG } },
        ],
        colIndices.map((n) => ({
          content: n,
          styles: { fillColor: PLAIN_HDR, textColor: [15, 23, 42], fontSize: 4.1 },
        })),
      ],
      body: bodyRows,
      foot: [footerRow as any],
      showFoot: 'lastPage',
      columnStyles: {
        0: { halign: 'center', cellWidth: 4.4 },
        1: { halign: 'left', cellWidth: 22.0 },
        2: { halign: 'center', cellWidth: 21.5 },
        3: { halign: 'center', cellWidth: 4.8 },
        4: { halign: 'left', cellWidth: 22.0 },
        5: { halign: 'center', cellWidth: 4.2 },
        6: { halign: 'right', cellWidth: 10.6 },
        7: { halign: 'right', cellWidth: 10.4 },
        8: { halign: 'right', cellWidth: 10.4 },
        9: { halign: 'center', cellWidth: 7.6 },
        10: { halign: 'center', cellWidth: 2.85 },
        11: { halign: 'center', cellWidth: 2.85 },
        12: { halign: 'center', cellWidth: 2.85 },
        13: { halign: 'center', cellWidth: 2.85 },
        14: { halign: 'center', cellWidth: 2.85 },
        15: { halign: 'center', cellWidth: 2.85 },
        16: { halign: 'center', cellWidth: 2.85 },
        17: { halign: 'center', cellWidth: 2.85 },
        18: { halign: 'center', cellWidth: 2.85 },
        19: { halign: 'center', cellWidth: 2.85 },
        20: { halign: 'center', cellWidth: 2.85 },
        21: { halign: 'center', cellWidth: 2.85 },
        22: { halign: 'center', cellWidth: 2.85 },
        23: { halign: 'center', cellWidth: 2.85 },
        24: { halign: 'center', cellWidth: 2.85 },
        25: { halign: 'center', cellWidth: 2.85 },
        26: { halign: 'center', cellWidth: 2.85 },
        27: { halign: 'center', cellWidth: 2.85 },
        28: { halign: 'center', cellWidth: 2.85 },
        29: { halign: 'right', cellWidth: 9.0 },
        30: { halign: 'right', cellWidth: 8.4 },
        31: { halign: 'right', cellWidth: 8.4 },
        32: { halign: 'right', cellWidth: 9.0 },
        33: { halign: 'right', cellWidth: 9.0 },
        34: { halign: 'right', cellWidth: 10.4 },
        35: { halign: 'center', cellWidth: 5.0 },
        36: { halign: 'center', cellWidth: 4.4 },
        37: { halign: 'left', cellWidth: 13.5 },
        38: { halign: 'right', cellWidth: 8.8 },
        39: { halign: 'right', cellWidth: 8.2 },
        40: { halign: 'right', cellWidth: 7.8 },
        41: { halign: 'right', cellWidth: 8.8 },
        42: { halign: 'right', cellWidth: 10.4 },
        43: { halign: 'right', cellWidth: 8.8 },
        44: { halign: 'center', cellWidth: 4.5 },
        45: { halign: 'right', cellWidth: 8.4 },
        46: { halign: 'right', cellWidth: 6.2 },
        47: { halign: 'right', cellWidth: 9.0 },
        48: { halign: 'right', cellWidth: 10.4, fontStyle: 'bold' },
        49: { halign: 'center', cellWidth: 4.0 },
      },
    });

    const finalY = (doc as any).lastAutoTable?.finalY || 160;
    let blockY = finalY + 5;
    if (blockY > 170) {
      doc.addPage();
      blockY = 16;
    }

    // Kotak Validasi BKPSDM Resmi (Kiri)
    doc.setLineWidth(0.3);
    doc.rect(5, blockY, 125, 36);
    doc.line(5, blockY + 6, 130, blockY + 6);
    doc.line(5, blockY + 12, 130, blockY + 12);
    doc.line(5, blockY + 17, 130, blockY + 17);

    const statusBkpsdm = period.signatories.statusValidasiBkpsdm;
    if (statusBkpsdm === 'SESUAI') {
      doc.setFillColor(220, 252, 231);
      doc.rect(5.2, blockY + 0.2, 124.6, 5.6, 'F');
    } else if (statusBkpsdm === 'TIDAK_SESUAI') {
      doc.setFillColor(254, 226, 226);
      doc.rect(5.2, blockY + 6.2, 124.6, 5.6, 'F');
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    const sesuaiPrefix = statusBkpsdm === 'SESUAI' ? '[V] ' : '';
    const tidakPrefix = statusBkpsdm === 'TIDAK_SESUAI' ? '[V] ' : '';
    doc.text(
      `${sesuaiPrefix}Hasil Rekapitulasi Kehadiran dan Produktifitas Kinerja Sesuai`,
      67.5,
      blockY + 4.1,
      { align: 'center' }
    );
    doc.text(
      `${tidakPrefix}Hasil Rekapitulasi Kehadiran dan Produktifitas Kinerja Tidak Sesuai`,
      67.5,
      blockY + 10.1,
      { align: 'center' }
    );
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text(
      `TANGGAL : _____________________________ ${period.tahun}`,
      67.5,
      blockY + 15.5,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.text('VERIFIKATOR', 26, blockY + 21, { align: 'center' });
    doc.text('BKPSDM KAB. LOMBOK BARAT,', 26, blockY + 24.5, { align: 'center' });
    if (
      period.signatories.verifikatorNama &&
      period.signatories.verifikatorNama !== 'VERIFIKATOR BKPSDM' &&
      period.signatories.verifikatorNama !== 'Tim Verifikator BKPSDM Kab. Lombok Barat'
    ) {
      doc.setFont('helvetica', 'bold');
      doc.text(period.signatories.verifikatorNama, 26, blockY + 32.5, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      if (period.signatories.verifikatorNip) {
        doc.text(`NIP. ${period.signatories.verifikatorNip}`, 26, blockY + 35, { align: 'center' });
      }
    }

    doc.text('MENGETAHUI', 90, blockY + 21, { align: 'center' });
    doc.text('KEPALA BIDANG PENILAIAN KINERJA APARATUR & PENGHARGAAN', 90, blockY + 24.2, {
      align: 'center',
    });
    doc.text('BKPSDM KAB. LOMBOK BARAT', 90, blockY + 27.2, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.text(period.signatories.bkpsdmNama, 90, blockY + 32.8, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${period.signatories.bkpsdmNip}`, 90, blockY + 35.3, { align: 'center' });

    // Tanda Tangan Sekretaris Daerah (Kanan)
    doc.setFontSize(7.5);
    doc.text(`${period.signatories.kota}, ${period.signatories.tanggalSurat}`, 292, blockY + 4, {
      align: 'center',
    });
    doc.setFont('helvetica', 'bold');
    doc.text('SEKRETARIS DAERAH', 292, blockY + 8, { align: 'center' });
    doc.text('KABUPATEN LOMBOK BARAT,', 292, blockY + 12, { align: 'center' });
    doc.text(period.signatories.sekdaNama, 292, blockY + 30.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${period.signatories.sekdaNip}`, 292, blockY + 34.5, { align: 'center' });
  });

  const safeLabel = period.label.replace(/\s+/g, '_').toUpperCase();
  doc.save(`FORM_VALIDASI_TPP_SETDA_${safeLabel}.pdf`);
}

export async function exportSptjmPDF(
  period: PeriodReport,
  calculated: CalculatedEmployeeTPP[]
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const logoDataUrl = await loadImageAsDataUrl('/assets/aistudio/logo_lobar_5ed90816.jpg');
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', 20, 14, 18, 22);
    } catch {
      // ignore
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('PEMERINTAH KABUPATEN LOMBOK BARAT', 112, 20, { align: 'center' });
  doc.setFontSize(15);
  doc.text('SEKRETARIAT DAERAH', 112, 26.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Jalan Soekarno Hatta Giri Menang Kode Pos : 83363 Telp & Fax : (0370) 6183006', 112, 32, {
    align: 'center',
  });

  doc.setLineWidth(0.8);
  doc.line(18, 39, 192, 39);
  doc.setLineWidth(0.25);
  doc.line(18, 40.2, 192, 40.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('SURAT PERNYATAAN TANGGUNG JAWAB MUTLAK', 105, 50, { align: 'center' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text('Lampiran VI Peraturan Bupati Lombok Barat Nomor 98 Tahun 2025', 105, 55.5, { align: 'center' });

  doc.setFontSize(10.5);
  doc.text('Yang bertanda tangan di bawah ini :', 22, 68);
  doc.text('Nama', 22, 76);
  doc.text(`:  ${period.signatories.sekdaNama}`, 52, 76);
  doc.text('NIP', 22, 82.5);
  doc.text(`:  ${period.signatories.sekdaNip}`, 52, 82.5);
  doc.text('Jabatan', 22, 89);
  doc.text(`:  ${period.signatories.sekdaJabatan}`, 52, 89);

  const totalBruto = calculated.reduce((s, e) => s + e.bruto, 0);
  const totalNetto = calculated.reduce((s, e) => s + e.jumlahTerima, 0);
  const totalAsn = calculated.length;

  doc.text('Menyatakan dengan sesungguhnya bahwa :', 22, 102);
  const p1 = doc.splitTextToSize(
    `1. Perhitungan yang terdapat pada Daftar Rekapitulasi Penerimaan TPP ASN Sekretariat Daerah Kabupaten Lombok Barat Bulan ${period.label} Tahun ${period.tahun} sejumlah ${totalAsn} ASN (Bruto Rp ${formatRupiah(totalBruto)} / Diterima Bersih Rp ${formatRupiah(totalNetto)}) telah dihitung dengan BENAR berdasarkan nama jabatan, kelas jabatan, disiplin kerja dan produktivitas kerja sesuai Perbup Nomor 98 Tahun 2025 dan Keputusan Bupati Nomor 100.3.3.2/348/BPKAD/2025.`,
    166
  );
  doc.text(p1, 22, 111);

  const p2Y = 111 + p1.length * 5.5 + 4;
  const p2 = doc.splitTextToSize(
    '2. Apabila dikemudian hari terdapat kelebihan/kekeliruan atas pembayaran TPP ASN tersebut, kami bersedia bertanggung jawab dan atau menyetorkan kelebihan ke Kas Umum Daerah.',
    166
  );
  doc.text(p2, 22, p2Y);

  const p3Y = p2Y + p2.length * 5.5 + 8;
  doc.text('Demikian pernyataan ini kami buat dengan sebenar-benarnya.', 22, p3Y);

  const sigY = p3Y + 18;
  doc.text(`${period.signatories.kota}, ${period.signatories.tanggalSurat}`, 145, sigY, { align: 'center' });
  doc.text('Pengguna Anggaran /', 145, sigY + 6, { align: 'center' });
  doc.text('Kuasa Pengguna Anggaran', 145, sigY + 11.5, { align: 'center' });
  doc.text('Sekretariat Daerah Kabupaten Lombok Barat', 145, sigY + 17, { align: 'center' });

  // Kotak Materai Rp 10.000
  doc.setLineDashPattern([1, 1], 0);
  doc.rect(108, sigY + 23, 24, 14);
  doc.setLineDashPattern([], 0);
  doc.setFontSize(8);
  doc.text('Materai', 120, sigY + 29, { align: 'center' });
  doc.text('Rp. 10.000', 120, sigY + 33.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(period.signatories.sekdaNama, 145, sigY + 45, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`NIP. ${period.signatories.sekdaNip}`, 145, sigY + 50.5, { align: 'center' });

  const safeLabel = period.label.replace(/\s+/g, '_').toUpperCase();
  doc.save(`SPTJM_TPP_SETDA_${safeLabel}.pdf`);
}
