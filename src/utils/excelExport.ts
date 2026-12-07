import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { CostRecord, Movement, Product, Supplier, UnitType } from '../types';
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
  utilityPercent?: number;
  cost?: number;
  restCava: number;
  salePrice: number;
}

export interface WorkbookBuildOptions {
  products?: Product[];
  costHistory?: CostRecord[];
  cavaMap?: Record<string, number>;
}

function resolveLatestCostForSupplier(
  costHistory: CostRecord[],
  productId: string,
  productIdsByName: Set<string>,
  supplier: Supplier,
  fallbackReceptionCost?: number
): number | undefined {
  const matchesProduct = (c: CostRecord) =>
    c.productId === productId || productIdsByName.has(c.productId);

  const matching = costHistory
    .filter(matchesProduct)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  const supplierSpecific = matching.find((c) => c.supplier === supplier);
  if (supplierSpecific) return supplierSpecific.cost;

  if (matching.length > 0) return matching[0].cost;

  return fallbackReceptionCost;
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
  endDate: string,
  products: Product[] = [],
  costHistory: CostRecord[] = [],
  cavaMap: Record<string, number> = {}
): InventoryExportRow[] {
  const inRange = allMovements.filter(
    (m) => m.date >= startDate && m.date <= endDate
  );

  const productsById = new Map<string, Product>();
  const productsByName = new Map<string, Product>();
  const productIdsByName = new Map<string, Set<string>>();

  for (const p of products) {
    productsById.set(p.id, p);
    const norm = normalizeText(p.name);
    productsByName.set(norm, p);
    const set = productIdsByName.get(norm) ?? new Set<string>();
    set.add(p.id);
    productIdsByName.set(norm, set);
  }

  const map = new Map<
    string,
    {
      row: InventoryExportRow;
      latestRecDate: string;
      latestRecCreatedAt: string;
      latestRecCost?: number;
    }
  >();

  for (const m of inRange) {
    if (m.type !== 'recepcion') continue;
    if (m.supplier !== supplier) continue;

    const key = normalizeText(m.productName);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        row: {
          productId: m.productId,
          productName: m.productName,
          unit: m.unit,
          merma: 0,
          kilosP: 0,
          kilosR: 0,
          receptionCount: 0,
          mermaCount: 0,
          restCava: 0,
          salePrice: 0,
        },
        latestRecDate: '',
        latestRecCreatedAt: '',
        latestRecCost: undefined,
      };
      map.set(key, entry);
    }

    entry.row.kilosR += m.quantity;
    if (supplier === 'timote') {
      entry.row.kilosP += m.billedQuantity ?? 0;
    }
    entry.row.receptionCount += 1;

    if (
      m.cost !== undefined &&
      (m.date > entry.latestRecDate ||
        (m.date === entry.latestRecDate && m.createdAt > entry.latestRecCreatedAt))
    ) {
      entry.latestRecDate = m.date;
      entry.latestRecCreatedAt = m.createdAt;
      entry.latestRecCost = m.cost;
    }
  }

  for (const m of inRange) {
    if (m.type !== 'merma') continue;
    const key = normalizeText(m.productName);
    const entry = map.get(key);
    if (!entry) continue;

    entry.row.merma += m.quantity;
    entry.row.mermaCount += 1;
  }

  const rows: InventoryExportRow[] = [];
  for (const [key, entry] of map.entries()) {
    const r = entry.row;
    const product = productsById.get(r.productId) ?? productsByName.get(key);
    const utilityPercent = product?.utilityPercent;
    const idsForName = productIdsByName.get(key) ?? new Set<string>([r.productId]);
    const cost = resolveLatestCostForSupplier(
      costHistory,
      r.productId,
      idsForName,
      supplier,
      entry.latestRecCost
    );

    const rawCava = cavaMap[r.productId] ?? cavaMap[key] ?? 0;
    const restCava = Number.isFinite(rawCava) && rawCava >= 0 ? Number(rawCava.toFixed(2)) : 0;

    const salePrice =
      cost !== undefined ? Number((cost * (1 + (utilityPercent ?? 0) / 100)).toFixed(4)) : 0;

    rows.push({
      ...r,
      utilityPercent,
      cost,
      restCava,
      salePrice,
    });
  }

  return rows.sort((a, b) => a.productName.localeCompare(b.productName, 'es'));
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
 * Las celdas vacías se escriben como `null` (nunca `""`) para evitar errores #¡VALOR!.
 */
export function createSupplierWorkbook(
  allMovements: Movement[],
  supplier: Supplier,
  startDate: string,
  endDate: string,
  options: WorkbookBuildOptions = {}
): { wb: XLSX.WorkBook; fileName: string; rowCount: number } {
  const { products = [], costHistory = [], cavaMap = {} } = options;
  const rows = buildSupplierInventoryRows(
    allMovements,
    supplier,
    startDate,
    endDate,
    products,
    costHistory,
    cavaMap
  );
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

  const aoa: (string | number | null)[][] = [
    [null, null, null, sheetTitle, null, dateRangeLabel],
    headerRow,
    ...rows.map((r) => [
      r.utilityPercent !== undefined ? Number((r.utilityPercent / 100).toFixed(4)) : null, // A: UTIL. %
      r.cost !== undefined ? Number(r.cost.toFixed(2)) : null, // B: COSTO
      null, // C: VENTA $ (fórmula abajo)
      formatExcelProductName(r.productName, r.unit), // D: Producto
      Number(r.restCava.toFixed(2)), // E: REST. CAVA (0 si no se cargó)
      Number(r.merma.toFixed(2)), // F: MERMA
      supplier === 'timote' ? Number(r.kilosP.toFixed(2)) : null, // G: KILOS P (solo Timote)
      Number(r.kilosR.toFixed(2)), // H: KILOS R (ambos)
      null, // I: VENTA KG (manual en blanco real)
      null, // J: TOTAL KG (fórmula abajo)
      null, // K: T. VENTA $ (fórmula abajo)
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  let totalCostoVal = 0;
  let totalCavaVal = 0;

  // Asignar formatos y fórmulas reales por cada fila de producto
  for (let i = 0; i < rows.length; i += 1) {
    const rowData = rows[i];
    const r = i + 3; // Fila 1 = título, Fila 2 = encabezados, Fila 3+ = productos

    if (rowData.utilityPercent !== undefined && ws[`A${r}`]) {
      ws[`A${r}`].z = Number.isInteger(rowData.utilityPercent) ? '0%' : '0.00%';
    }
    if (rowData.cost !== undefined && ws[`B${r}`]) {
      ws[`B${r}`].z = '0.00';
    }

    const utilDecimal = rowData.utilityPercent !== undefined ? rowData.utilityPercent / 100 : 0;
    const costNum = rowData.cost !== undefined ? Number(rowData.cost.toFixed(2)) : 0;
    const ventaVal = Number((costNum * (1 + utilDecimal)).toFixed(4));
    const totalKgVal = Number((rowData.restCava + rowData.kilosR - rowData.merma).toFixed(2));

    const costQty = supplier === 'timote' ? rowData.kilosP : rowData.kilosR;
    totalCostoVal += costNum * costQty;
    totalCavaVal += ventaVal * rowData.restCava;

    ws[`C${r}`] = { t: 'n', v: ventaVal, f: `B${r}*(1+A${r})`, z: '0.00' };
    ws[`J${r}`] = { t: 'n', v: totalKgVal, f: `E${r}+H${r}-F${r}-I${r}`, z: '0.00' };
    ws[`K${r}`] = { t: 'n', v: 0, f: `C${r}*I${r}`, z: '0.00' };
  }

  // Fila de totales al final de la hoja
  if (rows.length > 0) {
    const lastRow = rows.length + 2;
    const labelRow = lastRow + 1;
    const valRow = lastRow + 2;

    ws[`B${labelRow}`] = { t: 's', v: 'TOTAL COSTO' };
    ws[`E${labelRow}`] = { t: 's', v: 'TOTAL $ CAVA' };
    ws[`K${labelRow}`] = { t: 's', v: 'TOTAL VENTA$' };

    ws[`B${valRow}`] = {
      t: 'n',
      v: Number(totalCostoVal.toFixed(2)),
      f:
        supplier === 'timote'
          ? `SUMPRODUCT(B3:B${lastRow},G3:G${lastRow})`
          : `SUMPRODUCT(B3:B${lastRow},H3:H${lastRow})`,
      z: '0.00',
    };
    ws[`E${valRow}`] = {
      t: 'n',
      v: Number(totalCavaVal.toFixed(2)),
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
  endDate: string,
  options: WorkbookBuildOptions = {}
): Promise<{ fileName: string; rowCount: number; mode: 'native' | 'web' }> {
  const { wb, fileName, rowCount } = createSupplierWorkbook(
    allMovements,
    supplier,
    startDate,
    endDate,
    options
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
