import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocked, lockBackup, makeBackupKey, unlockBackup } from './backup-crypto.js';

test('a backup opens only with its password and leaks nothing', async () => {
  const text = JSON.stringify({ sales: [{ customer: { name: 'Asha', phone: '9876543210' } }] });
  const locked = await lockBackup(text, await makeBackupKey('secret-pass'));
  assert.ok(isLocked(locked));
  assert.ok(!isLocked(text));
  assert.ok(!locked.includes('Asha') && !locked.includes('9876543210'));
  assert.equal(await unlockBackup(locked, 'secret-pass'), text);
  await assert.rejects(unlockBackup(locked, 'wrong'), /does not open/);
  await assert.rejects(unlockBackup(locked, ''), /Enter the password/);
});
