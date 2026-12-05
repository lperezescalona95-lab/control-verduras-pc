import type { LanConfig, NetworkInfo, UpdateStatus } from './index';

export interface ElectronAPI {
  isElectron: boolean;
  getConfig: () => Promise<LanConfig>;
  saveConfig: (config: Partial<LanConfig>) => Promise<{ config: LanConfig; networkInfo: NetworkInfo }>;
  getNetworkInfo: () => Promise<NetworkInfo>;
  checkForUpdates: () => Promise<void>;
  installUpdate: () => Promise<void>;
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
