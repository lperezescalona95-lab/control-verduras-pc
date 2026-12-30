import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { WorkSheet } from 'xlsx';
import XLSXStyle, { type ExcelCellStyle, type StyledCellObject } from 'xlsx-js-style';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  SalesAuditResponse,
  SalesDocDetail,
  SalesSummaryItem,
  SalesSummaryTotals,
} from '../types';
import { formatBs, formatDateDisplay, formatQuantity } from './storage';

const CHANNEL_LABELS = {
  all: 'Caja + Notas de Entrega',
  caja: 'Solo Caja',
  nota: 'Solo Notas de Entrega',
} as const;

async function savePdfOrShare(doc: jsPDF, fileName: string, title: string, text: string) {
  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title,
      text,
      url: written.uri,
      dialogTitle: 'Guardar o compartir PDF',
    });
    return 'native' as const;
  }
  doc.save(fileName);
  return 'web' as const;
}

async function saveExcelOrShare(
  wb: XLSX.WorkBook,
  fileName: string,
  title: string,
  text: string,
  useStyled = false
) {
  const writer = useStyled ? XLSXStyle : XLSX;
  if (Capacitor.isNativePlatform()) {
    const base64Data = writer.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title,
      text,
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });
    return 'native' as const;
  }
  writer.writeFile(wb, fileName);
  return 'web' as const;
}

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
  const rec = totals.reconciliation;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, rec && (rec.missingDetailTotalBs > 0 || rec.excludedCount > 0) ? 31 : 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('MINI SISTEMA — REGISTRO DE VENTAS POR PRODUCTO', 14, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Rango: ${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    }  |  Canal: ${CHANNEL_LABELS[channel]}  |  Caja: Precio Venta · Notas: Costo Base SIN IVA (IVA desglosado aparte)`,
    14,
    16.5
  );
  const notaIvaTxt =
    (totals.notaIvaUsd || 0) > 0
      ? `  |  IVA Notas (no sumado): $${(totals.notaIvaUsd || 0).toFixed(2)}`
      : '';
  doc.text(
    `Productos: ${totals.productsCount}  |  Caja: ${formatQuantity(
      totals.cajaQty
    )}  |  Notas: ${formatQuantity(totals.notaQty)}  |  Total $: $${totals.estimatedUsd.toFixed(2)}${notaIvaTxt}${
      totals.estimatedBs > 0 ? `  |  Total Bs.: ${formatBs(totals.estimatedBs)}` : ''
    }${(totals.ivaBs || 0) > 0 ? `  |  IVA Bs.: ${formatBs(totals.ivaBs || 0)}` : ''}`,
    14,
    22
  );

  let startY = 31;
  if (rec && (rec.missingDetailTotalBs > 0 || rec.excludedCount > 0)) {
    doc.setFontSize(7.8);
    doc.setTextColor(254, 240, 138);
    const parts: string[] = [`Total A2: ${formatBs(rec.a2TotalBs)}`];
    if (rec.a2IgtfBs > 0) parts.push(`IGTF 3%: ${formatBs(rec.a2IgtfBs)}`);
    if (rec.excludedCount > 0) {
      parts.push(`Excluidas: ${rec.excludedCount} (${formatBs(rec.excludedBs)})`);
    }
    if (rec.missingDetailTotalBs > 0) {
      parts.push(
        `Faltante en SDetalleVenta A2: ${formatBs(rec.missingDetailTotalBs)} (${rec.emptyDetailCount} vacías / ${rec.partialDetailCount} parciales)`
      );
    }
    doc.text(parts.join('  |  '), 14, 27.5);
    startY = 36;
  }

  const body = items.map((item) => [
    item.name,
    item.categoryName,
    item.isExempt === false ? `${item.taxRate || 16}%` : 'Exento',
    formatQuantity(item.cajaQty),
    formatQuantity(item.notaQty),
    item.salePrice > 0 ? `$${item.salePrice.toFixed(2)}` : '',
    item.cost > 0 ? `$${item.cost.toFixed(2)}` : '',
    (item.ivaUsd || 0) > 0 ? `$${(item.ivaUsd || 0).toFixed(2)}` : '',
    item.estimatedUsd > 0 ? `$${item.estimatedUsd.toFixed(2)}` : '',
    (item.ivaBs || 0) > 0 ? formatBs(item.ivaBs || 0) : '',
    item.estimatedBs > 0 ? formatBs(item.estimatedBs) : '',
  ]);

  autoTable(doc, {
    startY,
    margin: { left: 8, right: 8, bottom: 16 },
    head: [
      [
        'Producto',
        'Categoría',
        'IVA',
        'Caja',
        'Notas',
        'Precio $',
        'Costo $',
        'IVA $',
        'Total $',
        'IVA Bs.',
        'Total Bs.',
      ],
    ],
    body,
    styles: {
      fontSize: 6.9,
      cellPadding: 1.5,
      valign: 'middle',
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.1,
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 68 },
      1: { cellWidth: 32 },
      2: { cellWidth: 14, halign: 'center' },
      3: { cellWidth: 16, halign: 'right' },
      4: { cellWidth: 16, halign: 'right' },
      5: { cellWidth: 18, halign: 'right' },
      6: { cellWidth: 18, halign: 'right' },
      7: { cellWidth: 17, halign: 'right' },
      8: { cellWidth: 23, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 26, halign: 'right' },
      10: { cellWidth: 33, halign: 'right', fontStyle: 'bold' },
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
  const mode = await savePdfOrShare(
    doc,
    fileName,
    'Registro de Ventas (PDF)',
    `Ventas del ${startDate} al ${endDate}`
  );
  return { fileName, count: items.length, mode };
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
  const rec = totals.reconciliation;

  ws.A1 = {
    t: 's',
    v: `MINI SISTEMA — REGISTRO DE VENTAS (${CHANNEL_LABELS[channel]} · Caja: Precio Venta / Notas: Costo Base SIN IVA)`,
  };
  ws.J1 = {
    t: 's',
    v: `${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    }`,
  };

  const headers = [
    'Código',
    'Producto',
    'Categoría',
    'IVA',
    'Caja',
    'Notas Entrega',
    'Total Cant.',
    'Precio $',
    'Costo $ (s/IVA)',
    'IVA Desgl. $',
    'Total $',
    'IVA Desgl. Bs.',
    'Total Bs.',
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'];
  headers.forEach((h, i) => {
    ws[`${cols[i]}2`] = { t: 's', v: h };
  });

  items.forEach((item, idx) => {
    const r = idx + 3;
    const totalVal = Number((item.cajaQty + item.notaQty).toFixed(3));
    ws[`A${r}`] = { t: 's', v: item.code };
    ws[`B${r}`] = { t: 's', v: item.name };
    ws[`C${r}`] = { t: 's', v: item.categoryName };
    ws[`D${r}`] = {
      t: 's',
      v: item.isExempt === false ? `${item.taxRate || 16}%` : 'Exento',
    };
    ws[`E${r}`] = { t: 'n', v: item.cajaQty, z: '#,##0.00' };
    ws[`F${r}`] = { t: 'n', v: item.notaQty, z: '#,##0.00' };
    ws[`G${r}`] = { t: 'n', f: `E${r}+F${r}`, v: totalVal, z: '#,##0.00' };
    ws[`H${r}`] =
      item.salePrice > 0
        ? { t: 'n', v: item.salePrice, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined };
    ws[`I${r}`] =
      item.cost > 0 ? { t: 'n', v: item.cost, z: '"$"#,##0.00' } : { t: 'z', v: undefined };
    ws[`J${r}`] =
      (item.ivaUsd || 0) > 0
        ? { t: 'n', v: item.ivaUsd || 0, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined };
    ws[`K${r}`] =
      item.estimatedUsd > 0
        ? { t: 'n', v: item.estimatedUsd, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined };
    ws[`L${r}`] =
      (item.ivaBs || 0) > 0
        ? { t: 'n', v: item.ivaBs || 0, z: '"Bs. "#,##0.00' }
        : { t: 'z', v: undefined };
    ws[`M${r}`] =
      item.estimatedBs > 0
        ? { t: 'n', v: item.estimatedBs, z: '"Bs. "#,##0.00' }
        : { t: 'z', v: undefined };
  });

  const lastDataRow = Math.max(2, items.length + 2);
  let lastRefRow = lastDataRow;
  if (items.length > 0) {
    const totRow = lastDataRow + 1;
    ws[`B${totRow}`] = { t: 's', v: 'TOTALES (Por Producto)' };
    ws[`E${totRow}`] = { t: 'n', f: `SUM(E3:E${lastDataRow})`, v: totals.cajaQty, z: '#,##0.00' };
    ws[`F${totRow}`] = { t: 'n', f: `SUM(F3:F${lastDataRow})`, v: totals.notaQty, z: '#,##0.00' };
    ws[`G${totRow}`] = { t: 'n', f: `SUM(G3:G${lastDataRow})`, v: totals.totalQty, z: '#,##0.00' };
    ws[`J${totRow}`] = { t: 'n', f: `SUM(J3:J${lastDataRow})`, v: totals.ivaUsd || 0, z: '"$"#,##0.00' };
    ws[`K${totRow}`] = { t: 'n', f: `SUM(K3:K${lastDataRow})`, v: totals.estimatedUsd, z: '"$"#,##0.00' };
    ws[`L${totRow}`] = { t: 'n', f: `SUM(L3:L${lastDataRow})`, v: totals.ivaBs || 0, z: '"Bs. "#,##0.00' };
    ws[`M${totRow}`] = { t: 'n', f: `SUM(M3:M${lastDataRow})`, v: totals.estimatedBs, z: '"Bs. "#,##0.00' };
    lastRefRow = totRow;

    if (rec && (rec.missingDetailTotalBs > 0 || rec.a2IgtfBs > 0 || rec.excludedCount > 0)) {
      let r = totRow + 2;
      ws[`B${r}`] = { t: 's', v: 'CUADRE CONTRA ENCABEZADOS A2 (SOperacionInv)' };
      r += 1;
      ws[`B${r}`] = { t: 's', v: 'Total según A2 (incl. IGTF 3% y sin excluir)' };
      ws[`M${r}`] = { t: 'n', v: rec.a2TotalBs, z: '"Bs. "#,##0.00' };
      r += 1;
      ws[`B${r}`] = { t: 's', v: 'IGTF 3% cobrado en Caja' };
      ws[`M${r}`] = { t: 'n', v: rec.a2IgtfBs, z: '"Bs. "#,##0.00' };
      r += 1;
      ws[`B${r}`] = { t: 's', v: `Facturas excluidas del cierre (${rec.excludedCount})` };
      ws[`M${r}`] = { t: 'n', v: -rec.excludedBs, z: '"Bs. "#,##0.00' };
      r += 1;
      ws[`B${r}`] = {
        t: 's',
        v: `Líneas faltantes en SDetalleVenta A2 (${rec.emptyDetailCount} vacías / ${rec.partialDetailCount} parciales)`,
      };
      ws[`M${r}`] = { t: 'n', v: rec.missingDetailTotalBs, z: '"Bs. "#,##0.00' };
      lastRefRow = r;
    }
  }

  ws['!ref'] = `A1:M${lastRefRow}`;
  ws['!cols'] = [
    { wch: 14 },
    { wch: 42 },
    { wch: 22 },
    { wch: 10 },
    { wch: 11 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 15 },
    { wch: 13 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Registro Ventas');
  const fileName = `Registro_Ventas_${startDate || 'todo'}_al_${endDate || 'hoy'}.xlsx`;
  const mode = await saveExcelOrShare(
    wb,
    fileName,
    'Registro de Ventas (Excel)',
    `Ventas del ${startDate} al ${endDate}`
  );
  return { fileName, count: items.length, mode };
}

export async function exportSalesDocToPdf(
  docData: SalesDocDetail
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const isNota = docData.channel === 'nota';
  const tipoLabel = isNota ? 'NOTA DE ENTREGA (COSTO SIN IVA)' : 'FACTURA';
  const unitUsdHdr = isNota ? 'Costo $' : 'Base $';
  const unitBsHdr = isNota ? 'Costo Bs.' : 'Base Bs.';

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`MINI SISTEMA — ${tipoLabel} #${docData.docNumber}`, 14, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const metaParts = [
    `Fecha: ${formatDateDisplay(docData.date)}${docData.timeStr ? ` ${docData.timeStr}` : ''}`,
    docData.machineName ? `Caja: ${docData.machineName}` : '',
    `Ítems: ${docData.itemsCount}${docData.expectedItems ? `/${docData.expectedItems}` : ''}`,
    docData.exchangeRate > 0 ? `Tasa: ${formatBs(docData.exchangeRate)}/$` : '',
    docData.isExcluded ? 'ESTADO: EXCLUIDA DEL CIERRE' : '',
  ].filter(Boolean);
  doc.text(metaParts.join('  |  '), 14, 17);
  doc.text(
    `Destino / Cliente: ${docData.clientName}${docData.clientRif ? ` (${docData.clientRif})` : ''}`,
    14,
    23.5,
    { maxWidth: pageWidth - 28 }
  );

  const bodyRows =
    docData.lines.length > 0
      ? docData.lines.map((l) => [
          l.code,
          l.name,
          l.isExempt === false ? `${l.taxRate || 16}%` : 'Exento',
          formatQuantity(l.qty),
          `$${(l.unitBaseUsd ?? l.unitPriceUsd).toFixed(2)}`,
          formatBs(l.unitBaseBs ?? l.unitPriceBs),
          (l.subtotalIvaUsd || 0) > 0 ? `$${(l.subtotalIvaUsd || 0).toFixed(2)}` : '—',
          (l.subtotalIvaBs || 0) > 0 ? formatBs(l.subtotalIvaBs || 0) : '—',
          `$${(l.subtotalBaseUsd ?? l.subtotalUsd).toFixed(2)}`,
          formatBs(l.subtotalBaseBs ?? l.subtotalBs),
        ])
      : [
          [
            '—',
            'A2 NO GUARDÓ LÍNEAS EN SDetalleVenta PARA ESTA FACTURA (datos tomados del encabezado SOperacionInv)',
            '—',
            '—',
            '—',
            '—',
            '—',
            '—',
            `$${(docData.baseUsd ?? docData.totalUsd).toFixed(2)}`,
            formatBs(docData.baseBs ?? docData.totalBs),
          ],
        ];

  autoTable(doc, {
    startY: 35,
    margin: { left: 8, right: 8, bottom: 18 },
    head: [
      [
        'Código',
        'Producto',
        'IVA',
        'Cant.',
        unitUsdHdr,
        unitBsHdr,
        'IVA $',
        'IVA Bs.',
        'Base $',
        'Base Bs.',
      ],
    ],
    body: bodyRows,
    styles: { fontSize: 7.2, cellPadding: 1.6, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 7.4 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 82, fontStyle: 'bold' },
      2: { cellWidth: 15, halign: 'center' },
      3: { cellWidth: 16, halign: 'right' },
      4: { cellWidth: 20, halign: 'right' },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 19, halign: 'right' },
      7: { cellWidth: 23, halign: 'right' },
      8: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 33, halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80) + 5;
  const summaryRows: Array<[string, string, string]> = [
    [
      'Exento',
      `$${(docData.exemptUsd || 0).toFixed(2)}`,
      formatBs(docData.exemptBs || 0),
    ],
    [
      'Base Imponible',
      `$${(docData.taxableBaseUsd || 0).toFixed(2)}`,
      formatBs(docData.taxableBaseBs || 0),
    ],
    [
      isNota ? 'Subtotal Costo (SIN IVA)' : 'Subtotal Base',
      `$${(docData.baseUsd ?? docData.totalUsd).toFixed(2)}`,
      formatBs(docData.baseBs ?? docData.totalBs),
    ],
    [
      isNota ? 'IVA desglosado (NO sumado al costo)' : 'IVA (16%)',
      `$${(docData.ivaUsd || 0).toFixed(2)}`,
      formatBs(docData.ivaBs || 0),
    ],
  ];
  if (!isNota && (docData.igtfBs || 0) > 0) {
    summaryRows.push([
      'IGTF (3%)',
      `$${(docData.igtfUsd || 0).toFixed(2)}`,
      formatBs(docData.igtfBs || 0),
    ]);
  }
  summaryRows.push([
    isNota ? 'TOTAL NOTA (COSTO SIN IVA)' : 'TOTAL FACTURA A2',
    `$${docData.totalUsd.toFixed(2)}`,
    formatBs(docData.totalBs),
  ]);

  autoTable(doc, {
    startY: Math.min(finalY, 165),
    margin: { left: 175, right: 8 },
    head: [['Resumen Fiscal', 'USD ($)', 'Bolívares (Bs.)']],
    body: summaryRows,
    styles: { fontSize: 7.8, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 7.8 },
    columnStyles: {
      0: { cellWidth: 60, fontStyle: 'bold' },
      1: { cellWidth: 24, halign: 'right' },
      2: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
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
  const fileName = `${isNota ? 'NotaEntrega' : 'Factura'}_${safeDoc}_${docData.date}.pdf`;
  const mode = await savePdfOrShare(doc, fileName, `${tipoLabel} #${docData.docNumber}`, docData.clientName);
  return { fileName, mode };
}

export async function exportSalesDocToExcel(
  docData: SalesDocDetail
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const ws: XLSX.WorkSheet = {};
  const isNota = docData.channel === 'nota';
  const tipoLabel = isNota ? 'NOTA DE ENTREGA (COSTO SIN IVA)' : 'FACTURA';
  ws.A1 = { t: 's', v: `${tipoLabel} #${docData.docNumber}` };
  ws.G1 = {
    t: 's',
    v: `Fecha: ${formatDateDisplay(docData.date)}${docData.timeStr ? ` ${docData.timeStr}` : ''}${
      docData.exchangeRate > 0 ? ` · Tasa: Bs. ${docData.exchangeRate.toFixed(2)}/$` : ''
    }`,
  };
  ws.A2 = {
    t: 's',
    v: `Cliente: ${docData.clientName} ${docData.clientRif ? `(${docData.clientRif})` : ''}${
      docData.machineName ? ` · Caja: ${docData.machineName}` : ''
    }`,
  };

  const headers = [
    'Código',
    'Producto',
    'Categoría',
    'IVA',
    'Cantidad',
    isNota ? 'Costo $ (s/IVA)' : 'Base $',
    isNota ? 'Costo Bs. (s/IVA)' : 'Base Bs.',
    'IVA $',
    'IVA Bs.',
    'Subtotal Base $',
    'Subtotal Base Bs.',
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
  headers.forEach((h, i) => {
    ws[`${cols[i]}3`] = { t: 's', v: h };
  });

  if (docData.lines.length > 0) {
    docData.lines.forEach((l, idx) => {
      const r = idx + 4;
      ws[`A${r}`] = { t: 's', v: l.code };
      ws[`B${r}`] = { t: 's', v: l.name };
      ws[`C${r}`] = { t: 's', v: l.categoryName };
      ws[`D${r}`] = { t: 's', v: l.isExempt === false ? `${l.taxRate || 16}%` : 'Exento' };
      ws[`E${r}`] = { t: 'n', v: l.qty, z: '#,##0.00' };
      ws[`F${r}`] = { t: 'n', v: l.unitBaseUsd ?? l.unitPriceUsd, z: '"$"#,##0.00' };
      ws[`G${r}`] = { t: 'n', v: l.unitBaseBs ?? l.unitPriceBs, z: '"Bs. "#,##0.00' };
      ws[`H${r}`] = { t: 'n', v: l.subtotalIvaUsd || 0, z: '"$"#,##0.00' };
      ws[`I${r}`] = { t: 'n', v: l.subtotalIvaBs || 0, z: '"Bs. "#,##0.00' };
      ws[`J${r}`] = { t: 'n', f: `E${r}*F${r}`, v: l.subtotalBaseUsd ?? l.subtotalUsd, z: '"$"#,##0.00' };
      ws[`K${r}`] = { t: 'n', f: `E${r}*G${r}`, v: l.subtotalBaseBs ?? l.subtotalBs, z: '"Bs. "#,##0.00' };
    });
  } else {
    ws.B4 = {
      t: 's',
      v: 'A2 NO GUARDÓ LÍNEAS EN SDetalleVenta PARA ESTA FACTURA (ver resumen del encabezado abajo)',
    };
  }

  let r = Math.max(4, docData.lines.length + 3) + 2;
  ws[`B${r}`] = { t: 's', v: 'Exento' };
  ws[`J${r}`] = { t: 'n', v: docData.exemptUsd || 0, z: '"$"#,##0.00' };
  ws[`K${r}`] = { t: 'n', v: docData.exemptBs || 0, z: '"Bs. "#,##0.00' };
  r += 1;
  ws[`B${r}`] = { t: 's', v: 'Base Imponible' };
  ws[`J${r}`] = { t: 'n', v: docData.taxableBaseUsd || 0, z: '"$"#,##0.00' };
  ws[`K${r}`] = { t: 'n', v: docData.taxableBaseBs || 0, z: '"Bs. "#,##0.00' };
  r += 1;
  ws[`B${r}`] = { t: 's', v: isNota ? 'IVA desglosado (NO sumado al costo)' : 'IVA (16%)' };
  ws[`J${r}`] = { t: 'n', v: docData.ivaUsd || 0, z: '"$"#,##0.00' };
  ws[`K${r}`] = { t: 'n', v: docData.ivaBs || 0, z: '"Bs. "#,##0.00' };
  if (!isNota && (docData.igtfBs || 0) > 0) {
    r += 1;
    ws[`B${r}`] = { t: 's', v: 'IGTF (3%)' };
    ws[`J${r}`] = { t: 'n', v: docData.igtfUsd || 0, z: '"$"#,##0.00' };
    ws[`K${r}`] = { t: 'n', v: docData.igtfBs || 0, z: '"Bs. "#,##0.00' };
  }
  r += 1;
  ws[`B${r}`] = { t: 's', v: isNota ? 'TOTAL NOTA (COSTO SIN IVA)' : 'TOTAL FACTURA A2' };
  ws[`J${r}`] = { t: 'n', v: docData.totalUsd, z: '"$"#,##0.00' };
  ws[`K${r}`] = { t: 'n', v: docData.totalBs, z: '"Bs. "#,##0.00' };

  ws['!ref'] = `A1:K${r}`;
  ws['!cols'] = [
    { wch: 14 },
    { wch: 44 },
    { wch: 22 },
    { wch: 10 },
    { wch: 11 },
    { wch: 14 },
    { wch: 16 },
    { wch: 12 },
    { wch: 15 },
    { wch: 15 },
    { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Documento');
  const safeDoc = docData.docNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${isNota ? 'NotaEntrega' : 'Factura'}_${safeDoc}_${docData.date}.xlsx`;
  const mode = await saveExcelOrShare(wb, fileName, `${tipoLabel} #${docData.docNumber}`, docData.clientName);
  return { fileName, mode };
}

export async function exportSalesAuditToPdf(params: {
  audit: SalesAuditResponse;
  startDate: string;
  endDate: string;
  channel: 'all' | 'caja' | 'nota';
}): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const { audit, startDate, endDate, channel } = params;
  const s = audit.summary;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 25, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('MINI SISTEMA — INFORME DE AUDITORÍA A2 Y FACTURAS DUPLICADAS', 14, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(
    `Período: ${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    }  |  Canal: ${CHANNEL_LABELS[channel]}  |  Generado: ${new Date().toLocaleString('es-VE')}`,
    14,
    18
  );

  // Bloque 1: Puente de cuadre
  autoTable(doc, {
    startY: 30,
    margin: { left: 10, right: 10 },
    head: [['Concepto del Puente de Cuadre', 'Cant. Docs', 'Bolívares (Bs.)', 'Dólares ($)']],
    body: [
      ['Base / Subtotal según A2 (incl. Notas a Costo s/IVA)', String(s.a2DocsCount), formatBs(s.a2BaseBs), '—'],
      ['+ IVA según A2 (en Notas desglosado, no sumado)', '—', formatBs(s.a2IvaBs), s.a2NotasIvaUsd > 0 ? `$${s.a2NotasIvaUsd.toFixed(2)} (notas)` : '—'],
      ['+ IGTF 3% Caja', '—', formatBs(s.a2IgtfBs), '—'],
      ['= TOTAL SEGÚN A2 (BRUTO)', String(s.a2DocsCount), formatBs(s.a2TotalBs), `$${s.a2TotalUsd.toFixed(2)}`],
      ['− Excluidas del Cierre (marcadas manualmente)', String(s.excludedCount), `-${formatBs(s.excludedBs)}`, `-$${s.excludedUsd.toFixed(2)}`],
      ['= CIERRE REAL AJUSTADO', String(s.realDocsCount), formatBs(s.realTotalBs), `$${s.realTotalUsd.toFixed(2)}`],
      ['Anomalía: Posibles duplicadas detectadas (monto extra)', `${s.duplicateExtraDocsCount} (${s.duplicateGroupsCount} grupos)`, formatBs(s.duplicateExtraBs), '—'],
      ['Anomalía: Sin detalle en SDetalleVenta A2', `${s.emptyDetailCount} vacías / ${s.partialDetailCount} parciales`, formatBs(s.missingDetailTotalBs), '—'],
    ],
    styles: { fontSize: 7.8, cellPadding: 1.8 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 8 },
    columnStyles: {
      1: { cellWidth: 38, halign: 'center' },
      2: { cellWidth: 46, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: 38, halign: 'right' },
    },
  });

  // Bloque 2: Posibles Duplicadas
  let y =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 90) + 6;
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`1. POSIBLES FACTURAS DUPLICADAS (${audit.duplicateGroups.length} grupos)`, 10, y);

  const dupRows: string[][] = [];
  for (const g of audit.duplicateGroups) {
    for (const d of g.docs) {
      dupRows.push([
        `${g.confidence.toUpperCase()}`,
        formatDateDisplay(d.date),
        d.timeStr || '—',
        d.machineName || d.serie || '—',
        `#${d.docNumber}`,
        d.clientName,
        `${d.itemsCount}/${d.expectedItems || d.itemsCount}`,
        formatBs(d.baseBs || 0),
        formatBs(d.ivaBs || 0),
        formatBs(d.igtfBs || 0),
        formatBs(d.totalBs),
        `$${d.totalUsd.toFixed(2)}`,
        d.isExcluded ? 'EXCLUIDA' : d.isKeeper ? 'Conservar' : 'Sugerida',
        d.exclusion?.reason || g.reason,
      ]);
    }
  }

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 8, right: 8, bottom: 14 },
    head: [
      [
        'Certeza',
        'Fecha',
        'Hora',
        'Caja',
        'Doc.',
        'Cliente',
        'Ítems',
        'Base Bs.',
        'IVA Bs.',
        'IGTF',
        'Total Bs.',
        'Total $',
        'Estado',
        'Motivo',
      ],
    ],
    body: dupRows.length > 0 ? dupRows : [['—', 'Sin duplicadas detectadas en este período', '', '', '', '', '', '', '', '', '', '', '', '']],
    styles: { fontSize: 6.5, cellPadding: 1.3 },
    headStyles: { fillColor: [180, 83, 9], textColor: 255, fontSize: 6.8 },
    alternateRowStyles: { fillColor: [255, 251, 235] },
  });

  // Bloque 3: Sin detalle / Incompletas en A2
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 140) + 6;
  if (y > 175) {
    doc.addPage();
    y = 14;
  }
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`2. FACTURAS SIN DETALLE O INCOMPLETAS EN A2 (${audit.incompleteDocs.length})`, 10, y);

  const incRows = audit.incompleteDocs.map((d) => [
    formatDateDisplay(d.date),
    d.timeStr || '—',
    d.machineName || d.serie || '—',
    `#${d.docNumber}`,
    d.clientName,
    d.detailStatus === 'empty' ? 'Vacía (0 líneas)' : 'Parcial',
    `${d.itemsCount}/${d.expectedItems || d.itemsCount}`,
    formatBs(d.totalBs),
    formatBs(d.missingDetailBs || 0),
    d.isExcluded ? 'EXCLUIDA' : d.isSuspectedDuplicate ? 'Pos. Duplicada' : 'Activa',
  ]);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: 8, right: 8, bottom: 14 },
    head: [['Fecha', 'Hora', 'Caja', 'Doc.', 'Cliente', 'Tipo Falla', 'Ítems', 'Total A2 Bs.', 'Faltante Det.', 'Estado']],
    body: incRows.length > 0 ? incRows : [['—', 'Todas las facturas tienen detalle completo en A2', '', '', '', '', '', '', '', '']],
    styles: { fontSize: 6.7, cellPadding: 1.4 },
    headStyles: { fillColor: [153, 27, 27], textColor: 255, fontSize: 6.9 },
    alternateRowStyles: { fillColor: [254, 242, 242] },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${p} de ${pageCount}`, pageWidth / 2, 204, { align: 'center' });
  }

  const fileName = `Auditoria_A2_${startDate || 'todo'}_al_${endDate || 'hoy'}.pdf`;
  const mode = await savePdfOrShare(
    doc,
    fileName,
    'Informe de Auditoría A2 (PDF)',
    `Auditoría del ${startDate} al ${endDate}`
  );
  return { fileName, mode };
}

export async function exportSalesAuditToExcel(params: {
  audit: SalesAuditResponse;
  startDate: string;
  endDate: string;
  channel: 'all' | 'caja' | 'nota';
}): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const { audit, startDate, endDate, channel } = params;
  const s = audit.summary;

  const thinBorder = {
    top: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
    bottom: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
    left: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
    right: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  };
  const titleStyle: ExcelCellStyle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: '1E3A5F' } },
    alignment: { vertical: 'center', horizontal: 'left' },
  };
  const hdrStyle = (rgb: string): ExcelCellStyle => ({
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb } },
    alignment: { vertical: 'center', horizontal: 'center', wrapText: true },
    border: thinBorder,
  });
  const txtStyle = (bold = false, bg?: string): ExcelCellStyle => ({
    font: { name: 'Calibri', sz: 10, bold, color: { rgb: '0F172A' } },
    ...(bg ? { fill: { fgColor: { rgb: bg } } } : {}),
    border: thinBorder,
    alignment: { vertical: 'center', horizontal: 'left' },
  });
  const numStyle = (numFmt: string, bold = false, bg?: string): ExcelCellStyle => ({
    font: { name: 'Calibri', sz: 10, bold, color: { rgb: '0F172A' } },
    ...(bg ? { fill: { fgColor: { rgb: bg } } } : {}),
    border: thinBorder,
    numFmt,
    alignment: { vertical: 'center', horizontal: 'right' },
  });
  const setCell = (ws: WorkSheet, ref: string, cell: StyledCellObject) => {
    ws[ref] = cell;
  };

  // Hoja 1: Resumen Puente de Cuadre
  const wsRes: WorkSheet = {};
  setCell(wsRes, 'A1', {
    t: 's',
    v: `AUDITORÍA A2 — PUENTE DE CUADRE (${startDate ? formatDateDisplay(startDate) : 'Inicio'} al ${
      endDate ? formatDateDisplay(endDate) : 'Hoy'
    } · ${CHANNEL_LABELS[channel]})`,
    s: titleStyle,
  });
  wsRes['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
  ['Concepto', 'Documentos', 'Bolívares (Bs.)', 'Dólares ($)'].forEach((h, i) => {
    setCell(wsRes, `${String.fromCharCode(65 + i)}3`, { t: 's', v: h, s: hdrStyle('1E3A5F') });
  });
  const bridgeData: Array<[string, number | string, number, number | string, boolean, string?]> = [
    ['Base / Subtotal según A2 (Notas a Costo s/IVA)', s.a2DocsCount, s.a2BaseBs, '', false],
    ['+ IVA según A2 (Notas desglosado, no sumado)', '—', s.a2IvaBs, s.a2NotasIvaUsd > 0 ? s.a2NotasIvaUsd : '', false],
    ['+ IGTF 3% Caja', '—', s.a2IgtfBs, '', false],
    ['= TOTAL SEGÚN A2 (BRUTO)', s.a2DocsCount, s.a2TotalBs, s.a2TotalUsd, true, 'E0F2FE'],
    ['− Facturas excluidas del cierre', s.excludedCount, -s.excludedBs, -s.excludedUsd, false, 'FEF3C7'],
    ['= CIERRE REAL AJUSTADO', s.realDocsCount, s.realTotalBs, s.realTotalUsd, true, 'DCFCE7'],
    ['Posibles duplicadas detectadas (extra)', s.duplicateExtraDocsCount, s.duplicateExtraBs, '', false, 'FEE2E2'],
    ['Faltante en SDetalleVenta A2', `${s.emptyDetailCount} vac. / ${s.partialDetailCount} parc.`, s.missingDetailTotalBs, '', false, 'FEE2E2'],
  ];
  bridgeData.forEach(([label, cnt, bs, usd, bold, bg], idx) => {
    const r = idx + 4;
    setCell(wsRes, `A${r}`, { t: 's', v: label, s: txtStyle(bold, bg) });
    setCell(
      wsRes,
      `B${r}`,
      typeof cnt === 'number'
        ? { t: 'n', v: cnt, s: numStyle('#,##0', bold, bg) }
        : { t: 's', v: cnt, s: txtStyle(bold, bg) }
    );
    setCell(wsRes, `C${r}`, { t: 'n', v: bs, s: numStyle('"Bs. "#,##0.00', bold, bg) });
    setCell(
      wsRes,
      `D${r}`,
      typeof usd === 'number'
        ? { t: 'n', v: usd, s: numStyle('"$"#,##0.00', bold, bg) }
        : { t: 's', v: usd, s: txtStyle(bold, bg) }
    );
  });
  wsRes['!ref'] = 'A1:D12';
  wsRes['!cols'] = [{ wch: 48 }, { wch: 20 }, { wch: 22 }, { wch: 16 }];

  // Hoja 2: Duplicadas y Excluidas
  const wsDup: WorkSheet = {};
  setCell(wsDup, 'A1', { t: 's', v: 'POSIBLES FACTURAS DUPLICADAS Y EXCLUIDAS', s: titleStyle });
  wsDup['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }];
  const dupHdrs = [
    'Grupo',
    'Certeza',
    'Fecha',
    'Hora',
    'Caja',
    'Documento',
    'Cliente',
    'Ítems',
    'Base Bs.',
    'IVA Bs.',
    'IGTF Bs.',
    'Total Bs.',
    'Estado / Motivo',
  ];
  dupHdrs.forEach((h, i) => {
    setCell(wsDup, `${String.fromCharCode(65 + i)}2`, { t: 's', v: h, s: hdrStyle('B45309') });
  });
  let dr = 3;
  for (const g of audit.duplicateGroups) {
    for (const d of g.docs) {
      const bg = d.isExcluded ? 'FEF3C7' : d.isKeeper ? 'F0FDF4' : 'FFFBEB';
      setCell(wsDup, `A${dr}`, { t: 's', v: g.id, s: txtStyle(false, bg) });
      setCell(wsDup, `B${dr}`, { t: 's', v: g.confidence.toUpperCase(), s: txtStyle(true, bg) });
      setCell(wsDup, `C${dr}`, { t: 's', v: formatDateDisplay(d.date), s: txtStyle(false, bg) });
      setCell(wsDup, `D${dr}`, { t: 's', v: d.timeStr || '—', s: txtStyle(false, bg) });
      setCell(wsDup, `E${dr}`, { t: 's', v: d.machineName || d.serie || '—', s: txtStyle(false, bg) });
      setCell(wsDup, `F${dr}`, { t: 's', v: `#${d.docNumber}`, s: txtStyle(true, bg) });
      setCell(wsDup, `G${dr}`, { t: 's', v: d.clientName, s: txtStyle(false, bg) });
      setCell(wsDup, `H${dr}`, { t: 's', v: `${d.itemsCount}/${d.expectedItems || d.itemsCount}`, s: txtStyle(false, bg) });
      setCell(wsDup, `I${dr}`, { t: 'n', v: d.baseBs || 0, s: numStyle('"Bs. "#,##0.00', false, bg) });
      setCell(wsDup, `J${dr}`, { t: 'n', v: d.ivaBs || 0, s: numStyle('"Bs. "#,##0.00', false, bg) });
      setCell(wsDup, `K${dr}`, { t: 'n', v: d.igtfBs || 0, s: numStyle('"Bs. "#,##0.00', false, bg) });
      setCell(wsDup, `L${dr}`, { t: 'n', v: d.totalBs, s: numStyle('"Bs. "#,##0.00', true, bg) });
      setCell(wsDup, `M${dr}`, {
        t: 's',
        v: d.isExcluded
          ? `EXCLUIDA: ${d.exclusion?.reason || ''}`
          : d.isKeeper
            ? 'Conservar'
            : `Sugerida excluir (${g.reason})`,
        s: txtStyle(d.isExcluded, bg),
      });
      dr += 1;
    }
  }
  if (dr > 3) {
    setCell(wsDup, `G${dr}`, { t: 's', v: 'TOTAL LISTADO', s: txtStyle(true, 'E2E8F0') });
    setCell(wsDup, `L${dr}`, {
      t: 'n',
      f: `SUM(L3:L${dr - 1})`,
      v: audit.duplicateGroups.reduce((acc, g) => acc + g.docs.reduce((x, d) => x + d.totalBs, 0), 0),
      s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0'),
    });
  }
  wsDup['!ref'] = `A1:M${Math.max(2, dr)}`;
  wsDup['!cols'] = [
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 16 },
    { wch: 13 },
    { wch: 28 },
    { wch: 9 },
    { wch: 16 },
    { wch: 14 },
    { wch: 13 },
    { wch: 17 },
    { wch: 42 },
  ];

  // Hoja 3: Sin detalle / Incompletas A2
  const wsInc: WorkSheet = {};
  setCell(wsInc, 'A1', { t: 's', v: 'FACTURAS SIN DETALLE O INCOMPLETAS EN SDetalleVenta (A2)', s: titleStyle });
  wsInc['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 9 } }];
  [
    'Fecha',
    'Hora',
    'Caja',
    'Documento',
    'Cliente',
    'Falla',
    'Ítems',
    'Total A2 Bs.',
    'Faltante Det. Bs.',
    'Estado',
  ].forEach((h, i) => {
    setCell(wsInc, `${String.fromCharCode(65 + i)}2`, { t: 's', v: h, s: hdrStyle('991B1B') });
  });
  let ir = 3;
  for (const d of audit.incompleteDocs) {
    const bg = d.detailStatus === 'empty' ? 'FEE2E2' : 'FFF7ED';
    setCell(wsInc, `A${ir}`, { t: 's', v: formatDateDisplay(d.date), s: txtStyle(false, bg) });
    setCell(wsInc, `B${ir}`, { t: 's', v: d.timeStr || '—', s: txtStyle(false, bg) });
    setCell(wsInc, `C${ir}`, { t: 's', v: d.machineName || d.serie || '—', s: txtStyle(false, bg) });
    setCell(wsInc, `D${ir}`, { t: 's', v: `#${d.docNumber}`, s: txtStyle(true, bg) });
    setCell(wsInc, `E${ir}`, { t: 's', v: d.clientName, s: txtStyle(false, bg) });
    setCell(wsInc, `F${ir}`, {
      t: 's',
      v: d.detailStatus === 'empty' ? 'Vacía (0 líneas)' : 'Parcial',
      s: txtStyle(true, bg),
    });
    setCell(wsInc, `G${ir}`, { t: 's', v: `${d.itemsCount}/${d.expectedItems || d.itemsCount}`, s: txtStyle(false, bg) });
    setCell(wsInc, `H${ir}`, { t: 'n', v: d.totalBs, s: numStyle('"Bs. "#,##0.00', true, bg) });
    setCell(wsInc, `I${ir}`, { t: 'n', v: d.missingDetailBs || 0, s: numStyle('"Bs. "#,##0.00', true, bg) });
    setCell(wsInc, `J${ir}`, {
      t: 's',
      v: d.isExcluded ? 'EXCLUIDA' : d.isSuspectedDuplicate ? 'Pos. Duplicada' : 'Activa',
      s: txtStyle(d.isExcluded, bg),
    });
    ir += 1;
  }
  if (ir > 3) {
    setCell(wsInc, `G${ir}`, { t: 's', v: 'TOTALES', s: txtStyle(true, 'E2E8F0') });
    setCell(wsInc, `H${ir}`, {
      t: 'n',
      f: `SUM(H3:H${ir - 1})`,
      v: audit.incompleteDocs.reduce((acc, d) => acc + d.totalBs, 0),
      s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0'),
    });
    setCell(wsInc, `I${ir}`, {
      t: 'n',
      f: `SUM(I3:I${ir - 1})`,
      v: audit.incompleteDocs.reduce((acc, d) => acc + (d.missingDetailBs || 0), 0),
      s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0'),
    });
  }
  wsInc['!ref'] = `A1:J${Math.max(2, ir)}`;
  wsInc['!cols'] = [
    { wch: 12 },
    { wch: 10 },
    { wch: 16 },
    { wch: 13 },
    { wch: 28 },
    { wch: 16 },
    { wch: 10 },
    { wch: 17 },
    { wch: 17 },
    { wch: 15 },
  ];

  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(wb, wsRes, 'Puente Cuadre');
  XLSXStyle.utils.book_append_sheet(wb, wsDup, 'Duplicadas');
  XLSXStyle.utils.book_append_sheet(wb, wsInc, 'Sin Detalle A2');

  const fileName = `Auditoria_A2_${startDate || 'todo'}_al_${endDate || 'hoy'}.xlsx`;
  const mode = await saveExcelOrShare(
    wb,
    fileName,
    'Informe de Auditoría A2 (Excel)',
    `Auditoría del ${startDate} al ${endDate}`,
    true
  );
  return { fileName, mode };
}
