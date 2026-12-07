import { test, expect } from '@playwright/test';
test('motion reaches sign-in, navigation and dialogs without delaying controls', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/login');
  expect(
    await page.locator('.auth-access').evaluate((el) => getComputedStyle(el).animationName),
  ).toBe('surface-arrive');
  await page.getByRole('button', { name: 'Allow saved preferences', exact: true }).click();
  await page.getByRole('button', { name: /AdaByte/ }).click();
  await expect(page.locator('.dashboard-heading h1')).toBeVisible();
  expect(
    await page.locator('.dashboard-match').first().evaluate((el) => getComputedStyle(el).animationName),
  ).toBe('surface-arrive');
  await page.getByRole('button', { name: 'Leaderboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Leaderboard', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Change theme' }).click();
  await expect(page.locator('.theme-dialog')).toBeVisible();
  expect(
    await page.locator('.theme-dialog').evaluate((el) => getComputedStyle(el).transitionProperty),
  ).toContain('transform');
  await page.keyboard.press('Escape');
  await expect(page.locator('.theme-dialog')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Change theme' })).toBeFocused();
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'The arena', exact: true }).click();
  expect(
    await page.locator('#main').evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
});
test('reduced motion dashboard remains usable without decorative entrances', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Allow saved preferences', exact: true }).click();
  await page.getByRole('button', { name: /AdaByte/ }).click();
  await expect(page.locator('.dashboard-heading h1')).toBeVisible();
  expect(
    await page
      .locator('.player-dashboard')
      .evaluate((root) => root.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await page.getByRole('button', { name: 'Leaderboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Leaderboard', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'The arena', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Find a (?:casual )?match$/ })).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(/[→↗↘←]/);
});

test('the public directory uses the app mark and the existing loader in both motion modes', async ({
  page,
}) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/players?q=ada', async (route) => {
    await pending;
    await route.fulfill({ json: { players: [] } });
  });
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/players?q=ada');
    const header = page.getByRole('link', { name: 'CodeClash home' });
    const status = page.getByRole('status').filter({ hasText: 'Searching for players' });
    await expect(status).toBeVisible();
    const logo = header.locator('svg');
    const loader = status.locator('svg');
    await expect(loader).toHaveAttribute('viewBox', (await logo.getAttribute('viewBox'))!);
    await expect(status.locator('g')).toHaveCSS('animation-name', 'brand-turn');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(status.locator('g')).toHaveCSS('animation-name', 'none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    release();
  }
  await expect(page.getByText('No public profiles found.')).toBeVisible();
});
