import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  hasRegisteredWhatsAppCreds,
  initRealWhatsAppOnBoot,
  shutdownSocketForBackupRestore,
} from './baileys.ts';
import { WA_AUTH_DIR } from './paths.ts';
import { store, type DatabaseState } from './store.ts';

interface BackupInnerPayload {
  format: 'carromx-encrypted-backup-v1';
  createdAt: string;
  waAuthFiles: Record<string, string>;
  state: DatabaseState;
}

interface EncryptedBackupEnvelope {
  app: 'CARROM-X';
  version: 1;
  alg: 'aes-256-gcm';
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

function readWaAuthFiles(): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(WA_AUTH_DIR)) return result;

  const entries = fs.readdirSync(WA_AUTH_DIR, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(WA_AUTH_DIR, entry.name);
    result[entry.name] = fs.readFileSync(fullPath).toString('base64');
  }
  return result;
}

export function createEncryptedBackup(password: string): {
  backupText: string;
  filename: string;
  createdAt: string;
  includesWaSession: boolean;
} {
  const cleanPass = password.trim();
  if (cleanPass.length < 4) {
    throw new Error('ব্যাকআপ পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
  }

  const createdAt = new Date().toISOString();
  const waAuthFiles = readWaAuthFiles();
  const inner: BackupInnerPayload = {
    format: 'carromx-encrypted-backup-v1',
    createdAt,
    waAuthFiles,
    state: store.getState(),
  };

  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(cleanPass, salt, 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const plaintext = Buffer.from(JSON.stringify(inner), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: EncryptedBackupEnvelope = {
    app: 'CARROM-X',
    version: 1,
    alg: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };

  const dateStamp = createdAt.slice(0, 10);
  return {
    backupText: JSON.stringify(envelope, null, 2),
    filename: `carromx-backup-${dateStamp}.json`,
    createdAt,
    includesWaSession: Object.keys(waAuthFiles).length > 0,
  };
}

export async function restoreEncryptedBackup(
  password: string,
  rawBackupInput: string
): Promise<{ includesWaSession: boolean; waReconnectAttempted: boolean }> {
  const cleanPass = password.trim();
  if (cleanPass.length < 4) {
    throw new Error('রিস্টোর করার জন্য কমপক্ষে ৪ অক্ষরের সঠিক পাসওয়ার্ড দিন।');
  }

  let parsedEnvelope: EncryptedBackupEnvelope;
  try {
    parsedEnvelope = JSON.parse(rawBackupInput.trim()) as EncryptedBackupEnvelope;
  } catch {
    throw new Error('ব্যাকআপ ফরম্যাট সঠিক নয় (বৈধ JSON ব্যাকআপ দিন)।');
  }

  if (
    !parsedEnvelope ||
    parsedEnvelope.app !== 'CARROM-X' ||
    parsedEnvelope.alg !== 'aes-256-gcm' ||
    !parsedEnvelope.salt ||
    !parsedEnvelope.iv ||
    !parsedEnvelope.tag ||
    !parsedEnvelope.data
  ) {
    throw new Error('এটি CARROM X-এর বৈধ এনক্রিপ্টেড ব্যাকআপ নয়।');
  }

  let inner: BackupInnerPayload;
  try {
    const salt = Buffer.from(parsedEnvelope.salt, 'base64');
    const iv = Buffer.from(parsedEnvelope.iv, 'base64');
    const tag = Buffer.from(parsedEnvelope.tag, 'base64');
    const encrypted = Buffer.from(parsedEnvelope.data, 'base64');
    const key = crypto.scryptSync(cleanPass, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf-8');
    inner = JSON.parse(decrypted) as BackupInnerPayload;
  } catch {
    throw new Error('ভুল ব্যাকআপ পাসওয়ার্ড বা নষ্ট ব্যাকআপ ফাইল।');
  }

  if (!inner || inner.format !== 'carromx-encrypted-backup-v1' || !inner.state) {
    throw new Error('ডিক্রিপ্ট করা ব্যাকআপের ভেতরে সঠিক ডেটা পাওয়া যায়নি।');
  }

  // Safely shut down any active WhatsApp socket before replacing auth files
  shutdownSocketForBackupRestore();

  fs.rmSync(WA_AUTH_DIR, { recursive: true, force: true });
  const authEntries = Object.entries(inner.waAuthFiles || {});
  if (authEntries.length > 0) {
    fs.mkdirSync(WA_AUTH_DIR, { recursive: true });
    for (const [name, b64] of authEntries) {
      const safeName = path.basename(name);
      if (!safeName || safeName === '.' || safeName === '..') continue;
      fs.writeFileSync(path.join(WA_AUTH_DIR, safeName), Buffer.from(b64, 'base64'));
    }
  }

  store.replaceState(inner.state);

  const cfg = store.getState().whatsappConfig;
  let waReconnectAttempted = false;
  if (cfg.connectionMode !== 'external_api' && hasRegisteredWhatsAppCreds()) {
    waReconnectAttempted = true;
    void initRealWhatsAppOnBoot().catch(() => {});
  }

  return {
    includesWaSession: authEntries.length > 0,
    waReconnectAttempted,
  };
}
