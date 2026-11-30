// Places by name (#63, EDGEmobile): the world's cooked map pins give a place's position even
// when it is far from V and not streamed in. Two files in the game's archives, read once through
// REDbridge (cr2w.toJson): 03_night_city.mappins (every pin, by its journal path) and
// 03_night_city.poimappins (points of interest, by journal path and by their world node's entity
// id, which is the node's global NodeRef hash).
//
// A journal path hashes as the game's JournalManager.GetEntryHash does: Murmur3 (32-bit) of the
// path with the seed 0x5EEDBA5E (checked on 2026-11-30 against two paths EDGEmobile read in the
// game: points_of_interest/safehouses/judys_apartment and a q004 objective).
'use strict';

const FILES = [
  'base\\worlds\\03_night_city\\_compiled\\default\\03_night_city.mappins',
  'base\\worlds\\03_night_city\\_compiled\\default\\03_night_city.poimappins',
];
const SEED = 0x5eedba5e;

/** Murmur3 x86 32-bit of a string's UTF-8 bytes. */
function murmur3(text, seed) {
  const data = Buffer.from(text, 'utf8');
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  let h = seed >>> 0;
  const n = data.length;
  const body = n - (n % 4);
  for (let i = 0; i < body; i += 4) {
    let k = data.readUInt32LE(i);
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  let k = 0;
  for (let i = n - 1; i >= body; i--) k = (k << 8) | data[i];
  if (n % 4) {
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
  }
  h ^= n;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A journal path as the game hashes it: forward slashes, no slash at either end. */
function journalPath(path) {
  return String(path ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/** The hash the game's journal gives an entry's path (unsigned 32-bit). */
function journalHash(path) {
  return murmur3(journalPath(path), SEED);
}

/**
 * The pins, loaded on the first lookup. `call` calls REDbridge (method, params).
 */
function createMapPins({ call, log = () => {} }) {
  let loading = null;

  async function readFile(path) {
    const r = await call('cr2w.toJson', { path });
    const doc = JSON.parse(r?.json ?? 'null');
    const rows = doc?.Data?.RootChunk?.cookedData;
    if (!Array.isArray(rows)) throw new Error(`${path}: no cookedData`);
    return rows;
  }

  function load() {
    if (!loading) {
      loading = (async () => {
        const byJournal = new Map(); // journal hash -> [{ position, entity, file }]
        const byEntity = new Map(); // entity id hash (string) -> { position, journalHash }
        for (const file of FILES) {
          const poi = file.endsWith('.poimappins');
          const rows = await readFile(file);
          for (const row of rows) {
            const p = row?.position;
            if (!p || typeof p.X !== 'number') continue;
            const position = { x: p.X, y: p.Y, z: p.Z };
            const hash = Number(row.journalPathHash) >>> 0;
            const entity = poi && row.entityID?.hash && row.entityID.hash !== '0' ? String(row.entityID.hash) : null;
            if (!byJournal.has(hash)) byJournal.set(hash, []);
            byJournal.get(hash).push({ position, entity, file: poi ? 'poimappins' : 'mappins' });
            if (entity && !byEntity.has(entity)) byEntity.set(entity, { position, journalHash: hash });
          }
        }
        log(`Map pins: ${byJournal.size} journal entries, ${byEntity.size} points of interest with a world node`);
        return { byJournal, byEntity };
      })().catch((err) => {
        loading = null; // try again at the next lookup (REDbridge may be installed by then)
        throw err;
      });
    }
    return loading;
  }

  return {
    /**
     * A journal entry's pin: its position, and for a point of interest its world node's
     * entity id. A points-of-interest pin wins over a plain one. Null when the journal path has
     * no cooked pin (some pins follow a person and are never cooked).
     */
    async byJournal(path) {
      const { byJournal } = await load();
      const hash = journalHash(path);
      const hits = byJournal.get(hash);
      if (!hits?.length) return null;
      const best = hits.find((h) => h.entity) ?? hits[0];
      return { journalHash: hash, position: best.position, entity: best.entity, pins: hits.length };
    },
    /** A point of interest by its world node's entity id (a global NodeRef hash, as a string). */
    async byEntity(hash) {
      const { byEntity } = await load();
      const hit = byEntity.get(String(hash));
      return hit ? { ...hit } : null;
    },
  };
}

module.exports = { createMapPins, journalHash, journalPath, murmur3 };
