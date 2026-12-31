import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import XLSXStyle, { type ExcelCellStyle, type StyledCellObject } from 'xlsx-js-style';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  ProductMasterItem,
  ProductProfileResponse,
  PurchaseAlertLevel,
  PurchaseBreakdownRow,
  PurchaseDocDetail,
  PurchaseDocSummary,
  PurchaseSummaryItem,
  PurchaseTotals,
} from '../types';
import { formatBs, formatCost, formatDateDisplay, formatQuantity } from './storage';

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
} as const;

const TITLE_STYLE: ExcelCellStyle = {
  font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'FFFFFF' } },
  fill: { patternType: 'solid', fgColor: { rgb: '0F766E' } },
  alignment: { horizontal: 'left', vertical: 'center' },
};

const SUBTITLE_STYLE: ExcelCellStyle = {
  font: { name: 'Calibri', sz: 9.5, italic: true, color: { rgb: '334155' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'F0FDFA' } },
  alignment: { horizontal: 'left', vertical: 'center' },
};

const HEADER_STYLE: ExcelCellStyle = {
  font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: 'FFFFFF' } },
  fill: { patternType: 'solid', fgColor: { rgb: '1E293B' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: THIN_BORDER,
};

const TOTAL_STYLE: ExcelCellStyle = {
  font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0F172A' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'CCFBF1' } },
  border: THIN_BORDER,
  alignment: { horizontal: 'right', vertical: 'center' },
};

function makeCell(
  v: string | number,
  t: 's' | 'n',
  s: ExcelCellStyle,
  z?: string,
  f?: string
): StyledCellObject {
  const cell: StyledCellObject = { v, t, s };
  if (z) cell.z = z;
  if (f) cell.f = f;
  return cell;
}

function rowStyle(idx: number, align: 'left' | 'center' | 'right' = 'left'): ExcelCellStyle {
  return {
    font: { name: 'Calibri', sz: 9, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: idx % 2 === 0 ? 'FFFFFF' : 'F8FAFC' } },
    border: THIN_BORDER,
    alignment: { horizontal: align, vertical: 'center' },
  };
}

function alertLabel(level: PurchaseAlertLevel): string {
  if (level === 'critical') return 'CRÍTICO (≤0%)';
  if (level === 'low_margin') return 'MARGEN BAJO';
  if (level === 'cost_up') return 'SUBIÓ COSTO';
  if (level === 'cost_down') return 'BAJÓ COSTO';
  return 'OK';
}

function dateRangeLabel(startDate?: string, endDate?: string): string {
  if (startDate && endDate) {
    if (startDate === endDate) return formatDateDisplay(startDate);
    return `${formatDateDisplay(startDate)} al ${formatDateDisplay(endDate)}`;
  }
  if (startDate) return `Desde ${formatDateDisplay(startDate)}`;
  if (endDate) return `Hasta ${formatDateDisplay(endDate)}`;
  return 'Todo el historial';
}

async function saveWorkbookFile(wb: ReturnType<typeof XLSXStyle.utils.book_new>, fileName: string) {
  if (Capacitor.isNativePlatform()) {
    const base64 = XLSXStyle.write(wb, { bookType: 'xlsx', type: 'base64' });
    const res = await Filesystem.writeFile({
      path: fileName,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({ title: fileName, url: res.uri });
  } else {
    XLSXStyle.writeFile(wb, fileName);
  }
}

async function savePdfFile(doc: jsPDF, fileName: string) {
  if (Capacitor.isNativePlatform()) {
    const base64 = doc.output('datauristring').split(',')[1] || '';
    const res = await Filesystem.writeFile({
      path: fileName,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({ title: fileName, url: res.uri });
  } else {
    doc.save(fileName);
  }
}

function colLetter(colIdx: number): string {
  let n = colIdx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildStyledSheet(
  title: string,
  subtitle: string,
  headers: string[],
  widths: number[],
  rows: StyledCellObject[][],
  totalsRow?: StyledCellObject[]
) {
  const ws: Record<string, unknown> = {};
  const lastCol = Math.max(0, headers.length - 1);
  ws[`A1`] = makeCell(title, 's', TITLE_STYLE);
  ws[`A2`] = makeCell(subtitle, 's', SUBTITLE_STYLE);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
  ];

  headers.forEach((h, c) => {
    ws[`${colLetter(c)}4`] = makeCell(h, 's', HEADER_STYLE);
  });

  rows.forEach((rowCells, rIdx) => {
    const excelRow = 5 + rIdx;
    rowCells.forEach((cell, cIdx) => {
      ws[`${colLetter(cIdx)}${excelRow}`] = cell;
    });
  });

  let finalRow = 4 + rows.length;
  if (totalsRow) {
    finalRow += 1;
    totalsRow.forEach((cell, cIdx) => {
      ws[`${colLetter(cIdx)}${finalRow}`] = cell;
    });
  }

  ws['!ref'] = `A1:${colLetter(lastCol)}${Math.max(4, finalRow)}`;
  ws['!cols'] = widths.map((wch) => ({ wch }));
  ws['!rows'] = [{ hpt: 24 }, { hpt: 18 }, { hpt: 6 }, { hpt: 26 }];
  return ws;
}

function pctFmt(n: number): string {
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}

// ==================== 1. COMPRAS POR PRODUCTO ====================
export async function exportPurchasesProductsToExcel(params: {
  items: PurchaseSummaryItem[];
  totals: PurchaseTotals;
  startDate?: string;
  endDate?: string;
  filterLabel?: string;
}) {
  const { items, totals, startDate, endDate, filterLabel } = params;
  const headers = [
    'Código',
    'Producto',
    'Categoría',
    'Proveedor(es)',
    'Cant.',
    'Costo Ant. ($)',
    'Costo Compra ($)',
    'Var. %',
    'IVA %',
    'Total Base ($)',
    'Total IVA ($)',
    'Total c/IVA ($)',
    'Margen Real %',
    'Util. Ficha %',
    'PVP Base ($)',
    'PVP Final ($)',
    'Valor Venta ($)',
    'Ganancia Est. ($)',
    'Total Base (Bs.)',
    'Estado',
  ];
  const widths = [12, 34, 20, 28, 9, 12, 13, 9, 8, 13, 12, 13, 12, 11, 12, 12, 13, 13, 15, 14];

  const rows: StyledCellObject[][] = items.map((it, i) => [
    makeCell(it.code, 's', rowStyle(i, 'center')),
    makeCell(it.name, 's', rowStyle(i, 'left')),
    makeCell(it.categoryName, 's', rowStyle(i, 'left')),
    makeCell((it.suppliers && it.suppliers.join(', ')) || it.supplierName || '', 's', rowStyle(i, 'left')),
    makeCell(it.qty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(it.prevCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.unitCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.costChangePct / 100, 'n', rowStyle(i, 'right'), '+0.0%;-0.0%;0.0%'),
    makeCell(it.ivaPct / 100, 'n', rowStyle(i, 'center'), '0%'),
    makeCell(it.lineBaseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.lineIvaUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.lineTotalUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.realMarginPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(it.catalogUtilityPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(it.salePriceBase, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.salePrice, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.projectedSaleBaseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.projectedProfitUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.lineBaseBs, 'n', rowStyle(i, 'right'), '#,##0.00'),
    makeCell(alertLabel(it.alertLevel), 's', rowStyle(i, 'center')),
  ]);

  const lastRow = 4 + items.length;
  const sumFormula = (col: string) =>
    items.length > 0 ? `SUM(${col}5:${col}${lastRow})` : undefined;

  const totalsRow: StyledCellObject[] = [
    makeCell('TOTAL', 's', { ...TOTAL_STYLE, alignment: { horizontal: 'center', vertical: 'center' } }),
    makeCell(`${totals.productsCount} productos · ${totals.invoicesCount} facturas`, 's', {
      ...TOTAL_STYLE,
      alignment: { horizontal: 'left', vertical: 'center' },
    }),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell(totals.totalQty, 'n', TOTAL_STYLE, '#,##0.###', sumFormula('E')),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell(totals.totalBaseUsd, 'n', TOTAL_STYLE, '$#,##0.00', sumFormula('J')),
    makeCell(totals.totalIvaUsd, 'n', TOTAL_STYLE, '$#,##0.00', sumFormula('K')),
    makeCell(totals.totalWithIvaUsd, 'n', TOTAL_STYLE, '$#,##0.00', sumFormula('L')),
    makeCell(totals.avgRealMarginPct / 100, 'n', TOTAL_STYLE, '0.0%'),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell(totals.projectedSaleBaseUsd, 'n', TOTAL_STYLE, '$#,##0.00', sumFormula('Q')),
    makeCell(totals.projectedProfitUsd, 'n', TOTAL_STYLE, '$#,##0.00', sumFormula('R')),
    makeCell(totals.totalBaseBs, 'n', TOTAL_STYLE, '#,##0.00', sumFormula('S')),
    makeCell('', 's', TOTAL_STYLE),
  ];

  const wb = XLSXStyle.utils.book_new();
  const subtitle = `Período: ${dateRangeLabel(startDate, endDate)}${filterLabel ? ` · ${filterLabel}` : ''} · Generado: ${new Date().toLocaleString('es-VE')}`;
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet('MINI SISTEMA — COMPRAS E INGRESOS POR PRODUCTO', subtitle, headers, widths, rows, totalsRow),
    'Compras por Producto'
  );
  await saveWorkbookFile(wb, `Compras_Productos_${startDate || 'hist'}_${endDate || 'hoy'}.xlsx`);
}

export async function exportPurchasesProductsToPdf(params: {
  items: PurchaseSummaryItem[];
  totals: PurchaseTotals;
  startDate?: string;
  endDate?: string;
}) {
  const { items, totals, startDate, endDate } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(15, 118, 110);
  doc.text('MINI SISTEMA — Compras e Ingresos por Producto', 28, 30);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Período: ${dateRangeLabel(startDate, endDate)} · Base: ${formatCost(totals.totalBaseUsd)} · IVA: ${formatCost(totals.totalIvaUsd)} · Total: ${formatCost(totals.totalWithIvaUsd)} · Margen prom.: ${totals.avgRealMarginPct.toFixed(1)}%`,
    28,
    44
  );

  autoTable(doc, {
    startY: 54,
    margin: { left: 24, right: 24 },
    styles: { fontSize: 6.5, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 6.5 },
    head: [[
      'Código', 'Producto', 'Cant.', 'C. Ant.', 'C. Compra', 'Var.', 'Base $', 'IVA $',
      'Marg. Real', 'PVP Base', 'PVP Final', 'Ganancia $', 'Estado',
    ]],
    body: items.map((it) => [
      it.code,
      it.name.slice(0, 38),
      formatQuantity(it.qty),
      formatCost(it.prevCostUsd),
      formatCost(it.unitCostUsd),
      pctFmt(it.costChangePct),
      formatCost(it.lineBaseUsd),
      formatCost(it.lineIvaUsd),
      `${it.realMarginPct.toFixed(1)}%`,
      formatCost(it.salePriceBase),
      formatCost(it.salePrice),
      formatCost(it.projectedProfitUsd),
      alertLabel(it.alertLevel),
    ]),
  });

  await savePdfFile(doc, `Compras_Productos_${startDate || 'hist'}_${endDate || 'hoy'}.pdf`);
}

// ==================== 2. RELACIÓN / LIBRO DE FACTURAS DE COMPRA ====================
export async function exportPurchasesDocsToExcel(params: {
  docs: PurchaseDocSummary[];
  startDate?: string;
  endDate?: string;
}) {
  const { docs, startDate, endDate } = params;
  const headers = [
    'Fecha', 'Nº Factura', 'Nº Control', 'OC Origen', 'Proveedor', 'RIF',
    'Condición', 'Ítems', 'Cant.', 'Exento ($)', 'Base Imp. ($)', 'Base Total ($)',
    'IVA ($)', 'Total Fact. ($)', 'Tasa (Bs/$)', 'Total Fact. (Bs.)', 'Margen Est. %',
  ];
  const widths = [12, 14, 14, 14, 34, 14, 11, 7, 10, 12, 12, 13, 12, 13, 11, 16, 12];
  const rows: StyledCellObject[][] = docs.map((d, i) => [
    makeCell(formatDateDisplay(d.date), 's', rowStyle(i, 'center')),
    makeCell(d.docNumber, 's', rowStyle(i, 'center')),
    makeCell(d.controlNumber || '', 's', rowStyle(i, 'center')),
    makeCell(d.originDoc || '', 's', rowStyle(i, 'center')),
    makeCell(d.supplierName, 's', rowStyle(i, 'left')),
    makeCell(d.supplierRif || '', 's', rowStyle(i, 'center')),
    makeCell(d.condition || '', 's', rowStyle(i, 'center')),
    makeCell(d.itemsCount, 'n', rowStyle(i, 'center'), '#,##0'),
    makeCell(d.totalQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(d.exemptUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(d.baseImpUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(d.baseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(d.ivaUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(d.totalUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(d.exchangeRate, 'n', rowStyle(i, 'right'), '#,##0.00'),
    makeCell(d.totalBs, 'n', rowStyle(i, 'right'), '#,##0.00'),
    makeCell(d.avgMarginPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
  ]);
  const lastRow = 4 + docs.length;
  const sf = (c: string) => (docs.length > 0 ? `SUM(${c}5:${c}${lastRow})` : undefined);
  const sum = (fn: (d: PurchaseDocSummary) => number) => docs.reduce((a, d) => a + fn(d), 0);

  const totalsRow: StyledCellObject[] = [
    makeCell('TOTAL', 's', { ...TOTAL_STYLE, alignment: { horizontal: 'center', vertical: 'center' } }),
    makeCell(`${docs.length} facturas`, 's', { ...TOTAL_STYLE, alignment: { horizontal: 'left', vertical: 'center' } }),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell('', 's', TOTAL_STYLE),
    makeCell(sum((d) => d.itemsCount), 'n', TOTAL_STYLE, '#,##0', sf('H')),
    makeCell(sum((d) => d.totalQty), 'n', TOTAL_STYLE, '#,##0.###', sf('I')),
    makeCell(sum((d) => d.exemptUsd), 'n', TOTAL_STYLE, '$#,##0.00', sf('J')),
    makeCell(sum((d) => d.baseImpUsd), 'n', TOTAL_STYLE, '$#,##0.00', sf('K')),
    makeCell(sum((d) => d.baseUsd), 'n', TOTAL_STYLE, '$#,##0.00', sf('L')),
    makeCell(sum((d) => d.ivaUsd), 'n', TOTAL_STYLE, '$#,##0.00', sf('M')),
    makeCell(sum((d) => d.totalUsd), 'n', TOTAL_STYLE, '$#,##0.00', sf('N')),
    makeCell('', 's', TOTAL_STYLE),
    makeCell(sum((d) => d.totalBs), 'n', TOTAL_STYLE, '#,##0.00', sf('P')),
    makeCell('', 's', TOTAL_STYLE),
  ];

  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'MINI SISTEMA — RELACIÓN DE FACTURAS DE COMPRA',
      `Período: ${dateRangeLabel(startDate, endDate)} · Generado: ${new Date().toLocaleString('es-VE')}`,
      headers,
      widths,
      rows,
      totalsRow
    ),
    'Facturas de Compra'
  );
  await saveWorkbookFile(wb, `Facturas_Compra_${startDate || 'hist'}_${endDate || 'hoy'}.xlsx`);
}

export async function exportPurchasesDocsToPdf(params: {
  docs: PurchaseDocSummary[];
  startDate?: string;
  endDate?: string;
}) {
  const { docs, startDate, endDate } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(15, 118, 110);
  doc.text('MINI SISTEMA — Relación de Facturas de Compra', 28, 30);
  const totalUsd = docs.reduce((a, d) => a + d.totalUsd, 0);
  const totalBs = docs.reduce((a, d) => a + d.totalBs, 0);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Período: ${dateRangeLabel(startDate, endDate)} · ${docs.length} facturas · Total: ${formatCost(totalUsd)} · ${formatBs(totalBs)}`,
    28,
    44
  );

  autoTable(doc, {
    startY: 54,
    margin: { left: 22, right: 22 },
    styles: { fontSize: 6.5, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255 },
    head: [['Fecha', 'Factura', 'Control', 'OC', 'Proveedor', 'RIF', 'Ítems', 'Base $', 'IVA $', 'Total $', 'Tasa', 'Total Bs.']],
    body: docs.map((d) => [
      formatDateDisplay(d.date),
      d.docNumber,
      d.controlNumber || '—',
      d.originDoc || '—',
      d.supplierName.slice(0, 32),
      d.supplierRif || '—',
      String(d.itemsCount),
      formatCost(d.baseUsd),
      formatCost(d.ivaUsd),
      formatCost(d.totalUsd),
      d.exchangeRate.toFixed(2),
      formatBs(d.totalBs),
    ]),
  });

  await savePdfFile(doc, `Facturas_Compra_${startDate || 'hist'}_${endDate || 'hoy'}.pdf`);
}

// ==================== 3. REPORTE GERENCIAL POR PROVEEDOR Y CATEGORÍA ====================
export async function exportPurchasesBreakdownToExcel(params: {
  bySupplier: PurchaseBreakdownRow[];
  byCategory: PurchaseBreakdownRow[];
  totals: PurchaseTotals;
  startDate?: string;
  endDate?: string;
}) {
  const { bySupplier, byCategory, totals, startDate, endDate } = params;
  const wb = XLSXStyle.utils.book_new();
  const subtitle = `Período: ${dateRangeLabel(startDate, endDate)} · Generado: ${new Date().toLocaleString('es-VE')}`;

  const summaryRows: StyledCellObject[][] = [
    [makeCell('Facturas de compra', 's', rowStyle(0)), makeCell(totals.invoicesCount, 'n', rowStyle(0, 'right'), '#,##0')],
    [makeCell('Proveedores distintos', 's', rowStyle(1)), makeCell(totals.suppliersCount, 'n', rowStyle(1, 'right'), '#,##0')],
    [makeCell('Productos ingresados', 's', rowStyle(0)), makeCell(totals.productsCount, 'n', rowStyle(0, 'right'), '#,##0')],
    [makeCell('Unidades / Kg totales', 's', rowStyle(1)), makeCell(totals.totalQty, 'n', rowStyle(1, 'right'), '#,##0.###')],
    [makeCell('Inversión Base s/IVA ($)', 's', rowStyle(0)), makeCell(totals.totalBaseUsd, 'n', rowStyle(0, 'right'), '$#,##0.00')],
    [makeCell('IVA Compras ($)', 's', rowStyle(1)), makeCell(totals.totalIvaUsd, 'n', rowStyle(1, 'right'), '$#,##0.00')],
    [makeCell('Total Facturado c/IVA ($)', 's', rowStyle(0)), makeCell(totals.totalWithIvaUsd, 'n', rowStyle(0, 'right'), '$#,##0.00')],
    [makeCell('Inversión Base (Bs.)', 's', rowStyle(1)), makeCell(totals.totalBaseBs, 'n', rowStyle(1, 'right'), '#,##0.00')],
    [makeCell('Valor Proyectado a Venta ($)', 's', rowStyle(0)), makeCell(totals.projectedSaleBaseUsd, 'n', rowStyle(0, 'right'), '$#,##0.00')],
    [makeCell('Ganancia Proyectada ($)', 's', rowStyle(1)), makeCell(totals.projectedProfitUsd, 'n', rowStyle(1, 'right'), '$#,##0.00')],
    [makeCell('Margen Real Promedio', 's', rowStyle(0)), makeCell(totals.avgRealMarginPct / 100, 'n', rowStyle(0, 'right'), '0.0%')],
  ];
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet('MINI SISTEMA — RESUMEN EJECUTIVO DE COMPRAS', subtitle, ['Indicador', 'Valor'], [36, 22], summaryRows),
    'Resumen Ejecutivo'
  );

  const mapRows = (list: PurchaseBreakdownRow[], includeRif: boolean) =>
    list.map((r, i) => [
      makeCell(r.name, 's', rowStyle(i, 'left')),
      ...(includeRif ? [makeCell(r.rif || '', 's', rowStyle(i, 'center'))] : []),
      makeCell(r.invoicesCount, 'n', rowStyle(i, 'center'), '#,##0'),
      makeCell(r.productsCount, 'n', rowStyle(i, 'center'), '#,##0'),
      makeCell(r.totalQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
      makeCell(r.baseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
      makeCell(r.ivaUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
      makeCell(r.totalUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
      makeCell(r.sharePct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
      makeCell(r.projectedProfitUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
      makeCell(r.avgMarginPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    ]);

  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'RANKING POR PROVEEDOR',
      subtitle,
      ['Proveedor', 'RIF', 'Facturas', 'Productos', 'Cant.', 'Base ($)', 'IVA ($)', 'Total ($)', 'Part. %', 'Ganancia Est. ($)', 'Margen %'],
      [36, 14, 10, 10, 11, 13, 12, 13, 10, 14, 11],
      mapRows(bySupplier, true)
    ),
    'Por Proveedor'
  );
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'DESGLOSE POR CATEGORÍA',
      subtitle,
      ['Categoría', 'Facturas', 'Productos', 'Cant.', 'Base ($)', 'IVA ($)', 'Total ($)', 'Part. %', 'Ganancia Est. ($)', 'Margen %'],
      [32, 10, 10, 11, 13, 12, 13, 10, 14, 11],
      mapRows(byCategory, false)
    ),
    'Por Categoría'
  );
  await saveWorkbookFile(wb, `Compras_Gerencial_${startDate || 'hist'}_${endDate || 'hoy'}.xlsx`);
}

export async function exportPurchasesBreakdownToPdf(params: {
  bySupplier: PurchaseBreakdownRow[];
  byCategory: PurchaseBreakdownRow[];
  totals: PurchaseTotals;
  startDate?: string;
  endDate?: string;
}) {
  const { bySupplier, byCategory, startDate, endDate } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(15, 118, 110);
  doc.text('MINI SISTEMA — Compras por Proveedor y Categoría', 28, 32);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Período: ${dateRangeLabel(startDate, endDate)}`, 28, 46);

  autoTable(doc, {
    startY: 58,
    styles: { fontSize: 7, cellPadding: 3 },
    headStyles: { fillColor: [15, 118, 110] },
    head: [['Proveedor', 'Fact.', 'Prod.', 'Base $', 'IVA $', 'Total $', 'Part.', 'Margen']],
    body: bySupplier.map((r) => [
      r.name.slice(0, 34), String(r.invoicesCount), String(r.productsCount),
      formatCost(r.baseUsd), formatCost(r.ivaUsd), formatCost(r.totalUsd),
      `${r.sharePct.toFixed(1)}%`, `${r.avgMarginPct.toFixed(1)}%`,
    ]),
  });

  const nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140) + 18;
  autoTable(doc, {
    startY: nextY,
    styles: { fontSize: 7, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59] },
    head: [['Categoría', 'Fact.', 'Prod.', 'Base $', 'IVA $', 'Total $', 'Part.', 'Margen']],
    body: byCategory.map((r) => [
      r.name.slice(0, 34), String(r.invoicesCount), String(r.productsCount),
      formatCost(r.baseUsd), formatCost(r.ivaUsd), formatCost(r.totalUsd),
      `${r.sharePct.toFixed(1)}%`, `${r.avgMarginPct.toFixed(1)}%`,
    ]),
  });

  await savePdfFile(doc, `Compras_Gerencial_${startDate || 'hist'}_${endDate || 'hoy'}.pdf`);
}

// ==================== 4. ALERTAS DE COSTO Y REVISIÓN DE PRECIOS ====================
export async function exportPurchasesAlertsToExcel(params: {
  alerts: PurchaseSummaryItem[];
  threshold: number;
  startDate?: string;
  endDate?: string;
}) {
  const { alerts, threshold, startDate, endDate } = params;
  const headers = [
    'Estado', 'Código', 'Producto', 'Proveedor(es)', 'Costo Ant. ($)', 'Costo Compra ($)',
    'Var. %', 'Margen Real %', 'Util. Ficha %', 'PVP Base Actual ($)', 'PVP Final Actual ($)',
    'PVP Sugerido c/IVA ($)',
  ];
  const widths = [15, 12, 34, 28, 12, 13, 9, 12, 11, 14, 14, 15];
  const rows = alerts.map((a, i) => [
    makeCell(alertLabel(a.alertLevel), 's', rowStyle(i, 'center')),
    makeCell(a.code, 's', rowStyle(i, 'center')),
    makeCell(a.name, 's', rowStyle(i, 'left')),
    makeCell((a.suppliers && a.suppliers.join(', ')) || a.supplierName || '', 's', rowStyle(i, 'left')),
    makeCell(a.prevCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(a.unitCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(a.costChangePct / 100, 'n', rowStyle(i, 'right'), '+0.0%;-0.0%;0.0%'),
    makeCell(a.realMarginPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(a.catalogUtilityPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(a.salePriceBase, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(a.salePrice, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(a.suggestedPvpUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
  ]);
  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'ALERTAS DE COSTO Y REVISIÓN DE PRECIOS',
      `Período: ${dateRangeLabel(startDate, endDate)} · Umbral margen bajo: ${threshold}%`,
      headers, widths, rows
    ),
    'Alertas Precios'
  );
  await saveWorkbookFile(wb, `Alertas_Precios_${startDate || 'hist'}_${endDate || 'hoy'}.xlsx`);
}

export async function exportPurchasesAlertsToPdf(params: {
  alerts: PurchaseSummaryItem[];
  threshold: number;
  startDate?: string;
  endDate?: string;
}) {
  const { alerts, threshold, startDate, endDate } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(185, 28, 28);
  doc.text('MINI SISTEMA — Alertas de Costos y Revisión de Precios', 28, 30);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Período: ${dateRangeLabel(startDate, endDate)} · Umbral de margen bajo: ${threshold}% · ${alerts.length} alertas`, 28, 44);
  autoTable(doc, {
    startY: 54,
    margin: { left: 22, right: 22 },
    styles: { fontSize: 6.5, cellPadding: 3 },
    headStyles: { fillColor: [185, 28, 28] },
    head: [['Estado', 'Código', 'Producto', 'C. Ant.', 'C. Nuevo', 'Var.', 'Marg. Real', 'PVP Actual', 'PVP Sugerido']],
    body: alerts.map((a) => [
      alertLabel(a.alertLevel), a.code, a.name.slice(0, 38),
      formatCost(a.prevCostUsd), formatCost(a.unitCostUsd), pctFmt(a.costChangePct),
      `${a.realMarginPct.toFixed(1)}%`, formatCost(a.salePrice), formatCost(a.suggestedPvpUsd),
    ]),
  });
  await savePdfFile(doc, `Alertas_Precios_${startDate || 'hist'}_${endDate || 'hoy'}.pdf`);
}

// ==================== 5. DETALLE INDIVIDUAL DE FACTURA ====================
export async function exportPurchaseDocDetailToExcel(detail: PurchaseDocDetail) {
  const headers = [
    'Código', 'Producto', 'Categoría', 'Cant.', 'Costo Ant. ($)', 'Costo Compra ($)',
    'Var. %', 'IVA %', 'Total Base ($)', 'Total IVA ($)', 'Total c/IVA ($)',
    'Margen Real %', 'PVP Base ($)', 'PVP Final ($)', 'Ganancia Est. ($)',
  ];
  const widths = [12, 34, 18, 9, 12, 13, 9, 8, 13, 12, 13, 12, 12, 12, 13];
  const rows = detail.lines.map((l, i) => [
    makeCell(l.code, 's', rowStyle(i, 'center')),
    makeCell(l.name, 's', rowStyle(i, 'left')),
    makeCell(l.categoryName, 's', rowStyle(i, 'left')),
    makeCell(l.qty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(l.prevCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.unitCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.costChangePct / 100, 'n', rowStyle(i, 'right'), '+0.0%;-0.0%;0.0%'),
    makeCell(l.ivaPct / 100, 'n', rowStyle(i, 'center'), '0%'),
    makeCell(l.lineBaseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.lineIvaUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.lineTotalUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.realMarginPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(l.salePriceBase, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.salePrice, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(l.projectedProfitUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
  ]);
  const wb = XLSXStyle.utils.book_new();
  const title = `${detail.docType === 'orden_pendiente' ? 'ORDEN DE COMPRA PENDIENTE' : 'FACTURA DE COMPRA'} #${detail.docNumber}`;
  const subtitle = `Proveedor: ${detail.supplierName} (${detail.supplierRif || 'S/RIF'}) · Fecha: ${formatDateDisplay(detail.date)} · Tasa: ${detail.exchangeRate.toFixed(2)} Bs/$`;
  XLSXStyle.utils.book_append_sheet(wb, buildStyledSheet(title, subtitle, headers, widths, rows), 'Detalle Compra');
  await saveWorkbookFile(wb, `Compra_${detail.docNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
}

export async function exportPurchaseDocDetailToPdf(detail: PurchaseDocDetail) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(15, 118, 110);
  doc.text(`MINI SISTEMA — Compra #${detail.docNumber}`, 28, 30);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Proveedor: ${detail.supplierName} (${detail.supplierRif || 'S/RIF'}) · Fecha: ${formatDateDisplay(detail.date)} · Base: ${formatCost(detail.baseUsd)} · IVA: ${formatCost(detail.ivaUsd)} · Total: ${formatCost(detail.totalUsd)} (${formatBs(detail.totalBs)})`,
    28,
    44
  );
  autoTable(doc, {
    startY: 54,
    margin: { left: 22, right: 22 },
    styles: { fontSize: 6.5, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59] },
    head: [['Código', 'Producto', 'Cant.', 'C. Ant.', 'C. Compra', 'Var.', 'Base $', 'IVA $', 'Marg. Real', 'PVP Base', 'PVP Final', 'Ganancia $']],
    body: detail.lines.map((l) => [
      l.code, l.name.slice(0, 38), formatQuantity(l.qty), formatCost(l.prevCostUsd),
      formatCost(l.unitCostUsd), pctFmt(l.costChangePct), formatCost(l.lineBaseUsd),
      formatCost(l.lineIvaUsd), `${l.realMarginPct.toFixed(1)}%`, formatCost(l.salePriceBase),
      formatCost(l.salePrice), formatCost(l.projectedProfitUsd),
    ]),
  });
  await savePdfFile(doc, `Compra_${detail.docNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

// ==================== 6. MAESTRO DE PRODUCTOS ====================
export async function exportProductMasterToExcel(params: {
  items: ProductMasterItem[];
  startDate?: string;
  endDate?: string;
  latestRate: number;
}) {
  const { items, startDate, endDate, latestRate } = params;
  const headers = [
    'Código', 'Producto', 'Categoría', 'Últ. Costo ($)', 'Costo Ant. ($)', 'Var. %',
    'Últ. Proveedor', 'Nº Prov.', 'Hist. Costos', 'Margen Real %', 'Util. Ficha %',
    'PVP Base ($)', 'PVP Final ($)', 'PVP (Bs.)', 'Cant. Comprada', 'Compras ($)',
    'Cant. Vendida', 'Ventas ($)', 'Estado',
  ];
  const widths = [12, 34, 20, 12, 12, 9, 28, 8, 10, 11, 11, 12, 12, 14, 12, 12, 12, 12, 14];
  const rows = items.map((it, i) => [
    makeCell(it.code, 's', rowStyle(i, 'center')),
    makeCell(it.name, 's', rowStyle(i, 'left')),
    makeCell(it.categoryName, 's', rowStyle(i, 'left')),
    makeCell(it.costUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.prevCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.costChangePct / 100, 'n', rowStyle(i, 'right'), '+0.0%;-0.0%;0.0%'),
    makeCell(it.lastSupplierName || '', 's', rowStyle(i, 'left')),
    makeCell(it.suppliersCount, 'n', rowStyle(i, 'center'), '#,##0'),
    makeCell(it.costHistoryCount, 'n', rowStyle(i, 'center'), '#,##0'),
    makeCell(it.realMarginPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(it.catalogUtilityPct / 100, 'n', rowStyle(i, 'right'), '0.0%'),
    makeCell(it.salePriceBase, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.salePrice, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.salePriceBs, 'n', rowStyle(i, 'right'), '#,##0.00'),
    makeCell(it.purchasedQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(it.purchasedBaseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(it.soldTotalQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(it.soldUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(alertLabel(it.alertLevel), 's', rowStyle(i, 'center')),
  ]);
  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'MINI SISTEMA — MAESTRO INTEGRADO DE PRODUCTOS',
      `Período act.: ${dateRangeLabel(startDate, endDate)} · Tasa ref.: ${latestRate.toFixed(2)} Bs/$ · ${items.length} productos`,
      headers, widths, rows
    ),
    'Maestro Productos'
  );
  await saveWorkbookFile(wb, `Maestro_Productos_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function exportProductMasterToPdf(params: {
  items: ProductMasterItem[];
  startDate?: string;
  endDate?: string;
}) {
  const { items, startDate, endDate } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(15, 118, 110);
  doc.text('MINI SISTEMA — Maestro Integrado de Productos', 28, 30);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Período: ${dateRangeLabel(startDate, endDate)} · ${items.length} productos (máx. 500 en PDF)`, 28, 44);
  autoTable(doc, {
    startY: 54,
    margin: { left: 20, right: 20 },
    styles: { fontSize: 6.2, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59] },
    head: [['Código', 'Producto', 'Últ. Costo', 'Proveedor', 'Marg. Real', 'PVP Final', 'Comp. $', 'Ventas $', 'Estado']],
    body: items.slice(0, 500).map((it) => [
      it.code, it.name.slice(0, 34), formatCost(it.costUsd), (it.lastSupplierName || '—').slice(0, 24),
      `${it.realMarginPct.toFixed(1)}%`, formatCost(it.salePrice), formatCost(it.purchasedBaseUsd),
      formatCost(it.soldUsd), alertLabel(it.alertLevel),
    ]),
  });
  await savePdfFile(doc, `Maestro_Productos_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// ==================== 7. FICHA 360° DE PRODUCTO ====================
export async function exportProductProfileToExcel(profile: ProductProfileResponse) {
  const { product, costHistory, supplierComparison, purchases, sales } = profile;
  const wb = XLSXStyle.utils.book_new();
  const sub = `${product.name} (${product.code}) · ${product.categoryName} · Costo: ${formatCost(product.costUsd)} · PVP: ${formatCost(product.salePrice)} · Margen Real: ${product.realMarginPct.toFixed(1)}%`;

  const chRows = costHistory.map((e, i) => [
    makeCell(formatDateDisplay(e.date), 's', rowStyle(i, 'center')),
    makeCell(e.source === 'compra' ? 'Compra' : 'Ficha A2', 's', rowStyle(i, 'center')),
    makeCell(e.supplierName, 's', rowStyle(i, 'left')),
    makeCell(e.supplierRif || '', 's', rowStyle(i, 'center')),
    makeCell(e.docNumber || '', 's', rowStyle(i, 'center')),
    makeCell(e.qty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(e.prevCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(e.costUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(e.costChangePct / 100, 'n', rowStyle(i, 'right'), '+0.0%;-0.0%;0.0%'),
    makeCell(e.exchangeRate, 'n', rowStyle(i, 'right'), '#,##0.00'),
    makeCell(e.costBs, 'n', rowStyle(i, 'right'), '#,##0.00'),
  ]);
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'HISTORIAL DE COSTOS POR PROVEEDOR',
      sub,
      ['Fecha', 'Origen', 'Proveedor', 'RIF', 'Doc.', 'Cant.', 'C. Ant. ($)', 'Costo ($)', 'Var. %', 'Tasa', 'Costo (Bs.)'],
      [12, 11, 32, 14, 14, 9, 12, 12, 9, 11, 14],
      chRows
    ),
    'Historial Costos'
  );

  const scRows = supplierComparison.map((s, i) => [
    makeCell(s.supplierName, 's', rowStyle(i, 'left')),
    makeCell(s.supplierRif || '', 's', rowStyle(i, 'center')),
    makeCell(s.purchasesCount, 'n', rowStyle(i, 'center'), '#,##0'),
    makeCell(s.totalQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(formatDateDisplay(s.lastDate), 's', rowStyle(i, 'center')),
    makeCell(s.lastCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(s.minCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(s.maxCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(s.avgCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(s.isCheapest ? 'MEJOR COSTO' : '', 's', rowStyle(i, 'center')),
  ]);
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'COMPARATIVA POR PROVEEDOR',
      sub,
      ['Proveedor', 'RIF', 'Compras', 'Cant. Total', 'Últ. Fecha', 'Últ. Costo ($)', 'Mínimo ($)', 'Máximo ($)', 'Promedio ($)', 'Ref.'],
      [34, 14, 10, 12, 12, 13, 12, 12, 12, 14],
      scRows
    ),
    'Comparativa Proveedores'
  );

  const pRows = purchases.map((p, i) => [
    makeCell(formatDateDisplay(p.date), 's', rowStyle(i, 'center')),
    makeCell(p.docNumber, 's', rowStyle(i, 'center')),
    makeCell(p.supplierName, 's', rowStyle(i, 'left')),
    makeCell(p.qty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(p.unitCostUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(p.lineBaseUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(p.lineIvaUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(p.lineTotalUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
  ]);
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'COMPRAS DEL PRODUCTO',
      sub,
      ['Fecha', 'Nº Factura', 'Proveedor', 'Cant.', 'Costo Unit. ($)', 'Base ($)', 'IVA ($)', 'Total ($)'],
      [12, 14, 34, 10, 13, 13, 12, 13],
      pRows
    ),
    'Compras'
  );

  const sRows = sales.byDay.map((d, i) => [
    makeCell(formatDateDisplay(d.date), 's', rowStyle(i, 'center')),
    makeCell(d.cajaQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(d.notaQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(d.totalQty, 'n', rowStyle(i, 'right'), '#,##0.###'),
    makeCell(d.totalUsd, 'n', rowStyle(i, 'right'), '$#,##0.00'),
    makeCell(d.totalBs, 'n', rowStyle(i, 'right'), '#,##0.00'),
  ]);
  XLSXStyle.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      'VENTAS DIARIAS DEL PRODUCTO',
      sub,
      ['Fecha', 'Cant. Caja', 'Cant. Notas', 'Total Cant.', 'Total ($)', 'Total (Bs.)'],
      [12, 12, 12, 12, 13, 15],
      sRows
    ),
    'Ventas'
  );

  await saveWorkbookFile(wb, `Ficha_Producto_${product.code}.xlsx`);
}

export async function exportProductProfileToPdf(profile: ProductProfileResponse) {
  const { product, costStats, costHistory, supplierComparison, sales } = profile;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  doc.setFontSize(13);
  doc.setTextColor(15, 118, 110);
  doc.text(`Ficha 360° — ${product.name}`, 28, 32);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Código: ${product.code} · ${product.categoryName} · Costo: ${formatCost(product.costUsd)} · PVP Base: ${formatCost(product.salePriceBase)} · PVP Final: ${formatCost(product.salePrice)} · Margen Real: ${product.realMarginPct.toFixed(1)}% (Ficha: ${product.catalogUtilityPct.toFixed(1)}%)`,
    28,
    46
  );
  doc.text(
    `Costos: Mín ${formatCost(costStats.minCostUsd)} · Prom ${formatCost(costStats.avgCostUsd)} · Máx ${formatCost(costStats.maxCostUsd)} · Ventas: ${formatQuantity(sales.totalQty)} (${formatCost(sales.totalUsd)})`,
    28,
    59
  );

  autoTable(doc, {
    startY: 70,
    styles: { fontSize: 6.5, cellPadding: 3 },
    headStyles: { fillColor: [15, 118, 110] },
    head: [['Proveedor', 'RIF', 'Comp.', 'Cant.', 'Últ. Costo', 'Mín.', 'Máx.', 'Ref.']],
    body: supplierComparison.map((s) => [
      s.supplierName.slice(0, 32), s.supplierRif || '—', String(s.purchasesCount),
      formatQuantity(s.totalQty), formatCost(s.lastCostUsd), formatCost(s.minCostUsd),
      formatCost(s.maxCostUsd), s.isCheapest ? 'MEJOR' : '',
    ]),
  });

  const nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140) + 16;
  autoTable(doc, {
    startY: nextY,
    styles: { fontSize: 6.5, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59] },
    head: [['Fecha', 'Proveedor', 'Doc.', 'Cant.', 'C. Ant.', 'Costo $', 'Var.', 'Costo Bs.']],
    body: costHistory.slice(0, 40).map((e) => [
      formatDateDisplay(e.date), e.supplierName.slice(0, 30), e.docNumber || '—',
      e.qty > 0 ? formatQuantity(e.qty) : '—', formatCost(e.prevCostUsd),
      formatCost(e.costUsd), pctFmt(e.costChangePct), formatBs(e.costBs),
    ]),
  });

  await savePdfFile(doc, `Ficha_Producto_${product.code}.pdf`);
}
