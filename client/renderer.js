import * as THREE from 'three';

const MAX_INSTANCES = 32 * 32 * 32;
const _tempMatrix   = new THREE.Matrix4();
const _tempColor    = new THREE.Color();

class MatManager {
  constructor(scene) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_INSTANCES);
    this.mesh.count = 0;
    this.mesh.castShadow    = true;
    this.mesh.receiveShadow = true;
    // frustumCulled=false because InstancedMesh bounding box defaults to
    // a single cube at origin — it would incorrectly hide ALL blocks.
    // We rely on scene fog for visual render-distance instead.
    this.mesh.frustumCulled = false;

    this.mesh.name = `blocks_solid`;
    scene.add(this.mesh);

    this.keyToIdx = new Map();
    this.idxToKey = new Map();
    this.crackedKeys = new Set();
  }

  addBlock(gx, gy, gz, colorHex) {
    const key = `${gx},${gy},${gz}`;
    if (this.keyToIdx.has(key)) return;
    const idx = this.mesh.count;
    _tempMatrix.makeTranslation(gx + 0.5, gy + 0.5, gz + 0.5);
    this.mesh.setMatrixAt(idx, _tempMatrix);
    
    _tempColor.set(colorHex || '#ffffff');
    this.mesh.setColorAt(idx, _tempColor);

    this.keyToIdx.set(key, idx);
    this.idxToKey.set(idx, key);
    this.mesh.count++;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  removeBlock(gx, gy, gz) {
    const key = `${gx},${gy},${gz}`;
    if (!this.keyToIdx.has(key)) return false;

    const idx      = this.keyToIdx.get(key);
    const lastIdx  = this.mesh.count - 1;

    if (idx !== lastIdx) {
      const lastKey = this.idxToKey.get(lastIdx);
      this.mesh.getMatrixAt(lastIdx, _tempMatrix);
      this.mesh.setMatrixAt(idx, _tempMatrix);
      this.mesh.getColorAt(lastIdx, _tempColor);
      this.mesh.setColorAt(idx, _tempColor);
      this.keyToIdx.set(lastKey, idx);
      this.idxToKey.set(idx, lastKey);
    }
    this.keyToIdx.delete(key);
    this.idxToKey.delete(lastIdx);
    this.mesh.count--;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.crackedKeys.delete(key);
    return true;
  }

  markCracked(gx, gy, gz) {
    const key = `${gx},${gy},${gz}`;
    const idx = this.keyToIdx.get(key);
    if (idx === undefined) return;
    this.mesh.getColorAt(idx, _tempColor);
    _tempColor.multiplyScalar(0.55);
    this.mesh.setColorAt(idx, _tempColor);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.crackedKeys.add(key);
  }

  hasKey(key) { return this.keyToIdx.has(key); }
  getKeyByInstanceId(id) { return this.idxToKey.get(id); }
  clear() {
    this.mesh.count = 0;
    this.keyToIdx.clear();
    this.idxToKey.clear();
    this.crackedKeys.clear();
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Renderer {
  constructor(scene) {
    this.scene    = scene;
    this.chunkManagers = new Map();
    this._fallingGeo = new THREE.BoxGeometry(0.88, 0.88, 0.88);
    this._falling = [];
    this.playerMarkers = new Map(); // id -> Mesh
  }

  _getChunkKey(gx, gy, gz) {
    const CHUNK_SIZE = 32;
    const cx = Math.floor(gx / CHUNK_SIZE);
    const cy = Math.floor(gy / CHUNK_SIZE);
    const cz = Math.floor(gz / CHUNK_SIZE);
    return `${cx},${cy},${cz}`;
  }

  _getManager(cKey) {
    if (!this.chunkManagers.has(cKey)) {
        this.chunkManagers.set(cKey, new MatManager(this.scene));
    }
    return this.chunkManagers.get(cKey);
  }

  addBlock(gx, gy, gz, color) { 
      const cKey = this._getChunkKey(gx, gy, gz);
      this._getManager(cKey).addBlock(gx, gy, gz, color); 
  }
  
  removeBlock(key) {
    const [gx, gy, gz] = key.split(',').map(Number);
    const cKey = this._getChunkKey(gx, gy, gz);
    const manager = this.chunkManagers.get(cKey);
    if (manager) manager.removeBlock(gx, gy, gz);
  }
  
  markCracked(key) {
    const [gx, gy, gz] = key.split(',').map(Number);
    const cKey = this._getChunkKey(gx, gy, gz);
    const manager = this.chunkManagers.get(cKey);
    if (manager) manager.markCracked(gx, gy, gz);
  }

  loadChunk(cKey, blocks) {
    const manager = this._getManager(cKey);
    manager.clear();
    for (const [key, block] of Object.entries(blocks)) {
      const [gx, gy, gz] = key.split(',').map(Number);
      manager.addBlock(gx, gy, gz, block.color);
    }
  }

  unloadChunk(cKey) {
    if (this.chunkManagers.has(cKey)) {
        const manager = this.chunkManagers.get(cKey);
        this.scene.remove(manager.mesh);
        manager.mesh.geometry.dispose();
        manager.mesh.material.dispose();
        manager.mesh.dispose();
        this.chunkManagers.delete(cKey);
    }
  }

  spawnFalling(keys, blockDataCache) {
    for (const key of keys) {
      const [gx, gy, gz] = key.split(',').map(Number);
      const data     = blockDataCache.get(key) ?? {};
      const color    = new THREE.Color(data.color ?? '#888888');

      const mesh = new THREE.Mesh(
        this._fallingGeo,
        new THREE.MeshLambertMaterial({ color })
      );
      mesh.position.set(gx + 0.5, gy + 0.5, gz + 0.5);
      mesh.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);
      this.scene.add(mesh);

      this._falling.push({
        mesh, vy: 0, vx: (Math.random()-0.5)*4, vz: (Math.random()-0.5)*4,
        rotX: (Math.random()-0.5)*0.18, rotZ: (Math.random()-0.5)*0.18, life: 1.8
      });
    }
  }

  updateFalling(dt) {
    const GRAVITY = -16;
    let i = 0;
    while (i < this._falling.length) {
      const f = this._falling[i];
      f.life -= dt;
      if (f.life <= 0 || f.mesh.position.y < -12) {
        this.scene.remove(f.mesh);
        f.mesh.material.dispose();
        this._falling.splice(i, 1);
        continue;
      }
      f.vy += GRAVITY * dt;
      f.mesh.position.x += f.vx * dt;
      f.mesh.position.y += f.vy * dt;
      f.mesh.position.z += f.vz * dt;
      f.mesh.rotation.x += f.rotX;
      f.mesh.rotation.z += f.rotZ;
      f.mesh.material.opacity = Math.max(0, f.life / 1.8);
      i++;
    }
  }

  // Multi-player Markers
  updatePlayerMarker(id, name, pos) {
     if (!this.playerMarkers.has(id)) {
        // Create simple marker
        const geom = new THREE.OctahedronGeometry(0.3);
        const mat = new THREE.MeshBasicMaterial({ color: 0xffd93d, wireframe: true });
        const mesh = new THREE.Mesh(geom, mat);
        this.scene.add(mesh);
        this.playerMarkers.set(id, mesh);
     }
     const marker = this.playerMarkers.get(id);
     marker.position.set(pos.x, pos.y, pos.z);
  }
  
  removePlayerMarker(id) {
     if (this.playerMarkers.has(id)) {
        const marker = this.playerMarkers.get(id);
        this.scene.remove(marker);
        marker.geometry.dispose();
        marker.material.dispose();
        this.playerMarkers.delete(id);
     }
  }

  getInstancedMeshes() {
    return Array.from(this.chunkManagers.values()).map(m => ({ mesh: m.mesh, manager: m }));
  }
}
