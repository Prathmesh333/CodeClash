import { Sandbox } from '@vercel/sandbox';
import { readFile } from 'node:fs/promises';

const box = await Sandbox.create({
  image: 'vercel/sandbox/python:3.14',
  resources: { vcpus: 1 },
  timeout: 120_000,
  persistent: false,
});
async function run(cmd, args) {
  const result = await box.runCommand(cmd, args);
  if (result.exitCode !== 0) throw new Error(await result.stderr());
  return result.stdout();
}
try {
  const runner = (await readFile(new URL('../../judge/runner.py', import.meta.url), 'utf8'))
    .replace(
      "['bwrap',",
      "['/usr/bin/setpriv', '--inh-caps=-all', '--ambient-caps=-all', '--bounding-set=-all', '--no-new-privs', '/usr/bin/bwrap',",
    )
    .replaceAll('/workspace/', './')
    .replace("'--proc', '/proc', ", '')
    .replace('/opt/judge/limits.py', '/opt/codeclash/limits.py')
    .replace('/usr/bin/python3', '/usr/local/bin/python3');
  const limits = (
    await readFile(new URL('../../judge/limits.py', import.meta.url), 'utf8')
  ).replace('/usr/bin/python3', '/usr/local/bin/python3');
  await box.writeFiles([
    { path: 'batch.py', content: await readFile(new URL('./batch.py', import.meta.url)) },
    { path: 'runner.py', content: Buffer.from(runner) },
    { path: 'limits.py', content: Buffer.from(limits) },
    { path: 'solution.py', content: Buffer.from('print(int(input()) ** 2)\n') },
    { path: 'input.txt', content: Buffer.from('7\n') },
  ]);
  await run('sudo', [
    'sh',
    '-ec',
    'apt-get -qq update && apt-get -qq install -y --no-install-recommends bubblewrap; install -D -m 644 runner.py /opt/codeclash/runner.py; install -D -m 644 limits.py /opt/codeclash/limits.py; install -D -m 644 batch.py /opt/codeclash/batch.py',
  ]);
  const result = JSON.parse(await run('python3', ['-I', '/opt/codeclash/runner.py']));
  if (result.verdict !== 'OK' || result.stdout !== '49\n') throw new Error(JSON.stringify(result));
  await run('rm', ['runner.py', 'limits.py', 'batch.py', 'solution.py', 'input.txt']);
  const snapshot = await box.snapshot({ expiration: 0 });
  console.log(snapshot.snapshotId);
} finally {
  await box.stop().catch(() => {});
}
