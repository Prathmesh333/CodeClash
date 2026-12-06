import type { Env } from './env';

export function judgeConfigured(env: Env): boolean {
  return (
    env.JUDGE_ENABLED === 'true' &&
    Boolean(env.JUDGE || (env.JUDGE_URL && (env.JUDGE_SHARED_SECRET?.length ?? 0) >= 32))
  );
}

export async function executeJudge(env: Env, buildBody: () => Promise<string>, signal: AbortSignal) {
  if (env.JUDGE)
    return env.JUDGE.fetch('https://judge/execute', { method: 'POST', body: await buildBody(), signal });
  const endpoint = new URL(env.JUDGE_URL!);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password)
    throw new Error('Invalid judge endpoint');

  // D1 serializes the admission statement across rooms and Worker isolates.
  // Count starts independently of active leases to stay within the Hobby cold allocation rate.
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    'DELETE FROM judge_admissions WHERE started_at <= ? AND (released=1 OR expires_at <= ?)',
  )
    .bind(now - 60_000, now)
    .run();
  const admission = await env.DB.prepare(
    'INSERT INTO judge_admissions(id, started_at, expires_at) ' +
      'SELECT ?, ?, ? WHERE ' +
      '(SELECT COUNT(*) FROM judge_admissions WHERE released=0 AND expires_at>?) < 10 AND ' +
      '(SELECT COUNT(*) FROM judge_admissions WHERE started_at>?) < 20',
  )
    .bind(id, now, now + 90_000, now, now - 60_000)
    .run();
  if (admission.meta.changes !== 1) {
    const window = await env.DB.prepare(
      'SELECT COUNT(*) AS starts, MIN(started_at) AS first_start FROM judge_admissions WHERE started_at>?',
    ).bind(now - 60_000).first<{ starts: number; first_start: number }>();
    const retrySeconds = window && window.starts >= 20
      ? Math.max(1, Math.ceil((window.first_start + 60_000 - now) / 1000))
      : 4;
    return new Response(null, { status: 429, headers: { 'Retry-After': String(retrySeconds) } });
  }

  let completed = false;
  try {
    completed = true; // A failure preparing the payload never starts a sandbox.
    const body = await buildBody();
    completed = false;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.JUDGE_SHARED_SECRET,
        'Content-Type': 'application/json',
      },
      body,
      signal,
      redirect: 'manual',
    });
    // The remote handler stops its sandbox before sending the verdict.
    // On transport failure leave the lease in place until its conservative expiration.
    completed = response.ok || response.status === 400 || response.status === 401;
    // Only the local admission check may defer without consuming the match attempt.
    return response.status === 429 ? new Response(null, { status: 503 }) : response;
  } finally {
    if (completed) {
      await env.DB.prepare('UPDATE judge_admissions SET released=1 WHERE id=?')
        .bind(id)
        .run()
        .catch(() => {});
    }
  }
}
