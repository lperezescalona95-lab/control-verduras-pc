import type {
  A2CatalogMeta,
  A2Product,
  A2SearchResponse,
  AppUser,
  CashMarket,
  CashMovement,
  ConnectedLanUser,
  CostRecord,
  ExchangeRatesPayload,
  ExcludedSalesDocRecord,
  LanAppState,
  LanConfig,
  MeatCutTemplate,
  MeatReconciliation,
  Movement,
  PriceComparisonList,
  Product,
  ProductCategory,
  ProductMasterExportResponse,
  ProductMasterResponse,
  ProductProfileResponse,
  PurchaseAlertsResponse,
  PurchaseBreakdownResponse,
  PurchaseDocDetail,
  PurchaseDocsResponse,
  PurchaseExportResponse,
  PurchaseFiltersResponse,
  PurchasesHistoryMeta,
  PurchaseSummaryResponse,
  RegisterClosuresResponse,
  RegisterManualTicket,
  RegisterReconciliationRecord,
  RegisterTicketsResponse,
  SalesAuditResponse,
  SalesByCodeEntry,
  SalesClientSummary,
  SalesDocDetail,
  SalesDocsResponse,
  SalesHistoryMeta,
  SalesSummaryItem,
  SalesSummaryResponse,
  SalesSummaryTotals,
  SecuritySettings,
  StoreColor,
  StoreInfo,
  UnitType,
  UserPermissions,
  VerduraA2SyncUpdate,
} from '../types';

export type LanConnectionStatus = 'local' | 'connecting' | 'connected' | 'reconnecting';

let activeStoreId = 'europa';

export function setActiveStoreId(storeId: string): void {
  const clean = String(storeId || '').trim();
  if (clean) activeStoreId = clean;
}

export function getActiveStoreId(): string {
  return activeStoreId;
}

export function buildLanBaseUrl(config: LanConfig | null): string | null {
  if (typeof window === 'undefined') return null;

  if (window.electronAPI?.isElectron && config) {
    if (config.role === 'host') {
      return `http://127.0.0.1:${config.port || 4789}`;
    }
    const ip = (config.hostIp || '').trim();
    if (!ip) return null;
    return `http://${ip}:${config.port || 4789}`;
  }

  return null;
}

export async function detectWebLanOrigin(): Promise<{
  baseUrl: string;
  hostName?: string;
  ips?: string[];
} | null> {
  if (typeof window === 'undefined') return null;
  if (window.electronAPI?.isElectron) return null;
  const origin = window.location.origin;
  if (!origin.startsWith('http')) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${origin}/api/ping`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.ok && data.app === 'control-verduras') {
      return { baseUrl: origin, hostName: data.hostName, ips: data.ips };
    }
  } catch {
    // Standalone web / Vite dev / Capacitor
  }
  return null;
}

export async function testLanConnection(
  hostIp: string,
  port = 4789
): Promise<{ ok: boolean; hostName?: string; version?: string; error?: string }> {
  const cleanIp = hostIp.trim().replace(/^https?:\/\//i, '').split(':')[0];
  if (!cleanIp) {
    return { ok: false, error: 'Ingresa la dirección IP de la PC principal.' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`http://${cleanIp}:${port}/api/ping`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { ok: false, error: `El servidor respondió con código ${res.status}.` };
    }
    const data = await res.json();
    if (data?.ok && data?.app === 'control-verduras') {
      return { ok: true, hostName: data.hostName, version: data.version };
    }
    return { ok: false, error: 'La dirección no corresponde a MINI SISTEMA.' };
  } catch {
    return {
      ok: false,
      error: `No se pudo conectar a ${cleanIp}:${port}. Verifica la IP, que ambas PCs estén en la misma red LAN y el firewall de Windows.`,
    };
  }
}

export class LanApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'LanApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const extraHeaders =
    options?.headers && typeof options.headers === 'object' && !Array.isArray(options.headers)
      ? (options.headers as Record<string, string>)
      : {};
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Store-Id': activeStoreId,
      ...extraHeaders,
    },
  });
  if (!res.ok) {
    let msg = `Error HTTP ${res.status}`;
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch {
      // ignore
    }
    throw new LanApiError(msg, res.status);
  }
  return res.json();
}

export async function fetchLanState(baseUrl: string): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/state`);
}

export async function apiSeedProducts(
  baseUrl: string,
  products: Product[]
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/seed`, {
    method: 'POST',
    body: JSON.stringify({ products }),
  });
}

export async function apiAddMovement(
  baseUrl: string,
  movement: Movement,
  costRecord?: CostRecord
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/movements`, {
    method: 'POST',
    body: JSON.stringify({ movement, costRecord }),
  });
}

export async function apiUpdateMovement(
  baseUrl: string,
  id: string,
  patch: {
    quantity: number;
    billedQuantity?: number;
    cost?: number;
    unit: UnitType;
    date: string;
    note?: string;
  }
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/movements/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function apiDeleteMovement(baseUrl: string, id: string): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/movements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiAddCost(baseUrl: string, costRecord: CostRecord): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/costs`, {
    method: 'POST',
    body: JSON.stringify(costRecord),
  });
}

export async function apiDeleteCost(baseUrl: string, id: string): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/costs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiAddProduct(baseUrl: string, product: Product): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/products`, {
    method: 'POST',
    body: JSON.stringify(product),
  });
}

export async function apiUpdateProduct(
  baseUrl: string,
  id: string,
  patch: {
    name?: string;
    category?: ProductCategory;
    defaultUnit?: UnitType;
    utilityPercent?: number | null;
  }
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/products/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function apiDeleteProduct(baseUrl: string, id: string): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiResetProducts(baseUrl: string, products: Product[]): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/products/reset`, {
    method: 'POST',
    body: JSON.stringify({ products }),
  });
}

export async function apiRestoreBackup(
  baseUrl: string,
  data: {
    products: Product[];
    movements: Movement[];
    costHistory: CostRecord[];
    priceComparisons?: PriceComparisonList[];
  }
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/backup/restore`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function apiGetA2Meta(baseUrl: string): Promise<A2CatalogMeta | null> {
  return requestJson<A2CatalogMeta | null>(`${baseUrl}/api/a2-catalog/meta`);
}

export async function apiSearchA2Catalog(
  baseUrl: string,
  params: {
    q?: string;
    category?: string;
    scope?: 'all' | 'general' | 'verduras';
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal
): Promise<A2SearchResponse> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.scope && params.scope !== 'all') qs.set('scope', params.scope);
  qs.set('page', String(params.page || 1));
  qs.set('limit', String(Math.min(50, Math.max(1, params.limit || 50))));
  return requestJson<A2SearchResponse>(`${baseUrl}/api/a2-catalog/search?${qs.toString()}`, {
    signal,
  });
}

export async function apiGetA2Verduras(
  baseUrl: string
): Promise<{ items: A2Product[]; meta: A2CatalogMeta | null }> {
  return requestJson<{ items: A2Product[]; meta: A2CatalogMeta | null }>(
    `${baseUrl}/api/a2-catalog/verduras`
  );
}

export async function apiApplyA2Verduras(
  baseUrl: string,
  updates: VerduraA2SyncUpdate[]
): Promise<{ state: LanAppState; updatedCount: number }> {
  return requestJson<{ state: LanAppState; updatedCount: number }>(
    `${baseUrl}/api/a2-catalog/apply-verduras`,
    {
      method: 'POST',
      body: JSON.stringify({ updates }),
    }
  );
}

export async function apiSaveComparison(
  baseUrl: string,
  list: PriceComparisonList
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/comparisons`, {
    method: 'POST',
    body: JSON.stringify(list),
  });
}

export async function apiUpdateComparison(
  baseUrl: string,
  id: string,
  patch: Partial<Pick<PriceComparisonList, 'title' | 'ourMarketName' | 'competitorName' | 'items' | 'updatedAt'>>
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/comparisons/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function apiDeleteComparison(baseUrl: string, id: string): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/comparisons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiGetExchangeRates(baseUrl: string): Promise<ExchangeRatesPayload> {
  return requestJson<ExchangeRatesPayload>(`${baseUrl}/api/exchange-rates`);
}

export async function apiSaveExchangeRate(
  baseUrl: string,
  date: string,
  rate: number
): Promise<ExchangeRatesPayload> {
  return requestJson<ExchangeRatesPayload>(`${baseUrl}/api/exchange-rates`, {
    method: 'PUT',
    body: JSON.stringify({ date, rate }),
  });
}

export async function apiDeleteExchangeRate(
  baseUrl: string,
  date: string
): Promise<ExchangeRatesPayload> {
  return requestJson<ExchangeRatesPayload>(
    `${baseUrl}/api/exchange-rates/${encodeURIComponent(date)}`,
    { method: 'DELETE' }
  );
}

// Registro de Ventas (sin duplicados, paginado max 50)
export async function apiGetSalesMeta(baseUrl: string): Promise<SalesHistoryMeta | null> {
  return requestJson<SalesHistoryMeta | null>(`${baseUrl}/api/sales/meta`);
}

export async function apiGetSalesSummary(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    channel?: 'all' | 'caja' | 'nota';
    category?: string;
    client?: string;
    entityType?: 'all' | 'empresa' | 'cliente';
    q?: string;
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal
): Promise<SalesSummaryResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.channel && params.channel !== 'all') qs.set('channel', params.channel);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.client && params.client !== 'all') qs.set('client', params.client);
  if (params.entityType && params.entityType !== 'all') qs.set('entityType', params.entityType);
  if (params.q) qs.set('q', params.q);
  qs.set('page', String(params.page || 1));
  qs.set('limit', String(Math.min(50, Math.max(1, params.limit || 50))));
  return requestJson<SalesSummaryResponse>(`${baseUrl}/api/sales/summary?${qs.toString()}`, {
    signal,
  });
}

export async function apiGetSalesExport(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    channel?: 'all' | 'caja' | 'nota';
    category?: string;
    client?: string;
    entityType?: 'all' | 'empresa' | 'cliente';
    q?: string;
  }
): Promise<{ items: SalesSummaryItem[]; totals: SalesSummaryTotals }> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.channel && params.channel !== 'all') qs.set('channel', params.channel);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.client && params.client !== 'all') qs.set('client', params.client);
  if (params.entityType && params.entityType !== 'all') qs.set('entityType', params.entityType);
  if (params.q) qs.set('q', params.q);
  return requestJson<{ items: SalesSummaryItem[]; totals: SalesSummaryTotals }>(
    `${baseUrl}/api/sales/export?${qs.toString()}`
  );
}

export async function apiGetSalesClients(baseUrl: string): Promise<SalesClientSummary[]> {
  return requestJson<SalesClientSummary[]>(`${baseUrl}/api/sales/clients`);
}

export async function apiGetSalesDocs(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    channel?: 'all' | 'caja' | 'nota';
    client?: string;
    entityType?: 'all' | 'empresa' | 'cliente';
    q?: string;
    includeExcluded?: boolean;
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal
): Promise<SalesDocsResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.channel && params.channel !== 'all') qs.set('channel', params.channel);
  if (params.client && params.client !== 'all') qs.set('client', params.client);
  if (params.entityType && params.entityType !== 'all') qs.set('entityType', params.entityType);
  if (params.q) qs.set('q', params.q);
  if (params.includeExcluded !== undefined) {
    qs.set('includeExcluded', String(params.includeExcluded));
  }
  qs.set('page', String(params.page || 1));
  qs.set('limit', String(Math.min(50, Math.max(1, params.limit || 50))));
  return requestJson<SalesDocsResponse>(`${baseUrl}/api/sales/docs?${qs.toString()}`, {
    signal,
  });
}

export async function apiGetSalesDocDetail(
  baseUrl: string,
  key: string
): Promise<SalesDocDetail> {
  return requestJson<SalesDocDetail>(`${baseUrl}/api/sales/docs/${encodeURIComponent(key)}`);
}

export async function apiGetSalesAudit(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    channel?: 'all' | 'caja' | 'nota';
  },
  signal?: AbortSignal
): Promise<SalesAuditResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.channel && params.channel !== 'all') qs.set('channel', params.channel);
  return requestJson<SalesAuditResponse>(`${baseUrl}/api/sales/audit?${qs.toString()}`, {
    signal,
  });
}

export async function apiExcludeSalesDoc(
  baseUrl: string,
  payload: {
    key: string;
    docNumber?: string;
    date?: string;
    reason?: string;
    excludedBy?: string;
  }
): Promise<{ ok: boolean; excludedSalesDocs: Record<string, ExcludedSalesDocRecord> }> {
  return requestJson<{ ok: boolean; excludedSalesDocs: Record<string, ExcludedSalesDocRecord> }>(
    `${baseUrl}/api/sales/exclusions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function apiBulkExcludeSalesDocs(
  baseUrl: string,
  payload: {
    items: Array<{ key: string; docNumber?: string; date?: string; reason?: string }>;
    excludedBy?: string;
  }
): Promise<{ ok: boolean; added: number; excludedSalesDocs: Record<string, ExcludedSalesDocRecord> }> {
  return requestJson<{
    ok: boolean;
    added: number;
    excludedSalesDocs: Record<string, ExcludedSalesDocRecord>;
  }>(`${baseUrl}/api/sales/exclusions/bulk`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiRestoreSalesDoc(
  baseUrl: string,
  key: string
): Promise<{ ok: boolean; excludedSalesDocs: Record<string, ExcludedSalesDocRecord> }> {
  return requestJson<{ ok: boolean; excludedSalesDocs: Record<string, ExcludedSalesDocRecord> }>(
    `${baseUrl}/api/sales/exclusions/${encodeURIComponent(key)}`,
    {
      method: 'DELETE',
    }
  );
}

// Cuadre de Cajas, Cortes X / Cierres Z y Conciliador de Tickets
export async function apiGetRegisterClosures(
  baseUrl: string,
  params: { date?: string; mode?: 'all' | 'Z' | 'X' | 'LIVE' },
  signal?: AbortSignal
): Promise<RegisterClosuresResponse> {
  const qs = new URLSearchParams();
  if (params.date) qs.set('date', params.date);
  if (params.mode && params.mode !== 'all') qs.set('mode', params.mode);
  return requestJson<RegisterClosuresResponse>(
    `${baseUrl}/api/registers/closures?${qs.toString()}`,
    { signal }
  );
}

export async function apiGetRegisterTickets(
  baseUrl: string,
  closureKey: string,
  methods: string[],
  signal?: AbortSignal
): Promise<RegisterTicketsResponse> {
  const qs = new URLSearchParams();
  qs.set('methods', methods.length > 0 ? methods.join(',') : 'all');
  return requestJson<RegisterTicketsResponse>(
    `${baseUrl}/api/registers/closures/${encodeURIComponent(closureKey)}/tickets?${qs.toString()}`,
    { signal }
  );
}

export async function apiSaveRegisterReconciliation(
  baseUrl: string,
  closureKey: string,
  payload: {
    countedByMethod?: Record<string, number | null>;
    ticketsByMethod?: Record<string, RegisterManualTicket[]>;
    notes?: string;
    updatedBy?: string;
  }
): Promise<{ ok: boolean; reconciliation: RegisterReconciliationRecord }> {
  return requestJson<{ ok: boolean; reconciliation: RegisterReconciliationRecord }>(
    `${baseUrl}/api/registers/reconciliations/${encodeURIComponent(closureKey)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
}

export async function apiDeleteRegisterReconciliation(
  baseUrl: string,
  closureKey: string
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `${baseUrl}/api/registers/reconciliations/${encodeURIComponent(closureKey)}`,
    { method: 'DELETE' }
  );
}

export async function apiSavePaymentMethodLabels(
  baseUrl: string,
  labels: Record<string, string>
): Promise<{ ok: boolean; paymentMethodLabels: Record<string, string> }> {
  return requestJson<{ ok: boolean; paymentMethodLabels: Record<string, string> }>(
    `${baseUrl}/api/registers/payment-labels`,
    {
      method: 'PUT',
      body: JSON.stringify({ labels }),
    }
  );
}

// Control de Efectivo por Mercado
export async function apiAddCashMarket(
  baseUrl: string,
  market: CashMarket
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/cash/markets`, {
    method: 'POST',
    body: JSON.stringify(market),
  });
}

export async function apiDeleteCashMarket(
  baseUrl: string,
  id: string
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/cash/markets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiAddCashMovement(
  baseUrl: string,
  movement: CashMovement
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/cash/movements`, {
    method: 'POST',
    body: JSON.stringify(movement),
  });
}

export async function apiDeleteCashMovement(
  baseUrl: string,
  id: string
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/cash/movements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiVerifyLogin(
  baseUrl: string,
  username: string,
  password: string
): Promise<{ ok: boolean; user?: AppUser; error?: string }> {
  return requestJson<{ ok: boolean; user?: AppUser; error?: string }>(
    `${baseUrl}/api/security/verify`,
    {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }
  );
}

export async function apiGetSalesByCodes(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    codes: string[];
    includeNotas?: boolean;
  }
): Promise<Record<string, SalesByCodeEntry>> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  qs.set('codes', params.codes.join(','));
  qs.set('includeNotas', String(params.includeNotas !== false));
  return requestJson<Record<string, SalesByCodeEntry>>(
    `${baseUrl}/api/sales/by-codes?${qs.toString()}`
  );
}

// Cuadre de Carne
export async function apiSaveMeatReconciliation(
  baseUrl: string,
  rec: MeatReconciliation
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/meat-reconciliations`, {
    method: 'POST',
    body: JSON.stringify(rec),
  });
}

export async function apiUpdateMeatReconciliation(
  baseUrl: string,
  id: string,
  patch: Partial<MeatReconciliation>
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/meat-reconciliations/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function apiDeleteMeatReconciliation(
  baseUrl: string,
  id: string
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/meat-reconciliations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiSaveMeatCuts(
  baseUrl: string,
  cuts: MeatCutTemplate[]
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/meat-cuts`, {
    method: 'PUT',
    body: JSON.stringify({ cuts }),
  });
}

// Usuarios, Contraseñas y Permisos
export async function apiGetSecurity(baseUrl: string): Promise<SecuritySettings> {
  return requestJson<SecuritySettings>(`${baseUrl}/api/security`);
}

export async function apiToggleSecurity(
  baseUrl: string,
  enabled: boolean
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/security/toggle`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export async function apiCreateUser(
  baseUrl: string,
  payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'admin' | 'operator';
    allowedStoreIds?: string[];
    permissions: UserPermissions;
    active?: boolean;
  }
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/security/users`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateUser(
  baseUrl: string,
  id: string,
  patch: {
    displayName?: string;
    password?: string;
    role?: 'admin' | 'operator';
    active?: boolean;
    allowedStoreIds?: string[];
    permissions?: UserPermissions;
  }
): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/security/users/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

// ==================== MULTI-TIENDA ====================
export async function apiGetStores(
  baseUrl: string
): Promise<{ stores: StoreInfo[]; defaultStoreId: string }> {
  return requestJson<{ stores: StoreInfo[]; defaultStoreId: string }>(`${baseUrl}/api/stores`);
}

export async function apiCreateStore(
  baseUrl: string,
  payload: { name: string; shortName?: string; color?: StoreColor }
): Promise<{ store: StoreInfo; stores: StoreInfo[] }> {
  return requestJson<{ store: StoreInfo; stores: StoreInfo[] }>(`${baseUrl}/api/stores`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateStore(
  baseUrl: string,
  id: string,
  patch: { name?: string; shortName?: string; color?: StoreColor; lastA2Folder?: string }
): Promise<{ store: StoreInfo; stores: StoreInfo[] }> {
  return requestJson<{ store: StoreInfo; stores: StoreInfo[] }>(
    `${baseUrl}/api/stores/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
}

export async function apiDeleteStore(
  baseUrl: string,
  id: string
): Promise<{ stores: StoreInfo[] }> {
  return requestJson<{ stores: StoreInfo[] }>(
    `${baseUrl}/api/stores/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export async function apiDeleteUser(baseUrl: string, id: string): Promise<LanAppState> {
  return requestJson<LanAppState>(`${baseUrl}/api/security/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ==================== COMPRAS, MAESTRO DE PRODUCTOS Y FICHA 360° ====================
export async function apiGetPurchasesMeta(
  baseUrl: string
): Promise<PurchasesHistoryMeta | null> {
  return requestJson<PurchasesHistoryMeta | null>(`${baseUrl}/api/purchases/meta`);
}

export async function apiGetPurchasesFilters(
  baseUrl: string
): Promise<PurchaseFiltersResponse> {
  return requestJson<PurchaseFiltersResponse>(`${baseUrl}/api/purchases/filters`);
}

export async function apiGetPurchasesSummary(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    supplier?: string;
    category?: string;
    deposit?: string;
    condition?: string;
    alert?: string;
    q?: string;
    groupBy?: 'product' | 'line';
    threshold?: number;
    page?: number;
    limit?: number;
  }
): Promise<PurchaseSummaryResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.deposit && params.deposit !== 'all') qs.set('deposit', params.deposit);
  if (params.condition && params.condition !== 'all') qs.set('condition', params.condition);
  if (params.alert && params.alert !== 'all') qs.set('alert', params.alert);
  if (params.q) qs.set('q', params.q);
  if (params.groupBy) qs.set('groupBy', params.groupBy);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return requestJson<PurchaseSummaryResponse>(`${baseUrl}/api/purchases/summary?${qs.toString()}`);
}

export async function apiGetPurchasesDocs(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    supplier?: string;
    condition?: string;
    docType?: 'factura' | 'orden_pendiente';
    q?: string;
    threshold?: number;
    page?: number;
    limit?: number;
  }
): Promise<PurchaseDocsResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.condition && params.condition !== 'all') qs.set('condition', params.condition);
  if (params.docType) qs.set('docType', params.docType);
  if (params.q) qs.set('q', params.q);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return requestJson<PurchaseDocsResponse>(`${baseUrl}/api/purchases/docs?${qs.toString()}`);
}

export async function apiGetPurchaseDocDetail(
  baseUrl: string,
  key: string,
  threshold = 10
): Promise<PurchaseDocDetail> {
  return requestJson<PurchaseDocDetail>(
    `${baseUrl}/api/purchases/docs/${encodeURIComponent(key)}?threshold=${encodeURIComponent(String(threshold))}`
  );
}

export async function apiGetPurchasesBreakdown(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    supplier?: string;
    category?: string;
    deposit?: string;
    condition?: string;
    threshold?: number;
  }
): Promise<PurchaseBreakdownResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.deposit && params.deposit !== 'all') qs.set('deposit', params.deposit);
  if (params.condition && params.condition !== 'all') qs.set('condition', params.condition);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  return requestJson<PurchaseBreakdownResponse>(`${baseUrl}/api/purchases/breakdown?${qs.toString()}`);
}

export async function apiGetPurchasesAlerts(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    supplier?: string;
    category?: string;
    q?: string;
    threshold?: number;
  }
): Promise<PurchaseAlertsResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.q) qs.set('q', params.q);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  return requestJson<PurchaseAlertsResponse>(`${baseUrl}/api/purchases/alerts?${qs.toString()}`);
}

export async function apiGetPurchasesExport(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    supplier?: string;
    category?: string;
    deposit?: string;
    condition?: string;
    alert?: string;
    q?: string;
    threshold?: number;
  }
): Promise<PurchaseExportResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.deposit && params.deposit !== 'all') qs.set('deposit', params.deposit);
  if (params.condition && params.condition !== 'all') qs.set('condition', params.condition);
  if (params.alert && params.alert !== 'all') qs.set('alert', params.alert);
  if (params.q) qs.set('q', params.q);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  return requestJson<PurchaseExportResponse>(`${baseUrl}/api/purchases/export?${qs.toString()}`);
}

export async function apiGetProductMaster(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    category?: string;
    supplier?: string;
    activity?: 'all' | 'purchased' | 'sold' | 'with_history' | 'alerts';
    q?: string;
    sortBy?: 'name' | 'cost_desc' | 'margin_asc' | 'purchased_desc' | 'sold_desc' | 'history_desc';
    threshold?: number;
    page?: number;
    limit?: number;
  }
): Promise<ProductMasterResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.activity && params.activity !== 'all') qs.set('activity', params.activity);
  if (params.q) qs.set('q', params.q);
  if (params.sortBy) qs.set('sortBy', params.sortBy);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return requestJson<ProductMasterResponse>(`${baseUrl}/api/products/master?${qs.toString()}`);
}

export async function apiGetProductMasterExport(
  baseUrl: string,
  params: {
    startDate?: string;
    endDate?: string;
    category?: string;
    supplier?: string;
    activity?: 'all' | 'purchased' | 'sold' | 'with_history' | 'alerts';
    q?: string;
    sortBy?: 'name' | 'cost_desc' | 'margin_asc' | 'purchased_desc' | 'sold_desc' | 'history_desc';
    threshold?: number;
  }
): Promise<ProductMasterExportResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.supplier && params.supplier !== 'all') qs.set('supplier', params.supplier);
  if (params.activity && params.activity !== 'all') qs.set('activity', params.activity);
  if (params.q) qs.set('q', params.q);
  if (params.sortBy) qs.set('sortBy', params.sortBy);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  return requestJson<ProductMasterExportResponse>(
    `${baseUrl}/api/products/master/export?${qs.toString()}`
  );
}

export async function apiGetProductProfile(
  baseUrl: string,
  code: string,
  params: { startDate?: string; endDate?: string; threshold?: number } = {}
): Promise<ProductProfileResponse> {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<ProductProfileResponse>(
    `${baseUrl}/api/products/${encodeURIComponent(code)}/profile${suffix}`
  );
}

export interface LanClientIdentity {
  name: string;
  role: 'host' | 'client' | 'web';
  hostName?: string;
}

export interface LanWebSocketHandle {
  disconnect: () => void;
  sendIdentity: (identity: LanClientIdentity) => void;
  switchStore: (storeId: string) => void;
}

export function connectLanWebSocket(
  baseUrl: string,
  callbacks: {
    onState: (state: LanAppState) => void;
    onStatusChange: (status: LanConnectionStatus) => void;
    onClientsCount?: (count: number) => void;
    onClientsChange?: (users: ConnectedLanUser[]) => void;
    onA2CatalogUpdated?: (meta: A2CatalogMeta | null) => void;
    onSalesUpdated?: (meta: SalesHistoryMeta | null) => void;
    onPurchasesUpdated?: (meta: PurchasesHistoryMeta | null) => void;
    onStoresUpdated?: (stores: StoreInfo[]) => void;
    identity?: LanClientIdentity;
  }
): LanWebSocketHandle {
  let closedByUser = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let currentIdentity: LanClientIdentity | undefined = callbacks.identity;

  const wsUrl = baseUrl.replace(/^http/i, 'ws') + '/ws';

  function sendHello() {
    if (!socket || socket.readyState !== WebSocket.OPEN || !currentIdentity) return;
    try {
      socket.send(
        JSON.stringify({
          type: 'hello',
          name: currentIdentity.name,
          role: currentIdentity.role,
          hostName: currentIdentity.hostName,
          storeId: activeStoreId,
        })
      );
    } catch {
      // ignore send errors
    }
  }

  function connect() {
    if (closedByUser) return;
    callbacks.onStatusChange('connecting');

    try {
      socket = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      callbacks.onStatusChange('connected');
      sendHello();
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg?.type === 'stores-updated' && Array.isArray(msg.stores)) {
          callbacks.onStoresUpdated?.(msg.stores);
          return;
        }
        if (msg?.type === 'clients') {
          if (typeof msg.count === 'number') {
            callbacks.onClientsCount?.(msg.count);
          }
          if (Array.isArray(msg.users)) {
            callbacks.onClientsChange?.(msg.users);
          }
          return;
        }
        // Filtrar mensajes por tienda activa para evitar mezclas
        if (msg?.storeId && msg.storeId !== activeStoreId) {
          return;
        }
        if (msg?.type === 'state' && msg.payload) {
          callbacks.onState(msg.payload);
        } else if (msg?.type === 'a2-catalog-updated') {
          callbacks.onA2CatalogUpdated?.(msg.meta || null);
        } else if (msg?.type === 'sales-updated') {
          callbacks.onSalesUpdated?.(msg.meta || null);
        } else if (msg?.type === 'purchases-updated') {
          callbacks.onPurchasesUpdated?.(msg.meta || null);
        }
      } catch {
        // ignore malformed message
      }
    };

    socket.onclose = () => {
      if (!closedByUser) {
        callbacks.onStatusChange('reconnecting');
        scheduleReconnect();
      }
    };

    socket.onerror = () => {
      socket?.close();
    };
  }

  function scheduleReconnect() {
    if (closedByUser || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 2500);
  }

  connect();

  return {
    sendIdentity: (identity: LanClientIdentity) => {
      currentIdentity = identity;
      sendHello();
    },
    switchStore: (storeId: string) => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      try {
        socket.send(JSON.stringify({ type: 'switch-store', storeId }));
      } catch {
        // ignore
      }
    },
    disconnect: () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore
        }
      }
    },
  };
}
