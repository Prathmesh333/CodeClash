import { expect, it, vi } from 'vitest';
vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: any;
    env: any;
    constructor(ctx: any, env: any) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));
vi.stubGlobal(
  'WebSocketRequestResponsePair',
  class {
    constructor(
      public request: string,
      public response: string,
    ) {}
  },
);
import { MatchmakerDO } from '../../apps/worker/src/matchmaker';
import type { Env } from '../../apps/worker/src/env';
function fixture(tickets: Record<string, unknown> = {}, env: Partial<Env> = {}) {
  const records = new Map<string, unknown>([['tickets', tickets]]);
  const get = vi.fn(async (key: string) => structuredClone(records.get(key)));
  const ctx: any = {
    getWebSockets: () => [],
    setWebSocketAutoResponse: vi.fn(),
    blockConcurrencyWhile: async (fn: any) => fn(),
    storage: {
      get,
      put: async (key: string, value: unknown) => {
        records.set(key, structuredClone(value));
      },
      setAlarm: async () => {},
    },
  };
  const room = new MatchmakerDO(ctx, env as Env);
  return { room, get, records };
}
it('bounds repeated matchmaking status work before reading durable tickets', async () => {
  const f = fixture();
  const request = () =>
    new Request('https://queue', {
      method: 'POST',
      body: JSON.stringify({ action: 'status', user: { id: 'a' } }),
    });
  for (let i = 0; i < 60; i++) expect((await f.room.fetch(request())).status).toBe(200);
  expect((await f.room.fetch(request())).status).toBe(429);
  expect(f.get).toHaveBeenCalledTimes(60);
});
it('matches ranked players while four other ranked rooms are active', async () => {
  const now = Date.now();
  const tickets = Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [
      'active-' + i,
      {
        user: { id: 'active-' + i, rating: 1200 },
        joinedAt: now,
        heartbeat: now,
        matchId: 'room-' + Math.floor(i / 2),
        mode: 'ranked',
      },
    ]),
  );
  const f = fixture(tickets, {
    APP_ENV: 'production',
    CASUAL_WASM: 'true',
    PUBLIC_RANKED_BETA: 'true',
    JUDGE_ENABLED: 'true',
    JUDGE_URL: 'https://judge.example/api/execute',
    JUDGE_SHARED_SECRET: 'test'.repeat(8),
    DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) } as unknown as D1Database,
  });
  vi.spyOn(f.room, 'pickProblem').mockResolvedValue('problem');
  const create = vi.spyOn(f.room, 'create').mockResolvedValue(undefined);
  const join = (id: string) => f.room.fetch(new Request('https://queue', {
    method: 'POST',
    body: JSON.stringify({ action: 'join', user: { id, rating: 1200 }, mode: 'ranked' }),
  }));
  expect(await (await join('a')).json()).toMatchObject({ state: 'QUEUED' });
  expect(await (await join('b')).json()).toMatchObject({ state: 'MATCHED' });
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][3]).toBe('ranked');
});
it('rejects excess queue membership instead of exhausting a durable record', async () => {
  const now = Date.now();
  const tickets = Object.fromEntries(
    Array.from({ length: 200 }, (_, i) => [
      String(i),
      { user: { id: String(i) }, joinedAt: now, heartbeat: now },
    ]),
  );
  const f = fixture(tickets);
  const response = await f.room.fetch(
    new Request('https://queue', {
      method: 'POST',
      body: JSON.stringify({ action: 'join', user: { id: 'new' } }),
    }),
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ code: 'QUEUE_FULL' });
  expect(Object.keys(f.records.get('tickets') as object)).toHaveLength(200);
});
