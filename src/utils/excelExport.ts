import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Movement, Supplier, UnitType } from '../types';
import { formatDateDisplay, normalizeText } from './storage';

export interface InventoryExportRow {
  productId: string;
  productName: string;
  unit: UnitType;
  merma: number;
  kilosP: number; // Factura (solo Timote)
  kilosR: number; // Físico recibido (Timote y Valencia)
  receptionCount: number;
  mermaCount: number;
}

/**
 * Construye el resumen sumado por producto para un proveedor (TIMOTE o VALENCIA)
 * en un rango de fechas.
 * - Recepción: solo las cargas del proveedor seleccionado en ese rango.
 * - Merma: merma general del producto en ese rango de fechas.
 * - Solo incluye productos que llegaron (tuvieron recepción) en ese rango.
 */
export function buildSupplierInventoryRows(
  allMovements: Movement[],
  supplier: Supplier,
  startDate: string,
  endDate: string
): InventoryExportRow[] {
  const inRange = allMovements.filter(
    (m) => m.date >= startDate && m.date <= endDate
  );

  const map = new Map<string, InventoryExportRow>();

  for (const m of inRange) {
    if (m.type !== 'recepcion') continue;
    if (m.supplier !== supplier) continue;

    const key = normalizeText(m.productName);
    const existing = map.get(key) ?? {
      productId: m.productId,
      productName: m.productName,
      unit: m.unit,
      merma: 0,
      kilosP: 0,
      kilosR: 0,
      receptionCount: 0,
      mermaCount: 0,
    };

    existing.kilosR += m.quantity;
    if (supplier === 'timote') {
      existing.kilosP += m.billedQuantity ?? 0;
    }
    existing.receptionCount += 1;
    map.set(key, existing);
  }

  for (const m of inRange) {
    if (m.type !== 'merma') continue;
    const key = normalizeText(m.productName);
    const existing = map.get(key);
    if (!existing) continue;

    existing.merma += m.quantity;
    existing.mermaCount += 1;
  }

  return Array.from(map.values()).sort((a, b) =>
    a.productName.localeCompare(b.productName, 'es')
  );
}

function formatExcelProductName(name: string, unit: UnitType): string {
  const upperName = name.toUpperCase();
  const unitSuffix = unit === 'Unid' ? 'UND' : unit.toUpperCase();
  if (upperName.endsWith(` ${unitSuffix}`)) return upperName;
  return `${upperName} ${unitSuffix}`;
}

/**
 * Crea el libro Excel con la estructura exacta de la hoja TIMOTE o VALENCIA
 * e incluye las fórmulas reales de Excel en C, J, K y en la fila de totales.
 * Nota: Nunca incluye el usuario (createdBy) en el Excel.
 */
export function createSupplierWorkbook(
  allMovements: Movement[],
  supplier: Supplier,
  startDate: string,
  endDate: string
): { wb: XLSX.WorkBook; fileName: string; rowCount: number } {
  const rows = buildSupplierInventoryRows(allMovements, supplier, startDate, endDate);
  const sheetTitle = supplier === 'timote' ? 'TIMOTE' : 'VALENCIA';
  const dateRangeLabel = `${formatDateDisplay(startDate)} AL ${formatDateDisplay(endDate)}`;

  const wb = XLSX.utils.book_new();

  const headerRow =
    supplier === 'timote'
      ? [
          'UTILIDAD %',
          'COSTO',
          'VENTA $',
          'VERDURAS,FRUTAS Y HORTALIZAS',
          'RESTANTE CAVA',
          'MERMA',
          'KILOS P',
          'KILOS R',
          'VENTA KG',
          'TOTAL KG',
          'T. VENTA $',
        ]
      : [
          'UTIL. %',
          'COSTO',
          'VENTA $',
          'VERDURAS,FRUTAS Y HORTALIZAS',
          'REST. CAVA',
          'MERMA',
          'KILOS P',
          'KILOS R',
          'VENTA KG',
          'TOTAL KG',
          'T. VENTA $',
        ];

  const aoa: (string | number)[][] = [
    ['', '', '', sheetTitle, '', dateRangeLabel],
    headerRow,
    ...rows.map((r) => [
      '', // A: UTIL. % (manual)
      '', // B: COSTO (manual)
      '', // C: VENTA $ (fórmula abajo)
      formatExcelProductName(r.productName, r.unit), // D: Producto
      '', // E: REST. CAVA (manual)
      Number(r.merma.toFixed(2)), // F: MERMA
      supplier === 'timote' ? Number(r.kilosP.toFixed(2)) : '', // G: KILOS P (solo Timote)
      Number(r.kilosR.toFixed(2)), // H: KILOS R (ambos)
      '', // I: VENTA KG (manual)
      '', // J: TOTAL KG (fórmula abajo)
      '', // K: T. VENTA $ (fórmula abajo)
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Asignar fórmulas reales por cada fila de producto (SheetJS requiere propiedad `v` para serializar la celda con fórmula)
  for (let i = 0; i < rows.length; i += 1) {
    const rowData = rows[i];
    const r = i + 3; // Fila 1 = título, Fila 2 = encabezados, Fila 3+ = productos
    const initialTotalKg = Number((rowData.kilosR - rowData.merma).toFixed(2));
    ws[`C${r}`] = { t: 'n', v: 0, f: `B${r}*(1+A${r})`, z: '0.00' };
    ws[`J${r}`] = { t: 'n', v: initialTotalKg, f: `E${r}+H${r}-F${r}-I${r}`, z: '0.00' };
    ws[`K${r}`] = { t: 'n', v: 0, f: `C${r}*I${r}`, z: '0.00' };
  }

  // Fila de totales al final de la hoja
  if (rows.length > 0) {
    const lastRow = rows.length + 2;
    const labelRow = lastRow + 1;
    const valRow = lastRow + 2;

    ws[`B${labelRow}`] = { t: 's', v: 'TOTAL COSTO' };
    ws[`E${labelRow}`] = { t: 's', v: 'TOTAL $ CAVA' };
    ws[`K${labelRow}`] = { t: 's', v: 'TOTAL VENTA $' };

    ws[`B${valRow}`] = {
      t: 'n',
      v: 0,
      f:
        supplier === 'timote'
          ? `SUMPRODUCT(B3:B${lastRow},G3:G${lastRow})`
          : `SUMPRODUCT(B3:B${lastRow},H3:H${lastRow})`,
      z: '0.00',
    };
    ws[`E${valRow}`] = {
      t: 'n',
      v: 0,
      f: `SUMPRODUCT(C3:C${lastRow},E3:E${lastRow})`,
      z: '0.00',
    };
    ws[`K${valRow}`] = {
      t: 'n',
      v: 0,
      f: `SUM(K3:K${lastRow})`,
      z: '0.00',
    };

    ws['!ref'] = `A1:K${valRow}`;
  } else {
    ws['!ref'] = 'A1:K2';
  }

  ws['!cols'] = [
    { wch: 11 }, // UTIL %
    { wch: 10 }, // COSTO
    { wch: 11 }, // VENTA $
    { wch: 30 }, // VERDURAS, FRUTAS Y HORTALIZAS
    { wch: 14 }, // REST. CAVA
    { wch: 11 }, // MERMA
    { wch: 11 }, // KILOS P
    { wch: 11 }, // KILOS R
    { wch: 12 }, // VENTA KG
    { wch: 12 }, // TOTAL KG
    { wch: 13 }, // T. VENTA $
  ];

  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);

  const fileName = `Inventario_${sheetTitle}_${startDate}_al_${endDate}.xlsx`;
  return { wb, fileName, rowCount: rows.length };
}

export async function exportSupplierInventoryToExcel(
  allMovements: Movement[],
  supplier: Supplier,
  startDate: string,
  endDate: string
): Promise<{ fileName: string; rowCount: number; mode: 'native' | 'web' }> {
  const { wb, fileName, rowCount } = createSupplierWorkbook(
    allMovements,
    supplier,
    startDate,
    endDate
  );

  if (Capacitor.isNativePlatform()) {
    const base64Data = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });

    const dateRangeLabel = `${formatDateDisplay(startDate)} AL ${formatDateDisplay(endDate)}`;
    const sheetTitle = supplier === 'timote' ? 'TIMOTE' : 'VALENCIA';
    await Share.share({
      title: `Inventario ${sheetTitle}`,
      text: `Inventario ${sheetTitle} del ${dateRangeLabel}`,
      url: written.uri,
      dialogTitle: 'Guardar o compartir Excel',
    });

    return { fileName, rowCount, mode: 'native' };
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, rowCount, mode: 'web' };
}
