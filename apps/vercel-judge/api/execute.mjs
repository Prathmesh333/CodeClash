import { timingSafeEqual } from 'node:crypto';

const LIMIT = 65_536;
const MAX_JOB_BYTES = 4_000_000;
const infrastructureError = { verdict: 'JUDGE_ERROR' };

function authorized(request) {
  const key = process.env.JUDGE_SHARED_SECRET;
  if (!key || key.length < 32) return false;
  const expected = Buffer.from('Bearer ' + key);
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const weights = { small: 30, edge: 30, full: 40 };
const groupIds = Object.keys(weights);
function validTests(tests) {
  return (
    Array.isArray(tests) &&
    tests.length > 0 &&
    tests.length <= 100 &&
    tests.every(
      (test) =>
        test &&
        typeof test.input === 'string' &&
        typeof test.output === 'string' &&
        Buffer.byteLength(test.input) <= 1_048_576 &&
        Buffer.byteLength(test.output) <= LIMIT,
    )
  );
}

export function validJob(job) {
  if (
    !job ||
    typeof job.id !== 'string' ||
    !/^[\w-]{1,80}$/.test(job.id) ||
    !Number.isSafeInteger(job.attempt) ||
    job.attempt <= 0 ||
    !['run', 'submit'].includes(job.kind) ||
    typeof job.source !== 'string' ||
    job.source.trim().length === 0 ||
    Buffer.byteLength(job.source) > LIMIT
  )
    return false;
  if (job.scoringVersion === undefined) return validTests(job.tests) && job.groups === undefined;
  return (
    job.scoringVersion === 1 &&
    job.kind === 'submit' &&
    job.tests === undefined &&
    Array.isArray(job.groups) &&
    job.groups.length === groupIds.length &&
    job.groups.every(
      (group, i) =>
        group?.id === groupIds[i] && group.points === weights[group.id] && validTests(group.tests),
    ) &&
    job.groups.reduce((count, group) => count + group.tests.length, 0) <= 100
  );
}

export async function execute(job) {
  const snapshotId = process.env.JUDGE_SNAPSHOT_ID;
  if (!snapshotId) throw new Error('Judge snapshot is unavailable');
  const signal = AbortSignal.timeout(38_000);
  const { Sandbox } = await import('@vercel/sandbox');
  const box = await Sandbox.create({
    source: { type: 'snapshot', snapshotId },
    resources: { vcpus: 1 },
    timeout: 43_000,
    persistent: false,
    networkPolicy: 'deny-all',
    signal,
  });
  try {
    await box.writeFiles(
      [
        { path: 'solution.py', content: Buffer.from(job.source) },
        {
          path: 'cases.json',
          content: Buffer.from(
            JSON.stringify({ kind: job.kind, tests: job.tests, groups: job.groups }),
          ),
        },
      ],
      { signal },
    );
    const cmd = await box.runCommand({
      cmd: 'python3',
      args: ['-E', '-B', '/opt/codeclash/batch.py'],
      signal,
    });
    if (cmd.exitCode !== 0) return infrastructureError;
    const result = JSON.parse(await cmd.stdout({ signal }));
    if (
      !['AC', 'WA', 'RE', 'TLE', 'OLE'].includes(result.verdict) ||
      !Number.isSafeInteger(result.runtimeMs) ||
      result.runtimeMs < 0
    )
      return infrastructureError;
    return {
      verdict: result.verdict,
      runtimeMs: result.runtimeMs,
      ...(job.scoringVersion === 1 ? { score: result.score } : {}),
      ...(job.kind === 'run' && typeof result.output === 'string'
        ? { output: result.output.slice(0, LIMIT) }
        : {}),
    };
  } finally {
    await box.stop({ signal: AbortSignal.timeout(3500) });
  }
}

export async function POST(request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (!authorized(request)) return new Response(null, { status: 401, headers });
  if (Number(request.headers.get('content-length')) > MAX_JOB_BYTES)
    return new Response(null, { status: 413, headers });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400, headers });
  const chunks = [];
  let bytes = 0;
  let job;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_JOB_BYTES) {
        await reader.cancel().catch(() => {});
        return new Response(null, { status: 413, headers });
      }
      chunks.push(value);
    }
    job = JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
    if (!validJob(job)) return new Response(null, { status: 400, headers });
  } catch {
    return new Response(null, { status: 400, headers });
  }
  if (!process.env.JUDGE_SNAPSHOT_ID)
    return Response.json(infrastructureError, { status: 503, headers });
  try {
    return Response.json(await execute(job), { headers });
  } catch (error) {
    console.error('Judge execution failed', error?.name, error?.code, error?.status);
    return Response.json(infrastructureError, { status: 503, headers });
  }
}
