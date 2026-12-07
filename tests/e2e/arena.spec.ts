import { test, expect } from '@playwright/test';
test('signed-in arena keeps live activity in the header and focuses on matchmaking', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Allow saved preferences', exact: true }).click();
  await page.getByRole('button', { name: /AdaByte/ }).click();
  await expect(page.locator('.dashboard-heading h1')).toBeVisible();
  await expect(page.locator('.cc-home')).toHaveCount(0);
  const activity = page.getByRole('banner').getByRole('group', { name: 'Live matchmaking activity' });
  await expect(activity).toContainText('Clashers online 1', { timeout: 15000 });
  await expect(activity).toContainText('Ranked queue 0');
  await expect(activity).toContainText('Casual queue 0');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Player profile' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recent matches' })).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/dashboard-desktop.png', fullPage: true });
  for (const width of [1440, 1024, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(activity).toBeVisible();
    await expect(page.getByRole('link', { name: 'Your profile' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(
      await page.getByRole('navigation', { name: 'Main navigation' }).evaluate(
        (nav) => nav.scrollWidth <= nav.clientWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('button', { name: 'Find a match', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/dashboard-mobile.png', fullPage: true });
});
test('two users pair, ready, reconnect, see unavailable judge honestly, and persist a forfeit', async ({
  browser,
}) => {
  // This also boots fresh Python runtimes for a dozen isolation and cancellation checks.
  test.setTimeout(300000);
  const a = await browser.newContext(),
    b = await browser.newContext();
  const pa = await a.newPage(),
    pb = await b.newPage();
  const errors: string[] = [];
  pa.on('pageerror', (e) => errors.push(e.message));
  pb.on('pageerror', (e) => errors.push(e.message));
  try {
    for (const [page, name] of [
      [pa, 'AdaByte'],
      [pb, 'LoopRunner'],
    ] as const) {
      await page.goto('/app');
      await page.getByRole('button', { name: 'Allow saved preferences', exact: true }).click();
      await page.getByRole('button', { name: new RegExp(name) }).click();
      await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible({
        timeout: 15000,
      });
    }
    await pa.getByRole('button', { name: 'Find a match', exact: true }).click();
    await pb.getByRole('button', { name: 'Find a match', exact: true }).click();
    await expect(pa.getByRole('button', { name: 'I’m ready' })).toBeVisible({ timeout: 15000 });
    await expect(pb.getByRole('button', { name: 'I’m ready' })).toBeVisible();
    await pa.getByRole('button', { name: 'I’m ready' }).click();
    await pb.getByRole('button', { name: 'I’m ready' }).click();
    await expect(pa.locator('.problem-content h2')).toBeVisible({ timeout: 15000 });
    await expect(pb.locator('.problem-content h2')).toHaveText(
      await pa.locator('.problem-content h2').innerText(),
    );
    await expect(pa.locator('.monaco-editor')).toBeVisible();
    await pa.screenshot({ path: 'artifacts/match-desktop.png', fullPage: true });
    await pa.reload();
    await expect(pa.locator('.problem-content h2')).toBeVisible({ timeout: 15000 });
    const examples = await pa.locator('.example').evaluateAll((nodes) =>
      nodes.map((node) => {
        const values = node.querySelectorAll('pre');
        return { input: values[0].textContent!, output: values[1].textContent! };
      }),
    );
    const executionRequests: string[] = [];
    pa.on('request', (request) => {
      if (/\/api\/match\/.*\/(run|submit)$/.test(request.url()))
        executionRequests.push(request.url());
    });
    const editor = pa.getByRole('textbox', { name: 'Python solution editor' });
    const local = pa.getByLabel('Local Python results');
    async function enter(source: string) {
      await editor.focus();
      await pa.keyboard.press('ControlOrMeta+A');
      await pa.keyboard.insertText(source);
    }
    async function run(source: string, verdict: string) {
      await enter(source);
      await pa.getByRole('button', { name: 'Run examples', exact: true }).click();
      await expect(local.locator('article').first()).toContainText(verdict, { timeout: 60000 });
      await expect(pa.getByText('Live connection', { exact: true })).toBeVisible();
    }
    // Deliberately solving only the public examples must never settle a match.
    const mapping = Object.fromEntries(examples.map((e) => [e.input.trim(), e.output]));
    await run(
      `import sys, json
answers = json.loads(${JSON.stringify(JSON.stringify(mapping))})
sys.stdout.write(answers[sys.stdin.read().strip()])`,
      'Passed',
    );
    await expect(local.getByRole('tab')).toHaveCount(examples.length);
    await run('print("local-output")', 'Wrong answer');
    await expect(local).toContainText('local-output');
    await run('import sys; sys.stdout.write("no-newline")', 'Wrong answer');
    await expect(local).toContainText('no-newline');
    await run('def broken(', 'Runtime error');
    await run('import sys; print(123); sys.exit(0)', 'Wrong answer');
    await run('import sys; sys.exit(1)', 'Runtime error');
    await run(
      'import js\nprint(hasattr(js,"fetch"),hasattr(js,"document"),hasattr(js,"localStorage"))',
      'Wrong answer',
    );
    await expect(local).toContainText('False False False');
    await run('print("x" * 20000)', 'Output limit');
    await run('while True: pass', 'Time limit');
    await enter('while True: pass');
    await pa.getByRole('button', { name: 'Run examples', exact: true }).click();
    await pa.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect(local).toContainText('Run stopped.');
    await run(
      'import os\nprint(os.path.exists("/tmp/previous-run"))\nopen("/tmp/previous-run","w").write("value")\nprint("你好")',
      'Wrong answer',
    );
    await expect(local).toContainText('False');
    await expect(local).toContainText('你好');
    await run('import os\nprint(os.path.exists("/tmp/previous-run"))', 'Wrong answer');
    await expect(local).toContainText('False');
    expect(executionRequests).toEqual([]);
    await expect(pa.getByRole('button', { name: 'Forfeit match', exact: true })).toBeVisible();
    await pa.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(pa.locator('.error-banner')).toContainText('Python judging is not available', {
      timeout: 30000,
    });
    pa.once('dialog', (d) => d.accept());
    await pa.getByRole('button', { name: 'Forfeit match', exact: true }).click();
    await expect(pb.getByRole('heading', { name: 'Victory. Well played.' })).toBeVisible({
      timeout: 15000,
    });
    await expect(pa.getByRole('heading', { name: 'A worthy opponent.' })).toBeVisible({
      timeout: 15000,
    });
    await pa.getByRole('button', { name: 'Rematch · unrated', exact: true }).click();
    await expect(pa.getByRole('button', { name: 'Waiting for rematch…', exact: true })).toBeVisible(
      { timeout: 15000 },
    );
    await pb.getByRole('button', { name: 'Rematch · unrated', exact: true }).click();
    await expect(pa.getByRole('button', { name: 'I’m ready' })).toBeVisible({ timeout: 15000 });
    await expect(pb.getByRole('button', { name: 'I’m ready' })).toBeVisible({ timeout: 15000 });
    await pa.getByRole('button', { name: 'Leave match', exact: true }).click();
    await pa.getByRole('button', { name: 'Match history', exact: true }).click();
    await expect(pa.locator('.history-row').filter({ hasText: 'Defeat' }).first()).toContainText(
      'Defeat',
      { timeout: 15000 },
    );
    expect(errors).toEqual([]);
  } finally {
    await a.close();
    await b.close();
  }
});
test('API denies cross-origin mutation and unauthenticated match access', async ({ request }) => {
  // A transport failure is not a response: retry it so the assertion still tests the status code.
  const send = async (
    method: 'GET' | 'POST',
    path: string,
    options?: Parameters<typeof request.post>[1],
  ) => {
    try {
      return await (method === 'GET' ? request.get(path) : request.post(path, options));
    } catch {
      return await (method === 'GET' ? request.get(path) : request.post(path, options));
    }
  };
  const cross = await send('POST', '/api/auth/local', {
    data: { id: 'alice' },
    headers: { Origin: 'https://evil.example' },
  });
  expect(cross.status()).toBe(403);
  const anonymous = await send('GET', '/api/match/not-a-match');
  expect(anonymous.status()).toBe(401);
});
