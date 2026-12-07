import { expect, test } from '@playwright/test';

const expectLoaded = expect.configure({ timeout: 15000 });

test('the owner can publish, share and withdraw a player profile with saved activity', async ({
  page,
  browser,
  baseURL,
}) => {
  const guestContext = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    const guest = await guestContext.newPage();
    await guest.goto('/u/bitwalker');
    await expect(guest.getByRole('alert')).toContainText('Player profile unavailable');
    expect((await guest.request.get('/api/profile/activity')).status()).toBe(401);

    const login = await page.request.post('/api/auth/local', {
      data: { id: 'dan' },
      headers: { Origin: baseURL! },
    });
    expect(login.ok()).toBeTruthy();
    const origin = new URL(login.url()).origin;
    const attempt = {
      id: crypto.randomUUID(),
      source: '# private source',
      status: 'attempted',
      results: [{ verdict: 'WA', runtimeMs: 10 }],
    };
    for (let retry = 0; retry < 2; retry++) {
      const saved = await page.request.post('/api/practice/practice-duplicate-manifest/attempts', {
        data: attempt,
        headers: { Origin: origin },
      });
      expect(saved.ok()).toBeTruthy();
    }

    await page.goto('/app');
    const preferences = page.getByRole('button', { name: 'Essential only', exact: true });
    if (await preferences.isVisible()) await preferences.click();
    const profileLink = page.getByRole('banner').getByRole('link', { name: 'Your profile' });
    await profileLink.press('Enter');
    await expect(page).toHaveURL(/view=profile$/);
    await expect(profileLink).toHaveAttribute('aria-current', 'page');
    await expectLoaded(page.getByText('Private profile', { exact: true })).toBeVisible();
    await expect(page.getByText('1 total', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Publish profile' }).click();
    await expectLoaded(page.getByText('Profile published.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy profile link' })).toBeVisible();

    await guest.goto('/players');
    const guestPreferences = guest.getByRole('button', { name: 'Essential only', exact: true });
    if (await guestPreferences.isVisible()) await guestPreferences.click();
    await guest.getByRole('searchbox', { name: 'Username' }).fill('BITW');
    await guest.getByRole('button', { name: 'Search', exact: true }).click();
    await guest.getByRole('link', { name: /BitWalker/ }).click();
    await expect(guest).toHaveURL(/\/u\/bitwalker$/);
    await expectLoaded(guest.getByRole('heading', { name: 'BitWalker' })).toBeVisible();
    await expect(guest.getByText('Practice run', { exact: true })).toBeVisible();
    await expect(guest.locator('[data-day][data-level="1"]')).toHaveCount(1);
    await expect(guest.locator('[data-day]')).toHaveCount(365);
    const day = guest.locator('[data-day][tabindex="0"]');
    await day.focus();
    await guest.keyboard.press('ArrowUp');
    await expect(guest.locator('[data-day="363"]')).toBeFocused();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const data = await (await guest.request.get('/api/players/BITWALKER')).json();
    expect(data.profile).toMatchObject({ rankedMatches: 0, matchesPlayed: 0, rank: null });
    expect(JSON.stringify(data)).not.toContain(attempt.source);
    expect(data.profile).not.toHaveProperty('id');

    await page.getByRole('button', { name: 'Make private' }).click();
    await expectLoaded(page.getByText('Profile made private.')).toBeVisible();
    expect((await guest.request.get('/api/players/bitwalker')).status()).toBe(404);
    expect(await (await guest.request.get('/api/players?q=bitw')).json()).toEqual({ players: [] });
  } finally {
    await guestContext.close();
  }
});
