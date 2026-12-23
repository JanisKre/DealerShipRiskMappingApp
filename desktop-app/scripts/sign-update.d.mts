// Types for the parts of the plain Node script that tests import.
import type { KeyObject } from "node:crypto";

export interface EncryptedKey {
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

export const UPDATE_FILES: string[];

export function createKey(passphrase: string): {
  publicKey: string;
  encrypted: EncryptedKey;
};

export function openKey(encrypted: EncryptedKey, passphrase: string): KeyObject;

export function signManifest(
  privateKey: KeyObject,
  version: string,
  files: Array<{ name: string; size: number; sha256: string }>,
): { manifest: string; signature: string };

export function printable(text: string): string;

export function requireSameKeys(
  appKeys: Array<{ publicKey: string }>,
  trustedKeys: Array<{ publicKey: string }>,
): void;
