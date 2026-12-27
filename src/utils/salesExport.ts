import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { SalesSummaryItem, SalesSummaryTotals } from '../types';
import { formatDateDisplay, formatQuantity } from './storage';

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
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('REGISTRO DE VENTAS POR PRODUCTO', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Rango: ${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    }  |  Canal: ${CHANNEL_LABELS[channel]}`,
    14,
    18
  );
  doc.text(
    `Productos: ${totals.productsCount}  |  Caja: ${formatQuantity(
      totals.cajaQty
    )}  |  Notas: ${formatQuantity(totals.notaQty)}  |  Total: ${formatQuantity(
      totals.totalQty
    )}  |  Venta Est.: $${totals.estimatedUsd.toFixed(2)}`,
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
    item.estimatedUsd > 0 ? `$${item.estimatedUsd.toFixed(2)}` : '',
  ]);

  autoTable(doc, {
    startY: 31,
    margin: { left: 10, right: 10, bottom: 16 },
    head: [['Producto', 'Categoría', 'Caja', 'Notas', 'Total', 'Precio $', 'Venta Est. $']],
    body,
    styles: {
      fontSize: 7.4,
      cellPadding: 1.8,
      valign: 'middle',
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 66 },
      1: { cellWidth: 32 },
      2: { cellWidth: 16, halign: 'right' },
      3: { cellWidth: 16, halign: 'right' },
      4: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 18, halign: 'right' },
      6: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${p} de ${pageCount}`, pageWidth / 2, 290, { align: 'center' });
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
    v: `REGISTRO DE VENTAS (${CHANNEL_LABELS[channel]})`,
  };
  ws.F1 = {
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
    'Venta Est. $',
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  headers.forEach((h, i) => {
    ws[`${cols[i]}2`] = { t: 's', v: h };
  });

  items.forEach((item, idx) => {
    const r = idx + 3;
    const totalVal = Number((item.cajaQty + item.notaQty).toFixed(3));
    const estVal = Number((totalVal * item.salePrice).toFixed(2));
    ws[`A${r}`] = { t: 's', v: item.code };
    ws[`B${r}`] = { t: 's', v: item.name };
    ws[`C${r}`] = { t: 's', v: item.categoryName };
    ws[`D${r}`] = { t: 'n', v: item.cajaQty, z: '#,##0.00' };
    ws[`E${r}`] = { t: 'n', v: item.notaQty, z: '#,##0.00' };
    ws[`F${r}`] = { t: 'n', f: `D${r}+E${r}`, v: totalVal, z: '#,##0.00' };
    ws[`G${r}`] = item.salePrice > 0 ? { t: 'n', v: item.salePrice, z: '"$"#,##0.00' } : { t: 'z', v: undefined };
    ws[`H${r}`] = item.salePrice > 0 ? { t: 'n', f: `F${r}*G${r}`, v: estVal, z: '"$"#,##0.00' } : { t: 'z', v: undefined };
  });

  const lastDataRow = Math.max(2, items.length + 2);
  const totRow = lastDataRow + 1;
  if (items.length > 0) {
    ws[`B${totRow}`] = { t: 's', v: 'TOTALES' };
    ws[`D${totRow}`] = { t: 'n', f: `SUM(D3:D${lastDataRow})`, v: totals.cajaQty, z: '#,##0.00' };
    ws[`E${totRow}`] = { t: 'n', f: `SUM(E3:E${lastDataRow})`, v: totals.notaQty, z: '#,##0.00' };
    ws[`F${totRow}`] = { t: 'n', f: `SUM(F3:F${lastDataRow})`, v: totals.totalQty, z: '#,##0.00' };
    ws[`H${totRow}`] = { t: 'n', f: `SUM(H3:H${lastDataRow})`, v: totals.estimatedUsd, z: '"$"#,##0.00' };
  }

  ws['!ref'] = `A1:H${items.length > 0 ? totRow : 2}`;
  ws['!cols'] = [
    { wch: 14 },
    { wch: 42 },
    { wch: 24 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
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
