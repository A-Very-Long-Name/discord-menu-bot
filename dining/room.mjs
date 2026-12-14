import { ratingsEnabled, readCounts } from './ratings.mjs';

// This object is addressable only through a Cloudflare binding. The browser
// gets a read-only socket, never the private /changed handler.
export class RatingRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (!ratingsEnabled(this.env)) return new Response(null, { status: 503 });
    if (url.pathname === '/watch' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const keys = JSON.parse(url.searchParams.get('items'));
      if (!Array.isArray(keys) || !keys.length || keys.some(k => typeof k !== 'string')) {
        return new Response(null, { status: 400 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      // Serialize snapshots and commit notifications so a slow D1 read cannot
      // overwrite a later vote. Attachments survive object hibernation.
      await this.ctx.blockConcurrencyWhile(async () => {
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment(keys);
        await this.sendCounts([server], keys);
      });
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/changed' && request.method === 'POST') {
      const { guild, school, dish } = await request.json();
      if (guild !== this.env.PUBLIC_RATINGS_GUILD_ID || school !== 'sps' || !dish || typeof dish !== 'string') {
        return new Response(null, { status: 403 });
      }
      await this.ctx.blockConcurrencyWhile(async () => {
        const targets = this.ctx.getWebSockets().filter(ws => ws.deserializeAttachment()?.includes(dish));
        if (targets.length) await this.sendCounts(targets, [dish]);
      });
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  }

  async sendCounts(sockets, keys) {
    let message;
    try {
      const rows = await readCounts(this.env, keys);
      message = JSON.stringify({ ratings: [...rows].map(([dish, counts]) => ({ dish, ...counts })) });
    } catch {
      // Trigger reconnect and a new snapshot instead of synthesizing zero votes.
      for (const socket of sockets) this.close(socket, 1011, 'Please reconnect');
      return;
    }
    for (const socket of sockets) {
      try { socket.send(message); } catch { this.close(socket, 1011, 'Please reconnect'); }
    }
  }

  close(socket, code, reason) {
    try { socket.close(code, reason); } catch { /* Peer already gone. */ }
  }
  webSocketMessage(socket) { this.close(socket, 1008, 'Read only'); }
  webSocketClose(socket, code) { this.close(socket, code === 1000 ? code : 1000, ''); }
  webSocketError(socket) { this.close(socket, 1011, 'Please reconnect'); }
}
