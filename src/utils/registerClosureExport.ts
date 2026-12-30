import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { WorkSheet } from 'xlsx';
import XLSXStyle, { type ExcelCellStyle, type StyledCellObject } from 'xlsx-js-style';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  RegisterClosureSummary,
  RegisterClosuresResponse,
  RegisterManualTicket,
  RegisterSystemPayment,
} from '../types';
import { formatBs, formatCost, formatDateDisplay } from './storage';

export type TicketMatchStatus = 'matched' | 'matched_tol' | 'missing_ticket' | 'extra_ticket';

export interface MatchedTicketRow {
  id: string;
  status: TicketMatchStatus;
  system: RegisterSystemPayment | null;
  manual: RegisterManualTicket | null;
  diff: number;
}

export interface TicketMatchResult {
  rows: MatchedTicketRow[];
  stats: {
    matchedCount: number;
    matchedTolCount: number;
    missingTicketCount: number;
    extraTicketCount: number;
    systemTotal: number;
    ticketsTotal: number;
    missingTicketTotal: number;
    extraTicketTotal: number;
    netDiff: number;
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function matchRegisterTickets(
  systemPayments: RegisterSystemPayment[],
  manualTickets: RegisterManualTicket[]
): TicketMatchResult {
  const sysUsed = new Set<number>();
  const manUsed = new Set<number>();
  const rows: MatchedTicketRow[] = [];

  // Paso 1: emparejamiento exacto 1-a-1 (<= 0.01)
  for (let i = 0; i < systemPayments.length; i += 1) {
    const sp = systemPayments[i];
    const target = sp.physicalAmount;
    for (let j = 0; j < manualTickets.length; j += 1) {
      if (manUsed.has(j)) continue;
      const mt = manualTickets[j];
      if (Math.abs(mt.amount - target) <= 0.01) {
        sysUsed.add(i);
        manUsed.add(j);
        rows.push({
          id: `m-${sp.id}-${mt.id}`,
          status: 'matched',
          system: sp,
          manual: mt,
          diff: round2(mt.amount - target),
        });
        break;
      }
    }
  }

  // Paso 2: emparejamiento con tolerancia de redondeo (<= 0.50), ordenado por menor diferencia
  const candidates: Array<{ i: number; j: number; absDiff: number }> = [];
  for (let i = 0; i < systemPayments.length; i += 1) {
    if (sysUsed.has(i)) continue;
    const sp = systemPayments[i];
    for (let j = 0; j < manualTickets.length; j += 1) {
      if (manUsed.has(j)) continue;
      const mt = manualTickets[j];
      const d = Math.abs(mt.amount - sp.physicalAmount);
      if (d <= 0.5) {
        candidates.push({ i, j, absDiff: d });
      }
    }
  }
  candidates.sort((a, b) => a.absDiff - b.absDiff);
  for (const c of candidates) {
    if (sysUsed.has(c.i) || manUsed.has(c.j)) continue;
    sysUsed.add(c.i);
    manUsed.add(c.j);
    const sp = systemPayments[c.i];
    const mt = manualTickets[c.j];
    rows.push({
      id: `mt-${sp.id}-${mt.id}`,
      status: 'matched_tol',
      system: sp,
      manual: mt,
      diff: round2(mt.amount - sp.physicalAmount),
    });
  }

  // Paso 3: pagos en A2 sin voucher fisico
  let missingTicketTotal = 0;
  let missingTicketCount = 0;
  for (let i = 0; i < systemPayments.length; i += 1) {
    if (sysUsed.has(i)) continue;
    const sp = systemPayments[i];
    missingTicketCount += 1;
    missingTicketTotal += sp.physicalAmount;
    rows.push({
      id: `miss-${sp.id}`,
      status: 'missing_ticket',
      system: sp,
      manual: null,
      diff: round2(-sp.physicalAmount),
    });
  }

  // Paso 4: tickets fisicos sin pago en A2
  let extraTicketTotal = 0;
  let extraTicketCount = 0;
  for (let j = 0; j < manualTickets.length; j += 1) {
    if (manUsed.has(j)) continue;
    const mt = manualTickets[j];
    extraTicketCount += 1;
    extraTicketTotal += mt.amount;
    rows.push({
      id: `extra-${mt.id}`,
      status: 'extra_ticket',
      system: null,
      manual: mt,
      diff: round2(mt.amount),
    });
  }

  const order: Record<TicketMatchStatus, number> = {
    missing_ticket: 0,
    extra_ticket: 1,
    matched_tol: 2,
    matched: 3,
  };
  rows.sort((a, b) => {
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    const tA = a.system?.timeStr || '99:99:99';
    const tB = b.system?.timeStr || '99:99:99';
    return tA.localeCompare(tB);
  });

  const systemTotal = round2(systemPayments.reduce((s, p) => s + p.physicalAmount, 0));
  const ticketsTotal = round2(manualTickets.reduce((s, t) => s + t.amount, 0));
  const matchedCount = rows.filter((r) => r.status === 'matched').length;
  const matchedTolCount = rows.filter((r) => r.status === 'matched_tol').length;

  return {
    rows,
    stats: {
      matchedCount,
      matchedTolCount,
      missingTicketCount,
      extraTicketCount,
      systemTotal,
      ticketsTotal,
      missingTicketTotal: round2(missingTicketTotal),
      extraTicketTotal: round2(extraTicketTotal),
      netDiff: round2(ticketsTotal - systemTotal),
    },
  };
}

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
const hdrStyle = (rgb = '1E3A5F'): ExcelCellStyle => ({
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

async function savePdf(doc: jsPDF, fileName: string, title: string, text: string) {
  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({ title, text, url: written.uri, dialogTitle: 'Guardar o compartir PDF' });
    return 'native' as const;
  }
  doc.save(fileName);
  return 'web' as const;
}

async function saveStyledExcel(wb: WorkSheet | ReturnType<typeof XLSXStyle.utils.book_new>, fileName: string, title: string, text: string) {
  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSXStyle.write(wb as ReturnType<typeof XLSXStyle.utils.book_new>, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({ title, text, url: written.uri, dialogTitle: 'Guardar o compartir Excel' });
    return 'native' as const;
  }
  XLSXStyle.writeFile(wb as ReturnType<typeof XLSXStyle.utils.book_new>, fileName);
  return 'web' as const;
}

function closureTypeLabel(t: 'Z' | 'X' | 'LIVE') {
  if (t === 'Z') return 'Cierre Z';
  if (t === 'X') return 'Corte X';
  return 'En Vivo';
}

export async function exportRegisterClosureToPdf(
  closure: RegisterClosureSummary,
  exchangeRate: number
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(`MINI SISTEMA — CUADRE DE CAJA: ${closure.machineName}`, 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Fecha: ${formatDateDisplay(closure.date)}  |  ${closureTypeLabel(closure.type)}${
      closure.cierreFiscal > 0 ? ` #${closure.cierreFiscal}` : ''
    }  |  Cajero: ${closure.userName}  |  Horario: ${closure.startTime || '—'} a ${closure.endTime || '—'}`,
    12,
    17
  );
  doc.text(
    `Facturas: ${closure.invoicesCount} (#${closure.docStart} → #${closure.docEnd})${
      exchangeRate > 0 ? `  |  Tasa día: ${formatBs(exchangeRate)}/$` : ''
    }`,
    12,
    23
  );

  autoTable(doc, {
    startY: 34,
    margin: { left: 12, right: 12 },
    head: [['Medio de Pago', 'Pagos', 'Sistema A2', 'Contado / Lote', 'Diferencia', 'Dif. (Bs.)']],
    body: closure.methods.map((m) => {
      const fmtVal = (v: number) => (m.currency === 'USD' ? formatCost(v) : formatBs(v));
      return [
        m.label + (m.bankNames.length > 0 ? ` (${m.bankNames.join(', ')})` : ''),
        m.count > 0 ? String(m.count) : '—',
        fmtVal(m.expectedNative),
        m.countedNative !== null ? fmtVal(m.countedNative) : 'Sin contar',
        m.countedNative !== null ? fmtVal(m.diffNative) : '—',
        m.countedNative !== null ? formatBs(m.diffBs) : '—',
      ];
    }),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 8.2 },
    columnStyles: {
      1: { halign: 'center', cellWidth: 16 },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const y =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 90) + 6;
  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12 },
    head: [['Resumen del Cuadre', 'Bolívares (Bs.)']],
    body: [
      ['Total Sistema A2', formatBs(closure.systemTotalBs)],
      ['Total Contado / Lotes', closure.hasAnyCounted ? formatBs(closure.totalCountedBs) : 'Pendiente'],
      ['DIFERENCIA NETA', closure.hasAnyCounted ? formatBs(closure.totalDiffBs) : '—'],
      [
        'Estado',
        closure.status === 'balanced'
          ? 'CUADRADA'
          : closure.status === 'diff'
            ? closure.totalDiffBs < 0
              ? 'FALTANTE'
              : 'SOBRANTE'
            : 'PENDIENTE',
      ],
    ],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
  });

  if (closure.reconciliation?.notes) {
    const ny =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 140) + 8;
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`Notas del supervisor: ${closure.reconciliation.notes}`, 12, ny, {
      maxWidth: pageWidth - 24,
    });
  }

  const safeBox = closure.machineName.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `Cuadre_${safeBox}_${closure.date}.pdf`;
  const mode = await savePdf(doc, fileName, `Cuadre ${closure.machineName}`, closure.date);
  return { fileName, mode };
}

export async function exportRegisterClosureToExcel(
  closure: RegisterClosureSummary,
  exchangeRate: number
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const ws: WorkSheet = {};
  setCell(ws, 'A1', {
    t: 's',
    v: `CUADRE DE CAJA: ${closure.machineName} · ${formatDateDisplay(closure.date)} (${closureTypeLabel(closure.type)})`,
    s: titleStyle,
  });
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
  setCell(ws, 'A2', {
    t: 's',
    v: `Cajero: ${closure.userName} · Facturas: ${closure.invoicesCount} (#${closure.docStart}→#${closure.docEnd}) · Tasa: Bs. ${exchangeRate.toFixed(2)}/$`,
    s: txtStyle(false, 'F1F5F9'),
  });
  ws['!merges'].push({ s: { r: 1, c: 0 }, e: { r: 1, c: 6 } });

  ['Medio de Pago', 'Moneda', 'Pagos', 'Sistema A2', 'Contado / Lote', 'Diferencia', 'Dif. (Bs.)'].forEach((h, i) => {
    setCell(ws, `${String.fromCharCode(65 + i)}4`, { t: 's', v: h, s: hdrStyle('1E3A5F') });
  });

  let r = 5;
  for (const m of closure.methods) {
    const fmt = m.currency === 'USD' ? '"$"#,##0.00' : '"Bs. "#,##0.00';
    const bg =
      m.countedNative === null
        ? undefined
        : Math.abs(m.diffBs) <= 1
          ? 'DCFCE7'
          : m.diffBs < 0
            ? 'FEE2E2'
            : 'FEF3C7';
    setCell(ws, `A${r}`, { t: 's', v: m.label, s: txtStyle(false, bg) });
    setCell(ws, `B${r}`, { t: 's', v: m.currency, s: txtStyle(false, bg) });
    setCell(ws, `C${r}`, { t: 'n', v: m.count, s: numStyle('#,##0', false, bg) });
    setCell(ws, `D${r}`, { t: 'n', v: m.expectedNative, s: numStyle(fmt, false, bg) });
    setCell(
      ws,
      `E${r}`,
      m.countedNative !== null
        ? { t: 'n', v: m.countedNative, s: numStyle(fmt, true, bg) }
        : { t: 's', v: 'Pendiente', s: txtStyle(false, bg) }
    );
    setCell(ws, `F${r}`, { t: 'n', v: m.countedNative !== null ? m.diffNative : 0, s: numStyle(fmt, true, bg) });
    setCell(ws, `G${r}`, { t: 'n', v: m.countedNative !== null ? m.diffBs : 0, s: numStyle('"Bs. "#,##0.00', true, bg) });
    r += 1;
  }

  setCell(ws, `A${r}`, { t: 's', v: 'TOTALES (Bs.)', s: txtStyle(true, 'E2E8F0') });
  setCell(ws, `D${r}`, { t: 'n', v: closure.systemTotalBs, s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0') });
  setCell(ws, `E${r}`, { t: 'n', v: closure.totalCountedBs, s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0') });
  setCell(
    ws,
    `G${r}`,
    { t: 'n', f: r > 5 ? `SUM(G5:G${r - 1})` : '0', v: closure.totalDiffBs, s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0') }
  );

  if (closure.reconciliation?.notes) {
    setCell(ws, `A${r + 2}`, { t: 's', v: `Notas: ${closure.reconciliation.notes}`, s: txtStyle(false) });
  }

  ws['!ref'] = `A1:G${closure.reconciliation?.notes ? r + 2 : r}`;
  ws['!cols'] = [{ wch: 30 }, { wch: 9 }, { wch: 9 }, { wch: 18 }, { wch: 18 }, { wch: 17 }, { wch: 18 }];

  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(wb, ws, 'Cuadre Caja');
  const safeBox = closure.machineName.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `Cuadre_${safeBox}_${closure.date}.xlsx`;
  const mode = await saveStyledExcel(wb, fileName, `Cuadre ${closure.machineName}`, closure.date);
  return { fileName, mode };
}

export async function exportDayClosuresToPdf(
  data: RegisterClosuresResponse
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(`MINI SISTEMA — RESUMEN DE CUADRE DE CAJAS (${formatDateDisplay(data.date)})`, 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Cajas: ${data.summary.closuresCount} (Z: ${data.summary.zCount} · X: ${data.summary.xCount} · En vivo: ${data.summary.liveCount})  |  Facturas: ${data.summary.totalInvoices}  |  Sistema: ${formatBs(data.summary.totalSystemBs)}  |  Diferencia neta: ${formatBs(data.summary.totalDiffBs)}`,
    12,
    18
  );

  autoTable(doc, {
    startY: 29,
    margin: { left: 10, right: 10 },
    head: [['Caja', 'Tipo', 'Cajero', 'Horario', 'Facturas', 'Sistema A2 (Bs.)', 'Contado (Bs.)', 'Diferencia (Bs.)', 'Estado']],
    body: data.closures.map((c) => [
      c.machineName,
      closureTypeLabel(c.type),
      c.userName,
      `${c.startTime || '—'} - ${c.endTime || '—'}`,
      String(c.invoicesCount),
      formatBs(c.systemTotalBs),
      c.hasAnyCounted ? formatBs(c.totalCountedBs) : '—',
      c.hasAnyCounted ? formatBs(c.totalDiffBs) : '—',
      c.status === 'balanced' ? 'Cuadrada' : c.status === 'diff' ? 'Diferencia' : 'Pendiente',
    ]),
    styles: { fontSize: 7.5, cellPadding: 1.7 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255 },
    columnStyles: {
      4: { halign: 'center' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'center' },
    },
  });

  const fileName = `Cuadre_Cajas_${data.date}.pdf`;
  const mode = await savePdf(doc, fileName, 'Cuadre de Cajas del Día', data.date);
  return { fileName, mode };
}

export async function exportDayClosuresToExcel(
  data: RegisterClosuresResponse
): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const ws: WorkSheet = {};
  setCell(ws, 'A1', {
    t: 's',
    v: `MINI SISTEMA — CUADRE DE CAJAS DEL DÍA (${formatDateDisplay(data.date)})`,
    s: titleStyle,
  });
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }];
  ['Caja', 'Tipo', 'Cajero', 'Horario', 'Facturas', 'Sistema A2 (Bs.)', 'Contado (Bs.)', 'Diferencia (Bs.)', 'Estado'].forEach((h, i) => {
    setCell(ws, `${String.fromCharCode(65 + i)}2`, { t: 's', v: h, s: hdrStyle('1E3A5F') });
  });

  let r = 3;
  for (const c of data.closures) {
    const bg = c.status === 'balanced' ? 'DCFCE7' : c.status === 'diff' ? 'FEE2E2' : undefined;
    setCell(ws, `A${r}`, { t: 's', v: c.machineName, s: txtStyle(true, bg) });
    setCell(ws, `B${r}`, { t: 's', v: closureTypeLabel(c.type), s: txtStyle(false, bg) });
    setCell(ws, `C${r}`, { t: 's', v: c.userName, s: txtStyle(false, bg) });
    setCell(ws, `D${r}`, { t: 's', v: `${c.startTime || '—'} - ${c.endTime || '—'}`, s: txtStyle(false, bg) });
    setCell(ws, `E${r}`, { t: 'n', v: c.invoicesCount, s: numStyle('#,##0', false, bg) });
    setCell(ws, `F${r}`, { t: 'n', v: c.systemTotalBs, s: numStyle('"Bs. "#,##0.00', true, bg) });
    setCell(ws, `G${r}`, { t: 'n', v: c.totalCountedBs, s: numStyle('"Bs. "#,##0.00', false, bg) });
    setCell(ws, `H${r}`, { t: 'n', v: c.totalDiffBs, s: numStyle('"Bs. "#,##0.00', true, bg) });
    setCell(ws, `I${r}`, {
      t: 's',
      v: c.status === 'balanced' ? 'Cuadrada' : c.status === 'diff' ? 'Diferencia' : 'Pendiente',
      s: txtStyle(true, bg),
    });
    r += 1;
  }

  if (r > 3) {
    setCell(ws, `A${r}`, { t: 's', v: 'TOTAL DÍA', s: txtStyle(true, 'E2E8F0') });
    setCell(ws, `E${r}`, { t: 'n', f: `SUM(E3:E${r - 1})`, v: data.summary.totalInvoices, s: numStyle('#,##0', true, 'E2E8F0') });
    setCell(ws, `F${r}`, { t: 'n', f: `SUM(F3:F${r - 1})`, v: data.summary.totalSystemBs, s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0') });
    setCell(ws, `G${r}`, { t: 'n', f: `SUM(G3:G${r - 1})`, v: data.summary.totalCountedBs, s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0') });
    setCell(ws, `H${r}`, { t: 'n', f: `SUM(H3:H${r - 1})`, v: data.summary.totalDiffBs, s: numStyle('"Bs. "#,##0.00', true, 'E2E8F0') });
  }

  ws['!ref'] = `A1:I${Math.max(2, r)}`;
  ws['!cols'] = [{ wch: 18 }, { wch: 11 }, { wch: 22 }, { wch: 18 }, { wch: 10 }, { wch: 19 }, { wch: 19 }, { wch: 19 }, { wch: 13 }];

  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(wb, ws, 'Cuadre Cajas');
  const fileName = `Cuadre_Cajas_${data.date}.xlsx`;
  const mode = await saveStyledExcel(wb, fileName, 'Cuadre de Cajas del Día', data.date);
  return { fileName, mode };
}

const MATCH_STATUS_LABEL: Record<TicketMatchStatus, string> = {
  matched: 'Cuadrado',
  matched_tol: 'Cuadrado (redondeo)',
  missing_ticket: 'SIN TICKET (en A2)',
  extra_ticket: 'SIN FACTURA (voucher)',
};

export async function exportTicketReconciliationToPdf(params: {
  closure: RegisterClosureSummary;
  methodLabel: string;
  currency: 'BS' | 'USD';
  match: TicketMatchResult;
}): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const { closure, methodLabel, currency, match } = params;
  const fmt = (v: number) => (currency === 'USD' ? formatCost(v) : formatBs(v));
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;

  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 25, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`CONCILIACIÓN DE TICKETS — ${closure.machineName} · ${methodLabel}`, 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Fecha: ${formatDateDisplay(closure.date)}  |  A2: ${fmt(match.stats.systemTotal)}  |  Tickets: ${fmt(match.stats.ticketsTotal)}  |  Dif.: ${fmt(match.stats.netDiff)}  |  Sin ticket: ${match.stats.missingTicketCount}  |  Sin factura: ${match.stats.extraTicketCount}`,
    12,
    18
  );

  autoTable(doc, {
    startY: 30,
    margin: { left: 10, right: 10 },
    head: [['Estado', 'Factura A2', 'Hora', 'Cliente', 'Medio / Ref.', 'Monto A2', 'Ticket Físico', 'Diferencia']],
    body: match.rows.map((row) => [
      MATCH_STATUS_LABEL[row.status],
      row.system ? `#${row.system.docNumber}` : '—',
      row.system?.timeStr || '—',
      row.system?.clientName || '—',
      row.system?.methodLabel || row.manual?.ref || '—',
      row.system ? fmt(row.system.physicalAmount) : '—',
      row.manual ? fmt(row.manual.amount) : '—',
      fmt(row.diff),
    ]),
    styles: { fontSize: 7.2, cellPadding: 1.5 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255 },
    columnStyles: {
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const safeBox = closure.machineName.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `Conciliacion_Tickets_${safeBox}_${closure.date}.pdf`;
  const mode = await savePdf(doc, fileName, 'Conciliación de Tickets', methodLabel);
  return { fileName, mode };
}

export async function exportTicketReconciliationToExcel(params: {
  closure: RegisterClosureSummary;
  methodLabel: string;
  currency: 'BS' | 'USD';
  match: TicketMatchResult;
}): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const { closure, methodLabel, currency, match } = params;
  const numFmt = currency === 'USD' ? '"$"#,##0.00' : '"Bs. "#,##0.00';
  const ws: WorkSheet = {};
  setCell(ws, 'A1', {
    t: 's',
    v: `CONCILIACIÓN DE TICKETS — ${closure.machineName} · ${methodLabel} (${formatDateDisplay(closure.date)})`,
    s: titleStyle,
  });
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }];
  ['Estado', 'Factura A2', 'Hora', 'Cliente', 'Medio / Ref.', 'Monto A2', 'Ticket Físico', 'Diferencia'].forEach((h, i) => {
    setCell(ws, `${String.fromCharCode(65 + i)}2`, { t: 's', v: h, s: hdrStyle('1E3A5F') });
  });

  let r = 3;
  for (const row of match.rows) {
    const bg =
      row.status === 'missing_ticket'
        ? 'FEE2E2'
        : row.status === 'extra_ticket'
          ? 'FEF3C7'
          : row.status === 'matched_tol'
            ? 'E0F2FE'
            : 'F0FDF4';
    setCell(ws, `A${r}`, { t: 's', v: MATCH_STATUS_LABEL[row.status], s: txtStyle(row.status !== 'matched', bg) });
    setCell(ws, `B${r}`, { t: 's', v: row.system ? `#${row.system.docNumber}` : '—', s: txtStyle(true, bg) });
    setCell(ws, `C${r}`, { t: 's', v: row.system?.timeStr || '—', s: txtStyle(false, bg) });
    setCell(ws, `D${r}`, { t: 's', v: row.system?.clientName || '—', s: txtStyle(false, bg) });
    setCell(ws, `E${r}`, { t: 's', v: row.system?.methodLabel || row.manual?.ref || '—', s: txtStyle(false, bg) });
    setCell(ws, `F${r}`, { t: 'n', v: row.system ? row.system.physicalAmount : 0, s: numStyle(numFmt, false, bg) });
    setCell(ws, `G${r}`, { t: 'n', v: row.manual ? row.manual.amount : 0, s: numStyle(numFmt, false, bg) });
    setCell(ws, `H${r}`, { t: 'n', v: row.diff, s: numStyle(numFmt, true, bg) });
    r += 1;
  }

  if (r > 3) {
    setCell(ws, `E${r}`, { t: 's', v: 'TOTALES', s: txtStyle(true, 'E2E8F0') });
    setCell(ws, `F${r}`, { t: 'n', f: `SUM(F3:F${r - 1})`, v: match.stats.systemTotal, s: numStyle(numFmt, true, 'E2E8F0') });
    setCell(ws, `G${r}`, { t: 'n', f: `SUM(G3:G${r - 1})`, v: match.stats.ticketsTotal, s: numStyle(numFmt, true, 'E2E8F0') });
    setCell(ws, `H${r}`, { t: 'n', f: `SUM(H3:H${r - 1})`, v: match.stats.netDiff, s: numStyle(numFmt, true, 'E2E8F0') });
  }

  ws['!ref'] = `A1:H${Math.max(2, r)}`;
  ws['!cols'] = [{ wch: 24 }, { wch: 13 }, { wch: 10 }, { wch: 28 }, { wch: 26 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];

  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(wb, ws, 'Conciliacion Tickets');
  const safeBox = closure.machineName.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `Conciliacion_Tickets_${safeBox}_${closure.date}.xlsx`;
  const mode = await saveStyledExcel(wb, fileName, 'Conciliación de Tickets', methodLabel);
  return { fileName, mode };
}
