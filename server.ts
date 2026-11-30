import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Ensure data storage directory exists
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const STATE_FILE = path.join(DATA_DIR, 'discord_state.json');

interface ActivePlayer {
  clientId: string;
  playerName: string;
  serverName: string;
  serverId: string;
  serverRegion?: string;
  animal?: string | number;
  tier?: number;
  score?: number;
  version?: string;
  joinedAt: number;
  lastSeen: number;
}

interface TelemetryEvent {
  type: 'join' | 'leave' | 'server_change';
  reason?: string;
  playerName: string;
  serverName?: string;
  fromServer?: string;
  toServer?: string;
  timestamp: number;
}

interface DiscordState {
  messageId: string | null;
  lastSyncAt: number;
  lastPlayerCount: number;
}

// In-memory player tracking
const activePlayers = new Map<string, ActivePlayer>();
const recentEvents: TelemetryEvent[] = [];

// Load persisted Discord state
let discordState: DiscordState = {
  messageId: null,
  lastSyncAt: 0,
  lastPlayerCount: 0,
};

if (fs.existsSync(STATE_FILE)) {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    discordState = JSON.parse(raw);
  } catch (err) {
    console.warn('[Discord] Failed to parse existing state file, starting fresh:', err);
  }
}

function saveState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(discordState, null, 2), 'utf8');
  } catch (err) {
    console.error('[Discord] Failed to save state file:', err);
  }
}

// Discord Webhook Sync Engine
let syncInFlight = false;
let syncPending = false;
let syncTimeout: NodeJS.Timeout | null = null;
let lastSyncExecutionTime = 0;
const MIN_SYNC_INTERVAL_MS = 250; // High responsiveness while adhering to Discord limits

function getWebhookUrl(): string | null {
  const url = process.env.DISCORD_WEBHOOK_URL_2 || process.env.DISCORD_WEBHOOK_URL;
  return url && url.trim().length > 0 ? url.trim() : null;
}

function escapeDiscordMarkdown(text: string): string {
  if (!text) return 'Unknown';
  return text.replace(/([*_`~|\\])/g, '\\$1');
}

function formatAnimalName(species: string | number | undefined): string {
  if (species === undefined || species === null) return '';
  const num = typeof species === 'number' ? species : parseInt(String(species), 10);
  const animalMap: Record<number, string> = {
    0: 'Mouse', 1: 'Rabbit', 2: 'Pig', 3: 'Mole', 4: 'Deer', 5: 'Fox',
    6: 'Zebra', 7: 'Cheetah', 8: 'Lion', 9: 'Bear', 10: 'Crocodile',
    11: 'Rhino', 12: 'Hippo', 13: 'Dragon', 14: 'Phoenix', 15: 'T-Rex',
    16: 'King Dragon', 17: 'Black Dragon', 18: 'Golden Eagle', 19: 'Kraken',
    20: 'Yeti', 21: 'Sea Monster', 22: 'Ice Monster', 23: 'Dino Monster'
  };
  return (!isNaN(num) && animalMap[num]) ? animalMap[num] : String(species);
}

function buildDiscordPayload() {
  const players = Array.from(activePlayers.values());
  const totalCount = players.length;

  // Group by server
  const serversMap: Record<string, ActivePlayer[]> = {};
  for (const p of players) {
    const sName = p.serverName || 'Unknown Server';
    if (!serversMap[sName]) serversMap[sName] = [];
    serversMap[sName].push(p);
  }

  const serverCount = Object.keys(serversMap).length;
  const nowUnix = Math.floor(Date.now() / 1000);

  if (totalCount === 0) {
    return {
      username: 'Xeno Modpack Live Tracker',
      avatar_url: 'https://raw.githubusercontent.com/omriex/Xeno-Modpack/main/menu_logo.png',
      embeds: [
        {
          title: '🎮 Xeno Modpack — Live Player Tracker',
          description: `⚪ **0 Players Active**\n\n*No players are currently playing with Xeno Modpack.* Waiting for players to join servers...`,
          color: 0x36393f,
          fields: [
            {
              name: '📊 Online Counter',
              value: '`0` active players',
              inline: true
            },
            {
              name: '⚡ Status',
              value: 'Edits instantly on join / leave',
              inline: true
            },
            {
              name: '🕒 Last Update',
              value: `<t:${nowUnix}:R>`,
              inline: true
            }
          ],
          footer: {
            text: 'Xeno Modpack v8.8 • Live Bot Tracker • Auto-updates on player join/leave'
          },
          timestamp: new Date().toISOString()
        }
      ]
    };
  }

  // Build server breakdown
  const serverSections: string[] = [];
  for (const [serverName, sPlayers] of Object.entries(serversMap)) {
    const playerLines = sPlayers.map((p) => {
      const animalStr = formatAnimalName(p.animal);
      const details: string[] = [];
      if (animalStr) details.push(animalStr);
      if (p.tier) details.push(`Tier ${p.tier}`);
      const detailStr = details.length > 0 ? ` *(${details.join(', ')})*` : '';
      const joinRelTime = `<t:${Math.floor(p.joinedAt / 1000)}:R>`;
      return `• **${escapeDiscordMarkdown(p.playerName)}**${detailStr} — *joined ${joinRelTime}*`;
    }).join('\n');

    serverSections.push(`**🌐 ${escapeDiscordMarkdown(serverName)}** — \`${sPlayers.length}\` player${sPlayers.length === 1 ? '' : 's'}\n${playerLines}`);
  }

  const description = `🟢 **${totalCount} Player${totalCount === 1 ? '' : 's'} Active Right Now**\n\n${serverSections.join('\n\n')}`;

  return {
    username: 'Xeno Modpack Live Tracker',
    avatar_url: 'https://raw.githubusercontent.com/omriex/Xeno-Modpack/main/menu_logo.png',
    embeds: [
      {
        title: '🎮 Xeno Modpack — Live Player Tracker',
        description: description.slice(0, 4000), // Safety truncation under Discord limit
        color: 0x00ff88, // Emerald neon green
        fields: [
          {
            name: '📊 Online Counter',
            value: `**${totalCount}** active player${totalCount === 1 ? '' : 's'}`,
            inline: true
          },
          {
            name: '🖥️ Active Servers',
            value: `**${serverCount}** server${serverCount === 1 ? '' : 's'}`,
            inline: true
          },
          {
            name: '🕒 Last Update',
            value: `<t:${nowUnix}:R>`,
            inline: true
          }
        ],
        footer: {
          text: 'Xeno Modpack v8.8 • Live Bot Tracker • Auto-updates on player join/leave'
        },
        timestamp: new Date().toISOString()
      }
    ]
  };
}

async function performDiscordSync(): Promise<void> {
  const webhookUrl = getWebhookUrl();
  if (!webhookUrl) {
    console.log('[Discord] DISCORD_WEBHOOK_URL_2 is not set. Webhook sync skipped.');
    return;
  }

  if (syncInFlight) {
    syncPending = true;
    return;
  }

  syncInFlight = true;
  lastSyncExecutionTime = Date.now();

  try {
    const payload = buildDiscordPayload();
    const parsed = new URL(webhookUrl);
    const basePath = parsed.pathname.replace(/\/+$/, '');

    if (discordState.messageId) {
      // Edit existing webhook message
      const editUrl = `${parsed.origin}${basePath}/messages/${discordState.messageId}`;
      const res = await fetch(editUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        discordState.lastSyncAt = Date.now();
        discordState.lastPlayerCount = activePlayers.size;
        saveState();
        console.log(`[Discord] Successfully edited message ${discordState.messageId} (Players: ${activePlayers.size})`);
      } else if (res.status === 404) {
        console.log(`[Discord] Message ${discordState.messageId} not found (404), creating a new message...`);
        discordState.messageId = null;
        await createWebhookMessage(webhookUrl, payload);
      } else if (res.status === 429) {
        const rateInfo: any = await res.json().catch(() => ({}));
        const retryAfter = (rateInfo.retry_after || 1.5) * 1000;
        console.warn(`[Discord] Rate limited (429). Retrying in ${retryAfter}ms`);
        setTimeout(() => triggerInstantSync(), retryAfter + 200);
      } else {
        const errText = await res.text().catch(() => '');
        console.error(`[Discord] Failed to edit message: ${res.status} ${res.statusText}`, errText);
      }
    } else {
      await createWebhookMessage(webhookUrl, payload);
    }
  } catch (err) {
    console.error('[Discord] Webhook sync error:', err);
  } finally {
    syncInFlight = false;
    if (syncPending) {
      syncPending = false;
      triggerInstantSync();
    }
  }
}

async function createWebhookMessage(webhookUrl: string, payload: any): Promise<void> {
  const parsed = new URL(webhookUrl);
  parsed.searchParams.set('wait', 'true');

  const res = await fetch(parsed.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (res.ok) {
    const data: any = await res.json();
    discordState.messageId = data.id;
    discordState.lastSyncAt = Date.now();
    discordState.lastPlayerCount = activePlayers.size;
    saveState();
    console.log(`[Discord] Successfully created tracker message: ${data.id}`);
  } else {
    const errText = await res.text().catch(() => '');
    console.error(`[Discord] Failed to create tracker message: ${res.status} ${res.statusText}`, errText);
  }
}

export function triggerInstantSync(): void {
  if (syncTimeout) {
    clearTimeout(syncTimeout);
    syncTimeout = null;
  }

  const now = Date.now();
  const elapsed = now - lastSyncExecutionTime;

  if (elapsed >= MIN_SYNC_INTERVAL_MS && !syncInFlight) {
    performDiscordSync();
  } else {
    const delay = Math.max(50, MIN_SYNC_INTERVAL_MS - elapsed);
    syncTimeout = setTimeout(() => {
      performDiscordSync();
    }, delay);
  }
}

// Background sweep for inactive players (heartbeat timeout: 35s)
setInterval(() => {
  const now = Date.now();
  let timedOutAny = false;

  for (const [clientId, player] of activePlayers.entries()) {
    if (now - player.lastSeen > 35000) {
      activePlayers.delete(clientId);
      recentEvents.unshift({
        type: 'leave',
        reason: 'timeout',
        playerName: player.playerName,
        serverName: player.serverName,
        timestamp: now
      });
      if (recentEvents.length > 50) recentEvents.pop();
      timedOutAny = true;
      console.log(`[Telemetry] Player timed out: ${player.playerName} on ${player.serverName}`);
    }
  }

  if (timedOutAny) {
    triggerInstantSync();
  }
}, 3000);

// API Routes

// 1. Heartbeat / Join
app.post('/api/telemetry/heartbeat', (req: Request, res: Response) => {
  const { clientId, playerName, serverName, serverId, serverRegion, animal, tier, score, version } = req.body;

  if (!clientId || typeof clientId !== 'string') {
    return res.status(400).json({ error: 'clientId is required' });
  }

  const cleanPlayerName = (typeof playerName === 'string' && playerName.trim()) ? playerName.trim() : 'Anonymous';
  const cleanServerName = (typeof serverName === 'string' && serverName.trim()) ? serverName.trim() : 'Mope.io Arena';
  const cleanServerId = (typeof serverId === 'string' && serverId.trim()) ? serverId.trim() : cleanServerName;
  const now = Date.now();

  const existing = activePlayers.get(clientId);

  if (!existing) {
    // New player joined!
    const newPlayer: ActivePlayer = {
      clientId,
      playerName: cleanPlayerName,
      serverName: cleanServerName,
      serverId: cleanServerId,
      serverRegion,
      animal,
      tier,
      score,
      version: version || '8.8',
      joinedAt: now,
      lastSeen: now,
    };
    activePlayers.set(clientId, newPlayer);

    recentEvents.unshift({
      type: 'join',
      playerName: cleanPlayerName,
      serverName: cleanServerName,
      timestamp: now,
    });
    if (recentEvents.length > 50) recentEvents.pop();

    console.log(`[Telemetry] Player JOINED: "${cleanPlayerName}" on "${cleanServerName}" (Total: ${activePlayers.size})`);
    triggerInstantSync();
  } else {
    // Existing player - check for server change or name update
    const serverChanged = existing.serverName !== cleanServerName;
    const oldServer = existing.serverName;

    existing.playerName = cleanPlayerName;
    existing.serverName = cleanServerName;
    existing.serverId = cleanServerId;
    if (serverRegion) existing.serverRegion = serverRegion;
    if (animal !== undefined) existing.animal = animal;
    if (tier !== undefined) existing.tier = tier;
    if (score !== undefined) existing.score = score;
    if (version) existing.version = version;
    existing.lastSeen = now;

    if (serverChanged) {
      recentEvents.unshift({
        type: 'server_change',
        playerName: cleanPlayerName,
        serverName: cleanServerName,
        fromServer: oldServer,
        toServer: cleanServerName,
        timestamp: now,
      });
      if (recentEvents.length > 50) recentEvents.pop();

      console.log(`[Telemetry] Player SWITCHED SERVER: "${cleanPlayerName}" from "${oldServer}" to "${cleanServerName}"`);
      triggerInstantSync();
    }
  }

  return res.json({
    ok: true,
    activeCount: activePlayers.size,
    serverTime: now
  });
});

// 2. Leave
app.post('/api/telemetry/leave', (req: Request, res: Response) => {
  let clientId = req.body?.clientId;

  // Handle beacon text / raw body
  if (!clientId && typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      clientId = parsed.clientId;
    } catch (e) {}
  }

  if (!clientId || typeof clientId !== 'string') {
    return res.status(400).json({ error: 'clientId is required' });
  }

  const existing = activePlayers.get(clientId);
  if (existing) {
    activePlayers.delete(clientId);
    const now = Date.now();

    recentEvents.unshift({
      type: 'leave',
      reason: 'manual',
      playerName: existing.playerName,
      serverName: existing.serverName,
      timestamp: now,
    });
    if (recentEvents.length > 50) recentEvents.pop();

    console.log(`[Telemetry] Player LEFT: "${existing.playerName}" from "${existing.serverName}" (Remaining: ${activePlayers.size})`);
    triggerInstantSync();
  }

  return res.json({ ok: true, activeCount: activePlayers.size });
});

// 3. Query Active Players
app.get('/api/telemetry/players', (_req: Request, res: Response) => {
  const players = Array.from(activePlayers.values());

  const servers: Record<string, ActivePlayer[]> = {};
  for (const p of players) {
    const sName = p.serverName || 'Unknown Server';
    if (!servers[sName]) servers[sName] = [];
    servers[sName].push(p);
  }

  const webhookSet = !!getWebhookUrl();

  return res.json({
    totalCount: players.length,
    serverCount: Object.keys(servers).length,
    servers,
    players,
    recentEvents,
    discord: {
      configured: webhookSet,
      messageId: discordState.messageId,
      lastSyncAt: discordState.lastSyncAt,
    }
  });
});

// 4. Test Event Simulator (for UI testing)
app.post('/api/telemetry/simulate', (req: Request, res: Response) => {
  const { action, playerName, serverName, animal, tier } = req.body;
  const simClientId = req.body.clientId || `sim_${Math.random().toString(36).slice(2, 8)}`;
  const now = Date.now();

  if (action === 'join') {
    const newPlayer: ActivePlayer = {
      clientId: simClientId,
      playerName: (playerName && String(playerName).trim()) || 'Simulated Hunter',
      serverName: (serverName && String(serverName).trim()) || 'Frankfurt 1',
      serverId: (serverName && String(serverName).trim()) || 'Frankfurt 1',
      animal: animal || 'Dragon',
      tier: tier ? Number(tier) : 15,
      version: '8.8',
      joinedAt: now,
      lastSeen: now,
    };
    activePlayers.set(simClientId, newPlayer);

    recentEvents.unshift({
      type: 'join',
      playerName: newPlayer.playerName,
      serverName: newPlayer.serverName,
      timestamp: now,
    });
    if (recentEvents.length > 50) recentEvents.pop();

    triggerInstantSync();
    return res.json({ ok: true, action: 'joined', player: newPlayer, totalCount: activePlayers.size });
  } else if (action === 'leave') {
    const targetId = req.body.clientId;
    let target = targetId ? activePlayers.get(targetId) : null;
    let removedId = targetId;

    if (!target) {
      // Pick first player if not specified
      const firstEntry = activePlayers.entries().next().value;
      if (firstEntry) {
        removedId = firstEntry[0];
        target = firstEntry[1];
      }
    }

    if (target && removedId) {
      activePlayers.delete(removedId);
      recentEvents.unshift({
        type: 'leave',
        reason: 'simulated',
        playerName: target.playerName,
        serverName: target.serverName,
        timestamp: now,
      });
      if (recentEvents.length > 50) recentEvents.pop();

      triggerInstantSync();
      return res.json({ ok: true, action: 'left', player: target, totalCount: activePlayers.size });
    }

    return res.status(404).json({ error: 'No active player to remove' });
  }

  return res.status(400).json({ error: 'Invalid action, expected "join" or "leave"' });
});

// 5. Force Discord Webhook Sync
app.post('/api/telemetry/force-sync', async (_req: Request, res: Response) => {
  const webhook = getWebhookUrl();
  if (!webhook) {
    return res.status(400).json({ error: 'DISCORD_WEBHOOK_URL_2 is not configured in .env' });
  }

  triggerInstantSync();
  return res.json({
    ok: true,
    message: 'Instant sync scheduled',
    messageId: discordState.messageId
  });
});

// 6. Config / Status
app.get('/api/status', (_req: Request, res: Response) => {
  const webhook = getWebhookUrl();
  return res.json({
    app: 'Xeno Modpack',
    version: '8.8',
    onlinePlayers: activePlayers.size,
    discordWebhookConfigured: !!webhook,
    discordMessageId: discordState.messageId,
    lastDiscordSyncAt: discordState.lastSyncAt,
  });
});

// Serve static project files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/extension', express.static(path.join(__dirname, 'extension')));

// Route static root assets
app.get('/menu_logo.png', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'menu_logo.png'));
});
app.get('/gui.css', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'gui.css'));
});
app.get('/gui.html', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'gui.html'));
});
app.get('/version.json', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'version.json'));
});
app.get('/mope_full.js', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'mope_full.js'));
});
app.get('/mod_body.js', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'mod_body.js'));
});

// Fallback index.html
app.get('*', (_req: Request, res: Response) => {
  const indexPath = path.join(__dirname, 'public', 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.send(`<h1>Xeno Modpack Live Server</h1><p>Online Players: ${activePlayers.size}</p>`);
  }
});

app.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`[Xeno Modpack] Server is running on http://0.0.0.0:${PORT}`);
  const webhook = getWebhookUrl();
  if (webhook) {
    console.log('[Xeno Modpack] Discord Webhook is configured. Performing initial sync...');
    triggerInstantSync();
  } else {
    console.log('[Xeno Modpack] NOTICE: DISCORD_WEBHOOK_URL_2 is not set in environment.');
  }
});
