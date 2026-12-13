// Key material for encryption at rest. These tests pin the property the
// security finding was about: a dedicated key (env or _FILE) must decouple
// stored ciphertext from JWT_SECRET, so a JWT rotation does not orphan it.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encryptionKeyMaterial } from './key-material';

function config(values: Record<string, string | undefined>) {
  return {
    get: (k: string) => values[k],
    getOrThrow: (k: string) => {
      const v = values[k];
      if (v === undefined) throw new Error(`missing ${k}`);
      return v;
    },
  } as never;
}

describe('encryptionKeyMaterial', () => {
  it('prefers the dedicated env var over JWT_SECRET', () => {
    expect(
      encryptionKeyMaterial(
        config({ MYDATA_KEY: 'dedicated-key', JWT_SECRET: 'jwt' }),
        'MYDATA_KEY',
      ),
    ).toBe('dedicated-key');
  });

  it('reads <NAME>_FILE, which keeps the key out of the process env', () => {
    const dir = mkdtempSync(join(tmpdir(), 'keymat-'));
    const file = join(dir, 'mydata.key');
    writeFileSync(file, '  file-key\n');
    expect(
      encryptionKeyMaterial(
        config({
          MYDATA_KEY_FILE: file,
          MYDATA_KEY: 'env-key',
          JWT_SECRET: 'jwt',
        }),
        'MYDATA_KEY',
      ),
    ).toBe('file-key');
  });

  it('falls back to JWT_SECRET when no dedicated key exists', () => {
    expect(
      encryptionKeyMaterial(config({ JWT_SECRET: 'jwt' }), 'WEBHOOK_KEY'),
    ).toBe('jwt');
  });

  it('fails loudly when <NAME>_FILE points at an unreadable file', () => {
    expect(() =>
      encryptionKeyMaterial(
        config({ VERIFACTU_KEY_FILE: '/nonexistent/nope.key' }),
        'VERIFACTU_KEY',
      ),
    ).toThrow(/cannot be read/);
  });

  it('treats an empty dedicated value as unset', () => {
    expect(
      encryptionKeyMaterial(
        config({ MYDATA_KEY: '   ', JWT_SECRET: 'jwt' }),
        'MYDATA_KEY',
      ),
    ).toBe('jwt');
  });
});
