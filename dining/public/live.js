// The browser only receives public totals. It never sends a vote or a dish ID.
export class RatingFeed {
  constructor(receive) {
    this.receive = receive;
    this.target = '';
    this.retryMs = 1000;
  }

  watch(date, signature = '') {
    const target = date ? date + ':' + signature : '';
    if (target === this.target) return;
    this.stop();
    if (!date) return;
    this.target = target;
    this.date = date;
    this.connect();
  }

  stop() {
    this.target = '';
    this.retryMs = 1000;
    clearTimeout(this.reconnect);
    clearInterval(this.heartbeat);
    clearTimeout(this.deadline);
    const socket = this.socket;
    this.socket = null;
    socket?.close(1000, 'Leaving menu');
  }

  retry() {
    if (!this.target) return;
    clearTimeout(this.reconnect);
    this.reconnect = setTimeout(() => this.connect(), this.retryMs + Math.random() * 300);
    this.retryMs = Math.min(this.retryMs * 2, 30000);
  }

  connect() {
    const url = new URL('/api/ratings/live', location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('school', 'sps');
    url.searchParams.set('date', this.date);
    let socket;
    try { socket = this.socket = new WebSocket(url); }
    catch { this.retry(); return; }

    const timeout = () => {
      if (socket !== this.socket) return;
      this.socket = null;
      clearInterval(this.heartbeat);
      socket.close();
      this.retry();
    };
    this.deadline = setTimeout(timeout, 15000);
    socket.onmessage = event => {
      if (socket !== this.socket) return;
      clearTimeout(this.deadline);
      if (event.data === 'pong') return;
      let rows;
      try { rows = JSON.parse(event.data).ratings; } catch { return; }
      if (!Array.isArray(rows) || !rows.every(row => typeof row?.dish === 'string' &&
          [row.up, row.fine, row.down].every(x => Number.isSafeInteger(x) && x >= 0))) return;
      this.retryMs = 1000;
      this.receive(this.date, rows);
    };
    socket.onopen = () => {
      if (socket !== this.socket) return;
      // The object replies automatically, including while hibernating.
      this.heartbeat = setInterval(() => {
        if (socket !== this.socket || socket.readyState !== WebSocket.OPEN) return;
        socket.send('ping');
        this.deadline = setTimeout(timeout, 12000);
      }, 45000);
    };
    socket.onclose = () => {
      if (socket !== this.socket) return;
      this.socket = null;
      clearInterval(this.heartbeat);
      clearTimeout(this.deadline);
      this.retry();
    };
  }
}
