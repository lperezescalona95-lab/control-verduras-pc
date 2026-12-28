import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { WorkSheet } from 'xlsx';
import XLSX, { type ExcelCellStyle, type StyledCellObject } from 'xlsx-js-style';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { MeatReconciliation } from '../types';
import { formatDateDisplay } from './storage';

export function getCutSplit(
  c: { cajaQty?: number; notaQty?: number; soldQty: number },
  includeNotas: boolean
) {
  const hasSplit = c.cajaQty !== undefined || c.notaQty !== undefined;
  const caja = hasSplit ? Number(c.cajaQty) || 0 : Number(c.soldQty) || 0;
  const nota = hasSplit ? Number(c.notaQty) || 0 : 0;
  const effTotal = includeNotas ? caja + nota : caja;
  return { caja, nota, effTotal };
}

export function computeMeatSummary(rec: MeatReconciliation) {
  let recCanalKg = 0;
  let totalInversionUsd = 0;
  for (const r of rec.receptions || []) {
    if (r.type === 'canal') recCanalKg += Number(r.quantity) || 0;
    totalInversionUsd += (Number(r.quantity) || 0) * (Number(r.unitCost) || 0);
  }

  let soldCajaCanalKg = 0;
  let soldNotaCanalKg = 0;
  let soldCanalKg = 0;
  let soldCajaUsd = 0;
  let soldNotaUsd = 0;
  let totalSalesUsd = 0;
  let finalCavaKg = 0;
  let finalCavaUsd = 0;

  for (const c of rec.cuts || []) {
    const { caja, nota, effTotal } = getCutSplit(c, rec.includeNotas !== false);
    const effNota = rec.includeNotas !== false ? nota : 0;
    const price = Number(c.price) || 0;
    const cost = Number(c.cost) || 0;
    const cava = Number(c.finalCavaQty) || 0;

    if (c.countKg) {
      soldCajaCanalKg += caja;
      soldNotaCanalKg += effNota;
      soldCanalKg += effTotal;
    }
    soldCajaUsd += caja * price;
    soldNotaUsd += effNota * cost;
    totalSalesUsd += caja * price + effNota * cost;
    finalCavaKg += cava;
    finalCavaUsd += cava * price;
  }

  const initialKg = Number(rec.initialKg) || 0;
  const initialUsd = Number(rec.initialUsd) || 0;
  const mermaKg = Number(rec.mermaKg) || 0;

  const totalCuadrarKg = initialKg + recCanalKg;
  const totalJustificadoKg = soldCanalKg + finalCavaKg + mermaKg;
  const diffKg = totalJustificadoKg - totalCuadrarKg;
  const mermaPct = totalCuadrarKg > 0 ? (mermaKg / totalCuadrarKg) * 100 : 0;
  const rendimientoPct =
    totalCuadrarKg > 0 ? ((soldCanalKg + finalCavaKg) / totalCuadrarKg) * 100 : 0;

  const cashProfit = totalSalesUsd - totalInversionUsd;
  const realProfit = cashProfit + (finalCavaUsd - initialUsd);

  return {
    initialKg,
    initialUsd,
    mermaKg,
    recCanalKg,
    totalCuadrarKg,
    soldCajaCanalKg,
    soldNotaCanalKg,
    soldCanalKg,
    finalCavaKg,
    totalJustificadoKg,
    diffKg,
    mermaPct,
    rendimientoPct,
    totalInversionUsd,
    soldCajaUsd,
    soldNotaUsd,
    totalSalesUsd,
    finalCavaUsd,
    cashProfit,
    realProfit,
  };
}

const fmtKg = (n: number) => `${n.toFixed(3)} kg`;
const fmtUsd = (n: number) => `$${n.toFixed(2)}`;

export async function exportMeatToPdf(
  rec: MeatReconciliation
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const s = computeMeatSummary(rec);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 27, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`CUADRE DE CARNE - ${(rec.companyName || 'AUTOMERCADO EUROPA').toUpperCase()}`, 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`RIF: ${rec.companyRif || ''}  |  ${rec.companyAddress || ''}`, 12, 16);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `DESDE ${formatDateDisplay(rec.startDate)}  ---  HASTA ${formatDateDisplay(rec.endDate)}`,
    12,
    22
  );

  let y = 33;
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('1. INVENTARIO INICIAL Y RECEPCION DE RESES', 12, y);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 12, right: 12 },
    head: [['Descripción', 'Tipo', 'Peso / Und', 'Costo $', 'Total $']],
    body: [
      ['CARNE ANTERIOR (Inv. Inicial)', 'Inicial', fmtKg(s.initialKg), '—', fmtUsd(s.initialUsd)],
      ...(rec.receptions || []).map((r) => [
        `${r.label}${r.date ? ` (${formatDateDisplay(r.date)})` : ''}`,
        r.type === 'canal' ? 'Canal (Kg)' : 'Traste (Und)',
        r.type === 'canal' ? fmtKg(r.quantity) : String(r.quantity),
        fmtUsd(r.unitCost),
        fmtUsd(r.quantity * r.unitCost),
      ]),
      ['TOTAL RECEPCION / INVERSION', '', fmtKg(s.recCanalKg), '', fmtUsd(s.totalInversionUsd)],
    ],
    styles: { fontSize: 7.8, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 8 },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 75) + 7;
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `2. VENTAS POR CORTE (${rec.includeNotas ? 'Caja a Precio Venta · Notas de Entrega a Costo' : 'Solo Caja'})`,
    12,
    y
  );

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 12, right: 12 },
    head: [['Corte / Subproducto', 'Kg?', 'Caja', 'Notas', 'Total', 'Precio $', 'Costo $', 'Total $']],
    body: [
      ...(rec.cuts || []).map((c) => {
        const { caja, nota, effTotal } = getCutSplit(c, rec.includeNotas !== false);
        const effNota = rec.includeNotas !== false ? nota : 0;
        const cost = Number(c.cost) || 0;
        const rowTotalUsd = caja * (Number(c.price) || 0) + effNota * cost;
        return [
          c.name,
          c.countKg ? 'Sí' : 'No',
          caja.toFixed(3),
          effNota.toFixed(3),
          effTotal.toFixed(3),
          fmtUsd(c.price),
          fmtUsd(cost),
          fmtUsd(rowTotalUsd),
        ];
      }),
      [
        'TOTAL VENTAS (Canal)',
        '',
        s.soldCajaCanalKg.toFixed(3),
        s.soldNotaCanalKg.toFixed(3),
        s.soldCanalKg.toFixed(3),
        '',
        '',
        fmtUsd(s.totalSalesUsd),
      ],
    ],
    styles: { fontSize: 7.0, cellPadding: 1.3 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.4 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: 'center' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 7;
  const cavaRows = (rec.cuts || []).filter((c) => c.finalCavaQty > 0);
  if (y > 245) {
    doc.addPage();
    y = 18;
  }
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('3. INVENTARIO FINAL EN CAVA', 12, y);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 12, right: 12 },
    head: [['Corte en Cava', 'Peso Final (Kg)', 'Precio Vigente $', 'Valor en Cava $']],
    body: [
      ...(cavaRows.length > 0
        ? cavaRows.map((c) => [
            c.name,
            c.finalCavaQty.toFixed(3),
            fmtUsd(c.price),
            fmtUsd(c.finalCavaQty * c.price),
          ])
        : [['Sin sobrante en cava', '0.000', '$0.00', '$0.00']]),
      ['TOTAL CAVA', s.finalCavaKg.toFixed(3), '', fmtUsd(s.finalCavaUsd)],
    ],
    styles: { fontSize: 7.6, cellPadding: 1.6 },
    headStyles: { fillColor: [71, 85, 105], textColor: 255, fontSize: 7.8 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 200) + 7;
  if (y > 235) {
    doc.addPage();
    y = 18;
  }
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('4. RESUMEN DE BALANCE DE KILOS Y RESULTADO FINANCIERO', 12, y);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 12, right: 12 },
    head: [['Balance de Kilos (Canal)', 'Valor', 'Resultado Financiero ($)', 'Valor']],
    body: [
      ['Inv. Inicial + Canales (Total a Cuadrar)', fmtKg(s.totalCuadrarKg), 'Total Inversión (Reses + Trastes)', fmtUsd(s.totalInversionUsd)],
      ['Vendidos en Caja', fmtKg(s.soldCajaCanalKg), 'Ventas en Caja ($)', fmtUsd(s.soldCajaUsd)],
      ['Vendidos en Notas de Entrega', fmtKg(s.soldNotaCanalKg), 'Notas de Entrega a Costo ($)', fmtUsd(s.soldNotaUsd)],
      ['Total Vendidos (Canal)', fmtKg(s.soldCanalKg), 'Total Ventas ($)', fmtUsd(s.totalSalesUsd)],
      ['Inventario Final en Cava', fmtKg(s.finalCavaKg), 'Valor en Cava (Inv. Final)', fmtUsd(s.finalCavaUsd)],
      [`Merma (${s.mermaPct.toFixed(1)}%)`, fmtKg(s.mermaKg), 'Ganancia en Caja (Ventas - Inv.)', fmtUsd(s.cashProfit)],
      ['Diferencia / Descuadre', `${s.diffKg >= 0 ? '+' : ''}${fmtKg(s.diffKg)}`, 'Ganancia Real del Período', fmtUsd(s.realProfit)],
      ['Rendimiento Vendible', `${s.rendimientoPct.toFixed(1)}%`, '', ''],
    ],
    styles: { fontSize: 7.7, cellPadding: 1.9 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 7.8 },
    columnStyles: {
      1: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${p} de ${pageCount}`, pageWidth / 2, 290, { align: 'center' });
  }

  const fileName = `Cuadre_Carne_${rec.startDate}_al_${rec.endDate}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `Cuadre de Carne ${rec.startDate} al ${rec.endDate}`,
      text: 'Cuadre de Carne (PDF)',
      url: written.uri,
      dialogTitle: 'Guardar o compartir PDF',
    });
    return { fileName, mode: 'native' };
  }

  doc.save(fileName);
  return { fileName, mode: 'web' };
}

const THIN_BORDER = { style: 'thin' as const, color: { rgb: 'CBD5E1' } };
const DARK_BORDER = { style: 'thin' as const, color: { rgb: '1E3A5F' } };
const ALL_THIN = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };
const ALL_DARK = { top: DARK_BORDER, bottom: DARK_BORDER, left: DARK_BORDER, right: DARK_BORDER };

const NAVY = '1E3A5F';
const SLATE_HDR = '334155';
const TEAL_HDR = '0F766E';
const ZEBRA = 'F8FAFC';
const SUBTOTAL_BG = 'E2E8F0';
const YELLOW_BG = 'FFFF00';
const EMERALD_BG = 'D1FAE5';
const EMERALD_DARK = '065F46';

function sc(v: string | number, s: ExcelCellStyle, f?: string, z?: string): StyledCellObject {
  const isNum = typeof v === 'number';
  const cell: StyledCellObject = {
    t: isNum ? 'n' : 's',
    v,
    s,
  };
  if (f) cell.f = f;
  if (z) cell.z = z;
  return cell;
}

export async function exportMeatToExcel(
  rec: MeatReconciliation
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const s = computeMeatSummary(rec);
  const ws: Record<string, unknown> = {};
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  const titleStyle: ExcelCellStyle = {
    fill: { fgColor: { rgb: NAVY } },
    font: { name: 'Calibri', sz: 15, bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  };
  const subtitleStyle: ExcelCellStyle = {
    fill: { fgColor: { rgb: 'E2E8F0' } },
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: ALL_THIN,
  };
  const infoStyle: ExcelCellStyle = {
    font: { name: 'Calibri', sz: 8.5, bold: true, color: { rgb: '334155' } },
    alignment: { horizontal: 'right', vertical: 'center' },
  };
  const secHdrStyle = (bg: string): ExcelCellStyle => ({
    fill: { fgColor: { rgb: bg } },
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: ALL_DARK,
  });
  const secHdrLeft = (bg: string): ExcelCellStyle => ({
    ...secHdrStyle(bg),
    alignment: { horizontal: 'left', vertical: 'center' },
  });
  const totalStyle = (align: 'left' | 'right' | 'center' = 'right'): ExcelCellStyle => ({
    fill: { fgColor: { rgb: SUBTOTAL_BG } },
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: align, vertical: 'center' },
    border: ALL_DARK,
  });
  const cellStyle = (bg: string, align: 'left' | 'right' | 'center' = 'left', bold = false): ExcelCellStyle => ({
    fill: { fgColor: { rgb: bg } },
    font: { name: 'Calibri', sz: 9.5, bold, color: { rgb: '1E293B' } },
    alignment: { horizontal: align, vertical: 'center' },
    border: ALL_THIN,
  });

  // Encabezado empresa (inspirado en plantilla 03-06 AL 05-06)
  ws.A1 = sc((rec.companyName || 'AUTOMERCADO EUROPA').toUpperCase(), {
    font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: NAVY } },
    alignment: { horizontal: 'left', vertical: 'center' },
  });
  ws.A2 = sc('MINI SISTEMA · CONTROL DE CARNICERÍA', {
    font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: '64748B' } },
    alignment: { horizontal: 'left', vertical: 'center' },
  });
  ws.G1 = sc(`RIF.: ${rec.companyRif || ''}`, infoStyle);
  ws.G2 = sc(`DIRECCIÓN: ${rec.companyAddress || ''}`, infoStyle);
  merges.push(
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } },
    { s: { r: 0, c: 6 }, e: { r: 0, c: 8 } },
    { s: { r: 1, c: 6 }, e: { r: 1, c: 8 } }
  );

  // Banner principal
  ws.A4 = sc('CUADRE DE CARNE', titleStyle);
  for (let c = 1; c <= 8; c += 1) {
    ws[`${String.fromCharCode(65 + c)}4`] = sc('', titleStyle);
  }
  merges.push({ s: { r: 3, c: 0 }, e: { r: 3, c: 8 } });

  ws.A5 = sc(
    `DESDE ${formatDateDisplay(rec.startDate)}  ---  HASTA ${formatDateDisplay(rec.endDate)}`,
    subtitleStyle
  );
  for (let c = 1; c <= 8; c += 1) {
    ws[`${String.fromCharCode(65 + c)}5`] = sc('', subtitleStyle);
  }
  merges.push({ s: { r: 4, c: 0 }, e: { r: 4, c: 8 } });

  // Bloque 1: INVENTARIO INICIAL (A7:G8)
  ws.A7 = sc('INVENTARIO INICIAL', secHdrLeft(NAVY));
  ws.B7 = sc('PESO (KG)', secHdrStyle(NAVY));
  ws.C7 = sc('', secHdrStyle(NAVY));
  ws.D7 = sc('', secHdrStyle(NAVY));
  ws.E7 = sc('', secHdrStyle(NAVY));
  ws.F7 = sc('VALOR ($)', secHdrStyle(NAVY));
  ws.G7 = sc('', secHdrStyle(NAVY));
  merges.push({ s: { r: 6, c: 5 }, e: { r: 6, c: 6 } });

  ws.A8 = sc('CARNE ANTERIOR', cellStyle('FFFFFF', 'left', true));
  ws.B8 = sc(s.initialKg, cellStyle('FFFFFF', 'right', true), undefined, '0.000');
  ws.C8 = sc('', cellStyle('FFFFFF'));
  ws.D8 = sc('', cellStyle('FFFFFF'));
  ws.E8 = sc('', cellStyle('FFFFFF'));
  ws.F8 = sc(s.initialUsd, cellStyle('FFFFFF', 'right', true), undefined, '"$"#,##0.00');
  ws.G8 = sc('', cellStyle('FFFFFF'));
  merges.push({ s: { r: 7, c: 5 }, e: { r: 7, c: 6 } });

  // Bloque 2: RECEPCION Y DESPACHO (A10:G...)
  ws.A10 = sc('RECEPCION Y DESPACHO', secHdrLeft(NAVY));
  ws.B10 = sc('PESO / UND', secHdrStyle(NAVY));
  ws.C10 = sc('TIPO', secHdrStyle(NAVY));
  ws.D10 = sc('', secHdrStyle(NAVY));
  ws.E10 = sc('', secHdrStyle(NAVY));
  ws.F10 = sc('COSTO ($)', secHdrStyle(NAVY));
  ws.G10 = sc('TOTAL ($)', secHdrStyle(NAVY));
  merges.push({ s: { r: 9, c: 2 }, e: { r: 9, c: 4 } });

  const receptions = rec.receptions && rec.receptions.length > 0 ? rec.receptions : [
    { id: 'empty', label: 'SIN RECEPCION', date: '', type: 'canal' as const, quantity: 0, unitCost: 0 },
  ];
  const recStart = 11;
  receptions.forEach((r, idx) => {
    const row = recStart + idx;
    const bg = idx % 2 === 1 ? ZEBRA : 'FFFFFF';
    ws[`A${row}`] = sc(
      `${r.label}${r.date ? ` ${formatDateDisplay(r.date)}` : ''}`,
      cellStyle(bg, 'left')
    );
    ws[`B${row}`] = sc(Number(r.quantity) || 0, cellStyle(bg, 'right'), undefined, '0.000');
    ws[`C${row}`] = sc(r.type === 'canal' ? 'CANAL' : 'TRASTE', cellStyle(bg, 'center', true));
    ws[`D${row}`] = sc('', cellStyle(bg, 'center'));
    ws[`E${row}`] = sc('', cellStyle(bg, 'center'));
    ws[`F${row}`] = sc(Number(r.unitCost) || 0, cellStyle(bg, 'right'), undefined, '"$"#,##0.00');
    ws[`G${row}`] = sc(
      (Number(r.quantity) || 0) * (Number(r.unitCost) || 0),
      cellStyle(bg, 'right', true),
      `B${row}*F${row}`,
      '"$"#,##0.00'
    );
    merges.push({ s: { r: row - 1, c: 2 }, e: { r: row - 1, c: 4 } });
  });
  const recEnd = recStart + receptions.length - 1;
  const recTotalRow = recEnd + 1;
  ws[`A${recTotalRow}`] = sc('TOTAL KG / INVERSION', totalStyle('left'));
  ws[`B${recTotalRow}`] = sc(
    s.recCanalKg,
    totalStyle('right'),
    `SUMIF(C${recStart}:C${recEnd},"CANAL",B${recStart}:B${recEnd})`,
    '0.000'
  );
  ws[`C${recTotalRow}`] = sc('', totalStyle('center'));
  ws[`D${recTotalRow}`] = sc('', totalStyle('center'));
  ws[`E${recTotalRow}`] = sc('', totalStyle('center'));
  ws[`F${recTotalRow}`] = sc('', totalStyle('right'));
  ws[`G${recTotalRow}`] = sc(
    s.totalInversionUsd,
    totalStyle('right'),
    `SUM(G${recStart}:G${recEnd})`,
    '"$"#,##0.00'
  );
  merges.push({ s: { r: recTotalRow - 1, c: 2 }, e: { r: recTotalRow - 1, c: 4 } });

  // Bloque 3: VENTAS POR CORTE (Caja a Precio Venta · Notas de Entrega a Costo)
  const salesHdrRow = recTotalRow + 2;
  ws[`A${salesHdrRow}`] = sc('DESCRIPCION (VENTAS)', secHdrLeft(TEAL_HDR));
  ws[`B${salesHdrRow}`] = sc('CAJA KG', secHdrStyle(TEAL_HDR));
  ws[`C${salesHdrRow}`] = sc('NOTAS KG', secHdrStyle(TEAL_HDR));
  ws[`D${salesHdrRow}`] = sc('TOTAL KG', secHdrStyle(TEAL_HDR));
  ws[`E${salesHdrRow}`] = sc('PRECIO ($)', secHdrStyle(TEAL_HDR));
  ws[`F${salesHdrRow}`] = sc('COSTO ($)', secHdrStyle('6D28D9'));
  ws[`G${salesHdrRow}`] = sc('VENTA ($)', secHdrStyle(TEAL_HDR));

  const cuts = rec.cuts || [];
  const cutStart = salesHdrRow + 1;
  let cutEnd = cutStart - 1;
  cuts.forEach((c, idx) => {
    const row = cutStart + idx;
    cutEnd = row;
    const bg = idx % 2 === 1 ? ZEBRA : 'FFFFFF';
    const { caja, nota, effTotal } = getCutSplit(c, rec.includeNotas !== false);
    const effNota = rec.includeNotas !== false ? nota : 0;
    const price = Number(c.price) || 0;
    const cost = Number(c.cost) || 0;

    ws[`A${row}`] = sc(c.name, cellStyle(bg, 'left', false));
    ws[`B${row}`] = sc(caja, cellStyle(bg, 'right'), undefined, '0.000');
    ws[`C${row}`] = sc(effNota, cellStyle(bg, 'right'), undefined, '0.000');
    ws[`D${row}`] = sc(effTotal, cellStyle(bg, 'right', true), `B${row}+C${row}`, '0.000');
    ws[`E${row}`] = sc(price, cellStyle(bg, 'right'), undefined, '"$"#,##0.00');
    ws[`F${row}`] = sc(cost, cellStyle(bg, 'right'), undefined, '"$"#,##0.00');
    ws[`G${row}`] = sc(
      caja * price + effNota * cost,
      cellStyle(bg, 'right', true),
      `(B${row}*E${row})+(C${row}*F${row})`,
      '"$"#,##0.00'
    );
  });
  const cutTotalRow = Math.max(cutStart, cutEnd + 1);
  ws[`A${cutTotalRow}`] = sc('TOTAL VENTAS (CANAL)', totalStyle('left'));
  if (cuts.length > 0) {
    const canalCajaFormula = cuts
      .map((c, idx) => (c.countKg ? `B${cutStart + idx}` : null))
      .filter(Boolean)
      .join('+') || '0';
    const canalNotaFormula = cuts
      .map((c, idx) => (c.countKg ? `C${cutStart + idx}` : null))
      .filter(Boolean)
      .join('+') || '0';
    ws[`B${cutTotalRow}`] = sc(s.soldCajaCanalKg, totalStyle('right'), canalCajaFormula, '0.000');
    ws[`C${cutTotalRow}`] = sc(s.soldNotaCanalKg, totalStyle('right'), canalNotaFormula, '0.000');
    ws[`D${cutTotalRow}`] = sc(s.soldCanalKg, totalStyle('right'), `B${cutTotalRow}+C${cutTotalRow}`, '0.000');
    ws[`E${cutTotalRow}`] = sc('', totalStyle('right'));
    ws[`F${cutTotalRow}`] = sc('', totalStyle('right'));
    ws[`G${cutTotalRow}`] = sc(s.totalSalesUsd, totalStyle('right'), `SUM(G${cutStart}:G${cutEnd})`, '"$"#,##0.00');
  } else {
    ws[`B${cutTotalRow}`] = sc(0, totalStyle('right'), undefined, '0.000');
    ws[`C${cutTotalRow}`] = sc(0, totalStyle('right'), undefined, '0.000');
    ws[`D${cutTotalRow}`] = sc(0, totalStyle('right'), undefined, '0.000');
    ws[`E${cutTotalRow}`] = sc('', totalStyle('right'));
    ws[`F${cutTotalRow}`] = sc('', totalStyle('right'));
    ws[`G${cutTotalRow}`] = sc(0, totalStyle('right'), undefined, '"$"#,##0.00');
  }

  // Bloque 4: INVENTARIO FINAL EN CAVA
  const cavaHdrRow = cutTotalRow + 2;
  ws[`A${cavaHdrRow}`] = sc('INVENTARIO FINAL (CAVA)', secHdrLeft(SLATE_HDR));
  ws[`B${cavaHdrRow}`] = sc('PESO (KG)', secHdrStyle(SLATE_HDR));
  ws[`C${cavaHdrRow}`] = sc('', secHdrStyle(SLATE_HDR));
  ws[`D${cavaHdrRow}`] = sc('', secHdrStyle(SLATE_HDR));
  ws[`E${cavaHdrRow}`] = sc('', secHdrStyle(SLATE_HDR));
  ws[`F${cavaHdrRow}`] = sc('PRECIO ($)', secHdrStyle(SLATE_HDR));
  ws[`G${cavaHdrRow}`] = sc('PASIVO ($)', secHdrStyle(SLATE_HDR));
  merges.push({ s: { r: cavaHdrRow - 1, c: 2 }, e: { r: cavaHdrRow - 1, c: 4 } });

  const cavaCuts = cuts.filter((c) => c.countKg || c.finalCavaQty > 0);
  const cavaStart = cavaHdrRow + 1;
  let cavaEnd = cavaStart - 1;
  cavaCuts.forEach((c, idx) => {
    const row = cavaStart + idx;
    cavaEnd = row;
    const bg = idx % 2 === 1 ? ZEBRA : 'FFFFFF';
    ws[`A${row}`] = sc(c.name, cellStyle(bg, 'left'));
    ws[`B${row}`] = sc(Number(c.finalCavaQty) || 0, cellStyle(bg, 'right'), undefined, '0.000');
    ws[`C${row}`] = sc('', cellStyle(bg));
    ws[`D${row}`] = sc('', cellStyle(bg));
    ws[`E${row}`] = sc('', cellStyle(bg));
    ws[`F${row}`] = sc(Number(c.price) || 0, cellStyle(bg, 'right'), undefined, '"$"#,##0.00');
    ws[`G${row}`] = sc(
      (Number(c.finalCavaQty) || 0) * (Number(c.price) || 0),
      cellStyle(bg, 'right', true),
      `B${row}*F${row}`,
      '"$"#,##0.00'
    );
    merges.push({ s: { r: row - 1, c: 2 }, e: { r: row - 1, c: 4 } });
  });
  const cavaTotalRow = Math.max(cavaStart, cavaEnd + 1);
  ws[`A${cavaTotalRow}`] = sc('TOTAL INVENTARIO FINAL', totalStyle('left'));
  ws[`B${cavaTotalRow}`] = sc(
    s.finalCavaKg,
    totalStyle('right'),
    cavaCuts.length > 0 ? `SUM(B${cavaStart}:B${cavaEnd})` : undefined,
    '0.000'
  );
  ws[`C${cavaTotalRow}`] = sc('', totalStyle('center'));
  ws[`D${cavaTotalRow}`] = sc('', totalStyle('center'));
  ws[`E${cavaTotalRow}`] = sc('', totalStyle('center'));
  ws[`F${cavaTotalRow}`] = sc('', totalStyle('right'));
  ws[`G${cavaTotalRow}`] = sc(
    s.finalCavaUsd,
    totalStyle('right'),
    cavaCuts.length > 0 ? `SUM(G${cavaStart}:G${cavaEnd})` : undefined,
    '"$"#,##0.00'
  );
  merges.push({ s: { r: cavaTotalRow - 1, c: 2 }, e: { r: cavaTotalRow - 1, c: 4 } });

  // Columna derecha de resumen (I, separada por spacer H)
  const addSummaryBox = (
    labelRow: number,
    label: string,
    value: number,
    fmt: string,
    opts?: { formula?: string; labelBg?: string; valBg?: string; valColor?: string; big?: boolean }
  ) => {
    const labelBg = opts?.labelBg || NAVY;
    const valBg = opts?.valBg || 'FFFFFF';
    const valColor = opts?.valColor || '0F172A';
    ws[`I${labelRow}`] = sc(label, {
      fill: { fgColor: { rgb: labelBg } },
      font: { name: 'Calibri', sz: 8.5, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: ALL_DARK,
    });
    ws[`I${labelRow + 1}`] = sc(
      value,
      {
        fill: { fgColor: { rgb: valBg } },
        font: { name: 'Calibri', sz: opts?.big ? 13 : 11, bold: true, color: { rgb: valColor } },
        alignment: { horizontal: 'right', vertical: 'center' },
        border: ALL_DARK,
      },
      opts?.formula,
      fmt
    );
  };

  addSummaryBox(7, 'TOTAL INVERSION ($)', s.totalInversionUsd, '"$"#,##0.00', {
    formula: `G${recTotalRow}`,
    big: true,
  });
  addSummaryBox(10, 'PESO EN CURSO (KG)', s.recCanalKg, '0.000', {
    formula: `B${recTotalRow}`,
    labelBg: SLATE_HDR,
  });
  addSummaryBox(12, 'LIQ. ANTERIOR (KG)', s.initialKg, '0.000', {
    formula: 'B8',
    labelBg: SLATE_HDR,
  });
  addSummaryBox(14, 'TOTAL A CUADRAR (KG)', s.totalCuadrarKg, '0.000', {
    formula: 'I11+I13',
  });
  // Merma resaltada en amarillo igual que el Excel original
  addSummaryBox(16, 'MERMA: HUESOS, PELLEJOS Y GRASA', s.mermaKg, '0.000', {
    labelBg: 'A16207',
    valBg: YELLOW_BG,
    valColor: '0F172A',
  });
  addSummaryBox(19, 'VENTA PESO CAJA (KG)', s.soldCajaCanalKg, '0.000', {
    formula: `B${cutTotalRow}`,
    labelBg: TEAL_HDR,
  });
  addSummaryBox(21, 'VENTA PESO NOTAS (KG)', s.soldNotaCanalKg, '0.000', {
    formula: `C${cutTotalRow}`,
    labelBg: '6D28D9',
  });
  addSummaryBox(23, 'VENTA PESO TOTAL (KG)', s.soldCanalKg, '0.000', {
    formula: `D${cutTotalRow}`,
  });
  addSummaryBox(25, 'INV. FINAL CAVA (KG)', s.finalCavaKg, '0.000', {
    formula: `B${cavaTotalRow}`,
    labelBg: SLATE_HDR,
  });
  addSummaryBox(27, 'DESCUADRE / DIFERENCIA (KG)', s.diffKg, '+0.000;-0.000;0.000', {
    formula: '(I24+I26+I17)-I15',
    labelBg: Math.abs(s.diffKg) <= s.totalCuadrarKg * 0.03 ? '15803D' : 'B91C1C',
    valColor: Math.abs(s.diffKg) <= s.totalCuadrarKg * 0.03 ? EMERALD_DARK : '991B1B',
  });
  addSummaryBox(30, 'INVERSIÓN ($)', s.totalInversionUsd, '"$"#,##0.00', {
    formula: `G${recTotalRow}`,
  });
  addSummaryBox(32, 'VENTAS CAJA ($)', s.soldCajaUsd, '"$"#,##0.00', {
    formula: cuts.length > 0 ? `SUMPRODUCT(B${cutStart}:B${cutEnd},E${cutStart}:E${cutEnd})` : undefined,
    labelBg: TEAL_HDR,
  });
  addSummaryBox(34, 'NOTAS A COSTO ($)', s.soldNotaUsd, '"$"#,##0.00', {
    formula: cuts.length > 0 ? `SUMPRODUCT(C${cutStart}:C${cutEnd},F${cutStart}:F${cutEnd})` : undefined,
    labelBg: '6D28D9',
  });
  addSummaryBox(36, 'TOTAL VENTAS ($)', s.totalSalesUsd, '"$"#,##0.00', {
    formula: `G${cutTotalRow}`,
  });
  addSummaryBox(38, 'VALOR CAVA FINAL ($)', s.finalCavaUsd, '"$"#,##0.00', {
    formula: `G${cavaTotalRow}`,
    labelBg: SLATE_HDR,
  });
  addSummaryBox(40, 'GANANCIA EN CAJA ($)', s.cashProfit, '"$"#,##0.00', {
    formula: 'I37-I31',
    labelBg: '0369A1',
  });
  addSummaryBox(42, 'GANANCIA REAL DEL PERÍODO ($)', s.realProfit, '"$"#,##0.00', {
    formula: 'I41+(I39-F8)',
    labelBg: EMERALD_DARK,
    valBg: EMERALD_BG,
    valColor: EMERALD_DARK,
    big: true,
  });

  const maxRow = Math.max(cavaTotalRow, 43);
  ws['!ref'] = `A1:I${maxRow}`;
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 34 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 3 },
    { wch: 30 },
  ];
  ws['!rows'] = [
    { hpt: 22 },
    { hpt: 15 },
    { hpt: 6 },
    { hpt: 26 },
    { hpt: 20 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws as WorkSheet, 'Cuadre de Carne');
  const fileName = `Cuadre_Carne_${rec.startDate}_al_${rec.endDate}.xlsx`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `Cuadre de Carne ${rec.startDate} al ${rec.endDate}`,
      text: 'Cuadre de Carne (Excel)',
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });
    return { fileName, mode: 'native' };
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, mode: 'web' };
}
