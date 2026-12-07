import assert from 'node:assert/strict';
import { POST } from './api/execute.mjs';

const secret = process.env.JUDGE_SHARED_SECRET;
if (!secret) throw new Error('Missing judge shared secret');
const base = {
  id: 'pilot',
  attempt: 1,
  kind: 'submit',
  source: 'print(int(input())**2)',
  tests: Array.from({ length: 25 }, (_, i) => ({ input: i + '\n', output: i * i + '\n' })),
};
async function check(name, job, verdict, { status = 200, auth = secret } = {}) {
  const start = performance.now();
  const request = new Request('https://judge.invalid/api/execute', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + auth },
    body: JSON.stringify(job),
  });
  const res = await POST(request);
  assert.equal(res.status, status, name);
  if (verdict) {
    const result = await res.json();
    assert.equal(result.verdict, verdict, name);
    if (job.kind === 'submit') assert.equal(result.output, undefined);
  }
  console.log(name, Math.round(performance.now() - start), 'ms');
}

await check('Unauthorized', base, null, { status: 401, auth: 'invalid' });
await check('Empty suite', { ...base, tests: [] }, null, { status: 400 });
await check('25-case accepted', base, 'AC');
await check('Wrong answer', { ...base, source: 'print(-1)' }, 'WA');
await check('Time limit', { ...base, source: 'while True: pass' }, 'TLE');
await check('Runtime error', { ...base, source: 'raise ValueError()' }, 'RE');
await check('Output limit', { ...base, source: 'print("a"*70000)' }, 'OLE');
await check(
  'Private fixture files remain outside Python',
  {
    ...base,
    source:
      'import os\nassert not os.path.exists("/vercel/sandbox/input.txt")\nassert not os.path.exists("/opt/codeclash/runner.py")\nprint(int(input())**2)',
    tests: base.tests.slice(0, 1),
  },
  'AC',
);
