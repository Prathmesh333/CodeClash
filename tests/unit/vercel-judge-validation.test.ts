import { expect, it, vi } from 'vitest';
// @ts-expect-error The Vercel function is a standalone JavaScript package.
import { POST } from '../../apps/vercel-judge/api/execute.mjs';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@vercel/sandbox', () => ({ Sandbox: { create } }));

it('rejects anonymous, invalid and oversized jobs without creating a sandbox', async () => {
  const secret = 'judge-test-secret'.repeat(3);
  vi.stubEnv('JUDGE_SHARED_SECRET', secret);
  vi.stubEnv('JUDGE_SNAPSHOT_ID', 'test-snapshot');
  const request = (body: BodyInit, authorized = true) =>
    new Request('https://judge.example/api/execute', {
      method: 'POST',
      body,
      headers: authorized ? { Authorization: 'Bearer ' + secret } : {},
    });
  try {
    expect((await POST(request('{}', false))).status).toBe(401);
    expect((await POST(request('{invalid'))).status).toBe(400);
    expect((await POST(request(JSON.stringify({
      id: 'blank-source', attempt: 1, kind: 'submit', source: '   ',
      tests: [{ input: '', output: '' }],
    })))).status).toBe(400);
    const oversized = request('x'.repeat(4_000_001));
    expect(oversized.headers.has('Content-Length')).toBe(false);
    expect((await POST(oversized)).status).toBe(413);
    expect(create).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
