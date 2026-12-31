import type {
  A2ImportResult,
  LanConfig,
  NetworkInfo,
  UpdateStatus,
} from './index';

export interface ElectronAPI {
  isElectron: boolean;
  getConfig: () => Promise<LanConfig>;
  saveConfig: (config: Partial<LanConfig>) => Promise<{ config: LanConfig; networkInfo: NetworkInfo }>;
  getNetworkInfo: () => Promise<NetworkInfo>;
  selectA2Folder: (defaultPath?: string) => Promise<{ canceled: boolean; folderPath: string }>;
  importA2Folder: (payload: {
    folderPath: string;
    storeId?: string;
    lanBaseUrl?: string | null;
  }) => Promise<A2ImportResult>;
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
