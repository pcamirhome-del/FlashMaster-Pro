import type { FileCategory, ScannedEntry } from '../types/flashmaster';

const IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'svg', 'raw', 'ico', 'tiff', 'tif', 'cr2', 'nef', 'arw'
]);

const VIDEO_EXTS = new Set([
  'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv', '3gp', 'm4v', 'ts'
]);

const AUDIO_EXTS = new Set([
  'mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'wma', 'opus'
]);

const PROGRAM_EXTS = new Set([
  'exe', 'msi', 'apk', 'bat', 'cmd', 'ps1', 'dmg', 'deb', 'rpm', 'zip', 'rar', '7z', 'iso', 'appimage'
]);

export function getExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === filename.length - 1) return '';
  return filename.slice(dotIdx + 1).toLowerCase();
}

export function classifyFile(name: string, kind: 'file' | 'directory'): FileCategory {
  if (kind === 'directory') return 'folders';
  const ext = getExtension(name);
  if (IMAGE_EXTS.has(ext)) return 'images';
  if (VIDEO_EXTS.has(ext)) return 'videos';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (PROGRAM_EXTS.has(ext)) return 'programs';
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[i]}`;
}

export function formatDateAr(timestampMs: number | null | undefined): string {
  if (!timestampMs || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'غير متاح من شريحة الهاردوير';
  }
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestampMs));
  } catch {
    return new Date(timestampMs).toISOString();
  }
}

export function getCategoryLabelAr(cat: FileCategory | 'all'): string {
  switch (cat) {
    case 'all': return 'الكل';
    case 'images': return 'الصور';
    case 'videos': return 'الفيديوهات';
    case 'audio': return 'الصوتيات';
    case 'folders': return 'فولدرات';
    case 'other': return 'ملفات أخرى';
    case 'programs': return 'برامج';
  }
}

// Pure CRC32 for real uncompressed ZIP archive creation (Mobile fallback)
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export async function buildZipArchiveBlob(
  files: ScannedEntry[],
  onProgress: (completed: number, total: number, currentName: string, bytesAdded: number) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const encoder = new TextEncoder();
  const localChunks: BlobPart[] = [];
  const centralDirs: Uint8Array[] = [];
  let offset = 0;
  let completed = 0;

  for (const entry of files) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (entry.kind !== 'file') {
      completed++;
      continue;
    }

    const fileHandle = entry.handle as FileSystemFileHandle;
    const file = await fileHandle.getFile();
    const data = new Uint8Array(await file.arrayBuffer());
    const crc = crc32Bytes(data);
    const nameBytes = encoder.encode(entry.path.replace(/^\/+/, ''));

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Store (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralDirs.push(centralHeader);

    offset += localHeader.length + data.length;
    completed++;
    onProgress(completed, files.length, entry.name, data.length);
  }

  let centralSize = 0;
  for (const cd of centralDirs) {
    localChunks.push(cd as unknown as BlobPart);
    centralSize += cd.length;
  }

  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, centralDirs.length, true);
  ev.setUint16(10, centralDirs.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  localChunks.push(endRecord);

  return new Blob(localChunks, { type: 'application/zip' });
}
