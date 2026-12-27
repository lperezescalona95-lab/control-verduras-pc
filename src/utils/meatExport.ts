import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { MeatReconciliation } from '../types';
import { formatDateDisplay } from './storage';

export function computeMeatSummary(rec: MeatReconciliation) {
  let recCanalKg = 0;
  let totalInversionUsd = 0;
  for (const r of rec.receptions || []) {
    if (r.type === 'canal') recCanalKg += Number(r.quantity) || 0;
    totalInversionUsd += (Number(r.quantity) || 0) * (Number(r.unitCost) || 0);
  }

  let soldCanalKg = 0;
  let totalSalesUsd = 0;
  let finalCavaKg = 0;
  let finalCavaUsd = 0;
  for (const c of rec.cuts || []) {
    const sold = Number(c.soldQty) || 0;
    const price = Number(c.price) || 0;
    const cava = Number(c.finalCavaQty) || 0;
    if (c.countKg) soldCanalKg += sold;
    totalSalesUsd += sold * price;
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
  const rendimientoPct = totalCuadrarKg > 0 ? ((soldCanalKg + finalCavaKg) / totalCuadrarKg) * 100 : 0;

  const cashProfit = totalSalesUsd - totalInversionUsd;
  const realProfit = cashProfit + (finalCavaUsd - initialUsd);

  return {
    initialKg,
    initialUsd,
    mermaKg,
    recCanalKg,
    totalCuadrarKg,
    soldCanalKg,
    finalCavaKg,
    totalJustificadoKg,
    diffKg,
    mermaPct,
    rendimientoPct,
    totalInversionUsd,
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

  // Header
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

  // Recepcion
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

  // Ventas por corte
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 75) + 7;
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `2. VENTAS POR CORTE (${rec.includeNotas ? 'Caja + Notas de Entrega' : 'Solo Caja'})`,
    12,
    y
  );

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 12, right: 12 },
    head: [['Corte / Subproducto', 'Suma Kg Canal', 'Cant. Vend.', 'Precio $', 'Venta $']],
    body: [
      ...(rec.cuts || []).map((c) => [
        c.name,
        c.countKg ? 'Sí' : 'No (Traste/Aparte)',
        c.soldQty.toFixed(3),
        fmtUsd(c.price),
        fmtUsd(c.soldQty * c.price),
      ]),
      ['TOTAL VENTAS', '', s.soldCanalKg.toFixed(3), '', fmtUsd(s.totalSalesUsd)],
    ],
    styles: { fontSize: 7.4, cellPadding: 1.5 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: 'center' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
  });

  // Inventario Final en Cava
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

  // Resumen de Cuadre
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 200) + 7;
  if (y > 240) {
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
      ['Kilos Vendidos (Cortes canal)', fmtKg(s.soldCanalKg), 'Total Ventas Cobradas', fmtUsd(s.totalSalesUsd)],
      ['Inventario Final en Cava', fmtKg(s.finalCavaKg), 'Valor en Cava (Inv. Final)', fmtUsd(s.finalCavaUsd)],
      [`Merma (${s.mermaPct.toFixed(1)}%)`, fmtKg(s.mermaKg), 'Ganancia en Caja (Ventas - Inv.)', fmtUsd(s.cashProfit)],
      ['Diferencia / Descuadre', `${s.diffKg >= 0 ? '+' : ''}${fmtKg(s.diffKg)}`, 'Ganancia Real del Período', fmtUsd(s.realProfit)],
      ['Rendimiento Vendible', `${s.rendimientoPct.toFixed(1)}%`, '', ''],
    ],
    styles: { fontSize: 7.8, cellPadding: 2 },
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

export async function exportMeatToExcel(
  rec: MeatReconciliation
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const s = computeMeatSummary(rec);
  const ws: XLSX.WorkSheet = {};

  ws.A1 = { t: 's', v: `CUADRE DE CARNE - ${(rec.companyName || 'AUTOMERCADO EUROPA').toUpperCase()}` };
  ws.E1 = { t: 's', v: `RIF: ${rec.companyRif || ''}` };
  ws.A2 = { t: 's', v: `DESDE ${formatDateDisplay(rec.startDate)} --- HASTA ${formatDateDisplay(rec.endDate)}` };

  // Inv. Inicial
  ws.A4 = { t: 's', v: 'INVENTARIO INICIAL' };
  ws.B4 = { t: 's', v: 'PESO (KG)' };
  ws.C4 = { t: 's', v: 'VALOR ($)' };
  ws.A5 = { t: 's', v: 'CARNE ANTERIOR' };
  ws.B5 = { t: 'n', v: s.initialKg, z: '0.000' };
  ws.C5 = { t: 'n', v: s.initialUsd, z: '"$"#,##0.00' };

  // Recepcion
  ws.A7 = { t: 's', v: 'RECEPCION Y DESPACHO' };
  ws.B7 = { t: 's', v: 'TIPO' };
  ws.C7 = { t: 's', v: 'PESO / UND' };
  ws.D7 = { t: 's', v: 'COSTO ($)' };
  ws.E7 = { t: 's', v: 'TOTAL ($)' };

  const recStart = 8;
  const receptions = rec.receptions || [];
  receptions.forEach((r, idx) => {
    const row = recStart + idx;
    ws[`A${row}`] = { t: 's', v: `${r.label}${r.date ? ` ${formatDateDisplay(r.date)}` : ''}` };
    ws[`B${row}`] = { t: 's', v: r.type === 'canal' ? 'CANAL' : 'TRASTE' };
    ws[`C${row}`] = { t: 'n', v: r.quantity, z: '0.000' };
    ws[`D${row}`] = { t: 'n', v: r.unitCost, z: '"$"#,##0.00' };
    ws[`E${row}`] = { t: 'n', f: `C${row}*D${row}`, v: r.quantity * r.unitCost, z: '"$"#,##0.00' };
  });
  const recEnd = Math.max(recStart, recStart + receptions.length - 1);
  const recTotalRow = recEnd + 1;
  ws[`A${recTotalRow}`] = { t: 's', v: 'TOTAL RECEPCION / INVERSION' };
  ws[`C${recTotalRow}`] = {
    t: 'n',
    f: `SUMIF(B${recStart}:B${recEnd},"CANAL",C${recStart}:C${recEnd})`,
    v: s.recCanalKg,
    z: '0.000',
  };
  ws[`E${recTotalRow}`] = {
    t: 'n',
    f: `SUM(E${recStart}:E${recEnd})`,
    v: s.totalInversionUsd,
    z: '"$"#,##0.00',
  };

  // Ventas por corte
  const salesHeaderRow = recTotalRow + 2;
  ws[`A${salesHeaderRow}`] = { t: 's', v: 'CORTE / DESCRIPCION' };
  ws[`B${salesHeaderRow}`] = { t: 's', v: 'SUMA KG CANAL' };
  ws[`C${salesHeaderRow}`] = { t: 's', v: 'KGS / UND VEND' };
  ws[`D${salesHeaderRow}`] = { t: 's', v: 'PRECIO ($)' };
  ws[`E${salesHeaderRow}`] = { t: 's', v: 'VENTA ($)' };
  ws[`F${salesHeaderRow}`] = { t: 's', v: 'INV. FINAL CAVA (KG)' };
  ws[`G${salesHeaderRow}`] = { t: 's', v: 'VALOR CAVA ($)' };

  const cutStart = salesHeaderRow + 1;
  const cuts = rec.cuts || [];
  cuts.forEach((c, idx) => {
    const row = cutStart + idx;
    ws[`A${row}`] = { t: 's', v: c.name };
    ws[`B${row}`] = { t: 's', v: c.countKg ? 'SI' : 'NO' };
    ws[`C${row}`] = { t: 'n', v: c.soldQty, z: '0.000' };
    ws[`D${row}`] = { t: 'n', v: c.price, z: '"$"#,##0.00' };
    ws[`E${row}`] = { t: 'n', f: `C${row}*D${row}`, v: c.soldQty * c.price, z: '"$"#,##0.00' };
    ws[`F${row}`] = { t: 'n', v: c.finalCavaQty, z: '0.000' };
    ws[`G${row}`] = { t: 'n', f: `F${row}*D${row}`, v: c.finalCavaQty * c.price, z: '"$"#,##0.00' };
  });
  const cutEnd = Math.max(cutStart, cutStart + cuts.length - 1);
  const cutTotalRow = cutEnd + 1;
  ws[`A${cutTotalRow}`] = { t: 's', v: 'TOTALES CORTES' };
  ws[`C${cutTotalRow}`] = {
    t: 'n',
    f: `SUMIF(B${cutStart}:B${cutEnd},"SI",C${cutStart}:C${cutEnd})`,
    v: s.soldCanalKg,
    z: '0.000',
  };
  ws[`E${cutTotalRow}`] = { t: 'n', f: `SUM(E${cutStart}:E${cutEnd})`, v: s.totalSalesUsd, z: '"$"#,##0.00' };
  ws[`F${cutTotalRow}`] = { t: 'n', f: `SUM(F${cutStart}:F${cutEnd})`, v: s.finalCavaKg, z: '0.000' };
  ws[`G${cutTotalRow}`] = { t: 'n', f: `SUM(G${cutStart}:G${cutEnd})`, v: s.finalCavaUsd, z: '"$"#,##0.00' };

  // Bloque Resumen corregido (sin restar cava a la ganancia)
  const resStart = cutTotalRow + 2;
  ws[`A${resStart}`] = { t: 's', v: 'RESUMEN DE CUADRE' };
  ws[`B${resStart}`] = { t: 's', v: 'KILOS' };
  ws[`D${resStart}`] = { t: 's', v: 'FINANCIERO' };
  ws[`E${resStart}`] = { t: 's', v: 'MONTO ($)' };

  ws[`A${resStart + 1}`] = { t: 's', v: 'Total a Cuadrar (Inicial + Canales)' };
  ws[`B${resStart + 1}`] = { t: 'n', f: `B5+C${recTotalRow}`, v: s.totalCuadrarKg, z: '0.000' };
  ws[`D${resStart + 1}`] = { t: 's', v: 'Total Inversión' };
  ws[`E${resStart + 1}`] = { t: 'n', f: `E${recTotalRow}`, v: s.totalInversionUsd, z: '"$"#,##0.00' };

  ws[`A${resStart + 2}`] = { t: 's', v: 'Merma (Huesos, Pellejos, Grasa)' };
  ws[`B${resStart + 2}`] = { t: 'n', v: s.mermaKg, z: '0.000' };
  ws[`D${resStart + 2}`] = { t: 's', v: 'Total Ventas' };
  ws[`E${resStart + 2}`] = { t: 'n', f: `E${cutTotalRow}`, v: s.totalSalesUsd, z: '"$"#,##0.00' };

  ws[`A${resStart + 3}`] = { t: 's', v: 'Total Justificado (Vend. + Cava + Merma)' };
  ws[`B${resStart + 3}`] = {
    t: 'n',
    f: `C${cutTotalRow}+F${cutTotalRow}+B${resStart + 2}`,
    v: s.totalJustificadoKg,
    z: '0.000',
  };
  ws[`D${resStart + 3}`] = { t: 's', v: 'Ganancia en Caja (Ventas - Inv.)' };
  ws[`E${resStart + 3}`] = {
    t: 'n',
    f: `E${resStart + 2}-E${resStart + 1}`,
    v: s.cashProfit,
    z: '"$"#,##0.00',
  };

  ws[`A${resStart + 4}`] = { t: 's', v: 'Diferencia / Descuadre (Kg)' };
  ws[`B${resStart + 4}`] = {
    t: 'n',
    f: `B${resStart + 3}-B${resStart + 1}`,
    v: s.diffKg,
    z: '0.000',
  };
  ws[`D${resStart + 4}`] = { t: 's', v: 'Valor en Cava (Inv. Final)' };
  ws[`E${resStart + 4}`] = { t: 'n', f: `G${cutTotalRow}`, v: s.finalCavaUsd, z: '"$"#,##0.00' };

  ws[`A${resStart + 5}`] = { t: 's', v: 'Rendimiento Vendible (%)' };
  ws[`B${resStart + 5}`] = {
    t: 'n',
    f: `IF(B${resStart + 1}>0,(C${cutTotalRow}+F${cutTotalRow})/B${resStart + 1},0)`,
    v: s.totalCuadrarKg > 0 ? (s.soldCanalKg + s.finalCavaKg) / s.totalCuadrarKg : 0,
    z: '0.0%',
  };
  ws[`D${resStart + 5}`] = { t: 's', v: 'Ganancia Real del Período' };
  ws[`E${resStart + 5}`] = {
    t: 'n',
    f: `E${resStart + 3}+(E${resStart + 4}-C5)`,
    v: s.realProfit,
    z: '"$"#,##0.00',
  };

  ws['!ref'] = `A1:G${resStart + 6}`;
  ws['!cols'] = [
    { wch: 36 },
    { wch: 15 },
    { wch: 16 },
    { wch: 30 },
    { wch: 16 },
    { wch: 18 },
    { wch: 16 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Cuadre de Carne');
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
