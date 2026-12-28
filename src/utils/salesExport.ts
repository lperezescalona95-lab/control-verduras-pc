import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { SalesDocDetail, SalesSummaryItem, SalesSummaryTotals } from '../types';
import { formatBs, formatDateDisplay, formatQuantity } from './storage';

const CHANNEL_LABELS = {
  all: 'Caja + Notas de Entrega',
  caja: 'Solo Caja',
  nota: 'Solo Notas de Entrega',
} as const;

export async function exportSalesToPdf(params: {
  items: SalesSummaryItem[];
  totals: SalesSummaryTotals;
  startDate: string;
  endDate: string;
  channel: 'all' | 'caja' | 'nota';
}): Promise<{ fileName: string; count: number; mode: 'native' | 'web' }> {
  const { items, totals, startDate, endDate, channel } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('MINI SISTEMA — REGISTRO DE VENTAS POR PRODUCTO', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Rango: ${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    }  |  Canal: ${CHANNEL_LABELS[channel]}  |  Caja a Precio Venta · Notas a Costo`,
    14,
    18
  );
  doc.text(
    `Productos: ${totals.productsCount}  |  Caja: ${formatQuantity(
      totals.cajaQty
    )}  |  Notas: ${formatQuantity(totals.notaQty)}  |  Total: ${formatQuantity(
      totals.totalQty
    )}  |  Total $: $${totals.estimatedUsd.toFixed(2)}${
      totals.estimatedBs > 0 ? `  |  Total Bs.: ${formatBs(totals.estimatedBs)}` : ''
    }`,
    14,
    23
  );

  const body = items.map((item) => [
    item.name,
    item.categoryName,
    formatQuantity(item.cajaQty),
    formatQuantity(item.notaQty),
    formatQuantity(item.totalQty),
    item.salePrice > 0 ? `$${item.salePrice.toFixed(2)}` : '',
    item.cost > 0 ? `$${item.cost.toFixed(2)}` : '',
    item.estimatedUsd > 0 ? `$${item.estimatedUsd.toFixed(2)}` : '',
    item.estimatedBs > 0 ? formatBs(item.estimatedBs) : '',
  ]);

  autoTable(doc, {
    startY: 31,
    margin: { left: 10, right: 10, bottom: 16 },
    head: [['Producto', 'Categoría', 'Caja', 'Notas', 'Total', 'Precio $', 'Costo $', 'Total $', 'Total Bs.']],
    body,
    styles: {
      fontSize: 7.4,
      cellPadding: 1.7,
      valign: 'middle',
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.6,
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 78 },
      1: { cellWidth: 38 },
      2: { cellWidth: 18, halign: 'right' },
      3: { cellWidth: 18, halign: 'right' },
      4: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 21, halign: 'right' },
      6: { cellWidth: 21, halign: 'right' },
      7: { cellWidth: 27, halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: 36, halign: 'right', fontStyle: 'bold' },
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${p} de ${pageCount}`, pageWidth / 2, 204, { align: 'center' });
  }

  const fileName = `Registro_Ventas_${startDate || 'todo'}_al_${endDate || 'hoy'}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: 'Registro de Ventas (PDF)',
      text: `Ventas del ${startDate} al ${endDate}`,
      url: written.uri,
      dialogTitle: 'Guardar o compartir PDF',
    });
    return { fileName, count: items.length, mode: 'native' };
  }

  doc.save(fileName);
  return { fileName, count: items.length, mode: 'web' };
}

export async function exportSalesToExcel(params: {
  items: SalesSummaryItem[];
  totals: SalesSummaryTotals;
  startDate: string;
  endDate: string;
  channel: 'all' | 'caja' | 'nota';
}): Promise<{ fileName: string; count: number; mode: 'native' | 'web' }> {
  const { items, totals, startDate, endDate, channel } = params;
  const ws: XLSX.WorkSheet = {};

  ws.A1 = {
    t: 's',
    v: `MINI SISTEMA — REGISTRO DE VENTAS (${CHANNEL_LABELS[channel]} · Caja a Precio Venta / Notas a Costo)`,
  };
  ws.H1 = {
    t: 's',
    v: `${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    }`,
  };

  const headers = [
    'Código',
    'Producto',
    'Categoría',
    'Caja',
    'Notas Entrega',
    'Total',
    'Precio $',
    'Costo $',
    'Total $',
    'Total Bs.',
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  headers.forEach((h, i) => {
    ws[`${cols[i]}2`] = { t: 's', v: h };
  });

  items.forEach((item, idx) => {
    const r = idx + 3;
    const totalVal = Number((item.cajaQty + item.notaQty).toFixed(3));
    const formulaCalcUsd = item.cajaQty * item.salePrice + item.notaQty * item.cost;
    const useFormula =
      (item.salePrice > 0 || item.cost > 0) &&
      Math.abs(formulaCalcUsd - item.estimatedUsd) <= 0.05;
    ws[`A${r}`] = { t: 's', v: item.code };
    ws[`B${r}`] = { t: 's', v: item.name };
    ws[`C${r}`] = { t: 's', v: item.categoryName };
    ws[`D${r}`] = { t: 'n', v: item.cajaQty, z: '#,##0.00' };
    ws[`E${r}`] = { t: 'n', v: item.notaQty, z: '#,##0.00' };
    ws[`F${r}`] = { t: 'n', f: `D${r}+E${r}`, v: totalVal, z: '#,##0.00' };
    ws[`G${r}`] =
      item.salePrice > 0
        ? { t: 'n', v: item.salePrice, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined };
    ws[`H${r}`] =
      item.cost > 0 ? { t: 'n', v: item.cost, z: '"$"#,##0.00' } : { t: 'z', v: undefined };
    ws[`I${r}`] =
      item.estimatedUsd > 0 || item.salePrice > 0 || item.cost > 0
        ? useFormula
          ? { t: 'n', f: `(D${r}*G${r})+(E${r}*H${r})`, v: item.estimatedUsd, z: '"$"#,##0.00' }
          : { t: 'n', v: item.estimatedUsd, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined };
    ws[`J${r}`] =
      item.estimatedBs > 0
        ? { t: 'n', v: item.estimatedBs, z: '"Bs. "#,##0.00' }
        : { t: 'z', v: undefined };
  });

  const lastDataRow = Math.max(2, items.length + 2);
  const totRow = lastDataRow + 1;
  if (items.length > 0) {
    ws[`B${totRow}`] = { t: 's', v: 'TOTALES' };
    ws[`D${totRow}`] = { t: 'n', f: `SUM(D3:D${lastDataRow})`, v: totals.cajaQty, z: '#,##0.00' };
    ws[`E${totRow}`] = { t: 'n', f: `SUM(E3:E${lastDataRow})`, v: totals.notaQty, z: '#,##0.00' };
    ws[`F${totRow}`] = { t: 'n', f: `SUM(F3:F${lastDataRow})`, v: totals.totalQty, z: '#,##0.00' };
    ws[`I${totRow}`] = { t: 'n', f: `SUM(I3:I${lastDataRow})`, v: totals.estimatedUsd, z: '"$"#,##0.00' };
    ws[`J${totRow}`] = { t: 'n', f: `SUM(J3:J${lastDataRow})`, v: totals.estimatedBs, z: '"Bs. "#,##0.00' };
  }

  ws['!ref'] = `A1:J${items.length > 0 ? totRow : 2}`;
  ws['!cols'] = [
    { wch: 14 },
    { wch: 42 },
    { wch: 24 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Registro Ventas');
  const fileName = `Registro_Ventas_${startDate || 'todo'}_al_${endDate || 'hoy'}.xlsx`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: 'Registro de Ventas (Excel)',
      text: `Ventas del ${startDate} al ${endDate}`,
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });
    return { fileName, count: items.length, mode: 'native' };
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, count: items.length, mode: 'web' };
}

export async function exportSalesDocToPdf(
  docData: SalesDocDetail
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const tipoLabel = docData.channel === 'nota' ? 'NOTA DE ENTREGA (A COSTO)' : 'FACTURA';
  const unitUsdHdr = docData.channel === 'nota' ? 'Costo $' : 'Precio $';
  const unitBsHdr = docData.channel === 'nota' ? 'Costo Bs.' : 'Precio Bs.';

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`MINI SISTEMA — ${tipoLabel} #${docData.docNumber}`, 14, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Fecha: ${formatDateDisplay(docData.date)}  |  Productos: ${docData.itemsCount}  |  Total $: $${docData.totalUsd.toFixed(2)}  |  Total Bs.: ${formatBs(
      docData.totalBs
    )}${docData.exchangeRate > 0 ? `  |  Tasa: ${formatBs(docData.exchangeRate)}/$` : ''}`,
    14,
    17
  );
  doc.text(
    `Destino / Cliente: ${docData.clientName}${docData.clientRif ? ` (${docData.clientRif})` : ''}`,
    14,
    23,
    { maxWidth: pageWidth - 28 }
  );

  autoTable(doc, {
    startY: 33,
    margin: { left: 10, right: 10, bottom: 16 },
    head: [['Código', 'Producto', 'Categoría', 'Cant.', unitUsdHdr, unitBsHdr, 'Subtotal $', 'Subtotal Bs.']],
    body: docData.lines.map((l) => [
      l.code,
      l.name,
      l.categoryName,
      formatQuantity(l.qty),
      l.unitPriceUsd > 0 ? `$${l.unitPriceUsd.toFixed(2)}` : '',
      l.unitPriceBs > 0 ? formatBs(l.unitPriceBs) : '',
      l.subtotalUsd > 0 ? `$${l.subtotalUsd.toFixed(2)}` : '',
      l.subtotalBs > 0 ? formatBs(l.subtotalBs) : '',
    ]),
    styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 7.8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 86, fontStyle: 'bold' },
      2: { cellWidth: 38 },
      3: { cellWidth: 18, halign: 'right' },
      4: { cellWidth: 22, halign: 'right' },
      5: { cellWidth: 26, halign: 'right' },
      6: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 35, halign: 'right', fontStyle: 'bold' },
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${p} de ${pageCount}`, pageWidth / 2, 204, { align: 'center' });
  }

  const safeDoc = docData.docNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${docData.channel === 'nota' ? 'NotaEntrega' : 'Factura'}_${safeDoc}_${docData.date}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `${tipoLabel} #${docData.docNumber}`,
      text: docData.clientName,
      url: written.uri,
      dialogTitle: 'Guardar o compartir PDF',
    });
    return { fileName, mode: 'native' };
  }

  doc.save(fileName);
  return { fileName, mode: 'web' };
}

export async function exportSalesDocToExcel(
  docData: SalesDocDetail
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const ws: XLSX.WorkSheet = {};
  const tipoLabel = docData.channel === 'nota' ? 'NOTA DE ENTREGA (A COSTO)' : 'FACTURA';
  const unitUsdHdr = docData.channel === 'nota' ? 'Costo $' : 'Precio $';
  const unitBsHdr = docData.channel === 'nota' ? 'Costo Bs.' : 'Precio Bs.';
  ws.A1 = { t: 's', v: `${tipoLabel} #${docData.docNumber}` };
  ws.F1 = {
    t: 's',
    v: `Fecha: ${formatDateDisplay(docData.date)}${
      docData.exchangeRate > 0 ? ` · Tasa: Bs. ${docData.exchangeRate.toFixed(2)}/$` : ''
    }`,
  };
  ws.A2 = {
    t: 's',
    v: `Cliente: ${docData.clientName} ${docData.clientRif ? `(${docData.clientRif})` : ''}`,
  };

  const headers = [
    'Código',
    'Producto',
    'Categoría',
    'Cantidad',
    unitUsdHdr,
    unitBsHdr,
    'Subtotal $',
    'Subtotal Bs.',
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  headers.forEach((h, i) => {
    ws[`${cols[i]}3`] = { t: 's', v: h };
  });

  docData.lines.forEach((l, idx) => {
    const r = idx + 4;
    ws[`A${r}`] = { t: 's', v: l.code };
    ws[`B${r}`] = { t: 's', v: l.name };
    ws[`C${r}`] = { t: 's', v: l.categoryName };
    ws[`D${r}`] = { t: 'n', v: l.qty, z: '#,##0.00' };
    ws[`E${r}`] = { t: 'n', v: l.unitPriceUsd, z: '"$"#,##0.00' };
    ws[`F${r}`] = { t: 'n', v: l.unitPriceBs, z: '"Bs. "#,##0.00' };
    ws[`G${r}`] = { t: 'n', f: `D${r}*E${r}`, v: l.subtotalUsd, z: '"$"#,##0.00' };
    ws[`H${r}`] = { t: 'n', f: `D${r}*F${r}`, v: l.subtotalBs, z: '"Bs. "#,##0.00' };
  });

  const lastRow = Math.max(3, docData.lines.length + 3);
  const totRow = lastRow + 1;
  ws[`B${totRow}`] = { t: 's', v: 'TOTALES' };
  ws[`D${totRow}`] = { t: 'n', f: `SUM(D4:D${lastRow})`, v: docData.totalQty, z: '#,##0.00' };
  ws[`G${totRow}`] = { t: 'n', f: `SUM(G4:G${lastRow})`, v: docData.totalUsd, z: '"$"#,##0.00' };
  ws[`H${totRow}`] = { t: 'n', f: `SUM(H4:H${lastRow})`, v: docData.totalBs, z: '"Bs. "#,##0.00' };
  ws['!ref'] = `A1:H${totRow}`;
  ws['!cols'] = [
    { wch: 15 },
    { wch: 44 },
    { wch: 24 },
    { wch: 12 },
    { wch: 13 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Documento');
  const safeDoc = docData.docNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${docData.channel === 'nota' ? 'NotaEntrega' : 'Factura'}_${safeDoc}_${docData.date}.xlsx`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `${tipoLabel} #${docData.docNumber}`,
      text: docData.clientName,
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });
    return { fileName, mode: 'native' };
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, mode: 'web' };
}
