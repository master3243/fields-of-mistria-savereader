import { spawnSync } from 'node:child_process';
import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2];
if (!source) throw new Error('Usage: npm run assets:encrypt -- <path-to-game-assets.zip>');

const tempDir = await mkdtemp(join(tmpdir(), 'mistria-artwork-'));
const selectedZip = join(tempDir, 'artwork.zip');
const encryptedTemp = join(root, 'public', 'assets.zip.enc.tmp');
try {
  const selected = spawnSync('python', [join(root, 'scripts', 'select-artwork.py'), source, selectedZip], {
    stdio: 'inherit',
  });
  if (selected.error) throw selected.error;
  if (selected.status !== 0) throw new Error('Could not select matching icons from the game archive.');

  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const plaintext = await readFile(selectedZip);
  const encrypted = Buffer.concat([
    Buffer.from('FOM1'), nonce, cipher.update(plaintext), cipher.final(), cipher.getAuthTag(),
  ]);
  await writeFile(encryptedTemp, encrypted);
  await writeFile(join(root, 'src', 'artwork-key.ts'),
    `// Bundled with the client: this key obscures artwork but cannot keep it secret.\nexport const artworkKey = '${key.toString('base64')}';\n`);
  await rename(encryptedTemp, join(root, 'public', 'assets.zip.enc'));
  console.log(`Encrypted ${plaintext.length} ZIP bytes into ${encrypted.length} bytes`);
} finally {
  await unlink(selectedZip).catch(() => {});
  await unlink(encryptedTemp).catch(() => {});
  await rmdir(tempDir).catch(() => {});
}
