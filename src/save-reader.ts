import { summarizeSkills, type SkillProgress } from './skill-xp';

type Dict<T> = Record<string, T>;

export type Terrain = [number, number, number, number, 'land' | 'edge' | 'water' | 'floor'];
export type Landmark = [number, number, number, number, string, string];

export interface Layout {
  width: number;
  height: number;
  outdoor: boolean;
  terrain: Terrain[];
  landmarks: Landmark[];
}

export interface Catalog {
  version: string;
  items: Dict<string>;
  sprites: Dict<string>;
  museum: Dict<string[]>;
  infusions: Dict<string>;
  chestTypes: string[];
  locations: Dict<string>;
  outdoor: string[];
  crops: string[];
  shapes: Dict<[[number, number], string]>;
  layouts: Dict<Layout>;
}

export interface Chest {
  id: string;
  areaKey: string;
  name: string;
  label: string;
  x: number;
  y: number;
  position: string;
}

export interface ItemRow {
  key: string;
  itemId: string;
  name: string;
  symbol: ItemSymbol;
  quantity: number;
  area: string;
  chestLabel: string;
  position: string;
  chest: Chest;
  variant: string;
  museumSet?: string;
}

export type ItemSymbol = 'fish' | 'insect' | 'plant' | 'food' | 'tool' | 'furniture'
  | 'animal' | 'book' | 'artifact' | 'material' | 'clothing' | 'package';

export interface AreaMap extends Layout {
  name: string;
  building: string;
  chests: Chest[];
}

export interface Snapshot {
  filename: string;
  modified: number;
  character: string;
  farm: string;
  version: string;
  skills: SkillProgress[];
  rows: ItemRow[];
  undonated: ItemRow[];
  duplicates: ItemRow[];
  maps: Map<string, AreaMap>;
  chestCount: number;
  stockedCount: number;
  duplicateCount: number;
}

type RecordValue = Record<string, unknown>;

function object(value: unknown): RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numeric(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function friendly(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

function lookup<T>(data: Dict<T>, key: string): T | undefined {
  return Object.hasOwn(data, key) ? data[key] : undefined;
}

function itemSymbol(id: string, catalog: Catalog): ItemSymbol {
  const wing = lookup(catalog.museum, id)?.[0].split(' · ', 1)[0];
  switch (wing) {
    case 'Archaeology': return 'artifact';
    case 'Fish': return 'fish';
    case 'Flora': return 'plant';
    case 'Insects': return 'insect';
  }
  const sprite = lookup(catalog.sprites, id)?.replace(/^spr_ui_item_/, '') ?? '';
  const type = `${id} ${sprite}`;
  if (/\b(?:tool_|sword_|pickaxe_|shovel_|watering_can|fishing_rod)/.test(type)) return 'tool';
  if (/\bfish_/.test(type)) return 'fish';
  if (/\binsect_/.test(type)) return 'insect';
  if (/\b(?:animal_|pet_)|(?:milk|egg|wool)\b/.test(type)) return 'animal';
  if (/\b(?:furniture_|decor_|object_)/.test(type)) return 'furniture';
  if (/\b(?:equipment_|clothing_|hat_|boots_)|_(?:hat|boots|dress|shirt)\b/.test(type)) return 'clothing';
  if (/\b(?:book_|recipe_|setscroll_|song_)|_(?:book|scroll|recipe)\b/.test(type)) return 'book';
  if (/\b(?:crop_|bagseed_|bush_|acorn\b|pinecone\b)|_(?:seed|seeds|flower|sapling)\b/.test(type)) return 'plant';
  if (/\b(?:food_|dish_|cooked_)|_(?:tea|soup|stew|pie|salad|juice|sandwich)\b/.test(type)) return 'food';
  if (/(?:^|[ _])(?:ore|ingot|wood|stone|rock|crystal|clay|coal|fiber)(?:[ _]|$)/.test(type)) return 'material';
  return 'package';
}

const excluded = new Set(['starter_shipping_box', 'terrarium', 'apiary']);
const maxInflatedBytes = 128 * 1024 * 1024;

export function parseSave(bytes: Uint8Array): Map<string, unknown> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const records = new Map<string, unknown>();
  const sizes = new Map<string, number>();
  let offset = 0;

  function number(): number {
    if (offset + 8 > bytes.length) throw new Error('The save ended inside a record.');
    const value = view.getBigUint64(offset, true);
    offset += 8;
    if (value > BigInt(bytes.length)) throw new Error('A save record has an invalid length.');
    return Number(value);
  }

  function block(): Uint8Array {
    const size = number();
    if (offset + size > bytes.length) throw new Error('A save record extends past the end of the file.');
    const value = bytes.subarray(offset, offset + size);
    offset += size;
    return value;
  }

  const count = number();
  if (count > (bytes.length - 8) / 16) throw new Error('The save record count is invalid.');
  for (let index = 0; index < count; index++) {
    const key = decoder.decode(block());
    const data = block();
    if (records.has(key)) throw new Error('The save contains a duplicate record.');
    records.set(key, JSON.parse(decoder.decode(data)) as unknown);
    sizes.set(key, data.length);
  }

  // Some older saves stop at the end of the records.
  if (offset < bytes.length) {
    if (bytes[offset++] !== 0) throw new Error('The save has an unrecognized directory.');
    block();
    const directoryCount = number();
    if (directoryCount !== records.size) throw new Error('The save directory does not match its records.');
    for (let index = 0; index < directoryCount; index++) {
      const key = decoder.decode(block());
      const size = number();
      if (sizes.get(key) !== size) throw new Error('The save directory does not match its records.');
      sizes.delete(key);
    }
    if (offset !== bytes.length) throw new Error('The save has unexpected trailing data.');
  }
  if (!records.has('gamedata') || !records.has('header')) {
    throw new Error('This file is missing Fields of Mistria save records.');
  }
  return records;
}

export async function openSave(file: File, catalog: Catalog): Promise<Snapshot> {
  const stream = file.stream().pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxInflatedBytes) {
        await reader.cancel();
        throw new Error('The expanded save exceeds 128 MB.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return summarize(parseSave(bytes), catalog, file.name, file.lastModified);
}

function landmark(
  obj: RecordValue, catalog: Catalog, outdoor: boolean, crops: Set<string>,
): Landmark | undefined {
  const id = text(obj.object_id);
  if (!id || typeof obj.top_left_x !== 'number' || typeof obj.top_left_y !== 'number') return;
  const [[width, height], prototypeName] = lookup(catalog.shapes, id) ?? [[2, 2], ''];
  let name = prototypeName || lookup(catalog.items, id) || friendly(id);
  let kind: string;
  if (numeric(obj.dyn_index, -1) >= 0) kind = 'building';
  else if (/fence|gate/.test(id)) kind = 'fence';
  else if (/path_|paving/.test(id)) kind = 'path';
  else if (/^(tree|stump)_/.test(id)) kind = 'tree';
  else if (/well|fountain|dragon/.test(id) || ['starter_shipping_box', 'mailbox'].includes(id)) {
    kind = 'landmark';
    if (id === 'starter_shipping_box') name = 'Shipping bin';
  } else if (!outdoor) kind = 'furniture';
  else if (crops.has(id)) kind = 'crop';
  else return;
  return [obj.top_left_x, obj.top_left_y, width, height, kind, name];
}

export function summarize(records: Map<string, unknown>, catalog: Catalog, filename: string, modified: number): Snapshot {
  const rows: ItemRow[] = [];
  const maps = new Map<string, AreaMap>();
  const counts = new Map<string, number>();
  const buildings = new Map<number, RecordValue>();
  const chestTypes = new Set(catalog.chestTypes);
  const crops = new Set(catalog.crops);
  const outdoorLocations = new Set(catalog.outdoor);
  const totals = new Map<string, Map<string, ItemRow>>();
  let chestCount = 0;
  let stockedCount = 0;
  const upgrade = text(object(records.get('player')).size_upgrade) || 'small';

  for (const value of records.values()) {
    const area = object(value);
    const id = text(area.location_id);
    if (id && numeric(area.dyn_index, -1) >= 0) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const value of list(object(records.get('farm')).object_list)) {
    const building = object(value);
    if (numeric(building.dyn_index, -1) >= 0) buildings.set(numeric(building.dyn_index), building);
  }

  for (const [areaKey, value] of records) {
    const area = object(value);
    const inventories = list(area.inventories);
    const areaId = text(area.location_id);
    if (!areaId || inventories.length === 0) continue;
    const dynamic = numeric(area.dyn_index, -1);
    const building = buildings.get(dynamic);
    const buildingPosition = building ? `(${numeric(building.top_left_x)}, ${numeric(building.top_left_y)})` : '';
    let areaName = lookup(catalog.locations, areaId) || friendly(areaId);
    if ((counts.get(areaId) ?? 0) > 1) areaName += building ? ` at ${buildingPosition}` : ` #${dynamic + 1}`;
    const outdoor = outdoorLocations.has(areaId) || areaId === 'farm';
    const layout = lookup(catalog.layouts, `${areaId}:${upgrade}`) ?? lookup(catalog.layouts, areaId);
    const landmarks: Landmark[] = [...(layout?.landmarks ?? [])];
    const chests: Chest[] = [];
    const objects = list(area.object_list);

    for (const [index, value] of objects.entries()) {
      const obj = object(value);
      const type = text(obj.object_id);
      const inventory = numeric(obj.inventory, -1);
      const isChest = inventory >= 0 && inventory < inventories.length && !excluded.has(type)
        && (type.includes('chest') || chestTypes.has(type));
      if (!isChest) {
        const feature = landmark(obj, catalog, outdoor, crops);
        if (feature) landmarks.push(feature);
        continue;
      }

      const x = numeric(obj.top_left_x);
      const y = numeric(obj.top_left_y);
      let name = lookup(catalog.items, type) || friendly(type);
      if (type.startsWith('basic_wood_chest_')) name = `${friendly(type.slice(17))} Wood Chest`;
      else if (type === 'stable_storage_chest') name = 'Storage Chest';
      name = text(obj.chest_name).trim() ? text(obj.chest_name) : name;
      const icon = friendly(text(obj.chest_icon));
      const chest: Chest = { id: `${areaKey}:${index}`, areaKey, name, label: icon ? `${name} [${icon}]` : name,
        x, y, position: `(${x}, ${y})` };
      chests.push(chest);
      chestCount++;
      const itemStacks = new Map<string, ItemRow>();
      for (const entry of list(inventories[inventory])) {
        const slot = object(entry);
        const item = object(slot.item);
        const itemId = text(item.item_id);
        const quantity = Math.trunc(numeric(slot.count));
        if (!itemId || quantity <= 0) continue;
        const infusion = text(item.infusion);
        const key = JSON.stringify([chest.id, itemId, infusion]);
        const previous = itemStacks.get(key);
        if (previous) previous.quantity += quantity;
        else itemStacks.set(key, {
          key, itemId, name: lookup(catalog.items, itemId) || friendly(itemId), symbol: itemSymbol(itemId, catalog), quantity,
          area: areaName, chestLabel: chest.label, position: chest.position, chest,
          variant: lookup(catalog.infusions, infusion) || friendly(infusion),
        });
      }
      if (itemStacks.size) stockedCount++;
      for (const row of itemStacks.values()) {
        rows.push(row);
        const byChest = totals.get(row.itemId) ?? new Map<string, ItemRow>();
        totals.set(row.itemId, byChest);
        const total = byChest.get(chest.id);
        if (total) total.quantity += row.quantity;
        else byChest.set(chest.id, { ...row, key: JSON.stringify([chest.id, row.itemId]), variant: '' });
      }
    }

    if (chests.length) {
      const width = Math.max(numeric(area.size_x, layout?.width ?? 1), ...chests.map((chest) => chest.x + 1));
      const height = Math.max(numeric(area.size_y, layout?.height ?? 1), ...chests.map((chest) => chest.y + 1));
      const terrain = layout?.width === width && layout.height === height ? layout.terrain : [];
      maps.set(areaKey, { width, height, terrain, landmarks, outdoor, chests, name: areaName,
        building: buildingPosition ? `Building on Farm at ${buildingPosition}` : '' });
    }
  }

  const order = (a: ItemRow, b: ItemRow) => a.name.localeCompare(b.name) || a.area.localeCompare(b.area)
    || a.chest.y - b.chest.y || a.chest.x - b.chest.x || a.variant.localeCompare(b.variant);
  const donated = new Set(list(object(records.get('gamedata')).museum_progress));
  const undonated: ItemRow[] = [];
  const duplicates: ItemRow[] = [];
  let duplicateCount = 0;
  for (const [itemId, byChest] of totals) {
    if (byChest.size > 1) {
      duplicateCount++;
      duplicates.push(...byChest.values());
    }
    const museumSets = lookup(catalog.museum, itemId);
    if (museumSets && !donated.has(itemId)) {
      const museumSet = museumSets.join(' / ').replaceAll(' · ', ' - ');
      for (const row of byChest.values()) undonated.push({ ...row, museumSet });
    }
  }
  const header = object(records.get('header'));
  const version = object(records.get('info')).version;
  const versionParts = object(version);
  return {
    filename, modified, character: text(header.name), farm: text(header.farm_name),
    version: text(version) || ['major', 'minor', 'patch'].filter((key) => key in versionParts)
      .map((key) => versionParts[key]).join('.') || 'Unknown',
    skills: summarizeSkills(object(records.get('player')).skill_xp),
    rows: rows.sort(order), undonated: undonated.sort(order), duplicates: duplicates.sort(order),
    maps, chestCount, stockedCount, duplicateCount,
  };
}
