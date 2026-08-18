import { io } from 'socket.io-client';

export class Network {
  constructor(game) {
    this.game   = game;
    this.socket = null;
  }

  connect(uid, displayName) {
    this.socket = io(window.location.origin, { 
       transports: ['websocket'],
       query: { uid, displayName }
    });
    this._bind();
  }

  _bind() {
    const { socket, game } = this;

    socket.on('connect', () => console.log('[Network] connected', socket.id));
    socket.on('disconnect', (reason) => {
      console.warn('[Network] disconnected:', reason);
      game.ui.toast('⚠️ Disconnected from server');
    });

    socket.on('init', (data) => {
      game.playerId    = data.playerId;
      game.playerName  = data.playerName;
      game.placeCooldownMs   = data.placeCooldown;
      game.destroyCooldownMs = data.destroyCooldown;
      game.worldSize         = data.worldSize;

      game.ui.setPlayer(data.playerName);
      game.ui.toast(`Welcome, ${data.playerName}!`);
    });

    socket.on('player_joined', ({ name }) => game.ui.toast(`👋 ${name} joined`));
    socket.on('player_left', ({ id, name }) => {
       game.ui.toast(`👋 ${name} left`);
       game.renderer3d.removePlayerMarker(id);
    });
    
    // Receive other player's movements
    socket.on('player_moved', ({ id, name, pos }) => {
        game.renderer3d.updatePlayerMarker(id, name, pos);
    });

    socket.on('chunk_data', (chunkData) => {
        for (const [cKey, blocks] of Object.entries(chunkData)) {
            game.renderer3d.loadChunk(cKey, blocks);
            for (const [key, block] of Object.entries(blocks)) {
                game.worldBlocks.set(key, block);
            }
        }
    });

    socket.on('block_placed', (data) => {
      const { x, y, z, color, playerId, playerName, placedAt } = data;
      const key = `${x},${y},${z}`;
      game.worldBlocks.set(key, { color, playerId, playerName, placedAt, hits: 0 });
      game.renderer3d.addBlock(x, y, z, color);
    });

    socket.on('block_destroyed', ({ key }) => {
      game.worldBlocks.delete(key);
      game.renderer3d.removeBlock(key);
    });

    socket.on('block_cracked', ({ key }) => {
      const block = game.worldBlocks.get(key);
      if (block) block.cracked = true;
      game.renderer3d.markCracked(key);
      game.ui.toast('💥 Block cracked! Hit again to destroy.');
    });

    socket.on('blocks_fell', ({ keys }) => {
      if (!keys?.length) return;
      game.renderer3d.spawnFalling(keys, game.worldBlocks);
      for (const key of keys) {
        game.renderer3d.removeBlock(key);
        game.worldBlocks.delete(key);
      }
      if (keys.length > 1) game.ui.toast(`🏗️ ${keys.length} blocks fell!`);
    });

    socket.on('cooldown', ({ type, remaining }) => {
      const secs = Math.ceil(remaining / 1000);
      game.ui.toast(`⏳ Wait ${secs}s (${type})`);
    });

    socket.on('leaderboard', (entries) => game.ui.updateLeaderboard(entries));

    socket.on('place_ok', ({ cooldown }) => {
      game.lastPlaceTime = Date.now();
      game.placeCooldownMs = cooldown;
    });

    socket.on('destroy_ok', ({ cooldown }) => {
      game.lastDestroyTime = Date.now();
      game.destroyCooldownMs = cooldown;
    });

    socket.on('action_failed', ({ msg }) => game.ui.toast(`❌ ${msg}`));
  }

  placeBlock(x, y, z, color) { this.socket.emit('place_block', { x, y, z, color }); }
  destroyBlock(x, y, z) { this.socket.emit('destroy_block', { x, y, z }); }
}
