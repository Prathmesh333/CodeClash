import { useEffect, useState } from 'react';

type Counts = { online: number; queued: { ranked: number; casual: number } | null };

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export default function Presence({ userId }: { userId: string }) {
  const [counts, setCounts] = useState<Counts | null>(null);
  useEffect(() => {
    let stopped = false,
      socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>, heartbeat: ReturnType<typeof setInterval>;
    let attempts = 0,
      lastPong = 0;
    const connect = () => {
      if (stopped) return;
      socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/presence');
      socket.onopen = () => {
        attempts = 0;
        lastPong = Date.now();
        socket?.send('ping');
        heartbeat = setInterval(() => {
          if (Date.now() - lastPong > 90000) {
            socket?.close();
            return;
          }
          if (socket?.readyState === WebSocket.OPEN) socket.send('ping');
        }, 30000);
      };
      socket.onmessage = (event) => {
        if (event.data === 'pong') {
          lastPong = Date.now();
          return;
        }
        try {
          const value = JSON.parse(event.data);
          if (isCount(value?.online)) {
            const queued = value.queued;
            setCounts({
              online: value.online,
              queued: isCount(queued?.ranked) && isCount(queued?.casual) ? queued : null,
            });
          }
        } catch {
          /* Ignore malformed counts. */
        }
      };
      socket.onclose = () => {
        clearInterval(heartbeat);
        if (stopped) return;
        setCounts(null);
        retry = setTimeout(
          connect,
          Math.min(30000, 1000 * 2 ** attempts++) + Math.random() * 1000,
        );
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(heartbeat);
      socket?.close();
    };
  }, [userId]);
  return (
    <div
      className="arena-presence"
      role="group"
      aria-label="Live matchmaking activity"
      aria-busy={!counts}
    >
      <span>Clashers online <strong>{counts?.online ?? '—'}</strong></span>
      <span>Ranked queue <strong>{counts?.queued?.ranked ?? '—'}</strong></span>
      <span>Casual queue <strong>{counts?.queued?.casual ?? '—'}</strong></span>
    </div>
  );
}
