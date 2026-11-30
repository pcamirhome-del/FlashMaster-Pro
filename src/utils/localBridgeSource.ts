export const LOCAL_BRIDGE_PORT = 4789;
export const LOCAL_BRIDGE_URL = `http://127.0.0.1:${LOCAL_BRIDGE_PORT}`;

export const LOCAL_BRIDGE_SCRIPT = `#!/usr/bin/env node
/**
 * FlashMaster Pro — Local Windows Bridge Companion (local-bridge.mjs)
 * Zero-dependency Node.js ES Module for native Windows drive, PnP USB hardware,
 * Explorer integration, chkdsk diagnostics, secure wipe, and high-speed injection.
 *
 * Run: node local-bridge.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const PORT = 4789;
const HOST = '127.0.0.1';
const SYSTEM_DRIVE = (process.env.SystemDrive || 'C:').replace(':', '').toUpperCase();

function setCorsHeaders(req, res) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 2 * 1024 * 1024) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function validateDriveLetter(letter) {
  if (typeof letter !== 'string') return null;
  const clean = letter.replace(':', '').trim().toUpperCase();
  if (!/^[A-Z]$/.test(clean)) return null;
  return clean;
}

function isProtectedSystemDrive(letterOrPath) {
  if (typeof letterOrPath !== 'string') return true;
  const trimmed = letterOrPath.trim().toUpperCase();
  const match = trimmed.match(/^([A-Z]):/);
  if (match && match[1] === SYSTEM_DRIVE) return true;
  if (trimmed === SYSTEM_DRIVE) return true;
  return false;
}

async function runPowerShellJson(script) {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { maxBuffer: 10 * 1024 * 1024 }
  );
  const trimmed = (stdout || '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function getWindowsDrivesAndUsb() {
  const volumes = await runPowerShellJson(
    "Get-Volume | Where-Object { $_.DriveLetter -ne $null } | Select-Object DriveLetter, FileSystemLabel, FileSystem, DriveType, Size, SizeRemaining, HealthStatus | ConvertTo-Json -Compress"
  ).catch(() => []);

  const usbPnp = await runPowerShellJson(
    "Get-PnpDevice -Class DiskDrive,USB -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match 'USBSTOR|USB\\\\\\\\VID_' } | Select-Object FriendlyName, Manufacturer, InstanceId, Status | ConvertTo-Json -Compress"
  ).catch(() => []);

  const drives = volumes.map((v) => {
    const letter = String(v.DriveLetter || '').toUpperCase();
    const total = Number(v.Size || 0);
    const free = Number(v.SizeRemaining || 0);
    return {
      driveLetter: letter,
      label: v.FileSystemLabel || (letter === SYSTEM_DRIVE ? 'النظام (Windows)' : 'قرص محلي'),
      fileSystem: v.FileSystem || 'Unknown',
      driveType: String(v.DriveType || 'Unknown'),
      totalBytes: total,
      freeBytes: free,
      usedBytes: Math.max(0, total - free),
      healthStatus: String(v.HealthStatus || 'Healthy'),
      isSystemDrive: letter === SYSTEM_DRIVE,
      mountPath: letter ? \`\${letter}:\\\\\` : '',
    };
  });

  const usbDevices = usbPnp.map((d) => {
    const inst = String(d.InstanceId || '');
    const vidMatch = inst.match(/VID_([0-9A-F]{4})/i);
    const pidMatch = inst.match(/PID_([0-9A-F]{4})/i);
    const revMatch = inst.match(/REV_([0-9A-Za-z._]+)/i);
    const parts = inst.split('\\\\');
    const serial = parts.length >= 3 ? parts[parts.length - 1] : '';
    return {
      vid: vidMatch ? \`0x\${vidMatch[1].toUpperCase()}\` : '',
      pid: pidMatch ? \`0x\${pidMatch[1].toUpperCase()}\` : '',
      manufacturer: d.Manufacturer || 'غير محدد من الشريحة',
      product: d.FriendlyName || 'USB Mass Storage',
      serialNumber: serial || 'غير متاح',
      usbVersion: 'USB 2.0 / 3.x (PnP)',
      controllerId: inst,
      firmwareRevision: revMatch ? revMatch[1] : 'غير متاح من PnP',
      source: 'bridge',
    };
  });

  return { drives, usbDevices };
}

// Prebuild CRC32 table for valid unique micro-PNG generation
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
const BASE_PNG_HEAD = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
  0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 8, 0, 0, 0, 8, 8, 2, 0, 0, 0, 75, 109, 41, 220,
  0, 0, 0, 22, 73, 68, 65, 84, 120, 156, 99, 100, 96, 248, 207, 192, 192, 192, 196, 128, 36, 48, 130, 0, 0, 122, 24, 1, 209, 250, 194, 49, 232
]);
const PNG_IEND = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);

function createUniqueMicroPng(index) {
  const noise = crypto.randomBytes(768);
  const meta = Buffer.from(\`FlashMaster\\0Decoy-\${index}-\${noise.toString('base64')}\`, 'ascii');
  return Buffer.concat([BASE_PNG_HEAD, pngChunk('tEXt', meta), PNG_IEND]);
}

async function overwriteAndDeleteFile(filePath) {
  const stat = await fsp.stat(filePath);
  const size = stat.size;
  if (size > 0) {
    const fh = await fsp.open(filePath, 'r+');
    try {
      const chunkSize = Math.min(size, 65536);
      const zeroBuf = Buffer.alloc(chunkSize, 0x00);
      const ffBuf = Buffer.alloc(chunkSize, 0xff);
      for (const passBuf of [zeroBuf, ffBuf, null]) {
        let offset = 0;
        while (offset < size) {
          const toWrite = Math.min(chunkSize, size - offset);
          const buf = passBuf ? passBuf.subarray(0, toWrite) : crypto.randomBytes(toWrite);
          await fh.write(buf, 0, toWrite, offset);
          offset += toWrite;
        }
        await fh.sync();
      }
    } finally {
      await fh.close();
    }
  }
  await fsp.unlink(filePath);
}

async function collectFilesRecursive(dirPath, list = []) {
  const entries = await fsp.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'System Volume Information' || entry.name === '$RECYCLE.BIN') continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      await collectFilesRecursive(full, list);
    } else if (entry.isFile()) {
      list.push(full);
    }
  }
  return list;
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', \`http://\${HOST}:\${PORT}\`);

  try {
    if (req.method === 'GET' && reqUrl.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        platform: process.platform,
        nodeVersion: process.version,
        hostname: os.hostname(),
        systemDrive: SYSTEM_DRIVE,
      });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/drives') {
      const data = await getWindowsDrivesAndUsb();
      sendJson(res, 200, data);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/folder-info') {
      const body = await readJsonBody(req);
      const targetPath = path.resolve(String(body.targetPath || ''));
      const stat = await fsp.stat(targetPath);
      const entries = await fsp.readdir(targetPath, { withFileTypes: true });
      let earliestMs = stat.birthtimeMs || stat.mtimeMs;
      for (const e of entries.slice(0, 100)) {
        try {
          const s = await fsp.stat(path.join(targetPath, e.name));
          const t = s.birthtimeMs || s.mtimeMs;
          if (t > 0 && t < earliestMs) earliestMs = t;
        } catch {}
      }
      sendJson(res, 200, {
        targetPath,
        birthtimeMs: stat.birthtimeMs,
        earliestItemMs: earliestMs,
        entryCount: entries.length,
      });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/open-explorer') {
      const body = await readJsonBody(req);
      const filePath = path.resolve(String(body.filePath || ''));
      if (!fs.existsSync(filePath)) {
        sendJson(res, 404, { error: 'المسار غير موجود على الجهاز: ' + filePath });
        return;
      }
      const child = spawn('explorer.exe', [\`/select,\${filePath}\`], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      sendJson(res, 200, { ok: true, openedPath: filePath });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/chkdsk') {
      const body = await readJsonBody(req);
      const letter = validateDriveLetter(body.driveLetter);
      if (!letter) {
        sendJson(res, 400, { error: 'حرف القرص غير صالح.' });
        return;
      }
      const { stdout, stderr } = await execFileAsync('chkdsk.exe', [\`\${letter}:\`, '/scan'], {
        maxBuffer: 4 * 1024 * 1024,
      }).catch((e) => ({ stdout: e.stdout || '', stderr: e.stderr || e.message }));
      sendJson(res, 200, {
        ok: true,
        output: \`\${stdout}\n\${stderr}\`.trim(),
      });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/repair-volume') {
      const body = await readJsonBody(req);
      const letter = validateDriveLetter(body.driveLetter);
      if (!letter || isProtectedSystemDrive(letter)) {
        sendJson(res, 403, { error: 'لا يمكن تشغيل الإصلاح التلقائي على قرص النظام النشط مباشرة.' });
        return;
      }
      const { stdout, stderr } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', \`Repair-Volume -DriveLetter \${letter} -Scan\`],
        { maxBuffer: 4 * 1024 * 1024 }
      ).catch((e) => ({ stdout: e.stdout || '', stderr: e.stderr || e.message }));
      sendJson(res, 200, { ok: true, output: \`\${stdout}\n\${stderr}\`.trim() });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/format-quick') {
      const body = await readJsonBody(req);
      const letter = validateDriveLetter(body.driveLetter);
      const fsType = ['NTFS', 'EXFAT', 'FAT32'].includes(String(body.fileSystem || '').toUpperCase())
        ? String(body.fileSystem).toUpperCase()
        : 'EXFAT';

      if (body.confirmToken !== 'CONFIRM_FORMAT') {
        sendJson(res, 400, { error: 'مطلوب تأكيد صريح لتنفيذ الفورمات.' });
        return;
      }
      if (!letter || isProtectedSystemDrive(letter)) {
        sendJson(res, 403, { error: 'حظر أمني: ممنوع فورمات بارتيشن نظام التشغيل C: نهائياً!' });
        return;
      }

      const { stdout, stderr } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', \`Format-Volume -DriveLetter \${letter} -FileSystem \${fsType} -Full:$false -Confirm:$false\`],
        { maxBuffer: 4 * 1024 * 1024 }
      );
      sendJson(res, 200, { ok: true, message: 'تم الفورمات', output: \`\${stdout}\n\${stderr}\`.trim() });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/format-secure') {
      const body = await readJsonBody(req);
      const targetPath = path.resolve(String(body.targetPath || ''));
      if (body.confirmToken !== 'CONFIRM_FORMAT') {
        sendJson(res, 400, { error: 'مطلوب تأكيد صريح لتنفيذ الفورمات القوي.' });
        return;
      }
      if (isProtectedSystemDrive(targetPath)) {
        sendJson(res, 403, { error: 'حظر أمني: ممنوع المسح القوي لبارتيشن نظام التشغيل C:!' });
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      const files = await collectFilesRecursive(targetPath);
      const total = files.length;
      for (let i = 0; i < total; i++) {
        const f = files[i];
        try {
          await overwriteAndDeleteFile(f);
          res.write(JSON.stringify({ type: 'progress', index: i + 1, total, path: f, status: 'تم الإتلاف بـ 3 تمريرات والحذف' }) + '\\n');
        } catch (err) {
          res.write(JSON.stringify({ type: 'error', path: f, status: err.message }) + '\\n');
        }
      }

      // Run cipher /w on drive root if Windows drive letter
      const driveMatch = targetPath.match(/^([A-Z]):/i);
      if (driveMatch && !isProtectedSystemDrive(driveMatch[1])) {
        res.write(JSON.stringify({ type: 'status', status: \`جاري مسح المساحة الحرة عبر cipher /w:\${driveMatch[1]}:\\...\` }) + '\\n');
        await execFileAsync('cipher.exe', [\`/w:\${driveMatch[1]}:\\\\\`]).catch(() => {});
      }

      res.write(JSON.stringify({ type: 'done', message: 'تم الفورمات القوي وإتلاف البيانات نهائياً' }) + '\\n');
      res.end();
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/inject-decoys') {
      const body = await readJsonBody(req);
      const targetPath = path.resolve(String(body.targetPath || ''));
      const totalFiles = Math.min(Math.max(Number(body.count || 50000), 1000), 100000);
      if (isProtectedSystemDrive(targetPath) && targetPath.length <= 3) {
        sendJson(res, 403, { error: 'يرجى تحديد مجلد فرعي أو بارتيشن غير نظام التشغيل.' });
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      const perFolder = 1000;
      const folderCount = Math.ceil(totalFiles / perFolder);
      let injected = 0;
      const startTime = Date.now();

      for (let fIdx = 0; fIdx < folderCount; fIdx++) {
        const dirName = \`_inj_\${String(fIdx + 1).padStart(3, '0')}\`;
        const dirPath = path.join(targetPath, dirName);
        await fsp.mkdir(dirPath, { recursive: true });
        const limit = Math.min(perFolder, totalFiles - injected);

        // Parallel batch of 64 writes per micro-batch
        for (let offset = 0; offset < limit; offset += 64) {
          const batchEnd = Math.min(limit, offset + 64);
          const tasks = [];
          for (let j = offset; j < batchEnd; j++) {
            const globalIndex = injected + (j - offset) + 1;
            const fileName = \`img_\${String(globalIndex).padStart(5, '0')}.png\`;
            tasks.push(fsp.writeFile(path.join(dirPath, fileName), createUniqueMicroPng(globalIndex)));
          }
          await Promise.all(tasks);
          injected += tasks.length;
          if (injected % 500 === 0 || injected === totalFiles) {
            const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
            res.write(
              JSON.stringify({
                type: 'progress',
                injected,
                total: totalFiles,
                rate: Math.round(injected / elapsedSec),
                elapsedSec: Number(elapsedSec.toFixed(1)),
              }) + '\\n'
            );
          }
        }
      }

      res.write(JSON.stringify({ type: 'done', injected, message: 'تم الحقن' }) + '\\n');
      res.end();
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/extract-firmware') {
      const body = await readJsonBody(req);
      const vid = String(body.vid || '').trim();
      const pid = String(body.pid || '').trim();
      const controller = String(body.controller || '').trim();
      const driveLetter = validateDriveLetter(body.driveLetter || '');

      const pnpDrivers = await runPowerShellJson(
        "Get-CimInstance Win32_PnPSignedDriver -ErrorAction SilentlyContinue | Where-Object { $_.DeviceID -match 'USBSTOR|USB\\\\\\\\VID_' } | Select-Object DeviceName, DeviceID, DriverVersion, DriverDate, InfName, Manufacturer, HardwareID | ConvertTo-Json -Compress"
      ).catch(() => []);

      const matching = pnpDrivers.filter((d) => {
        const idStr = String(d.DeviceID || '').toUpperCase();
        if (vid && !idStr.includes(vid.replace(/^0x/i, '').toUpperCase())) return false;
        if (pid && !idStr.includes(pid.replace(/^0x/i, '').toUpperCase())) return false;
        return true;
      });
      const chosen = matching[0] || pnpDrivers[0] || null;

      let infText = '';
      if (chosen?.InfName) {
        const infPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'INF', String(chosen.InfName));
        if (fs.existsSync(infPath)) {
          infText = await fsp.readFile(infPath, 'utf8').catch(() => '');
        }
      }

      const { drives, usbDevices } = await getWindowsDrivesAndUsb();
      const matchedDrive = driveLetter ? drives.find((d) => d.driveLetter === driveLetter) : drives.find((d) => !d.isSystemDrive);
      const matchedUsb = usbDevices[0] || null;

      const driverDateStr = String(chosen?.DriverDate || '');
      const yearMatch = driverDateStr.match(/^(\d{4})/);
      const extractedVid = vid || matchedUsb?.vid || 'غير محدد';
      const extractedPid = pid || matchedUsb?.pid || 'غير محدد';
      const extractedController = controller || matchedUsb?.controllerId || String(chosen?.DeviceID || 'غير محدد');
      const extractedVersion = String(chosen?.DriverVersion || matchedUsb?.firmwareRevision || 'غير محدد');
      const extractedYear = yearMatch ? yearMatch[1] : 'غير محدد';

      const payloadObj = {
        format: 'FlashMaster-Firmware-Extract-v1',
        extractedAt: new Date().toISOString(),
        hardware: {
          vid: extractedVid,
          pid: extractedPid,
          controller: extractedController,
          manufacturer: chosen?.Manufacturer || matchedUsb?.manufacturer || 'غير محدد',
          product: chosen?.DeviceName || matchedUsb?.product || 'غير محدد',
          serialNumber: matchedUsb?.serialNumber || 'غير متاح',
          firmwareRevision: matchedUsb?.firmwareRevision || 'غير محدد',
        },
        windowsDriver: chosen || null,
        volume: matchedDrive || null,
        infContent: infText ? infText.slice(0, 65536) : null,
        rawNandRomNotice:
          'تم استخراج بيانات الشريحة والتعريف النظامي (.inf / PnP) الحقيقية. تفريغ ذاكرة ROM الداخلية الخام يتطلب أداة المصنع (MPTool) الخاصة بالشريحة.',
      };

      const rawJsonBuf = Buffer.from(JSON.stringify(payloadObj, null, 2), 'utf8');
      const sha256 = crypto.createHash('sha256').update(rawJsonBuf).digest('hex').toLowerCase();
      const safeVid = extractedVid.replace(/[^0-9A-Za-z]/g, '') || 'USB';
      const safePid = extractedPid.replace(/[^0-9A-Za-z]/g, '') || 'DEV';
      const fileName = \`firmware_\${safeVid}_\${safePid}_\${Date.now()}.fmpkg.json\`;

      sendJson(res, 200, {
        ok: true,
        fileName,
        base64Data: rawJsonBuf.toString('base64'),
        sizeBytes: rawJsonBuf.length,
        sha256,
        metadata: {
          vid: extractedVid,
          pid: extractedPid,
          controller: extractedController,
          version: extractedVersion,
          releaseYear: extractedYear,
          notes: payloadObj.rawNandRomNotice,
        },
      });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/flash-firmware') {
      const body = await readJsonBody(req);
      const packagePath = body.packagePath ? path.resolve(String(body.packagePath)) : '';
      const expectedSha256 = String(body.expectedSha256 || '').trim().toLowerCase();
      const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
      const fileName = typeof body.fileName === 'string' ? path.basename(body.fileName) : '';

      let targetExecPath = packagePath;
      let fileBuf;

      if (packagePath) {
        if (!fs.existsSync(packagePath)) {
          sendJson(res, 404, { error: 'ملف أداة السوفت غير موجود في المسار المحدد.' });
          return;
        }
        fileBuf = await fsp.readFile(packagePath);
      } else if (fileBase64 && fileName) {
        fileBuf = Buffer.from(fileBase64, 'base64');
        const tempDir = path.join(os.tmpdir(), 'flashmaster_fw');
        await fsp.mkdir(tempDir, { recursive: true });
        targetExecPath = path.join(tempDir, fileName);
        await fsp.writeFile(targetExecPath, fileBuf);
      } else {
        sendJson(res, 400, { error: 'يرجى تحديد ملف السوفت وير أو مساره للتثبيت.' });
        return;
      }

      const actualSha256 = crypto.createHash('sha256').update(fileBuf).digest('hex').toLowerCase();
      if (expectedSha256 && actualSha256 !== expectedSha256) {
        sendJson(res, 400, {
          error: 'فشل التحقق من بصمة SHA-256 للملف! تم إيقاف التثبيت حمايةً للفلاشة.',
          actualSha256,
        });
        return;
      }
      const ext = path.extname(targetExecPath).toLowerCase();
      if (ext !== '.exe' && ext !== '.msi') {
        sendJson(res, 400, {
          error: 'ملف البيانات المستخرج (.json / .bin) هو حزمة توصيف/بيانات فقط؛ التثبيت الفعلي على الشريحة يتطلب أداة تحديث تنفيذية (.exe / .msi) مطابقة للمتحكم.',
          actualSha256,
        });
        return;
      }
      const child = spawn(targetExecPath, [], { detached: true, stdio: 'ignore' });
      child.unref();
      sendJson(res, 200, { ok: true, actualSha256, message: 'تم التحقق من SHA-256 وتشغيل أداة السوفت بنجاح.' });
      return;
    }

    sendJson(res, 404, { error: 'المسار غير معروف' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'خطأ داخلي في المساعد المحلي' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(\`FlashMaster Pro Local Bridge running at http://\${HOST}:\${PORT}\`);
  console.log(\`Protected System Drive: \${SYSTEM_DRIVE}:\`);
});
`;

export function downloadLocalBridgeScript() {
  const blob = new Blob([LOCAL_BRIDGE_SCRIPT], { type: 'text/javascript;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'local-bridge.mjs';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadStartBridgeBat() {
  const bat = `@echo off
title FlashMaster Pro - Local Windows Bridge
echo Starting FlashMaster Pro Local Bridge on http://127.0.0.1:4789 ...
node "%~dp0local-bridge.mjs"
pause
`;
  const blob = new Blob([bat], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'start-bridge.bat';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
