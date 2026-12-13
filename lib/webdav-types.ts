export interface WebDavPluginConfig {
  id: string;
  name: string;
  version: string;
  author: string;
  uiLabel: string;
  description: string;
  user: string;
  password: string;
  port: number;
  rootMode: 'auto' | 'manual';
  manualRoot: string;
  readOnly: boolean;
  maxClients: number;
  idleSec: number;
  streamHwmKb: number;
  lockTtlSec: number;
  enableLocks: boolean;
  enableRange: boolean;
}

export interface VetroManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
  permissions: string[];
  author: string;
  description: string;
  main: string;
  ui: {
    label: string;
  };
}

export interface VetroPluginPackage {
  format: 'vetro-plugin';
  version: number;
  manifest: VetroManifest;
  files: {
    'README.md': string;
    'index.js': string;
  };
}

export interface ComplianceCheckResult {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface RamBudgetEstimate {
  streamSocketKb: number;
  lockTableKb: number;
  xmlStreamLineKb: number;
  mountAndLogCacheKb: number;
  totalOverheadKb: number;
  peakTransferRamMb: number;
}

export const DEFAULT_PLUGIN_CONFIG: WebDavPluginConfig = {
  id: 'webdav-server',
  name: 'USB WebDAV Server',
  version: '0.1.0',
  author: 'Vetro Community',
  uiLabel: 'WebDAV',
  description:
    'Low-RAM WebDAV server for the TV USB drive. Pure Node HTTP + FS streams, PBKDF2 password hash, HTTP Range seeking, Finder/Explorer LOCK support, and /proc/mounts USB auto-detection.',
  user: 'tv',
  password: 'tv',
  port: 8085,
  rootMode: 'auto',
  manualRoot: '/dtv/usb/sda1',
  readOnly: false,
  maxClients: 4,
  idleSec: 120,
  streamHwmKb: 32,
  lockTtlSec: 300,
  enableLocks: true,
  enableRange: true,
};
