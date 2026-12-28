import { INITIAL_VENEZUELA_PRODUCTS } from '../data/venezuelaProducts';
import { INITIAL_MEAT_CUTS } from '../data/meatCuts';
import type {
  CashMarket,
  CashMovement,
  CostRecord,
  MeatCutTemplate,
  MeatReconciliation,
  Movement,
  PriceComparisonList,
  Product,
} from '../types';

const PRODUCTS_KEY = 'control_verduras_products_v2';
const MOVEMENTS_KEY = 'control_verduras_movements_v1';
const COSTS_KEY = 'control_verduras_costs_v1';
const COMPARISONS_KEY = 'control_verduras_comparisons_v1';
const MEAT_RECS_KEY = 'control_verduras_meat_recs_v1';
const MEAT_CUTS_KEY = 'control_verduras_meat_cuts_v1';
const CASH_MARKETS_KEY = 'control_verduras_cash_markets_v1';
const CASH_MOVEMENTS_KEY = 'control_verduras_cash_movements_v1';
const EXCHANGE_RATES_KEY = 'mini_sistema_exchange_rates_v1';

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDaysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getFirstDayOfMonthISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export function formatDateDisplay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function normalizeText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatQuantity(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

export function formatCost(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBs(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `Bs. ${safe.toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function loadProducts(): Product[] {
  try {
    const raw = localStorage.getItem(PRODUCTS_KEY);
    if (!raw) {
      localStorage.setItem(PRODUCTS_KEY, JSON.stringify(INITIAL_VENEZUELA_PRODUCTS));
      return INITIAL_VENEZUELA_PRODUCTS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to initial catalog
  }
  return INITIAL_VENEZUELA_PRODUCTS;
}

export function saveProducts(products: Product[]): void {
  localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products));
}

export function loadMovements(): Movement[] {
  try {
    const raw = localStorage.getItem(MOVEMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMovements(movements: Movement[]): void {
  localStorage.setItem(MOVEMENTS_KEY, JSON.stringify(movements));
}

export function loadCostHistory(): CostRecord[] {
  try {
    const raw = localStorage.getItem(COSTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCostHistory(costs: CostRecord[]): void {
  localStorage.setItem(COSTS_KEY, JSON.stringify(costs));
}

export function getProductCostHistory(
  costs: CostRecord[],
  productId: string
): CostRecord[] {
  return costs
    .filter((c) => c.productId === productId)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function getLatestCost(
  costs: CostRecord[],
  productId: string
): CostRecord | undefined {
  return getProductCostHistory(costs, productId)[0];
}

export function loadPriceComparisons(): PriceComparisonList[] {
  try {
    const raw = localStorage.getItem(COMPARISONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePriceComparisons(lists: PriceComparisonList[]): void {
  try {
    localStorage.setItem(COMPARISONS_KEY, JSON.stringify(lists));
  } catch {
    // ignore quota errors
  }
}

export function loadMeatReconciliations(): MeatReconciliation[] {
  try {
    const raw = localStorage.getItem(MEAT_RECS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMeatReconciliations(list: MeatReconciliation[]): void {
  try {
    localStorage.setItem(MEAT_RECS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function loadMeatCutsCatalog(): MeatCutTemplate[] {
  try {
    const raw = localStorage.getItem(MEAT_CUTS_KEY);
    if (!raw) return INITIAL_MEAT_CUTS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore
  }
  return INITIAL_MEAT_CUTS;
}

export function saveMeatCutsCatalog(cuts: MeatCutTemplate[]): void {
  try {
    localStorage.setItem(MEAT_CUTS_KEY, JSON.stringify(cuts));
  } catch {
    // ignore
  }
}

export function loadCashMarkets(): CashMarket[] {
  try {
    const raw = localStorage.getItem(CASH_MARKETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCashMarkets(markets: CashMarket[]): void {
  try {
    localStorage.setItem(CASH_MARKETS_KEY, JSON.stringify(markets));
  } catch {
    // ignore
  }
}

export function loadCashMovements(): CashMovement[] {
  try {
    const raw = localStorage.getItem(CASH_MOVEMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCashMovements(movements: CashMovement[]): void {
  try {
    localStorage.setItem(CASH_MOVEMENTS_KEY, JSON.stringify(movements));
  } catch {
    // ignore
  }
}

export function loadExchangeRates(): Record<string, number> {
  try {
    const raw = localStorage.getItem(EXCHANGE_RATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveExchangeRates(rates: Record<string, number>): void {
  try {
    localStorage.setItem(EXCHANGE_RATES_KEY, JSON.stringify(rates));
  } catch {
    // ignore
  }
}
