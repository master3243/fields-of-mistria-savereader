import { BlobReader, BlobWriter, ZipReader } from '@zip.js/zip.js';
import { Catalog } from './save-reader';

export async function readArtwork(file: Blob, catalog: Catalog, itemIds: string[]): Promise<Map<string, string>> {
  const bySprite = new Map<string, string[]>();
  for (const id of new Set(itemIds)) {
    const sprite = Object.hasOwn(catalog.sprites, id) ? catalog.sprites[id] : undefined;
    if (sprite) bySprite.set(sprite, [...(bySprite.get(sprite) ?? []), id]);
  }
  const icons = new Map<string, string>();
  if (bySprite.size === 0) return icons;
  const archive = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    for await (const entry of archive.getEntriesGenerator()) {
      const path = entry.filename.replace(/^assets\//, '');
      if (entry.directory || !path.startsWith('animations/') || !path.endsWith('.png')
        || entry.uncompressedSize > 2 * 1024 * 1024) continue;
      const sprite = path.slice(path.lastIndexOf('/') + 1, -4);
      const targets = bySprite.get(sprite);
      if (!targets) continue;
      try {
        const blob = await entry.getData(new BlobWriter('image/png'));
        const url = URL.createObjectURL(blob);
        for (const id of targets) icons.set(id, url);
        bySprite.delete(sprite);
        if (bySprite.size === 0) break;
      } catch {
        // An unreadable sprite has the same fallback as a missing one.
      }
    }
  } catch (error) {
    for (const url of new Set(icons.values())) URL.revokeObjectURL(url);
    throw error;
  } finally {
    await archive.close();
  }
  return icons;
}
