import { expect, test, type Page } from '@playwright/test';
import {
  gotoManor,
  openParentTools,
  solveParentGate,
  waitForSessionReady,
} from './auth-helpers';

const FIRST_ID = 'video000001';
const SECOND_ID = 'video000002';

async function openChildManor(page: Page, viewport = { width: 360, height: 800 }) {
  await page.setViewportSize(viewport);
  await page.addInitScript(() => localStorage.setItem('manor.tourDone', '1'));
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
}

function readyBody(videoId: string, title: string) {
  return {
    status: 'ready',
    video: {
      videoId,
      title,
      channelName: 'Parent-known channel',
      sourceKind: 'video',
    },
    selection: 'ai',
    message: 'Chosen using your grown-up’s video rules.',
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

test('parent Video settings persist approved sources and rules through the real API', async ({ page }) => {
  await gotoManor(page);
  const navigation = page.getByRole('navigation', { name: 'Manor controls' });
  await navigation.getByRole('button', { name: 'Video', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Video settings' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('textbox', { name: 'Skill name', exact: true }).fill('Calm learning curator');
  await dialog.getByRole('textbox', { name: 'Selection instructions', exact: true }).fill('Choose one gentle candidate and avoid repetition.');
  await dialog.getByRole('textbox', { name: /Preferred topics/ }).fill('Animals and space');
  await dialog.getByRole('textbox', { name: 'Restrictions and skip rules', exact: true }).fill('Skip frightening or violent metadata.');
  await dialog.getByRole('textbox', { name: 'Canonical YouTube URL', exact: true }).fill(`https://youtu.be/${FIRST_ID}`);
  await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill('Gentle animals');
  await dialog.getByRole('textbox', { name: /Channel name/ }).fill('Parent-known channel');
  await dialog.getByRole('textbox', { name: /Notes for selection/ }).fill('Calm animal facts for young children');
  await dialog.getByRole('button', { name: 'Add to library' }).click();

  const item = dialog.locator('li').filter({ hasText: 'Video 1' });
  await expect(item).toBeVisible();
  await item.getByRole('textbox', { name: 'Title', exact: true }).fill('Updated gentle animals');
  await item.getByRole('textbox', { name: 'YouTube URL', exact: true }).fill(`https://www.youtube.com/shorts/${FIRST_ID}`);
  await dialog.getByRole('button', { name: 'Save video settings' }).click();
  await expect(dialog.getByRole('status')).toContainText('Video settings saved');
  await dialog.getByRole('button', { name: 'Close video settings' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(navigation).toHaveCount(0);

  await openParentTools(page);
  await navigation.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'Skill name', exact: true })).toHaveValue('Calm learning curator');
  await expect(dialog.getByRole('textbox', { name: 'Restrictions and skip rules', exact: true })).toHaveValue('Skip frightening or violent metadata.');
  await expect(item.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Updated gentle animals');
  await expect(item.getByRole('textbox', { name: 'YouTube URL', exact: true })).toHaveValue(`https://www.youtube.com/watch?v=${FIRST_ID}`);

  await item.getByRole('button', { name: 'Remove source' }).click();
  await dialog.getByRole('button', { name: 'Save video settings' }).click();
  await expect(dialog.getByRole('status')).toContainText('Video settings saved');
  await expect(dialog.getByText(/No sources yet/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Close video settings' }).click();
});

test('360×800 Video activity plays only mocked approved iframes and gates the external fallback', async ({ page }) => {
  const videoRequests: unknown[] = [];
  let agentRequests = 0;
  await page.route('**/api/child/agent', async (route) => {
    agentRequests += 1;
    await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unexpected agent call"}' });
  });
  await page.route('**/api/child/video', async (route) => {
    const body = route.request().postDataJSON() as { currentVideoId?: string };
    videoRequests.push(body);
    const next = body.currentVideoId === FIRST_ID;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(next ? readyBody(SECOND_ID, 'A second approved video') : readyBody(FIRST_ID, 'Gentle animals')),
    });
  });
  await page.context().route('https://www.youtube-nocookie.com/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><p>Mocked YouTube player</p></body></html>',
    });
  });
  await page.context().route('https://www.youtube.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>Mocked YouTube watch page</body></html>' });
  });

  await openChildManor(page);
  await page.getByRole('button', { name: 'Video', exact: true }).click();
  const player = page.getByTestId('child-video-player');
  await expect(player).toBeVisible();
  await expect(page.getByTestId('child-launcher')).toHaveCount(0);
  await expect(page.getByPlaceholder('Ask Pip a question…')).toHaveCount(0);
  const iframe = page.getByTestId('youtube-iframe');
  await expect(iframe).toHaveAttribute('data-video-id', FIRST_ID);
  await expect(iframe).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${FIRST_ID}?rel=0&playsinline=1`);
  await expect(iframe).toHaveAttribute('title', 'Gentle animals — YouTube video player');
  await expect(page.frameLocator('[data-testid="youtube-iframe"]').getByText('Mocked YouTube player')).toBeVisible();
  const ratio = await iframe.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width / rect.height;
  });
  expect(ratio).toBeCloseTo(16 / 9, 1);
  expect(videoRequests).toEqual([{}]);

  await page.getByRole('button', { name: 'Next video' }).click();
  await expect(page.getByTestId('youtube-iframe')).toHaveAttribute('data-video-id', SECOND_ID);
  await expect(page.getByTestId('child-video-title')).toHaveText('A second approved video');
  expect(videoRequests).toEqual([{}, { currentVideoId: FIRST_ID }]);

  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Watch on YouTube' }).click();
  await expect(page.getByRole('dialog', { name: 'Parent check' })).toBeVisible();
  await solveParentGate(page);
  const popup = await popupPromise;
  await expect.poll(() => popup.url()).toContain(`https://www.youtube.com/watch?v=${SECOND_ID}`);
  await expect(popup.getByText('Mocked YouTube watch page')).toBeVisible();
  await popup.close();

  await page.getByRole('button', { name: 'Back to activities', exact: true }).click();
  await expect(player).toHaveCount(0);
  await expect(page.getByTestId('child-launcher')).toBeVisible();
  expect(agentRequests).toBe(0);
  const preferences = await page.evaluate(() => JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as Record<string, unknown>);
  expect(preferences.activityCounts).toMatchObject({ video: 1 });
  expect(preferences).not.toHaveProperty('videoRestrictions');
  expect(preferences).not.toHaveProperty('videoLibrary');
});

test('restriction skips and unavailable selection never fall back to an unapproved player', async ({ page }) => {
  const responses = [
    { status: 200, body: { status: 'skipped', video: null, selection: 'none', message: 'No approved video matches the current grown-up rules right now.' } },
    { status: 503, body: { status: 'unavailable', video: null, selection: 'none', message: 'A safe video choice is unavailable right now. Please try again or ask a grown-up.' } },
    { status: 200, body: { status: 'empty', video: null, selection: 'none', message: 'No approved videos are available. Ask a grown-up to add videos or channels in Video settings.' } },
  ];
  let requestCount = 0;
  await page.route('**/api/child/video', async (route) => {
    const response = responses[Math.min(requestCount, responses.length - 1)];
    requestCount += 1;
    await route.fulfill({ status: response.status, contentType: 'application/json', body: JSON.stringify(response.body) });
  });
  await openChildManor(page);
  await page.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(page.getByText('No approved video matches the current grown-up rules right now.')).toBeVisible();
  await expect(page.getByTestId('youtube-iframe')).toHaveCount(0);

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('A safe video choice is unavailable right now. Please try again or ask a grown-up.')).toBeVisible();
  await expect(page.getByTestId('youtube-iframe')).toHaveCount(0);

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/No approved videos are available/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.getByTestId('youtube-iframe')).toHaveCount(0);
  expect(requestCount).toBe(3);
});

test('the child player rejects a response whose embed URL does not match its video ID', async ({ page }) => {
  await page.route('**/api/child/video', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...readyBody(FIRST_ID, 'Approved title'), embedUrl: 'https://evil.test/embed' }),
    });
  });
  await openChildManor(page);
  await page.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(page.getByTestId('child-video-player').getByRole('alert')).toContainText('The video service returned an invalid response. No video will be played.');
  await expect(page.getByTestId('youtube-iframe')).toHaveCount(0);
  await expect(page.locator('iframe[src*="evil.test"]')).toHaveCount(0);
});
