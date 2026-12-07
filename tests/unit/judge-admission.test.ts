import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import type { Env } from '../../apps/worker/src/env';
import { executeJudge } from '../../apps/worker/src/judge';

it('shares ten judge slots across concurrent callers and limits starts after slots are released', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('database/migrations/0009_judge_admission.sql', 'utf8'));
  const db = {
    prepare(query: string) {
      return {
        bind(...args: (number | string)[]) {
          return {
            run: async () => ({ meta: sql.prepare(query).run(...args) }),
            first: async () => sql.prepare(query).get(...args),
          };
        },
      };
    },
  };
  let release!: () => void;
  let runComplete = new Promise<void>((resolve) => {
    release = resolve;
  });
  const remote = vi.fn(async () => {
    await runComplete;
    return Response.json({ verdict: 'AC' });
  });
  vi.stubGlobal('fetch', remote);
  const env = {
    APP_ENV: 'local',
    DB: db,
    JUDGE_ENABLED: 'true',
    JUDGE_URL: 'https://judge.example/api/execute',
    JUDGE_SHARED_SECRET: 'a'.repeat(32),
  } as unknown as Env;
  const buildBody = vi.fn(async () => '{}');
  const burst = () =>
    Array.from({ length: 100 }, () => executeJudge(env, buildBody, new AbortController().signal));
  try {
    const first = burst();
    await vi.waitFor(() => expect(remote).toHaveBeenCalledTimes(10));
    release();
    expect((await Promise.all(first)).filter((res) => res.ok)).toHaveLength(10);
    expect(buildBody).toHaveBeenCalledTimes(10);
    runComplete = new Promise<void>((resolve) => {
      release = resolve;
    });
    const second = burst();
    await vi.waitFor(() => expect(remote).toHaveBeenCalledTimes(20));
    release();
    expect((await Promise.all(second)).filter((res) => res.ok)).toHaveLength(10);
    const throttled = await Promise.all(burst());
    expect(throttled.every((res) => res.status === 429 && Number(res.headers.get('Retry-After')) > 4)).toBe(true);
    expect(remote).toHaveBeenCalledTimes(20);
    expect(buildBody).toHaveBeenCalledTimes(20);
  } finally {
    release();
    vi.unstubAllGlobals();
    sql.close();
  }
});
