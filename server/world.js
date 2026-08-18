/**
 * world.js — BabelTower World State & Physics
 */

const HARDEN_TIME_MS = 30 * 60 * 1000; // 30 minutes → +1 hit

class World {
  constructor(size = 5000) {
    this.size = size;
    /**
     * @type {Map<string, BlockData>}
     * BlockData: { color, playerId, placedAt, hits, cracked }
     */
    this.blocks = new Map();
    this.chunks = new Map(); // cx,cy,cz -> Map<key, BlockData>
  }

  _getChunkKey(x, y, z) {
    return `${Math.floor(x/32)},${Math.floor(y/32)},${Math.floor(z/32)}`;
  }

  _addChunkBlock(key, block) {
    const [x, y, z] = key.split(',').map(Number);
    const cKey = this._getChunkKey(x, y, z);
    if (!this.chunks.has(cKey)) this.chunks.set(cKey, new Map());
    this.chunks.get(cKey).set(key, block);
  }

  _removeChunkBlock(key) {
    const [x, y, z] = key.split(',').map(Number);
    const cKey = this._getChunkKey(x, y, z);
    const cMap = this.chunks.get(cKey);
    if (cMap) {
      cMap.delete(key);
      if (cMap.size === 0) this.chunks.delete(cKey);
    }
  }

  key(x, y, z) { return `${x},${y},${z}`; }

  isValid(x, y, z) {
    return (
      Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) &&
      x >= 0 && x < this.size &&
      y >= 0 && y < this.size &&
      z >= 0 && z < this.size
    );
  }

  placeBlock(x, y, z, color, playerId, playerName) {
    if (!this.isValid(x, y, z))   return { success: false, reason: 'Out of bounds' };

    const key = this.key(x, y, z);
    if (this.blocks.has(key))      return { success: false, reason: 'Position occupied' };

    const block = {
      color,
      playerId,
      playerName: playerName || playerId,
      placedAt: Date.now(),
      hits: 0,
      cracked: false,
    };
    this.blocks.set(key, block);
    this._addChunkBlock(key, block);

    return { success: true, block, fell: [] };
  }

  destroyBlock(x, y, z) {
    const key = this.key(x, y, z);
    if (!this.blocks.has(key)) return { success: false, reason: 'No block here' };

    const block = this.blocks.get(key);
    let hitsRequired = 1;
    const age = Date.now() - block.placedAt;
    if (age >= HARDEN_TIME_MS) hitsRequired++;

    block.hits++;

    if (block.hits < hitsRequired) {
      block.cracked = true;
      return { success: false, reason: 'Block damaged (needs more hits)', cracked: true, key };
    }

    this.blocks.delete(key);
    this._removeChunkBlock(key);

    const fell = new Set();
    const DIRS = [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]];
    for (const [dx, dy, dz] of DIRS) {
      const nk = this.key(x+dx, y+dy, z+dz);
      if (this.blocks.has(nk) && !fell.has(nk)) {
        const fallingComponent = this._getFallingComponent(nk);
        if (fallingComponent) {
          for (const fk of fallingComponent) {
            fell.add(fk);
            this.blocks.delete(fk);
            this._removeChunkBlock(fk);
          }
        }
      }
    }

    return { success: true, destroyed: key, fell: Array.from(fell) };
  }

  _getFallingComponent(startKey) {
    if (!this.blocks.has(startKey)) return null;
    const queue = [startKey];
    const visited = new Set([startKey]);
    const DIRS = [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]];
    const MAX_SEARCH = 2000;

    let head = 0;
    while(head < queue.length) {
      if (visited.size > MAX_SEARCH) return null; // Assume supported if too large
      const k = queue[head++];
      const [x, y, z] = k.split(',').map(Number);
      if (y === 0) return null; // Reached ground

      for (const [dx, dy, dz] of DIRS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (!this.isValid(nx, ny, nz)) continue;
        const nk = this.key(nx, ny, nz);
        if (this.blocks.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          queue.push(nk);
        }
      }
    }
    return Array.from(visited);
  }

  getState() {
    const out = {};
    for (const [k, b] of this.blocks) out[k] = { ...b };
    return out;
  }

  getLeaderboard() {
    const counts = new Map();
    for (const [, b] of this.blocks) {
      const key = b.playerId;
      const prev = counts.get(key) ?? { playerId: b.playerId, playerName: b.playerName || b.playerId, count: 0 };
      prev.count++;
      counts.set(key, prev);
    }
    return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  }
}

export default World;
