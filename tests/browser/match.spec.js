import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
async function signup(page) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Your name').fill('Browser Fan');
  const email = `browser-${Date.now()}-${Math.random().toString(16).slice(2)}@test.local`;
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Password', { exact: true }).fill('BrowserCricket!2026');
  await dialog.getByRole('button', { name: 'Create my account' }).click();
  await expect(dialog).not.toBeVisible();
  return email;
}
// Phones show one section at a time behind the bottom bar; desktops show everything at once.
async function open(page, section) {
  const nav = page.getByRole('navigation', { name: 'Match shortcuts' });
  if (await nav.isVisible()) await nav.getByRole('button', { name: section }).click();
}
test('layout, keyboard tabs, signup, prediction, moderated chat and logout', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('tab', { name: 'Commentary' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Scorecard' })).toBeFocused();
  await expect(page.getByText('Extras', { exact: true })).toBeVisible();
  const email = await signup(page);
  await open(page, 'Predict');
  const prediction = page.locator('#predictions');
  await expect(prediction.getByRole('button', { name: '6–10 runs' })).toBeEnabled();
  await prediction.getByRole('button', { name: '6–10 runs' }).click();
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/predictions') && r.request().method() === 'POST',
  );
  await prediction.getByRole('button', { name: 'Lock my prediction' }).click();
  const posted = await response;
  expect(posted.status()).toBe(201);
  await expect(prediction.getByText('Your recent calls')).toBeVisible();
  await open(page, 'Chat');
  const message = `Great cricket ${Date.now()}`;
  await page.getByLabel('Your chat message').fill(message);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('log').getByText(message, { exact: true })).toBeVisible();
  await page.getByLabel('Your chat message').fill('blocked-test-abuse');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toContainText('blocked');
  await page.locator('.user-button').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const login = page.getByRole('dialog');
  await login.getByLabel('Email').fill(email);
  await login.getByLabel('Password', { exact: true }).fill('BrowserCricket!2026');
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(login).not.toBeVisible();
  expect(errors).toEqual([]);
});
test('actual socket disconnect replays all missing deliveries and offline reload restores score', async ({
  page,
  context,
}) => {
  // Instrument native sockets to close them explicitly; browser offline emulation alone
  // does not reliably close already-open WebSockets.
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    window.__sockets = [];
    window.__deliveries = [];
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.__sockets.push(this);
        this.addEventListener('message', (event) => {
          const m = JSON.parse(event.data);
          if (m.type === 'ball') window.__deliveries.push(m.seq);
        });
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz-score')).seq);
  await context.setOffline(true);
  await page.evaluate(() => {
    window.__sockets.forEach((ws) => ws.close());
    window.dispatchEvent(new Event('offline'));
  });
  await page.waitForTimeout(3500);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz-score')).seq))
    .toBeGreaterThan(before + 2);
  const received = await page.evaluate(
    (before) => window.__deliveries.filter((seq) => seq > before),
    before,
  );
  expect(received).toEqual(Array.from({ length: received.length }, (_, i) => before + i + 1));
  await context.setOffline(true);
  await page.evaluate(() => window.__sockets.forEach((ws) => ws.close()));
  await page.reload();
  await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
  await expect(page.getByText('Offline · saved score', { exact: true })).toBeVisible();
  await expect(page.locator('.feed-entry')).toHaveCount(60);
  await expect(page.locator('.prediction-submit')).toBeDisabled();
  await expect(page.locator('.prediction-submit')).toContainText('Waiting for live score');
  await page.waitForTimeout(6500);
  const cursor = await page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz-score')).seq);
  // Cross the old 600-ball cutoff and multiple 250-ball replay batches.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('krikbuzz-score'));
    saved.seq -= 650;
    saved.recent = [];
    localStorage.setItem('krikbuzz-score', JSON.stringify(saved));
  });
  const persisted = await page.evaluate(
    () => JSON.parse(localStorage.getItem('krikbuzz-score')).seq,
  );
  await page.reload();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz-score')).seq))
    .toBeGreaterThan(cursor);
  await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
  await expect(page.locator('.feed-entry')).toHaveCount(60);
  const replayed = await page.evaluate(() => window.__deliveries);
  expect(replayed.length).toBeGreaterThanOrEqual(650);
  expect(replayed[0]).toBe(persisted + 1);
  expect(replayed).toEqual(Array.from({ length: replayed.length }, (_, i) => persisted + i + 1));
});

test('narrow phone shortcuts and score recovery after a database reset', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Match shortcuts' });
  await expect(nav).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('phone.png') });
  for (const [label, id] of [
    ['Predict', 'predictions'],
    ['Chat', 'fan-chat'],
    ['Ask', 'ask-match'],
    ['Leaderboard', 'match-feed'],
    ['Score', 'live-score'],
  ]) {
    await nav.getByRole('button', { name: label }).click();
    await expect(page.locator('#' + id)).toBeFocused();
    await expect(page.locator('#' + id)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await expect(page.getByRole('tab', { name: 'Leaderboard' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // Edit storage from a page without the app, which would otherwise save the true score on exit.
  await page.goto('/favicon.svg');
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('krikbuzz-score'));
    saved.seq = 2000000000;
    localStorage.setItem('krikbuzz-score', JSON.stringify(saved));
  });
  await page.goto('/');
  await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz-score')).seq))
    .toBeLessThan(2000000000);
});

test('ask, theme, accessibility and a wicket push while the app is in the background', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Use dark theme' }).click();
      await page.reload();
      await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    for (const tab of ['Commentary', 'Scorecard', 'Analysis']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.locator('#match-panel .skeleton')).toHaveCount(0);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`);
      expect(found, `${theme} ${tab}`).toEqual([]);
    }
  }
  await signup(page);
  await open(page, 'Ask');
  const rail = page.getByRole('tab', { name: 'Ask the match' });
  if (await rail.isVisible()) await rail.click();
  const ask = page.locator('#ask-match');
  await ask.getByRole('button', { name: 'Who is the top scorer?' }).click();
  await expect(ask.locator('.answer').first()).toContainText(/top scorer .* \d+ runs/);
  await ask.getByLabel('Your match question').fill('Who will win the IPL?');
  await ask.getByRole('button', { name: 'Ask question' }).click();
  await expect(ask.locator('.answer.refused')).toContainText('enough data');

  // Deliver a push to the real service worker, as the browser does when the page is closed.
  // Headless Chromium cannot display notifications, so record what the worker asks it to show.
  await page.evaluate(() => navigator.serviceWorker.ready);
  const [worker] = context.serviceWorkers();
  await worker.evaluate(() => {
    self.shown = [];
    self.registration.showNotification = async (title, { body, tag, data }) =>
      self.shown.push({ title, body, tag, url: data.url });
  });
  const cdp = await context.newCDPSession(page);
  const registered = new Promise((resolve) =>
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    }),
  );
  await cdp.send('ServiceWorker.enable');
  const push = { title: 'Wicket! Travis Head', body: '45/2', tag: 'wicket-demo-9', url: '/' };
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await registered,
    data: JSON.stringify(push),
  });
  await expect.poll(() => worker.evaluate(() => self.shown)).toEqual([push]);
});
