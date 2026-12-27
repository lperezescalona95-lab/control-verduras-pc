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
  verdurasItems: A2Product[];
  comparisonsUpdated: boolean;
  lastA2Folder: string;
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
  | 'merma'
  | 'recepcion'
  | 'excel'
  | 'comparacion'
  | 'catalogo'
  | 'historial'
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
