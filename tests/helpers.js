import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
export const hasFixture = (name) => existsSync(fixture(name));
export const loadFixture = (name) => {
  const b = readFileSync(fixture(name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
export const hex = (s) => Uint8Array.from(s.match(/../g).map((h) => parseInt(h, 16)));
