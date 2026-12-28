export type MovementType = 'merma' | 'recepcion';

export type Supplier = 'timote' | 'valencia';

export type UnitType = 'Kg' | 'Unid' | 'Manojo' | 'Cesta' | 'Bulto' | 'Saco';

export type ProductCategory =
  | 'Hortalizas'
  | 'Aliños y Hierbas'
  | 'Raíces y Tubérculos'
  | 'Frutas y Plátanos';

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  defaultUnit: UnitType;
  utilityPercent?: number;
  salePrice?: number;
  a2Code?: string;
}

export interface A2CategorySummary {
  code: string;
  name: string;
  count: number;
}

export interface A2CatalogMeta {
  totalCount: number;
  verdurasCount: number;
  generalCount: number;
  importedAt: string;
  sourcePath: string;
  categories: A2CategorySummary[];
}

export interface A2Product {
  code: string;
  reference: string;
  name: string;
  brand: string;
  categoryCode: string;
  categoryName: string;
  isVerdura: boolean;
  isWeight: boolean;
  isExempt: boolean;
  taxRate: number;
  cost: number;
  utilityPercent: number;
  salePrice: number;
}

export interface A2SearchResponse {
  items: A2Product[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
}

export interface A2ImportResult {
  ok: boolean;
  meta: A2CatalogMeta;
  salesMeta?: SalesHistoryMeta | null;
  verdurasItems: A2Product[];
  comparisonsUpdated: boolean;
  lastA2Folder: string;
}

export interface SalesHistoryMeta {
  totalDays: number;
  totalDocs?: number;
  minDate: string;
  maxDate: string;
  importedAt: string;
  lastCajaRows: number;
  lastNotaRows: number;
}

export interface SalesClientSummary {
  name: string;
  rif: string;
  entityType: 'empresa' | 'cliente';
  count: number;
  facturasCount: number;
  notasCount: number;
}

export interface SalesDocSummary {
  key: string;
  channel: 'caja' | 'nota';
  currency?: 'USD' | 'BS';
  pricingBasis?: 'cost' | 'sale';
  docNumber: string;
  date: string;
  clientName: string;
  clientRif: string;
  itemsCount: number;
  totalQty: number;
  totalUsd: number;
  totalBs: number;
  exchangeRate: number;
}

export interface SalesDocsTotals {
  docsCount: number;
  facturasCount: number;
  notasCount: number;
  totalQty: number;
  totalUsd: number;
  totalBs: number;
}

export interface SalesDocsResponse {
  items: SalesDocSummary[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  totals: SalesDocsTotals;
}

export interface SalesDocLineDetail {
  code: string;
  name: string;
  categoryName: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
  unitPriceBs: number;
  subtotalBs: number;
  unitPriceUsd: number;
  subtotalUsd: number;
}

export interface SalesDocDetail extends SalesDocSummary {
  lines: SalesDocLineDetail[];
}

export interface ExchangeRatesPayload {
  manual: Record<string, number>;
  auto: Record<string, number>;
  effective: Record<string, number>;
}

export interface CashMarket {
  id: string;
  name: string;
  createdAt: string;
}

export interface CashMovement {
  id: string;
  marketId: string;
  type: 'add' | 'sub';
  amount: number;
  juridicoAmount?: number;
  personalAmount?: number;
  reason: string;
  createdBy?: string;
  createdAt: string;
}

export interface SalesSummaryItem {
  code: string;
  name: string;
  categoryCode: string;
  categoryName: string;
  isVerdura: boolean;
  salePrice: number;
  cost: number;
  cajaQty: number;
  notaQty: number;
  totalQty: number;
  cajaUsd?: number;
  notaUsd?: number;
  estimatedUsd: number;
  estimatedBs: number;
}

export interface SalesSummaryTotals {
  productsCount: number;
  cajaQty: number;
  notaQty: number;
  totalQty: number;
  cajaUsd?: number;
  notaUsd?: number;
  estimatedUsd: number;
  estimatedBs: number;
}

export interface SalesSummaryResponse {
  items: SalesSummaryItem[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  totals: SalesSummaryTotals;
}

export interface SalesByCodeEntry {
  code: string;
  name: string;
  salePrice: number;
  cost: number;
  notaUnitCost?: number;
  caja: number;
  nota: number;
  total: number;
}

export interface UserPermissions {
  inicio: boolean;
  verdurasResumen: boolean;
  merma: boolean;
  recepcion: boolean;
  excel: boolean;
  historial: boolean;
  catalogo: boolean;
  comparacion: boolean;
  carne: boolean;
  ventas: boolean;
  efectivo: boolean;
  usuarios: boolean;
  red: boolean;
  actualizarData: boolean;
}

export interface AppUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'operator';
  active: boolean;
  permissions: UserPermissions;
  createdAt: string;
}

export interface SecuritySettings {
  enabled: boolean;
  users: AppUser[];
  updatedAt: string;
}

export interface MeatCutTemplate {
  id: string;
  name: string;
  dataCode?: string;
  defaultPrice: number;
  defaultCost?: number;
  defaultCountKg: boolean;
  unitLabel: 'Kg' | 'Und' | 'Par';
}

export interface MeatReceptionEntry {
  id: string;
  label: string;
  date: string;
  type: 'canal' | 'traste';
  quantity: number;
  unitCost: number;
}

export interface MeatCutLine {
  id: string;
  name: string;
  dataCode?: string;
  countKg: boolean;
  unitLabel: 'Kg' | 'Und' | 'Par';
  cajaQty?: number;
  notaQty?: number;
  soldQty: number;
  price: number;
  cost?: number;
  finalCavaQty: number;
}

export interface MeatReconciliation {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  companyName: string;
  companyRif: string;
  companyAddress: string;
  initialKg: number;
  initialUsd: number;
  mermaKg: number;
  receptions: MeatReceptionEntry[];
  cuts: MeatCutLine[];
  includeNotas: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerduraA2SyncUpdate {
  productId: string;
  a2Code: string;
  cost: number;
  utilityPercent: number;
  salePrice: number;
  date?: string;
  createdBy?: string;
}

export interface PriceComparisonItem {
  id: string;
  productId?: string;
  a2Code?: string;
  name: string;
  categoryName?: string;
  ourPrice: number;
  cost: number;
  competitorPrice: number;
  updatedAt: string;
}

export interface PriceComparisonList {
  id: string;
  title: string;
  ourMarketName: string;
  competitorName: string;
  items: PriceComparisonItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ConnectedLanUser {
  id: string;
  name: string;
  role: 'host' | 'client' | 'web';
  ip?: string;
  hostName?: string;
  connectedAt: string;
}

export interface CostRecord {
  id: string;
  productId: string;
  cost: number;
  date: string; // YYYY-MM-DD
  supplier?: Supplier;
  createdBy?: string;
  createdAt: string; // ISO timestamp
}

export interface Movement {
  id: string;
  type: MovementType;
  supplier?: Supplier; // Solo para 'recepcion' ('timote' | 'valencia')
  productId: string;
  productName: string;
  category: ProductCategory;
  quantity: number; // En merma: cantidad perdida. En recepcion: KILOS R (físico recibido)
  billedQuantity?: number; // Solo en recepcion de Timote: KILOS P (kilos en factura)
  cost?: number; // Costo registrado en esta recepción (opcional)
  unit: UnitType;
  date: string; // YYYY-MM-DD
  note?: string;
  createdBy?: string; // Usuario/PC que realizó la carga (no se incluye en Excel)
  createdAt: string; // ISO timestamp
}

export type TabId =
  | 'inicio'
  | 'verduras_resumen'
  | 'merma'
  | 'recepcion'
  | 'excel'
  | 'historial'
  | 'catalogo'
  | 'comparacion'
  | 'carne'
  | 'ventas'
  | 'efectivo'
  | 'usuarios'
  | 'red';

export type LanRole = 'host' | 'client';

export interface LanConfig {
  role: LanRole;
  hostIp: string;
  port: number;
  userName: string;
  configured: boolean;
  minimizeToTray?: boolean;
  lastA2Folder?: string;
}

export interface NetworkInfo {
  ips: string[];
  port: number;
  serverRunning: boolean;
  version: string;
  hostName: string;
}

export interface UpdateStatus {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'offline';
  version?: string;
  percent?: number;
}

export interface LanAppState {
  products: Product[];
  movements: Movement[];
  costHistory: CostRecord[];
  priceComparisons?: PriceComparisonList[];
  meatReconciliations?: MeatReconciliation[];
  meatCutsCatalog?: MeatCutTemplate[];
  cashMarkets?: CashMarket[];
  cashMovements?: CashMovement[];
  exchangeRates?: Record<string, number>;
  security?: SecuritySettings;
  updatedAt?: string;
}

export type OfflineQueueAction =
  | {
      id: string;
      op: 'add-movement';
      movement: Movement;
      costRecord?: CostRecord;
      createdAt: string;
    }
  | {
      id: string;
      op: 'update-movement';
      movementId: string;
      patch: {
        quantity: number;
        billedQuantity?: number;
        cost?: number;
        unit: UnitType;
        date: string;
        note?: string;
      };
      createdAt: string;
    }
  | {
      id: string;
      op: 'delete-movement';
      movementId: string;
      createdAt: string;
    }
  | {
      id: string;
      op: 'add-cost';
      costRecord: CostRecord;
      createdAt: string;
    }
  | {
      id: string;
      op: 'delete-cost';
      costId: string;
      createdAt: string;
    }
  | {
      id: string;
      op: 'add-product';
      product: Product;
      createdAt: string;
    }
  | {
      id: string;
      op: 'delete-product';
      productId: string;
      createdAt: string;
    }
  | {
      id: string;
      op: 'update-product';
      productId: string;
      patch: {
        name?: string;
        category?: ProductCategory;
        defaultUnit?: UnitType;
        utilityPercent?: number | null;
      };
      createdAt: string;
    };
