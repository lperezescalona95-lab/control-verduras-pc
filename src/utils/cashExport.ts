import type { WorkSheet } from 'xlsx';
import XLSX, { type ExcelCellStyle, type StyledCellObject } from 'xlsx-js-style';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { CashMarket, CashMovement } from '../types';
import { getTodayISO } from './storage';

export function getMovementSplit(mv: CashMovement) {
  const hasSplit = mv.juridicoAmount !== undefined || mv.personalAmount !== undefined;
  const juridico = hasSplit ? Math.max(0, Number(mv.juridicoAmount) || 0) : 0;
  const personal = hasSplit ? Math.max(0, Number(mv.personalAmount) || 0) : Math.max(0, Number(mv.amount) || 0);
  const total = Math.round((juridico + personal) * 100) / 100;
  return { juridico, personal, total };
}

function fmtShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
  } catch {
    return iso.slice(0, 10);
  }
}

const BS_FMT = '"Bs. "#,##0.00';
const THIN = { style: 'thin' as const, color: { rgb: 'CBD5E1' } };
const DARK = { style: 'thin' as const, color: { rgb: '1E3A5F' } };
const B_ALL = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const B_DARK = { top: DARK, bottom: DARK, left: DARK, right: DARK };

const NAVY = '1E3A5F';
const EMERALD = '065F46';
const EMERALD_LIGHT = 'D1FAE5';
const ROSE = '9F1239';
const ROSE_LIGHT = 'FFE4E6';
const INDIGO = '3730A3';
const INDIGO_LIGHT = 'E0E7FF';
const SKY = '075985';
const SKY_LIGHT = 'E0F2FE';
const ZEBRA = 'F8FAFC';

function cell(v: string | number, s: ExcelCellStyle, f?: string, z?: string): StyledCellObject {
  const c: StyledCellObject = { t: typeof v === 'number' ? 'n' : 's', v, s };
  if (f) c.f = f;
  if (z) c.z = z;
  return c;
}

export async function exportCashToExcel(params: {
  markets: CashMarket[];
  movements: CashMovement[];
}): Promise<{ fileName: string; mode: 'native' | 'web' }> {
  const { markets, movements } = params;
  const ws: Record<string, unknown> = {};
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  const marketNameById = new Map<string, string>();
  const byMarket = new Map<string, { juridico: number; personal: number; total: number }>();
  for (const m of markets) {
    marketNameById.set(m.id, m.name);
    byMarket.set(m.id, { juridico: 0, personal: 0, total: 0 });
  }

  let totalEntradasJur = 0;
  let totalEntradasPer = 0;
  let totalSalidasJur = 0;
  let totalSalidasPer = 0;

  for (const mv of movements) {
    const { juridico, personal, total } = getMovementSplit(mv);
    const sign = mv.type === 'add' ? 1 : -1;
    const bucket = byMarket.get(mv.marketId);
    if (bucket) {
      bucket.juridico += sign * juridico;
      bucket.personal += sign * personal;
      bucket.total += sign * total;
    }
    if (mv.type === 'add') {
      totalEntradasJur += juridico;
      totalEntradasPer += personal;
    } else {
      totalSalidasJur += juridico;
      totalSalidasPer += personal;
    }
  }

  const grandJur = totalEntradasJur - totalSalidasJur;
  const grandPer = totalEntradasPer - totalSalidasPer;
  const grandTotal = grandJur + grandPer;
  const totalEntradas = totalEntradasJur + totalEntradasPer;
  const totalSalidas = totalSalidasJur + totalSalidasPer;

  // Compacto 6 columnas (A..F) ideal para capture de pantalla / WhatsApp
  const nowStr = new Date().toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Banner principal
  const bannerStyle: ExcelCellStyle = {
    fill: { fgColor: { rgb: NAVY } },
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  };
  const subBannerStyle: ExcelCellStyle = {
    fill: { fgColor: { rgb: 'E2E8F0' } },
    font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: B_ALL,
  };
  ws.A1 = cell('MINI SISTEMA — CONTROL DE EFECTIVO (Bs.)', bannerStyle);
  for (let c = 1; c <= 5; c += 1) ws[`${String.fromCharCode(65 + c)}1`] = cell('', bannerStyle);
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } });

  ws.A2 = cell(`Generado: ${nowStr}  ·  ${markets.length} mercado(s)`, subBannerStyle);
  for (let c = 1; c <= 5; c += 1) ws[`${String.fromCharCode(65 + c)}2`] = cell('', subBannerStyle);
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: 5 } });

  // KPI Strip (filas 4-5): Total | Jurídico | Personal
  const mkKpi = (c1: number, c2: number, label: string, val: number, bgHdr: string, bgVal: string, colorVal: string, formula?: string) => {
    const col1 = String.fromCharCode(65 + c1);
    const col2 = String.fromCharCode(65 + c2);
    ws[`${col1}4`] = cell(label, {
      fill: { fgColor: { rgb: bgHdr } },
      font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: B_DARK,
    });
    ws[`${col2}4`] = cell('', {
      fill: { fgColor: { rgb: bgHdr } },
      border: B_DARK,
    });
    ws[`${col1}5`] = cell(
      val,
      {
        fill: { fgColor: { rgb: bgVal } },
        font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: colorVal } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: B_DARK,
      },
      formula,
      BS_FMT
    );
    ws[`${col2}5`] = cell('', {
      fill: { fgColor: { rgb: bgVal } },
      border: B_DARK,
    });
    merges.push({ s: { r: 3, c: c1 }, e: { r: 3, c: c2 } });
    merges.push({ s: { r: 4, c: c1 }, e: { r: 4, c: c2 } });
  };

  // Resumen por Mercado empieza en fila 8
  const mktHdrRow = 8;
  const mktStartRow = 9;
  const mktEndRow = Math.max(mktStartRow, mktStartRow + markets.length - 1);
  const mktTotalRow = markets.length > 0 ? mktEndRow + 1 : mktStartRow;

  mkKpi(0, 1, 'TOTAL EFECTIVO', grandTotal, NAVY, 'F1F5F9', '0F172A', `E${mktTotalRow}`);
  mkKpi(2, 3, 'EFECTIVO JURÍDICO', grandJur, INDIGO, INDIGO_LIGHT, INDIGO, `C${mktTotalRow}`);
  mkKpi(4, 5, 'EFECTIVO PERSONAL', grandPer, SKY, SKY_LIGHT, SKY, `D${mktTotalRow}`);

  // Cuadro 1: Resumen por Mercado
  const secHdr: ExcelCellStyle = {
    fill: { fgColor: { rgb: '334155' } },
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: B_DARK,
  };
  ws.A7 = cell('  1. RESUMEN POR MERCADO', secHdr);
  for (let c = 1; c <= 5; c += 1) ws[`${String.fromCharCode(65 + c)}7`] = cell('', secHdr);
  merges.push({ s: { r: 6, c: 0 }, e: { r: 6, c: 5 } });

  const tblHdr = (align: 'left' | 'right' | 'center'): ExcelCellStyle => ({
    fill: { fgColor: { rgb: NAVY } },
    font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { horizontal: align, vertical: 'center' },
    border: B_DARK,
  });
  ws[`A${mktHdrRow}`] = cell('Mercado', tblHdr('left'));
  ws[`B${mktHdrRow}`] = cell('', tblHdr('left'));
  ws[`C${mktHdrRow}`] = cell('Jurídico (Bs.)', tblHdr('right'));
  ws[`D${mktHdrRow}`] = cell('Personal (Bs.)', tblHdr('right'));
  ws[`E${mktHdrRow}`] = cell('Total (Bs.)', tblHdr('right'));
  ws[`F${mktHdrRow}`] = cell('', tblHdr('right'));
  merges.push(
    { s: { r: mktHdrRow - 1, c: 0 }, e: { r: mktHdrRow - 1, c: 1 } },
    { s: { r: mktHdrRow - 1, c: 4 }, e: { r: mktHdrRow - 1, c: 5 } }
  );

  if (markets.length === 0) {
    ws[`A${mktStartRow}`] = cell('Sin mercados registrados', {
      font: { name: 'Calibri', sz: 9, italic: true, color: { rgb: '64748B' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: B_ALL,
    });
    ws[`B${mktStartRow}`] = cell('', { border: B_ALL });
    ws[`C${mktStartRow}`] = cell(0, { alignment: { horizontal: 'right' }, border: B_ALL }, undefined, BS_FMT);
    ws[`D${mktStartRow}`] = cell(0, { alignment: { horizontal: 'right' }, border: B_ALL }, undefined, BS_FMT);
    ws[`E${mktStartRow}`] = cell(0, { alignment: { horizontal: 'right' }, border: B_ALL }, undefined, BS_FMT);
    ws[`F${mktStartRow}`] = cell('', { border: B_ALL });
    merges.push(
      { s: { r: mktStartRow - 1, c: 0 }, e: { r: mktStartRow - 1, c: 1 } },
      { s: { r: mktStartRow - 1, c: 4 }, e: { r: mktStartRow - 1, c: 5 } }
    );
  } else {
    markets.forEach((m, idx) => {
      const r = mktStartRow + idx;
      const bg = idx % 2 === 1 ? ZEBRA : 'FFFFFF';
      const b = byMarket.get(m.id) || { juridico: 0, personal: 0, total: 0 };
      const st = (align: 'left' | 'right', bold = false, color = '1E293B'): ExcelCellStyle => ({
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Calibri', sz: 9.5, bold, color: { rgb: color } },
        alignment: { horizontal: align, vertical: 'center' },
        border: B_ALL,
      });
      ws[`A${r}`] = cell(m.name, st('left', true));
      ws[`B${r}`] = cell('', st('left'));
      ws[`C${r}`] = cell(b.juridico, st('right', false, INDIGO), undefined, BS_FMT);
      ws[`D${r}`] = cell(b.personal, st('right', false, SKY), undefined, BS_FMT);
      ws[`E${r}`] = cell(b.total, st('right', true, b.total < 0 ? ROSE : '0F172A'), `C${r}+D${r}`, BS_FMT);
      ws[`F${r}`] = cell('', st('right'));
      merges.push(
        { s: { r: r - 1, c: 0 }, e: { r: r - 1, c: 1 } },
        { s: { r: r - 1, c: 4 }, e: { r: r - 1, c: 5 } }
      );
    });

    const totSt = (align: 'left' | 'right'): ExcelCellStyle => ({
      fill: { fgColor: { rgb: 'E2E8F0' } },
      font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: '0F172A' } },
      alignment: { horizontal: align, vertical: 'center' },
      border: B_DARK,
    });
    ws[`A${mktTotalRow}`] = cell('TOTAL GENERAL', totSt('left'));
    ws[`B${mktTotalRow}`] = cell('', totSt('left'));
    ws[`C${mktTotalRow}`] = cell(grandJur, totSt('right'), `SUM(C${mktStartRow}:C${mktEndRow})`, BS_FMT);
    ws[`D${mktTotalRow}`] = cell(grandPer, totSt('right'), `SUM(D${mktStartRow}:D${mktEndRow})`, BS_FMT);
    ws[`E${mktTotalRow}`] = cell(grandTotal, totSt('right'), `SUM(E${mktStartRow}:E${mktEndRow})`, BS_FMT);
    ws[`F${mktTotalRow}`] = cell('', totSt('right'));
    merges.push(
      { s: { r: mktTotalRow - 1, c: 0 }, e: { r: mktTotalRow - 1, c: 1 } },
      { s: { r: mktTotalRow - 1, c: 4 }, e: { r: mktTotalRow - 1, c: 5 } }
    );
  }

  // Cuadro 2: Resumen compacto Entradas vs Gastos/Salidas
  const movSecRow = mktTotalRow + 2;
  ws[`A${movSecRow}`] = cell('  2. DESGLOSE DE ENTRADAS Y GASTOS / SALIDAS', secHdr);
  for (let c = 1; c <= 5; c += 1) ws[`${String.fromCharCode(65 + c)}${movSecRow}`] = cell('', secHdr);
  merges.push({ s: { r: movSecRow - 1, c: 0 }, e: { r: movSecRow - 1, c: 5 } });

  const flowRow = movSecRow + 1;
  ws[`A${flowRow}`] = cell('Total Entradas (+)', {
    fill: { fgColor: { rgb: EMERALD_LIGHT } },
    font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: EMERALD } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: B_ALL,
  });
  ws[`B${flowRow}`] = cell(totalEntradas, {
    fill: { fgColor: { rgb: EMERALD_LIGHT } },
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: EMERALD } },
    alignment: { horizontal: 'right', vertical: 'center' },
    border: B_ALL,
  }, undefined, BS_FMT);
  ws[`C${flowRow}`] = cell('Total Gastos / Salidas (−)', {
    fill: { fgColor: { rgb: ROSE_LIGHT } },
    font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: ROSE } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: B_ALL,
  });
  ws[`D${flowRow}`] = cell(totalSalidas, {
    fill: { fgColor: { rgb: ROSE_LIGHT } },
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: ROSE } },
    alignment: { horizontal: 'right', vertical: 'center' },
    border: B_ALL,
  }, undefined, BS_FMT);
  ws[`E${flowRow}`] = cell('Balance Neto', {
    fill: { fgColor: { rgb: 'F1F5F9' } },
    font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: NAVY } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: B_ALL,
  });
  ws[`F${flowRow}`] = cell(grandTotal, {
    fill: { fgColor: { rgb: 'F1F5F9' } },
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: grandTotal < 0 ? ROSE : '0F172A' } },
    alignment: { horizontal: 'right', vertical: 'center' },
    border: B_ALL,
  }, `B${flowRow}-D${flowRow}`, BS_FMT);

  // Tabla compacta de últimos movimientos (máx 40 para mantener captura limpia)
  const listHdrRow = flowRow + 2;
  ws[`A${listHdrRow}`] = cell('Fecha', tblHdr('left'));
  ws[`B${listHdrRow}`] = cell('Mercado / Motivo', tblHdr('left'));
  ws[`C${listHdrRow}`] = cell('Tipo', tblHdr('center'));
  ws[`D${listHdrRow}`] = cell('Jurídico', tblHdr('right'));
  ws[`E${listHdrRow}`] = cell('Personal', tblHdr('right'));
  ws[`F${listHdrRow}`] = cell('Total (Bs.)', tblHdr('right'));

  const sortedMovs = [...movements]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40);

  let lastRow = listHdrRow;
  if (sortedMovs.length === 0) {
    lastRow = listHdrRow + 1;
    ws[`A${lastRow}`] = cell('Sin movimientos registrados', {
      font: { name: 'Calibri', sz: 9, italic: true, color: { rgb: '64748B' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: B_ALL,
    });
    for (let c = 1; c <= 5; c += 1) ws[`${String.fromCharCode(65 + c)}${lastRow}`] = cell('', { border: B_ALL });
    merges.push({ s: { r: lastRow - 1, c: 0 }, e: { r: lastRow - 1, c: 5 } });
  } else {
    sortedMovs.forEach((mv, idx) => {
      const r = listHdrRow + 1 + idx;
      lastRow = r;
      const isAdd = mv.type === 'add';
      const bg = idx % 2 === 1 ? ZEBRA : 'FFFFFF';
      const badgeBg = isAdd ? EMERALD_LIGHT : ROSE_LIGHT;
      const badgeFg = isAdd ? EMERALD : ROSE;
      const { juridico, personal, total } = getMovementSplit(mv);
      const sign = isAdd ? 1 : -1;
      const mktName = marketNameById.get(mv.marketId) || 'Mercado';

      ws[`A${r}`] = cell(fmtShortDate(mv.createdAt), {
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Calibri', sz: 8.5, color: { rgb: '475569' } },
        alignment: { horizontal: 'left', vertical: 'center' },
        border: B_ALL,
      });
      ws[`B${r}`] = cell(`${mktName} — ${mv.reason}`, {
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Calibri', sz: 8.5, bold: true, color: { rgb: '1E293B' } },
        alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
        border: B_ALL,
      });
      ws[`C${r}`] = cell(isAdd ? 'ENTRADA' : 'GASTO', {
        fill: { fgColor: { rgb: badgeBg } },
        font: { name: 'Calibri', sz: 8, bold: true, color: { rgb: badgeFg } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: B_ALL,
      });
      ws[`D${r}`] = cell(sign * juridico, {
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Calibri', sz: 8.5, color: { rgb: juridico > 0 ? badgeFg : '94A3B8' } },
        alignment: { horizontal: 'right', vertical: 'center' },
        border: B_ALL,
      }, undefined, BS_FMT);
      ws[`E${r}`] = cell(sign * personal, {
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Calibri', sz: 8.5, color: { rgb: personal > 0 ? badgeFg : '94A3B8' } },
        alignment: { horizontal: 'right', vertical: 'center' },
        border: B_ALL,
      }, undefined, BS_FMT);
      ws[`F${r}`] = cell(sign * total, {
        fill: { fgColor: { rgb: bg } },
        font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: badgeFg } },
        alignment: { horizontal: 'right', vertical: 'center' },
        border: B_ALL,
      }, `D${r}+E${r}`, BS_FMT);
    });
  }

  ws['!ref'] = `A1:F${lastRow}`;
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 15 },
    { wch: 30 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 16 },
  ];
  ws['!rows'] = [
    { hpt: 24 },
    { hpt: 17 },
    { hpt: 6 },
    { hpt: 18 },
    { hpt: 24 },
    { hpt: 8 },
    { hpt: 19 },
    { hpt: 19 },
  ];
  ws['!pageSetup'] = { fitToWidth: 1, fitToHeight: 0, orientation: 'portrait' };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws as WorkSheet, 'Control Efectivo');
  const fileName = `Control_Efectivo_${getTodayISO()}.xlsx`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: 'Control de Efectivo (Excel)',
      text: 'Resumen compacto de efectivo en Bs.',
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });
    return { fileName, mode: 'native' };
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, mode: 'web' };
}
