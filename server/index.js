import express      from 'express';
import { createServer }  from 'http';
import { Server }   from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import World        from './world.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const app        = express();
const httpServer = createServer(app);
const io         = new Server(httpServer, { cors: { origin: '*' } });

app.use(express.static(join(__dirname, '../client')));

const world = new World(5000);
const players = new Map();

let nameCounter = 1;

const PLACE_CD   = 0; // ms for testing
const DESTROY_CD = 0; // ms for testing

function broadcastLeaderboard() {
  const entries = world.getLeaderboard();
  // Enrich with live player names — fixes old blocks that didn't store playerName
  const enriched = entries.map(e => ({
    ...e,
    playerName: e.playerName && e.playerName !== e.playerId
      ? e.playerName
      : ([...players.values()].find(p => p.id === e.playerId)?.name ?? e.playerId.slice(0, 8))
  }));
  io.emit('leaderboard', enriched);
}
function sanitizeCoord(v) { return Math.floor(Number(v) || 0); }

io.on('connection', (socket) => {
  const query = socket.handshake.query;
  const player = {
    id:          query.uid || socket.id,
    name:        query.displayName || `Builder_${nameCounter++}`,
    lastPlace:   0,
    lastDestroy: 0,
  };
  players.set(socket.id, player);

  socket.emit('init', {
    playerId:      player.id,
    playerName:    player.name,
    worldSize:     world.size,
    placeCooldown: PLACE_CD,
    destroyCooldown: DESTROY_CD,
  });

  socket.on('request_chunks', (chunks) => {
    // chunks: array of chunk coordinates like ["0,0,0", "1,0,0"]
    const chunkData = {};
    const CHUNK_SIZE = 32;
    
    // Initialize requested chunks with empty objects
    for (const cKey of chunks) chunkData[cKey] = {};

    // Populate with actual blocks using O(1) chunk lookup
    for (const cKey of chunks) {
      const cMap = world.chunks.get(cKey);
      if (cMap) {
        for (const [k, block] of cMap) {
          chunkData[cKey][k] = block;
        }
      }
    }
    socket.emit('chunk_data', chunkData);
  });

  socket.broadcast.emit('player_joined', {
    id: player.id, name: player.name
  });

  // Player Movement / Camera Position sharing
  socket.on('player_move', ({ pos }) => {
     socket.broadcast.emit('player_moved', { id: player.id, name: player.name, pos });
  });

  socket.on('place_block', ({ x, y, z, color }) => {
    const now  = Date.now();
    const wait = PLACE_CD - (now - player.lastPlace);
    if (wait > 0) {
      socket.emit('cooldown', { type: 'place', remaining: wait });
      return;
    }

    const gx = sanitizeCoord(x);
    const gy = sanitizeCoord(y);
    const gz = sanitizeCoord(z);
    
    // Default color if undefined
    const blockColor = color || '#ffffff';

    const result = world.placeBlock(gx, gy, gz, blockColor, player.id, player.name);
    if (!result.success) {
      socket.emit('action_failed', { msg: result.reason });
      return;
    }

    player.lastPlace = now;
    socket.emit('place_ok', { cooldown: PLACE_CD });

    io.emit('block_placed', {
      x: gx, y: gy, z: gz,
      color: blockColor,
      playerId:    player.id,
      playerName:  player.name,
      placedAt:    result.block.placedAt,
    });

    if (result.fell?.length) io.emit('blocks_fell', { keys: result.fell });
    broadcastLeaderboard();
  });

  socket.on('destroy_block', ({ x, y, z }) => {
    const now  = Date.now();
    const wait = DESTROY_CD - (now - player.lastDestroy);
    if (wait > 0) {
      socket.emit('cooldown', { type: 'destroy', remaining: wait });
      return;
    }

    const gx = sanitizeCoord(x);
    const gy = sanitizeCoord(y);
    const gz = sanitizeCoord(z);

    const result = world.destroyBlock(gx, gy, gz);

    player.lastDestroy = now;
    socket.emit('destroy_ok', { cooldown: DESTROY_CD });

    if (!result.success) {
      if (result.cracked) {
        io.emit('block_cracked', { key: result.key });
      } else {
        socket.emit('action_failed', { msg: result.reason });
      }
      return;
    }

    io.emit('block_destroyed', { key: result.destroyed });
    if (result.fell?.length) io.emit('blocks_fell', { keys: result.fell });

    broadcastLeaderboard();
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('player_left', { id: player.id, name: player.name });
  });
});

app.get('/api/stats', (_, res) => {
  res.json({ players: players.size, blocks: world.blocks.size, worldSize: world.size });
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => console.log(`🗼 BabelTower -> http://localhost:${PORT}`));
