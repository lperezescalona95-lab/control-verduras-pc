import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { PriceComparisonItem, PriceComparisonList } from '../types';
import { formatDateDisplay, getTodayISO } from './storage';

function slugifyFileName(str: string): string {
  return String(str || 'comparacion')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'comparacion';
}

function getShortMarketLabel(ourMarketName: string): string {
  const clean = (ourMarketName || 'Nuestro Mercado').trim();
  const stripped = clean.replace(/^automercado\s+/i, '').trim();
  return `Precio ${stripped || clean}`;
}

function formatMoney(value: number): string {
  return `$${Number(value || 0).toFixed(2)}`;
}

function isItemRed(item: PriceComparisonItem): boolean {
  return item.competitorPrice > 0 && item.ourPrice > item.competitorPrice + 0.0001;
}

function drawUpTriangle(doc: jsPDF, cx: number, cy: number, size: number): void {
  const halfW = size / 2;
  const h = size * 0.85;
  doc.setFillColor(185, 28, 28);
  doc.triangle(cx, cy - h / 2, cx - halfW, cy + h / 2, cx + halfW, cy + h / 2, 'F');
}

export async function exportComparisonToPdf(
  list: PriceComparisonList,
  options?: { onlyRed?: boolean }
): Promise<{ fileName: string; count: number; redCount: number; mode: 'native' | 'web' }> {
  const allItems = list.items || [];
  const totalCount = allItems.length;
  const redCount = allItems.filter(isItemRed).length;
  const items = options?.onlyRed ? allItems.filter(isItemRed) : allItems;

  const ourMarketUpper = (list.ourMarketName || 'AUTOMERCADO EUROPA').trim().toUpperCase();
  const titleUpper = (list.title || 'COMPARACION GENERAL').trim().toUpperCase();
  const competitorUpper = (list.competitorName || 'PRECIO COMPETENCIA').trim().toUpperCase();
  const ourLabel = getShortMarketLabel(list.ourMarketName || 'Automercado Europa');
  const todayISO = getTodayISO();

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const marginX = 12;

  // Titulo centrado azul marino
  doc.setTextColor(30, 58, 95);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`COMPARADOR DE PRECIOS - ${ourMarketUpper} ${titleUpper}`, pageWidth / 2, 16, {
    align: 'center',
    maxWidth: pageWidth - marginX * 2,
  });

  // Nota explicativa
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(
    `Nota: La columna 'Utilidad' se calcula automáticamente (${ourLabel} - Costo). Fecha: ${formatDateDisplay(todayISO)}.`,
    pageWidth / 2,
    22,
    { align: 'center', maxWidth: pageWidth - marginX * 2 }
  );

  // Alerta de rojos con triangulo vectorial (evita glyph invalido en Helvetica)
  const alertText = options?.onlyRed
    ? `En rojo: ${ourLabel} está por encima de ${competitorUpper} (${redCount} de ${totalCount} productos) — Vista filtrada: solo productos en rojo`
    : `En rojo: ${ourLabel} está por encima de ${competitorUpper} (${redCount} de ${totalCount} productos)`;

  doc.setTextColor(185, 28, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const textWidth = doc.getTextWidth(alertText);
  const triSize = 2.6;
  const gap = 1.6;
  const blockStartX = Math.max(marginX, (pageWidth - (triSize + gap + textWidth)) / 2);
  drawUpTriangle(doc, blockStartX + triSize / 2, 27.1, triSize);
  doc.text(alertText, blockStartX + triSize + gap, 28);

  const rowFlags = items.map(isItemRed);

  const tableBody = items.map((item) => {
    const hasCost = Number.isFinite(item.cost) && item.cost > 0;
    const utility = hasCost ? item.ourPrice - item.cost : 0;
    const marginPct = hasCost ? (utility / item.cost) * 100 : 0;
    return [
      item.name,
      formatMoney(item.ourPrice),
      hasCost ? formatMoney(item.cost) : '',
      hasCost ? formatMoney(utility) : '',
      hasCost ? `${marginPct.toFixed(1)}%` : '',
      item.competitorPrice > 0 ? formatMoney(item.competitorPrice) : '',
    ];
  });

  autoTable(doc, {
    startY: 32,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      [
        'Producto / Descripción',
        `${ourLabel}\n($)`,
        'Costo ($)',
        'Utilidad ($)',
        '% Margen',
        competitorUpper,
      ],
    ],
    body: tableBody,
    styles: {
      fontSize: 7.8,
      cellPadding: { top: 1.7, bottom: 1.7, left: 2.2, right: 2.2 },
      valign: 'middle',
      lineColor: [203, 213, 225],
      lineWidth: 0.15,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
      valign: 'middle',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 74, halign: 'left' },
      1: { cellWidth: 24, halign: 'right', cellPadding: { top: 1.7, bottom: 1.7, left: 5.5, right: 2.2 } },
      2: { cellWidth: 21, halign: 'right' },
      3: { cellWidth: 21, halign: 'right' },
      4: { cellWidth: 18, halign: 'right' },
      5: { cellWidth: 28, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index === 0) {
        data.cell.styles.halign = 'left';
      }
      if (data.section === 'body' && rowFlags[data.row.index]) {
        data.cell.styles.fillColor = [254, 226, 226];
        if (data.column.index === 0 || data.column.index === 1) {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 1 && rowFlags[data.row.index]) {
        const cx = data.cell.x + 3.1;
        const cy = data.cell.y + data.cell.height / 2;
        drawUpTriangle(doc, cx, cy, 2.2);
      }
    },
  });

  // Paginacion exacta "Pagina X de Y"
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${p} de ${pageCount}`, pageWidth / 2, 290, { align: 'center' });
  }

  const suffix = options?.onlyRed ? '_SoloRojos' : '';
  const fileName = `Comparador_${slugifyFileName(list.title)}${suffix}_${todayISO}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `Comparador de Precios - ${list.title}`,
      text: `${ourLabel} vs ${competitorUpper} (${redCount} de ${totalCount} en rojo)`,
      url: written.uri,
      dialogTitle: 'Guardar o compartir PDF',
    });
    return { fileName, count: items.length, redCount, mode: 'native' };
  }

  doc.save(fileName);
  return { fileName, count: items.length, redCount, mode: 'web' };
}

function setCell(
  ws: XLSX.WorkSheet,
  addr: string,
  cell: XLSX.CellObject
): void {
  ws[addr] = cell;
}

export async function exportComparisonToExcel(
  list: PriceComparisonList,
  options?: { onlyRed?: boolean }
): Promise<{ fileName: string; count: number; mode: 'native' | 'web' }> {
  const allItems = list.items || [];
  const items = options?.onlyRed ? allItems.filter(isItemRed) : allItems;
  const todayISO = getTodayISO();
  const ourLabel = getShortMarketLabel(list.ourMarketName || 'Automercado Europa');
  const competitorUpper = (list.competitorName || 'PRECIO COMPETENCIA').trim().toUpperCase();

  const ws: XLSX.WorkSheet = {};

  // Fila 1: Titulo
  setCell(ws, 'A1', {
    t: 's',
    v: `COMPARADOR DE PRECIOS - ${(list.ourMarketName || 'AUTOMERCADO EUROPA').toUpperCase()} ${(list.title || '').toUpperCase()}`,
  });
  setCell(ws, 'F1', {
    t: 's',
    v: `Fecha: ${formatDateDisplay(todayISO)}`,
  });

  // Fila 2: Encabezados
  const headers = [
    'Producto / Descripción',
    `${ourLabel} ($)`,
    'Costo ($)',
    'Utilidad ($)',
    '% Margen',
    competitorUpper,
    'Diferencia ($)',
    'Estado',
  ];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  headers.forEach((h, idx) => {
    setCell(ws, `${cols[idx]}2`, { t: 's', v: h });
  });

  items.forEach((item, idx) => {
    const r = idx + 3;
    const ourPrice = Number(item.ourPrice) || 0;
    const hasCost = Number.isFinite(item.cost) && item.cost > 0;
    const costVal = hasCost ? Number(item.cost) : 0;
    const utilVal = hasCost ? Number((ourPrice - costVal).toFixed(2)) : 0;
    const marginVal = hasCost ? Number(((ourPrice - costVal) / costVal).toFixed(4)) : 0;
    const hasComp = Number.isFinite(item.competitorPrice) && item.competitorPrice > 0;
    const compVal = hasComp ? Number(item.competitorPrice) : 0;
    const diffVal = hasComp ? Number((ourPrice - compVal).toFixed(2)) : 0;
    const statusText = !hasComp
      ? 'Sin referencia'
      : ourPrice > compVal + 0.0001
        ? 'Más caro'
        : ourPrice < compVal - 0.0001
          ? 'Más barato'
          : 'Igual';

    setCell(ws, `A${r}`, { t: 's', v: item.name });
    setCell(ws, `B${r}`, { t: 'n', v: ourPrice, z: '"$"#,##0.00' });
    setCell(ws, `C${r}`, hasCost ? { t: 'n', v: costVal, z: '"$"#,##0.00' } : { t: 'z', v: undefined });
    setCell(
      ws,
      `D${r}`,
      hasCost
        ? { t: 'n', f: `B${r}-C${r}`, v: utilVal, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined }
    );
    setCell(
      ws,
      `E${r}`,
      hasCost
        ? { t: 'n', f: `IF(C${r}>0,(B${r}-C${r})/C${r},0)`, v: marginVal, z: '0.0%' }
        : { t: 'z', v: undefined }
    );
    setCell(ws, `F${r}`, hasComp ? { t: 'n', v: compVal, z: '"$"#,##0.00' } : { t: 'z', v: undefined });
    setCell(
      ws,
      `G${r}`,
      hasComp
        ? { t: 'n', f: `B${r}-F${r}`, v: diffVal, z: '"$"#,##0.00' }
        : { t: 'z', v: undefined }
    );
    setCell(ws, `H${r}`, { t: 's', v: statusText });
  });

  const lastRow = Math.max(2, items.length + 2);
  ws['!ref'] = `A1:H${lastRow}`;
  ws['!cols'] = [
    { wch: 42 },
    { wch: 16 },
    { wch: 13 },
    { wch: 13 },
    { wch: 12 },
    { wch: 22 },
    { wch: 14 },
    { wch: 15 },
  ];

  const wb = XLSX.utils.book_new();
  const sheetName = (list.title || 'Comparacion').slice(0, 31).replace(/[\\/?*[\]:]/g, ' ');
  XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Comparacion');

  const suffix = options?.onlyRed ? '_SoloRojos' : '';
  const fileName = `Comparador_${slugifyFileName(list.title)}${suffix}_${todayISO}.xlsx`;

  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `Comparador de Precios - ${list.title}`,
      text: `${ourLabel} vs ${competitorUpper}`,
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });
    return { fileName, count: items.length, mode: 'native' };
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, count: items.length, mode: 'web' };
}
