// Backup files land in the phone's Download folder and hold customer names and
// phone numbers, so they are locked with the owner's password (AES-GCM, key from
// PBKDF2). The phone keeps the derived key, never the password, so the daily
// automatic backup needs no prompt.
const FORMAT = 'orderrestro-backup-locked';
const ITERATIONS = 150000;
const enc = new TextEncoder();

const b64 = (bytes) => {
  let s = '';
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** What the phone stores to lock backups from now on: { salt, key } (the key cannot be read back out). */
export async function makeBackupKey(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64(salt), key: await derive(password, salt, ITERATIONS) };
}

export async function lockBackup(text, { salt, key }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return JSON.stringify({ format: FORMAT, version: 1, iterations: ITERATIONS, salt, iv: b64(iv), data: b64(data) });
}

export function isLocked(text) {
  return text.slice(0, 80).includes(FORMAT);
}

export async function unlockBackup(text, password) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('That file is damaged: it is not a complete backup.');
  }
  if (file.format !== FORMAT || file.version !== 1) throw new Error('This backup was made by a newer version of the app. Update the app first.');
  if (!password) throw new Error('This backup is locked. Enter the password it was made with.');
  try {
    const key = await derive(password, unb64(file.salt), Math.min(Number(file.iterations) || ITERATIONS, 1_000_000));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.data)));
  } catch {
    throw new Error('That password does not open this backup.');
  }
}
