import * as THREE                from 'three';
import { PointerLockControls }   from 'three/addons/controls/PointerLockControls.js';
import { Renderer }              from './renderer.js';
import { Network }               from './network.js';
import { UI }                    from './ui.js';
import { AuthManager }           from './auth.js';

const WORLD_SIZE = 5000;
const _dir = new THREE.Vector3();

export class BabelTower {
  constructor() {
    this.worldBlocks = new Map();
    this.playerId    = null;
    this.playerName  = null;
    this.loadedChunks = new Set();
    this.currentChunk = null;
    
    this.activeTool = 1; // 1=Block, 2=Pickaxe
    this.isMining = false;
    this.mineProgress = 0;
    this.mineTarget = null;

    this.selectedColor     = '#ff6b6b';
    this.lastPlaceTime     = 0;
    this.lastDestroyTime   = 0;
    this.placeCooldownMs   = 0;
    this.destroyCooldownMs = 0;

    this._clock = new THREE.Clock();
    this.keys   = { w: false, a: false, s: false, d: false, ' ': false, shift: false };
    this.lastBroadcastPos = new THREE.Vector3();

    this._initThree();
    this._initScene();
    this._initGhost();
    this._initEvents();

    this.renderer3d = new Renderer(this.scene);
    this.ui         = new UI(this);
    this.network    = new Network(this);
    this.auth       = new AuthManager(this); // Initializes auth UI

    this.mineProgressBar = document.getElementById('mine-progress-bar');
    this.mineProgressContainer = document.getElementById('mine-progress-container');

    // Minimap
    this._minimapCanvas = document.getElementById('minimap');
    this._minimapCtx    = this._minimapCanvas.getContext('2d');
    this._minimapRange  = 32; // how many blocks to show in each direction
    this._minimapFrame  = 0;

    // Coordinates
    this._coordX = document.getElementById('coord-x');
    this._coordY = document.getElementById('coord-y');
    this._coordZ = document.getElementById('coord-z');

    this._animate();
  }

  // ─── Three.js Setup ───────────────────────────────────────────────────────

  _initThree() {
    this.threeRenderer = new THREE.WebGLRenderer({
      canvas: document.getElementById('canvas'), antialias: true
    });
    this.threeRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.threeRenderer.setSize(window.innerWidth, window.innerHeight);
    this.threeRenderer.shadowMap.enabled = true;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);
    this._renderDist = 25;
    this.scene.fog = new THREE.Fog(0x87ceeb, this._renderDist * 0.6, this._renderDist);

    const half = WORLD_SIZE / 2;
    this.camera = new THREE.PerspectiveCamera(
      70, window.innerWidth / window.innerHeight, 0.1, 200
    );
    this.camera.position.set(half, 2, half + 5);

    this.controls = new PointerLockControls(this.camera, document.body);

    document.getElementById('canvas').addEventListener('click', () => {
      if (!this.controls.isLocked) this.controls.lock();
    });
    this.controls.addEventListener('lock', () => {
      document.getElementById('mode-indicator').style.display = 'none';
    });
    this.controls.addEventListener('unlock', () => {
      document.getElementById('mode-indicator').style.display = 'block';
      document.getElementById('mode-indicator').textContent = 'Game Paused – Click screen to resume';
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.threeRenderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _initScene() {
    const half = WORLD_SIZE / 2;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    const sun = new THREE.DirectionalLight(0xfff5e0, 1.1);
    sun.position.set(WORLD_SIZE * 0.8, WORLD_SIZE, WORLD_SIZE * 0.5);
    sun.castShadow = true;
    sun.shadow.camera.left  = -WORLD_SIZE; sun.shadow.camera.right = WORLD_SIZE;
    sun.shadow.camera.top   =  WORLD_SIZE; sun.shadow.camera.bottom = -WORLD_SIZE;
    this.scene.add(sun);

    const bedrockGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE);
    bedrockGeo.rotateX(-Math.PI / 2);
    const bedrock = new THREE.Mesh(bedrockGeo,
      new THREE.MeshLambertMaterial({ color: 0x3a3a3a }));
    bedrock.position.set(half, -0.001, half);
    this.scene.add(bedrock);

    const grid = new THREE.GridHelper(WORLD_SIZE, WORLD_SIZE, 0x555555, 0x444444);
    grid.position.set(half, 0, half);
    this.scene.add(grid);
  }

  _initGhost() {
    this.ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 1.02, 1.02),
      new THREE.MeshBasicMaterial({
        color: 0x00ff88, transparent: true, opacity: 0.35, depthWrite: false
      })
    );
    this.ghostMesh.visible = false;
    this.scene.add(this.ghostMesh);
  }

  // ─── DDA Voxel Raycasting ─────────────────────────────────────────────────
  // Shoots a ray from the camera along its look direction and steps through
  // the voxel grid. Returns the first occupied block hit or the ground plane.
  // This is 100% reliable and replaces Three.js InstancedMesh raycasting.

  _castRay() {
    this.camera.updateMatrixWorld();

    const origin = this.camera.position;
    // Forward direction = -Z in camera local space, rotated by camera quaternion
    _dir.set(0, 0, -1).applyQuaternion(this.camera.quaternion);

    const MAX_DIST = 10;
    const WS = this.worldSize;
    const dx = _dir.x, dy = _dir.y, dz = _dir.z;

    let ix = Math.floor(origin.x);
    let iy = Math.floor(origin.y);
    let iz = Math.floor(origin.z);

    const stepX = dx >= 0 ? 1 : -1;
    const stepY = dy >= 0 ? 1 : -1;
    const stepZ = dz >= 0 ? 1 : -1;

    // How far along the ray to cross one voxel in each axis
    const tDX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

    // Fractional offset of origin within its starting voxel
    const ox = origin.x - ix;
    const oy = origin.y - iy;
    const oz = origin.z - iz;

    // t at which the ray first crosses a voxel boundary on each axis
    let tX = dx !== 0 ? (dx > 0 ? (1 - ox) : ox) / Math.abs(dx) : Infinity;
    let tY = dy !== 0 ? (dy > 0 ? (1 - oy) : oy) / Math.abs(dy) : Infinity;
    let tZ = dz !== 0 ? (dz > 0 ? (1 - oz) : oz) / Math.abs(dz) : Infinity;

    // If origin is exactly on a boundary, push to next voxel
    if (tX === 0) tX = tDX;
    if (tY === 0) tY = tDY;
    if (tZ === 0) tZ = tDZ;

    let face = null; // which axis was last crossed

    for (let i = 0; i < 80; i++) {
      // Step to the nearest voxel boundary
      if (tX <= tY && tX <= tZ) {
        if (tX > MAX_DIST) break;
        ix += stepX; tX += tDX; face = 'x';
      } else if (tY <= tZ) {
        if (tY > MAX_DIST) break;
        iy += stepY; tY += tDY; face = 'y';
      } else {
        if (tZ > MAX_DIST) break;
        iz += stepZ; tZ += tDZ; face = 'z';
      }

      // Went below the world floor → treat as ground
      if (iy < 0) {
        if (ix >= 0 && ix < WS && iz >= 0 && iz < WS) {
          return { type: 'ground', tgx: ix, tgy: 0, tgz: iz };
        }
        break;
      }

      // Out of horizontal or vertical bounds → keep scanning (could re-enter world if we allowed it, but here we just continue)
      if (ix < 0 || ix >= WS || iz < 0 || iz >= WS || iy >= WS) continue;

      // Check if voxel is occupied
      const key = `${ix},${iy},${iz}`;
      if (this.worldBlocks.has(key)) {
        // Compute the face normal: opposite of the step direction on the crossed axis
        let nx = 0, ny = 0, nz = 0;
        if (face === 'x') nx = -stepX;
        else if (face === 'y') ny = -stepY;
        else if (face === 'z') nz = -stepZ;

        return { type: 'block', hitKey: key, hitGx: ix, hitGy: iy, hitGz: iz, nx, ny, nz };
      }
    }

    // Fallback: ray never hit a block but goes downward → intersect y=0 plane
    if (dy < -0.001) {
      const t = -origin.y / dy;
      if (t > 0 && t <= MAX_DIST) {
        const gx = Math.floor(origin.x + dx * t);
        const gz = Math.floor(origin.z + dz * t);
        if (gx >= 0 && gx < WS && gz >= 0 && gz < WS) {
          return { type: 'ground', tgx: gx, tgy: 0, tgz: gz };
        }
      }
    }

    return null;
  }

  // ─── Events ───────────────────────────────────────────────────────────────

  _initEvents() {
    window.addEventListener('mousedown', (e) => {
      if (!this.controls.isLocked) return;
      if (e.button !== 0) return; // Only left click

      const hit = this._castRay();
      if (!hit) return;

      if (this.activeTool === 1) {
          this._tryPlace(hit);
      } else if (this.activeTool === 2) {
          if (hit.type === 'block') {
              this.isMining = true;
              this.mineProgress = 0;
              this.mineTarget = hit;
              this.mineProgressContainer.style.display = 'block';
              this.mineProgressBar.style.width = '0%';
          }
      }
    });

    window.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
            this._cancelMining();
        }
    });

    window.addEventListener('contextmenu', e => {
      if (this.controls.isLocked) e.preventDefault();
    });

    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (k === 'e' && this.controls.isLocked) {
        this.controls.unlock();
        setTimeout(() => document.getElementById('block-color').click(), 50);
      }
      if (k === '1' || k === '2') {
          this.activeTool = parseInt(k);
          document.querySelectorAll('.tool-slot').forEach(el => el.classList.remove('active'));
          document.getElementById(`tool-${this.activeTool}`).classList.add('active');
          this._cancelMining();
      }
      if (Object.prototype.hasOwnProperty.call(this.keys, k)) this.keys[k] = true;
    });
    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(this.keys, k)) this.keys[k] = false;
    });
  }

  // ─── Hover / Ghost Block ──────────────────────────────────────────────────

  _updateHover() {
    if (!this.controls.isLocked) { 
        this.ghostMesh.visible = false; 
        this._cancelMining();
        return; 
    }

    const hit = this._castRay();
    if (!hit) { 
        this.ghostMesh.visible = false; 
        this.ui.hideTooltip(); 
        this._cancelMining();
        return; 
    }

    if (this.isMining && this.mineTarget) {
        if (hit.type !== 'block' || hit.hitKey !== this.mineTarget.hitKey) {
            this._cancelMining();
        }
    }

    // Compute the placement target position
    let tgx, tgy, tgz;
    if (hit.type === 'ground') {
      tgx = hit.tgx; tgy = hit.tgy; tgz = hit.tgz;
      this.ui.hideTooltip();
    } else {
      tgx = hit.hitGx + hit.nx;
      tgy = hit.hitGy + hit.ny;
      tgz = hit.hitGz + hit.nz;
      // Show tooltip for the block being aimed at
      const block = this.worldBlocks.get(hit.hitKey);
      if (block) this.ui.showTooltip(block, block.playerName);
      else this.ui.hideTooltip();
    }

    const inBounds = tgx >= 0 && tgx < this.worldSize
                  && tgy >= 0 && tgy < this.worldSize
                  && tgz >= 0 && tgz < this.worldSize;

    if (this.activeTool === 1 && inBounds && !this.worldBlocks.has(`${tgx},${tgy},${tgz}`)) {
      this.ghostMesh.visible = true;
      this.ghostMesh.position.set(tgx + 0.5, tgy + 0.5, tgz + 0.5);
    } else {
      this.ghostMesh.visible = false;
    }
  }

  _cancelMining() {
      this.isMining = false;
      this.mineProgress = 0;
      this.mineTarget = null;
      if (this.mineProgressContainer) {
          this.mineProgressContainer.style.display = 'none';
      }
  }

  // ─── Place / Destroy ──────────────────────────────────────────────────────

  _tryPlace(hit) {
    let tgx, tgy, tgz;

    if (hit.type === 'ground') {
      tgx = hit.tgx; tgy = hit.tgy; tgz = hit.tgz;
    } else if (hit.type === 'block') {
      tgx = hit.hitGx + hit.nx;
      tgy = hit.hitGy + hit.ny;
      tgz = hit.hitGz + hit.nz;
    } else return;

    const inBounds = tgx >= 0 && tgx < this.worldSize
                  && tgy >= 0 && tgy < this.worldSize
                  && tgz >= 0 && tgz < this.worldSize;
    if (!inBounds) return this.ui.toast('❌ Out of world bounds');

    const now = Date.now();
    if (now - this.lastPlaceTime < this.placeCooldownMs) return;
    this.lastPlaceTime = now;

    this.network.placeBlock(tgx, tgy, tgz, this.selectedColor);
  }

  _tryDestroy(hit) {
    if (hit.type !== 'block') return;

    const now = Date.now();
    if (now - this.lastDestroyTime < this.destroyCooldownMs) return;
    this.lastDestroyTime = now;

    this.network.destroyBlock(hit.hitGx, hit.hitGy, hit.hitGz);
  }

  // ─── Game Loop ────────────────────────────────────────────────────────────

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = this._clock.getDelta();

    if (this.controls.isLocked) {
      const spd = 15 * dt;
      if (this.keys.w) this.controls.moveForward(spd);
      if (this.keys.s) this.controls.moveForward(-spd);
      if (this.keys.a) this.controls.moveRight(-spd);
      if (this.keys.d) this.controls.moveRight(spd);
      if (this.keys[' '])    this.camera.position.y += spd;
      if (this.keys.shift)   this.camera.position.y -= spd;
      if (this.camera.position.y < 0.5) this.camera.position.y = 0.5;

      this._updateHover();

      if (this.isMining && this.mineTarget) {
          this.mineProgress += dt;
          this.mineProgressBar.style.width = `${Math.min(100, (this.mineProgress / 2.0) * 100)}%`;
          
          if (this.mineProgress >= 2.0) {
              this._tryDestroy(this.mineTarget);
              this._cancelMining();
          }
      }
    } else {
      this.ghostMesh.visible = false;
    }

    // Broadcast position if moved
    if (this.camera.position.distanceToSquared(this.lastBroadcastPos) > 0.5) {
      this.lastBroadcastPos.copy(this.camera.position);
      this._updateChunks();
      if (this.network?.socket?.connected) {
        this.network.socket.emit('player_move', {
          pos: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z }
        });
      }
    }

    if (this.renderer3d) this.renderer3d.updateFalling(dt);
    if (this.ui) this.ui.updateCooldowns();
    this.threeRenderer.render(this.scene, this.camera);
    
    this._updateCoords();
    // Only draw minimap every few frames to save performance
    if (this._minimapFrame++ % 5 === 0) {
        this._drawMinimap();
    }
  }

  _updateCoords() {
      if (!this._coordX || !this.camera) return;
      this._coordX.textContent = `X: ${Math.floor(this.camera.position.x)}`;
      this._coordY.textContent = `Y: ${Math.floor(this.camera.position.y)}`;
      this._coordZ.textContent = `Z: ${Math.floor(this.camera.position.z)}`;
  }

  _drawMinimap() {
      if (!this._minimapCtx || !this.camera) return;
      const ctx = this._minimapCtx;
      const w = this._minimapCanvas.width;
      const h = this._minimapCanvas.height;
      const range = this._minimapRange;
      const cx = Math.floor(this.camera.position.x);
      const cz = Math.floor(this.camera.position.z);
      
      // Clear background
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, w, h);
      
      // Calculate scale
      const scale = w / (range * 2);
      
      // Draw blocks
      for (const [key, block] of this.worldBlocks.entries()) {
          const [bx, by, bz] = key.split(',').map(Number);
          
          // Only show blocks near player's height (e.g. within 5 blocks up/down)
          if (Math.abs(by - this.camera.position.y) > 5) continue;
          
          if (Math.abs(bx - cx) <= range && Math.abs(bz - cz) <= range) {
              const screenX = (bx - cx + range) * scale;
              const screenY = (bz - cz + range) * scale;
              ctx.fillStyle = block.color;
              ctx.fillRect(screenX, screenY, scale, scale);
          }
      }
      
      // Draw player
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(w/2, h/2, 3, 0, Math.PI * 2);
      ctx.fill();
  }

  _updateChunks() {
      if (!this.network?.socket?.connected) return;
      const CHUNK_SIZE = 32;
      const cx = Math.floor(this.camera.position.x / CHUNK_SIZE);
      const cy = Math.floor(this.camera.position.y / CHUNK_SIZE);
      const cz = Math.floor(this.camera.position.z / CHUNK_SIZE);
      const newChunk = `${cx},${cy},${cz}`;

      if (this.currentChunk !== newChunk) {
          this.currentChunk = newChunk;
          
          // Request 3x3x3 chunks around player
          const needed = [];
          for (let dx = -1; dx <= 1; dx++) {
              for (let dy = -1; dy <= 1; dy++) {
                  for (let dz = -1; dz <= 1; dz++) {
                      // Only request chunks above ground
                      if (cy + dy >= 0) {
                          needed.push(`${cx + dx},${cy + dy},${cz + dz}`);
                      }
                  }
              }
          }

          const toRequest = needed.filter(c => !this.loadedChunks.has(c));
          
          if (toRequest.length > 0) {
              toRequest.forEach(c => this.loadedChunks.add(c));
              this.network.socket.emit('request_chunks', toRequest);
          }

          // Unload far chunks
          for (const c of this.loadedChunks) {
              if (!needed.includes(c)) {
                  this.loadedChunks.delete(c);
                  this.renderer3d.unloadChunk(c);
                  // Remove from local block map
                  for (const key of this.worldBlocks.keys()) {
                      const [bx, by, bz] = key.split(',').map(Number);
                      if (Math.floor(bx / CHUNK_SIZE) === Number(c.split(',')[0]) &&
                          Math.floor(by / CHUNK_SIZE) === Number(c.split(',')[1]) &&
                          Math.floor(bz / CHUNK_SIZE) === Number(c.split(',')[2])) {
                          this.worldBlocks.delete(key);
                      }
                  }
              }
          }
      }
  }
}

new BabelTower();
