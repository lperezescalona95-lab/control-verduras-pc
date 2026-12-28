import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Movement } from '../types';
import { formatCost, formatDateDisplay, formatQuantity } from './storage';

export type HistoryFilter = 'todos' | 'recepcion' | 'timote' | 'valencia' | 'merma';

const FILTER_LABELS: Record<HistoryFilter, string> = {
  todos: 'Todos los movimientos',
  recepcion: 'Todas las recepciones',
  timote: 'Recepción - Timote',
  valencia: 'Recepción - Valencia',
  merma: 'Solo Merma',
};

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export async function exportHistoryToPdf(
  movements: Movement[],
  startDate: string,
  endDate: string,
  filter: HistoryFilter
): Promise<{ fileName: string; count: number; mode: 'native' | 'web' }> {
  const sorted = [...movements].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.createdAt.localeCompare(b.createdAt);
  });

  // A4 Landscape (297mm x 210mm) para mostrar cómodamente las 9 columnas incluyendo Usuario
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(21, 128, 61);
  doc.rect(0, 0, 297, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('HISTORIAL DE CARGAS Y MERMAS', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `MINI SISTEMA · Control Verduras  |  Rango: ${formatDateDisplay(startDate)} al ${formatDateDisplay(endDate)}`,
    14,
    18
  );
  doc.text(`Filtro: ${FILTER_LABELS[filter]}  |  Registros: ${sorted.length}`, 14, 23);

  const totalRecepCount = sorted.filter((m) => m.type === 'recepcion').length;
  const totalMermaCount = sorted.filter((m) => m.type === 'merma').length;
  const totalR = sorted
    .filter((m) => m.type === 'recepcion')
    .reduce((sum, m) => sum + m.quantity, 0);
  const totalP = sorted
    .filter((m) => m.type === 'recepcion' && m.supplier === 'timote')
    .reduce((sum, m) => sum + (m.billedQuantity ?? 0), 0);
  const totalMerma = sorted
    .filter((m) => m.type === 'merma')
    .reduce((sum, m) => sum + m.quantity, 0);

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Resumen:  Recepciones: ${totalRecepCount} (Físico R: ${formatQuantity(totalR)}${
      totalP > 0 ? ` / Factura P: ${formatQuantity(totalP)}` : ''
    })   |   Mermas: ${totalMermaCount} (Total: ${formatQuantity(totalMerma)})`,
    14,
    33
  );

  const tableBody = sorted.map((m) => {
    const isMerma = m.type === 'merma';
    const typeLabel = isMerma
      ? 'Merma'
      : m.supplier === 'timote'
        ? 'Recep. Timote'
        : 'Recep. Valencia';
    const unitLabel = m.unit === 'Unid' ? 'UND' : m.unit;

    return [
      `${formatDateDisplay(m.date)}\n${formatTime(m.createdAt)}`,
      typeLabel,
      m.productName,
      !isMerma ? `${formatQuantity(m.quantity)} ${unitLabel}` : '—',
      !isMerma && m.supplier === 'timote' && m.billedQuantity !== undefined
        ? `${formatQuantity(m.billedQuantity)} ${unitLabel}`
        : '—',
      isMerma ? `${formatQuantity(m.quantity)} ${unitLabel}` : '—',
      m.cost !== undefined ? formatCost(m.cost) : '—',
      m.createdBy ?? '—',
      m.note ?? '',
    ];
  });

  autoTable(doc, {
    startY: 37,
    head: [
      [
        'Fecha',
        'Tipo / Prov.',
        'Producto',
        'Físico (R)',
        'Factura (P)',
        'Merma',
        'Costo',
        'Usuario',
        'Nota',
      ],
    ],
    body: tableBody,
    styles: {
      fontSize: 8.5,
      cellPadding: 2.3,
      valign: 'middle',
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 118, 110],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 25 },
      1: { cellWidth: 28 },
      2: { cellWidth: 46, fontStyle: 'bold' },
      3: { cellWidth: 23, halign: 'right' },
      4: { cellWidth: 23, halign: 'right' },
      5: { cellWidth: 21, halign: 'right' },
      6: { cellWidth: 19, halign: 'right' },
      7: { cellWidth: 28 },
      8: { cellWidth: 'auto' },
    },
    didDrawPage: (data) => {
      const pageCount = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `Generado el ${new Date().toLocaleDateString('es-VE')} — Página ${data.pageNumber} de ${pageCount}`,
        14,
        202
      );
    },
  });

  const fileName = `Historial_Verduras_${startDate}_al_${endDate}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });

    await Share.share({
      title: 'Historial de Cargas y Mermas (PDF)',
      text: `Historial del ${formatDateDisplay(startDate)} al ${formatDateDisplay(endDate)}`,
      url: written.uri,
      dialogTitle: 'Guardar o compartir PDF',
    });

    return { fileName, count: sorted.length, mode: 'native' };
  }

  doc.save(fileName);
  return { fileName, count: sorted.length, mode: 'web' };
}
