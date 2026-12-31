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
  costIva?: number;
  utilityPercent: number;
  salePriceBase?: number;
  salePrice: number;
}

export interface A2SearchResponse {
  items: A2Product[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
}

export type StoreColor = 'emerald' | 'sky' | 'indigo' | 'amber' | 'rose' | 'violet';

export interface StoreStats {
  productsCount: number;
  salesDays: number;
  purchaseInvoices: number;
  importedAt: string;
}

export interface StoreInfo {
  id: string;
  name: string;
  shortName?: string;
  color: StoreColor;
  isDefault?: boolean;
  lastA2Folder?: string;
  createdAt?: string;
  stats?: StoreStats;
}

export interface A2ImportResult {
  ok: boolean;
  storeId?: string;
  stores?: StoreInfo[];
  meta: A2CatalogMeta;
  salesMeta?: SalesHistoryMeta | null;
  purchasesMeta?: PurchasesHistoryMeta | null;
  verdurasItems: A2Product[];
  comparisonsUpdated: boolean;
  lastA2Folder: string;
}

// ==================== COMPRAS, HISTORIAL DE COSTOS Y MAESTRO DE PRODUCTOS ====================
export type PurchaseAlertLevel = 'critical' | 'low_margin' | 'cost_up' | 'cost_down' | 'ok';

export interface PurchasesHistoryMeta {
  totalInvoices: number;
  pendingOrdersCount: number;
  suppliersCount: number;
  activeSuppliersCount: number;
  totalLines: number;
  minDate: string;
  maxDate: string;
  importedAt: string;
}

export interface PurchaseSupplierOption {
  code: string;
  name: string;
  rif?: string;
}

export interface PurchaseCategoryOption {
  code: string;
  name: string;
}

export interface PurchaseFiltersResponse {
  suppliers: PurchaseSupplierOption[];
  categories: PurchaseCategoryOption[];
  deposits: PurchaseCategoryOption[];
  availableDates: string[];
  minDate: string;
  maxDate: string;
}

export interface PurchaseSummaryItem {
  rowId?: string;
  docKey?: string;
  docNumber?: string;
  controlNumber?: string;
  date?: string;
  lastDate?: string;
  supplierCode?: string;
  supplierName?: string;
  supplierRif?: string;
  condition?: string;
  depositCode?: number;
  depositName?: string;
  exchangeRate: number;
  code: string;
  name: string;
  categoryCode: string;
  categoryName: string;
  isExempt: boolean;
  taxRate: number;
  qty: number;
  prevCostUsd: number;
  unitCostUsd: number;
  lastUnitCostUsd?: number;
  costChangePct: number;
  ivaPct: number;
  unitIvaUsd: number;
  lineBaseUsd: number;
  lineIvaUsd: number;
  lineTotalUsd: number;
  lineBaseBs: number;
  lineIvaBs: number;
  lineTotalBs: number;
  unitCostBs: number;
  salePriceBase: number;
  salePrice: number;
  salePriceBs: number;
  catalogUtilityPct: number;
  realMarginPct: number;
  unitProfitUsd: number;
  projectedSaleBaseUsd: number;
  projectedSaleTotalUsd: number;
  projectedProfitUsd: number;
  projectedSaleBaseBs: number;
  projectedSaleTotalBs: number;
  projectedProfitBs: number;
  alertLevel: PurchaseAlertLevel;
  targetMargin: number;
  suggestedSaleBaseUsd: number;
  suggestedPvpUsd: number;
  suppliers?: string[];
  invoicesCount?: number;
  entriesCount?: number;
}

export interface PurchaseTotals {
  productsCount: number;
  linesCount: number;
  invoicesCount: number;
  suppliersCount: number;
  totalQty: number;
  totalBaseUsd: number;
  totalIvaUsd: number;
  totalWithIvaUsd: number;
  totalBaseBs: number;
  totalIvaBs: number;
  totalWithIvaBs: number;
  projectedSaleBaseUsd: number;
  projectedSaleTotalUsd: number;
  projectedProfitUsd: number;
  projectedSaleBaseBs: number;
  projectedProfitBs: number;
  avgRealMarginPct: number;
  criticalCount: number;
  lowMarginCount: number;
  costUpCount: number;
  costDownCount: number;
}

export interface PurchaseSummaryResponse {
  items: PurchaseSummaryItem[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  groupBy: 'product' | 'line';
  totals: PurchaseTotals;
}

export interface PurchaseDocSummary {
  key: string;
  auto: number;
  docType: 'factura' | 'orden_pendiente';
  status: number;
  docNumber: string;
  controlNumber: string;
  originDoc: string;
  date: string;
  timeStr: string;
  supplierCode: string;
  supplierName: string;
  supplierRif: string;
  condition: string;
  userName: string;
  machineName: string;
  currency: 'USD' | 'BS';
  exchangeRate: number;
  itemsCount: number;
  expectedItems: number;
  totalQty: number;
  baseUsd: number;
  baseImpUsd: number;
  exemptUsd: number;
  ivaUsd: number;
  discountUsd: number;
  freightUsd: number;
  totalUsd: number;
  baseBs: number;
  ivaBs: number;
  totalBs: number;
  projectedSaleBaseUsd: number;
  projectedProfitUsd: number;
  avgMarginPct: number;
  alertsCount: number;
}

export interface PurchaseDocsResponse {
  items: PurchaseDocSummary[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  totals: {
    docsCount: number;
    totalQty: number;
    baseUsd: number;
    ivaUsd: number;
    totalUsd: number;
    baseBs: number;
    ivaBs: number;
    totalBs: number;
  };
}

export interface PurchaseDocDetail extends PurchaseDocSummary {
  lines: PurchaseSummaryItem[];
}

export interface PurchaseBreakdownRow {
  key: string;
  code: string;
  name: string;
  rif: string;
  invoicesCount: number;
  productsCount: number;
  totalQty: number;
  baseUsd: number;
  ivaUsd: number;
  totalUsd: number;
  baseBs: number;
  ivaBs: number;
  totalBs: number;
  projectedSaleBaseUsd: number;
  projectedProfitUsd: number;
  avgMarginPct: number;
  sharePct: number;
  alertsCount: number;
}

export interface PurchaseBreakdownResponse {
  bySupplier: PurchaseBreakdownRow[];
  byCategory: PurchaseBreakdownRow[];
  totals: PurchaseTotals;
}

export interface PurchaseAlertsResponse {
  alerts: PurchaseSummaryItem[];
  pendingOrders: PurchaseDocSummary[];
  stats: {
    criticalCount: number;
    lowMarginCount: number;
    costUpCount: number;
    costDownCount: number;
    pendingOrdersCount: number;
  };
  threshold: number;
}

export interface PurchaseExportResponse {
  products: PurchaseSummaryItem[];
  lines: PurchaseSummaryItem[];
  docs: PurchaseDocSummary[];
  bySupplier: PurchaseBreakdownRow[];
  byCategory: PurchaseBreakdownRow[];
  alerts: PurchaseSummaryItem[];
  totals: PurchaseTotals;
  threshold: number;
}

export interface ProductCostHistoryEntry {
  id: string;
  date: string;
  source: 'compra' | 'a2_catalog';
  supplierCode: string;
  supplierName: string;
  supplierRif: string;
  docKey: string;
  docNumber: string;
  controlNumber: string;
  qty: number;
  prevCostUsd: number;
  costUsd: number;
  costChangePct: number;
  ivaPct: number;
  ivaUsd: number;
  exchangeRate: number;
  costBs: number;
  salePriceBase: number;
  salePrice: number;
  catalogUtilityPct: number;
  realMarginPct: number;
  recordedAt: string;
}

export interface ProductSupplierComparisonRow {
  supplierCode: string;
  supplierName: string;
  supplierRif: string;
  purchasesCount: number;
  totalQty: number;
  lastDate: string;
  lastCostUsd: number;
  minCostUsd: number;
  maxCostUsd: number;
  avgCostUsd: number;
  isCheapest: boolean;
}

export interface ProductMasterItem {
  code: string;
  reference: string;
  name: string;
  brand: string;
  categoryCode: string;
  categoryName: string;
  isVerdura: boolean;
  isExempt: boolean;
  taxRate: number;
  costUsd: number;
  costBs: number;
  prevCostUsd: number;
  costChangePct: number;
  lastSupplierCode: string;
  lastSupplierName: string;
  lastCostDate: string;
  suppliersCount: number;
  costHistoryCount: number;
  catalogUtilityPct: number;
  realMarginPct: number;
  salePriceBase: number;
  salePrice: number;
  salePriceBs: number;
  alertLevel: PurchaseAlertLevel;
  purchasedQty: number;
  purchasedBaseUsd: number;
  soldCajaQty: number;
  soldNotaQty: number;
  soldTotalQty: number;
  soldUsd: number;
  soldBs: number;
  lastSaleDate: string;
}

export interface ProductMasterSummary {
  totalCatalog: number;
  withPurchasesCount: number;
  withSalesCount: number;
  withHistoryCount: number;
  alertsCount: number;
}

export interface ProductMasterResponse {
  items: ProductMasterItem[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  summary: ProductMasterSummary;
  categories: A2CategorySummary[];
  suppliers: { code: string; name: string }[];
  latestRate: number;
  threshold: number;
}

export interface ProductMasterExportResponse {
  items: ProductMasterItem[];
  summary: ProductMasterSummary;
  latestRate: number;
  threshold: number;
}

export interface ProductProfilePurchaseRow {
  rowId: string;
  docKey: string;
  docNumber: string;
  controlNumber: string;
  date: string;
  supplierCode: string;
  supplierName: string;
  supplierRif: string;
  condition: string;
  qty: number;
  prevCostUsd: number;
  unitCostUsd: number;
  ivaPct: number;
  unitIvaUsd: number;
  lineBaseUsd: number;
  lineIvaUsd: number;
  lineTotalUsd: number;
  exchangeRate: number;
  unitCostBs: number;
}

export interface ProductProfileSaleDayRow {
  date: string;
  cajaQty: number;
  notaQty: number;
  totalQty: number;
  cajaUsd: number;
  cajaBs: number;
  notaUsd: number;
  notaBs: number;
  totalUsd: number;
  totalBs: number;
}

export interface ProductProfileResponse {
  product: {
    code: string;
    reference: string;
    name: string;
    brand: string;
    categoryCode: string;
    categoryName: string;
    isVerdura: boolean;
    isExempt: boolean;
    taxRate: number;
    costUsd: number;
    costBs: number;
    salePriceBase: number;
    salePrice: number;
    salePriceBs: number;
    catalogUtilityPct: number;
    realMarginPct: number;
    alertLevel: PurchaseAlertLevel;
    latestRate: number;
  };
  costStats: {
    minCostUsd: number;
    maxCostUsd: number;
    avgCostUsd: number;
    latestCostUsd: number;
    prevCostUsd: number;
    changePct: number;
    entriesCount: number;
    suppliersCount: number;
  };
  costHistory: ProductCostHistoryEntry[];
  supplierComparison: ProductSupplierComparisonRow[];
  purchases: ProductProfilePurchaseRow[];
  sales: {
    totalCajaQty: number;
    totalNotaQty: number;
    totalQty: number;
    totalCajaUsd: number;
    totalCajaBs: number;
    totalNotaUsd: number;
    totalNotaBs: number;
    totalUsd: number;
    totalBs: number;
    activeDays: number;
    avgDailyQty: number;
    lastSaleDate: string;
    byDay: ProductProfileSaleDayRow[];
  };
  otherModules: {
    verduraProduct: Product | null;
    verduraMovements: Movement[];
    verduraManualCosts: CostRecord[];
    priceComparisons: {
      listId: string;
      listTitle: string;
      competitorName: string;
      ourPrice: number;
      competitorPrice: number;
      diff: number;
      updatedAt: string;
    }[];
  };
}

export interface SalesHistoryMeta {
  totalDays: number;
  totalDocs?: number;
  totalClosures?: number;
  hasPaymentBlobs?: boolean;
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

export type SalesDetailStatus = 'complete' | 'partial' | 'empty';

export interface ExcludedSalesDocRecord {
  key: string;
  docNumber: string;
  date: string;
  reason: string;
  excludedBy: string;
  excludedAt: string;
}

export interface SalesDocSummary {
  key: string;
  auto?: number;
  channel: 'caja' | 'nota';
  currency?: 'USD' | 'BS';
  pricingBasis?: 'cost' | 'sale';
  docNumber: string;
  serie?: string;
  date: string;
  timeStr?: string;
  machineName?: string;
  clientName: string;
  clientRif: string;
  expectedItems?: number;
  itemsCount: number;
  totalQty: number;
  baseBs?: number;
  ivaBs?: number;
  igtfBs?: number;
  totalBs: number;
  baseUsd?: number;
  ivaUsd?: number;
  igtfUsd?: number;
  totalUsd: number;
  exchangeRate: number;
  detailStatus?: SalesDetailStatus;
  missingDetailBs?: number;
  isExcluded?: boolean;
  exclusionReason?: string;
  isSuspectedDuplicate?: boolean;
  duplicateConfidence?: 'alta' | 'media';
  duplicateGroupId?: string;
}

export interface SalesDocsTotals {
  docsCount: number;
  facturasCount: number;
  notasCount: number;
  totalQty: number;
  baseBs?: number;
  ivaBs?: number;
  igtfBs?: number;
  totalUsd: number;
  totalBs: number;
  baseUsd?: number;
  ivaUsd?: number;
  igtfUsd?: number;
  a2DocsCount?: number;
  a2FacturasCount?: number;
  a2NotasCount?: number;
  a2BaseBs?: number;
  a2IvaBs?: number;
  a2IgtfBs?: number;
  a2TotalBs?: number;
  a2TotalUsd?: number;
  a2NotasBaseUsd?: number;
  a2NotasIvaUsd?: number;
  excludedCount?: number;
  excludedBs?: number;
  excludedUsd?: number;
  duplicateGroupsCount?: number;
  duplicateHighCount?: number;
  incompleteDocsCount?: number;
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
  isExempt?: boolean;
  taxRate?: number;
  unitBaseUsd?: number;
  unitBaseBs?: number;
  unitIvaUsd?: number;
  unitIvaBs?: number;
  subtotalBaseUsd?: number;
  subtotalBaseBs?: number;
  subtotalIvaUsd?: number;
  subtotalIvaBs?: number;
  subtotalTotalUsd?: number;
  subtotalTotalBs?: number;
  unitPrice: number;
  subtotal: number;
  unitPriceBs: number;
  subtotalBs: number;
  unitPriceUsd: number;
  subtotalUsd: number;
}

export interface SalesDocDetail extends SalesDocSummary {
  taxableBaseBs?: number;
  exemptBs?: number;
  taxableBaseUsd?: number;
  exemptUsd?: number;
  exclusion?: ExcludedSalesDocRecord | null;
  lines: SalesDocLineDetail[];
}

export interface SalesReconciliationBridge {
  a2DocsCount: number;
  a2TotalBs: number;
  a2IgtfBs: number;
  excludedCount: number;
  excludedBs: number;
  realDocsTotalBs: number;
  emptyDetailCount: number;
  emptyDetailBs: number;
  partialDetailCount: number;
  partialDetailMissingBs: number;
  missingDetailTotalBs: number;
  duplicateGroupsCount: number;
  duplicateHighCount: number;
}

export interface SalesAuditSummary {
  a2DocsCount: number;
  a2FacturasCount: number;
  a2NotasCount: number;
  a2BaseBs: number;
  a2IvaBs: number;
  a2IgtfBs: number;
  a2TotalBs: number;
  a2TotalUsd: number;
  a2NotasBaseUsd: number;
  a2NotasIvaUsd: number;
  excludedCount: number;
  excludedBs: number;
  excludedUsd: number;
  realDocsCount: number;
  realTotalBs: number;
  realTotalUsd: number;
  duplicateGroupsCount: number;
  duplicateHighCount: number;
  duplicateExtraDocsCount: number;
  duplicateExtraBs: number;
  emptyDetailCount: number;
  emptyDetailBs: number;
  partialDetailCount: number;
  partialDetailMissingBs: number;
  missingDetailTotalBs: number;
}

export interface SalesAuditDocItem extends SalesDocSummary {
  exclusion?: ExcludedSalesDocRecord | null;
  isKeeper?: boolean;
  suggestedAction?: 'keep' | 'exclude';
}

export interface SalesAuditDuplicateGroup {
  id: string;
  date: string;
  channel: 'caja' | 'nota';
  machineName: string;
  serie: string;
  expectedItems: number;
  amountBs: number;
  amountUsd: number;
  confidence: 'alta' | 'media';
  reason: string;
  keeperDocNumber: string;
  extraDocsCount: number;
  extraBs: number;
  extraUsd: number;
  docs: SalesAuditDocItem[];
}

export interface SalesAuditResponse {
  summary: SalesAuditSummary;
  duplicateGroups: SalesAuditDuplicateGroup[];
  incompleteDocs: SalesAuditDocItem[];
  excludedDocs: SalesAuditDocItem[];
}

// Cuadre de Cajas, Cortes X / Cierres Z y Conciliador de Tickets
export interface RegisterManualTicket {
  id: string;
  amount: number;
  ref?: string;
  methodKey?: string;
  createdAt: string;
}

export interface RegisterReconciliationRecord {
  key: string;
  countedByMethod: Record<string, number | null>;
  ticketsByMethod: Record<string, RegisterManualTicket[]>;
  notes: string;
  updatedBy: string;
  updatedAt: string;
}

export interface RegisterMethodSummary {
  key: string;
  label: string;
  currency: 'BS' | 'USD';
  isCustom: boolean;
  count: number;
  systemBs: number;
  systemUsd: number;
  igtfBs: number;
  igtfUsd: number;
  vueltoBs: number;
  expectedNative: number;
  expectedBs: number;
  bankNames: string[];
  hasTicketDetail: boolean;
  countedNative: number | null;
  diffNative: number;
  countedBs: number;
  diffBs: number;
  ticketsCount: number;
  ticketsSum: number;
}

export interface RegisterClosureSummary {
  key: string;
  date: string;
  machineName: string;
  userRaw: string;
  userName: string;
  type: 'Z' | 'X' | 'LIVE';
  startTime: string;
  endTime: string;
  docStart: number;
  docEnd: number;
  cierreFiscal: number;
  invoicesCount: number;
  officialInvoicesCount: number;
  excludedDocsCount: number;
  brutoBs: number;
  ivaBs: number;
  igtfBs: number;
  systemTotalBs: number;
  totalExpectedBs: number;
  totalCountedBs: number;
  totalDiffBs: number;
  hasAnyCounted: boolean;
  hasPaymentDetail: boolean;
  status: 'pending' | 'balanced' | 'diff';
  methods: RegisterMethodSummary[];
  reconciliation: RegisterReconciliationRecord | null;
}

export interface RegisterClosuresSummaryStats {
  closuresCount: number;
  zCount: number;
  xCount: number;
  liveCount: number;
  balancedCount: number;
  diffCount: number;
  pendingCount: number;
  totalInvoices: number;
  totalSystemBs: number;
  totalCountedBs: number;
  totalDiffBs: number;
}

export interface RegisterClosuresResponse {
  date: string;
  availableDates: string[];
  exchangeRate: number;
  hasPaymentBlobs: boolean;
  hasClosuresTable: boolean;
  paymentMethodLabels: Record<string, string>;
  summary: RegisterClosuresSummaryStats;
  closures: RegisterClosureSummary[];
}

export interface RegisterSystemPayment {
  id: string;
  docKey: string;
  docNumber: string;
  timeStr: string;
  clientName: string;
  methodKey: string;
  methodLabel: string;
  bankCode: string;
  bankName: string;
  currency: 'BS' | 'USD';
  amountBs: number;
  amountUsd: number;
  igtfBs: number;
  igtfUsd: number;
  physicalAmount: number;
}

export interface RegisterTicketsResponse {
  closure: RegisterClosureSummary;
  selectedMethods: string[];
  systemPayments: RegisterSystemPayment[];
  manualTickets: RegisterManualTicket[];
  exchangeRate: number;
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
  isExempt?: boolean;
  taxRate?: number;
  salePrice: number;
  cost: number;
  cajaQty: number;
  notaQty: number;
  totalQty: number;
  cajaBaseBs?: number;
  cajaIvaBs?: number;
  cajaBs?: number;
  cajaUsd?: number;
  notaUsd?: number;
  notaBaseUsd?: number;
  notaIvaUsd?: number;
  notaBaseBs?: number;
  notaIvaBs?: number;
  ivaBs?: number;
  ivaUsd?: number;
  estimatedUsd: number;
  estimatedBs: number;
}

export interface SalesSummaryTotals {
  productsCount: number;
  cajaQty: number;
  notaQty: number;
  totalQty: number;
  cajaBaseBs?: number;
  cajaIvaBs?: number;
  cajaBs?: number;
  cajaUsd?: number;
  notaUsd?: number;
  notaBaseUsd?: number;
  notaIvaUsd?: number;
  notaBaseBs?: number;
  notaIvaBs?: number;
  ivaBs?: number;
  ivaUsd?: number;
  estimatedUsd: number;
  estimatedBs: number;
  reconciliation?: SalesReconciliationBridge;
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
  auditoriaVentas: boolean;
  cuadreCaja: boolean;
  compras: boolean;
  productos: boolean;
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
  allowedStoreIds?: string[];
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
  storeId?: string;
  storeName?: string;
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
  | 'cuadre_caja'
  | 'compras'
  | 'productos'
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
  excludedSalesDocs?: Record<string, ExcludedSalesDocRecord>;
  registerReconciliations?: Record<string, RegisterReconciliationRecord>;
  paymentMethodLabels?: Record<string, string>;
  security?: SecuritySettings;
  stores?: StoreInfo[];
  activeStoreId?: string;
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
