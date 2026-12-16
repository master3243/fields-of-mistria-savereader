import { artworkKey } from './artwork-key';

const header = [0x46, 0x4f, 0x4d, 0x31]; // FOM1
const nonceLength = 12;

export async function loadBundledArtworkArchive(): Promise<Blob> {
  const response = await fetch(new URL('assets.zip.enc', document.baseURI));
  if (!response.ok) throw new Error('Bundled artwork is unavailable.');

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < header.length + nonceLength + 16
    || !header.every((value, index) => bytes[index] === value)) {
    throw new Error('Bundled artwork has an invalid format.');
  }

  const keyBytes = Uint8Array.from(atob(artworkKey), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const nonce = bytes.slice(header.length, header.length + nonceLength);
  const ciphertext = bytes.slice(header.length + nonceLength);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext);
  return new Blob([plaintext], { type: 'application/zip' });
}
