import type { LanAppState, OfflineQueueAction } from '../types';
import {
  apiAddCost,
  apiAddMovement,
  apiAddProduct,
  apiDeleteCost,
  apiDeleteMovement,
  apiDeleteProduct,
  apiUpdateMovement,
  apiUpdateProduct,
  LanApiError,
} from './lanClient';

const OFFLINE_QUEUE_KEY = 'control_verduras_offline_queue_v1';

export function loadOfflineQueue(): OfflineQueueAction[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: OfflineQueueAction[]): void {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export function enqueueOfflineAction(action: OfflineQueueAction): OfflineQueueAction[] {
  const queue = loadOfflineQueue();
  const next = [...queue, action];
  saveOfflineQueue(next);
  return next;
}

async function replayAction(baseUrl: string, action: OfflineQueueAction): Promise<LanAppState> {
  switch (action.op) {
    case 'add-movement':
      return apiAddMovement(baseUrl, action.movement, action.costRecord);
    case 'update-movement':
      return apiUpdateMovement(baseUrl, action.movementId, action.patch);
    case 'delete-movement':
      return apiDeleteMovement(baseUrl, action.movementId);
    case 'add-cost':
      return apiAddCost(baseUrl, action.costRecord);
    case 'delete-cost':
      return apiDeleteCost(baseUrl, action.costId);
    case 'add-product':
      return apiAddProduct(baseUrl, action.product);
    case 'delete-product':
      return apiDeleteProduct(baseUrl, action.productId);
    case 'update-product':
      return apiUpdateProduct(baseUrl, action.productId, action.patch);
  }
}

export async function flushOfflineQueue(baseUrl: string): Promise<{
  syncedCount: number;
  remainingCount: number;
  latestState: LanAppState | null;
}> {
  const queue = loadOfflineQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, remainingCount: 0, latestState: null };
  }

  let syncedCount = 0;
  let latestState: LanAppState | null = null;
  let index = 0;

  while (index < queue.length) {
    const action = queue[index];
    try {
      latestState = await replayAction(baseUrl, action);
      syncedCount += 1;
      index += 1;
    } catch (err) {
      // Tolerar 404 (ya eliminado) o 409 (producto duplicado) sin trabar la cola
      if (err instanceof LanApiError && (err.status === 404 || err.status === 409)) {
        syncedCount += 1;
        index += 1;
        continue;
      }
      // Error de red: guardar lo pendiente para el próximo intento
      break;
    }
  }

  const remaining = queue.slice(index);
  saveOfflineQueue(remaining);

  return {
    syncedCount,
    remainingCount: remaining.length,
    latestState,
  };
}
