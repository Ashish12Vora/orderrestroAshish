// Key material for encryption at rest (fiscal credentials, webhook signing
// secrets). Each purpose gets its own env var so that a JWT_SECRET rotation
// does not silently orphan stored ciphertext, and so a leaked webhook secret
// is not also session-signing material.
//
// Falling back to JWT_SECRET keeps old installs working, but it logs a loud
// warning: every value encrypted while the fallback is used becomes
// undecryptable the moment JWT_SECRET changes. A dedicated key can also be
// supplied from a file (`<NAME>_FILE`), which keeps it out of `docker inspect`
// and the process environment.
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';

const warned = new Set<string>();

function fromFile(config: ConfigService, envName: string): string | undefined {
  const file = config.get<string>(`${envName}_FILE`);
  if (!file) return undefined;
  try {
    const value = readFileSync(file, 'utf8').trim();
    return value || undefined;
  } catch (err) {
    throw new Error(
      `${envName}_FILE is set but cannot be read: ${String(err)}`,
    );
  }
}

/**
 * The raw key material for one purpose: `<NAME>_FILE`, then `<NAME>`, then
 * JWT_SECRET (with a one-time warning per process).
 */
export function encryptionKeyMaterial(
  config: ConfigService,
  envName: string,
): string {
  const dedicated =
    fromFile(config, envName) ?? config.get<string>(envName)?.trim();
  if (dedicated) return dedicated;

  if (!warned.has(envName)) {
    warned.add(envName);
    new Logger('KeyMaterial').warn(
      `${envName} is not set — deriving key material from JWT_SECRET. ` +
        `Rotating JWT_SECRET will make every value encrypted with this key ` +
        `unreadable, and a leaked JWT_SECRET also exposes it. Set ${envName} ` +
        `(or ${envName}_FILE) in production.`,
    );
  }
  return config.getOrThrow<string>('JWT_SECRET');
}
