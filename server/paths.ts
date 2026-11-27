import fs from 'node:fs';
import path from 'node:path';

function resolveDataDir(): string {
  const candidates = [
    process.env.DATA_DIR?.trim(),
    process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim(),
    process.env.RENDER_DISK_PATH?.trim(),
  ];
  const explicit = candidates.find((val) => val && !val.startsWith('MY_'));

  if (explicit) {
    return path.resolve(explicit);
  }

  // Common Railway / Docker / VPS persistent volume mount path
  const commonAppData = '/app/data';
  try {
    if (fs.existsSync(commonAppData) && fs.statSync(commonAppData).isDirectory()) {
      const cwd = path.resolve(process.cwd());
      if (cwd === '/app' || cwd === commonAppData) {
        return commonAppData;
      }
      // If /app/data is a distinct mounted volume in container, prefer it
      try {
        const appStat = fs.statSync('/app');
        const dataStat = fs.statSync(commonAppData);
        if (appStat.dev !== dataStat.dev) {
          return commonAppData;
        }
      } catch {
        // Ignore stat errors
      }
    }
  } catch {
    // Ignore fs errors
  }

  return path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveDataDir();
export const DB_FILE = path.join(DATA_DIR, 'carromx-db.json');
export const WA_AUTH_DIR = path.join(DATA_DIR, 'wa-auth');
export const WA_CREDS_FILE = path.join(WA_AUTH_DIR, 'creds.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session-secret');

function detectMountedVolume(dirPath: string): boolean {
  if (
    process.env.DATA_DIR?.trim() ||
    process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim() ||
    process.env.RENDER_DISK_PATH?.trim()
  ) {
    return true;
  }

  try {
    if (!fs.existsSync(dirPath)) return false;
    const targetStat = fs.statSync(dirPath);
    const parentStat = fs.statSync(path.dirname(dirPath));
    if (targetStat.dev !== parentStat.dev) {
      return true;
    }
  } catch {
    // Ignore stat errors
  }

  try {
    if (fs.existsSync('/proc/mounts')) {
      const mounts = fs.readFileSync('/proc/mounts', 'utf-8');
      const normalized = path.resolve(dirPath);
      const lines = mounts.split('\n');
      for (const line of lines) {
        const parts = line.split(' ');
        const mountPoint = parts[1];
        if (mountPoint && mountPoint !== '/' && normalized.startsWith(mountPoint)) {
          return true;
        }
      }
    }
  } catch {
    // Ignore /proc/mounts read failures (e.g. non-Linux hosts)
  }

  return false;
}

export function getStorageStatus(): {
  dataDir: string;
  isPersistentVolume: boolean;
  hasWaSession: boolean;
} {
  return {
    dataDir: DATA_DIR,
    isPersistentVolume: detectMountedVolume(DATA_DIR),
    hasWaSession: fs.existsSync(WA_CREDS_FILE),
  };
}
