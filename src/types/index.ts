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

export type TabId = 'inicio' | 'merma' | 'recepcion' | 'excel' | 'catalogo' | 'historial' | 'red';

export type LanRole = 'host' | 'client';

export interface LanConfig {
  role: LanRole;
  hostIp: string;
  port: number;
  userName: string;
  configured: boolean;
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
  updatedAt?: string;
}
