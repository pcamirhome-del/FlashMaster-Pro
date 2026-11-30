export type TabId = 'details' | 'backup' | 'firmware' | 'tools' | 'pc';

export type FileCategory =
  | 'images'
  | 'videos'
  | 'audio'
  | 'programs'
  | 'folders'
  | 'other';

export interface ScannedEntry {
  id: string;
  name: string;
  path: string;
  parentPath: string;
  kind: 'file' | 'directory';
  size: number;
  lastModified: number;
  category: FileCategory;
  extension: string;
  handle: FileSystemFileHandle | FileSystemDirectoryHandle;
  parentHandle: FileSystemDirectoryHandle;
}

export interface UsbHardwareInfo {
  vid: string;
  pid: string;
  manufacturer: string;
  product: string;
  serialNumber: string;
  usbVersion: string;
  controllerId: string;
  firmwareRevision: string;
  source: 'webusb' | 'bridge' | 'manual' | 'none';
}

export interface VolumePartitionInfo {
  driveLetter: string;
  label: string;
  fileSystem: string;
  driveType: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  healthStatus: string;
  isSystemDrive: boolean;
  mountPath: string;
}

export interface BridgeStatus {
  connected: boolean;
  checking: boolean;
  url: string;
  osPlatform: string;
  nodeVersion: string;
  hostname: string;
  drives: VolumePartitionInfo[];
  usbDevices: UsbHardwareInfo[];
  lastError: string | null;
}

export interface BackupCategoryConfig {
  images: boolean;
  videos: boolean;
  audio: boolean;
  programs: boolean;
  other: boolean;
  folders: boolean;
  all: boolean;
}

export interface BackupProgressState {
  active: boolean;
  totalFiles: number;
  completedFiles: number;
  totalBytes: number;
  copiedBytes: number;
  currentFileName: string;
  speedMBps: number;
  errorCount: number;
  finished: boolean;
  cancelled: boolean;
  mode: 'directory' | 'zip' | null;
  lastBackupPath: string | null;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface FirmwareSearchResult {
  firmwareFileName: string;
  version: string;
  releaseYear: string;
  controllerNotes: string;
  summaryAr: string;
  sources: GroundingSource[];
}

export interface DiagnosticIssue {
  code: string;
  severity: 'error' | 'warning';
  titleAr: string;
  detailAr: string;
}

export interface DiagnosticReport {
  scannedAt: number;
  totalChecks: number;
  passedChecks: number;
  readSpeedMBps: number;
  writeSpeedMBps: number;
  avgLatencyMs: number;
  issues: DiagnosticIssue[];
  chkdskOutput?: string;
}

export interface RepairSearchResult {
  diagnosisAr: string;
  stepsAr: string[];
  recommendedTools: string[];
  sources: GroundingSource[];
}

export interface FormatLogEntry {
  id: string;
  path: string;
  status: string;
  timestamp: number;
}

export interface SavedFirmwareItem {
  id: string;
  fileName: string;
  vid: string;
  pid: string;
  controller: string;
  version: string;
  releaseYear: string;
  extractedAt: number;
  sizeBytes: number;
  sha256: string;
  sourceType: 'extracted' | 'imported' | 'descriptor';
  fileBuffer: ArrayBuffer;
  localBridgePath?: string;
}

export interface FirmwareExtractionResult {
  ok: boolean;
  fileName?: string;
  base64Data?: string;
  sizeBytes?: number;
  sha256?: string;
  savedPath?: string;
  metadata?: {
    vid: string;
    pid: string;
    controller: string;
    version: string;
    releaseYear: string;
    notes: string;
  };
  error?: string;
}

