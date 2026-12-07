import { describe, expect, it, vi } from 'vitest';
import worker from '../../apps/judge-worker/src/index';

const { sandbox, getSandbox } = vi.hoisted(() => {
  const sandbox = { writeFile: vi.fn(), exec: vi.fn(), destroy: vi.fn() };
  return { sandbox, getSandbox: vi.fn((_binding: unknown, _id: string) => sandbox) };
});
vi.mock('@cloudflare/sandbox', () => ({ Sandbox: class {}, getSandbox }));

function job(kind = 'submit', tests = [{ input: '2\n', output: '4\n' }, { input: '3\n', output: '9\n' }]) {
  return worker.fetch(new Request('https://judge.internal/execute', {
    method: 'POST',
    body: JSON.stringify({ id: 'submission-a', attempt: 2, source: 'print(int(input())**2)', kind, tests }),
  }), { ISOLATION_VERIFIED: 'true', Sandbox: {} as never });
}
function result(stdout: string, verdict = 'OK') {
  return { success: true, stdout: JSON.stringify({ verdict, stdout, stderr: '', runtimeMs: 2 }) };
}
describe('judge execution API', () => {
  it('matches each input to its expected output and returns a private verdict', async () => {
    vi.clearAllMocks();
    sandbox.exec.mockResolvedValueOnce(result('4\r\n')).mockResolvedValueOnce(result('9\n'));
    expect(await (await job()).json()).toEqual({ verdict: 'AC', runtimeMs: 4 });
    expect(sandbox.writeFile.mock.calls.slice(1).map(([, input]) => input)).toEqual(['2\n', '3\n']);
    expect(getSandbox.mock.calls[0][1]).toBe('submission-a-2');
    expect(sandbox.destroy).toHaveBeenCalledOnce();
  });

  it('stops at the first mismatch and only returns output for public runs', async () => {
    vi.clearAllMocks();
    sandbox.exec.mockResolvedValue(result('5\n'));
    expect(await (await job()).json()).toEqual({ verdict: 'WA', runtimeMs: 2 });
    expect(sandbox.exec).toHaveBeenCalledOnce();
    expect(await (await job('run')).json()).toMatchObject({ verdict: 'WA', output: '5\n' });
  });

  it('distinguishes a contestant timeout from an execution service failure', async () => {
    sandbox.exec.mockResolvedValueOnce(result('', 'TLE')).mockRejectedValueOnce(new Error('offline'));
    expect(await (await job()).json()).toMatchObject({ verdict: 'TLE' });
    expect(await (await job()).json()).toEqual({ verdict: 'JUDGE_ERROR' });
  });

  it('rejects empty suites before creating a sandbox', async () => {
    vi.clearAllMocks();
    expect((await job('submit', [])).status).toBe(400);
    expect(getSandbox).not.toHaveBeenCalled();
  });
});
