/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- standalone browser module */
// One optional encrypted copy per browser profile. Never store the Lab cookie,
// owner code, decryption key, passphrase, cleartext rows or the Dataverse view.
import { keys, readSchedule, suggest, workbookRows } from './book.mjs';

const encoder = new TextEncoder();
const purpose = encoder.encode('Portfolio Beach / PE / local workbook / 1');
const random = (length) => crypto.getRandomValues(new Uint8Array(length));
const storeName = 'copies',
  slot = 'active';
export const conflict =
  'The saved copy changed in another tab. Download this workbook and reopen the saved copy before making more changes.';
const storageFailure =
  'Device storage is unavailable or full. Download a workbook to keep your changes.';
export async function deviceKey(passphrase, salt = random(16)) {
  if (
    passphrase.trim().length < 12 ||
    passphrase.length > 256 ||
    /^[\w-]{43}$/.test(passphrase.trim())
  )
    throw Error('Use 12 to 256 characters and a passphrase separate from the Lab access code.');
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { key, salt };
}

export async function seal(rows, { key, salt }) {
  const iv = random(12);
  const data = encoder.encode(JSON.stringify(workbookRows(rows)));
  const payload = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: purpose },
    key,
    data,
  );
  return { version: 1, revision: crypto.randomUUID(), iv, salt, payload };
}

export async function unseal(record, passphrase) {
  if (!record)
    throw Error('No saved portfolio in this browser. Open a workbook or add an investment.');
  if (
    record.version !== 1 ||
    record.salt?.length !== 16 ||
    record.iv?.length !== 12 ||
    typeof record.revision !== 'string'
  )
    throw Error('Unsupported saved copy. Open a workbook backup.');
  const credentials = await deviceKey(passphrase, record.salt);
  try {
    const decoded = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: record.iv, additionalData: purpose },
      credentials.key,
      record.payload,
    );
    const values = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded));
    const restored = readSchedule(values, suggest(values[0]), { excel: false, strict: true });
    if (restored.problems.length || !restored.positions.length || values[0].length !== keys.length)
      throw Error();
    return { credentials, rows: restored.positions, revision: record.revision };
  } catch {
    throw Error(
      'Could not unlock the saved copy. Check your passphrase or open a workbook backup.',
    );
  }
}

function database() {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open('portfolio-beach-private-pe', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = request.onblocked = () => reject(Error(storageFailure));
    request.onsuccess = () => resolve(request.result);
  });
}

// Check and write within the same IndexedDB transaction, so two tabs
// cannot both replace the same revision. A failed write keeps the old copy.
export async function accessDevice(change) {
  let db;
  try {
    db = await database();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, change ? 'readwrite' : 'readonly');
      const store = tx.objectStore(storeName);
      const read = store.get(slot);
      let error;
      tx.oncomplete = () => resolve(read.result);
      tx.onabort = () => reject(Error(error || storageFailure));
      read.onsuccess = () => {
        if (!change) return;
        if ((read.result?.revision ?? null) !== change.expected) {
          error =
            change.expected === null
              ? 'There is already a saved portfolio in this browser. Open it first to avoid overwriting your work.'
              : conflict;
          tx.abort();
          return;
        }
        if (change.record === null) store.delete(slot);
        else store.put(change.record, slot);
      };
    });
  } catch (e) {
    if (e.message === conflict || e.message.startsWith('There is already')) throw e;
    throw Error(storageFailure, { cause: e });
  } finally {
    db?.close();
  }
}

// Coalesce rapid edits and let only one revision save at a time.
export function autosaver(credentials, initial, notify, store = accessDevice) {
  let revision = initial,
    running = false,
    stopped = false,
    next = null;
  async function flush() {
    running = true;
    while (next && !stopped) {
      const snapshot = next;
      next = null;
      try {
        const record = await seal(snapshot, credentials);
        if (stopped) return;
        await store({ expected: revision, record });
        revision = record.revision;
      } catch (e) {
        if (!stopped) notify('failed', e.message);
        running = false;
        return;
      }
    }
    running = false;
    if (!stopped) notify('saved');
  }
  return {
    update(rows) {
      if (stopped) return;
      next = rows;
      notify('pending');
      if (!running) void flush();
    },
    stop() {
      stopped = true;
      next = null;
      credentials = null;
    },
    async remove() {
      if (running || stopped) throw Error('Wait for saving to finish first.');
      await store({ expected: revision, record: null });
    },
  };
}
