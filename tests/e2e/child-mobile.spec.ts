import { expect, test, type Page } from '@playwright/test';
import {
  acknowledgeFirstSend,
  solveParentGate,
  waitForSessionReady,
} from './auth-helpers';

async function openChildManor(
  page: Page,
  viewport = { width: 360, height: 800 },
) {
  await page.setViewportSize(viewport);
  await page.addInitScript(() => localStorage.setItem('manor.tourDone', '1'));
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
}

test('360×800 child launcher has large, spaced choices and no page overflow', async ({ page }) => {
  await openChildManor(page);

  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mute sound' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open parent check' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask Pip' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Homework' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fun fact' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Story' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Riddle' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Video', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Profile', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset manor' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toHaveCount(0);
  await expect(page.getByTestId('child-primary-choice')).toHaveCount(6);

  const metrics = await page.getByTestId('child-launcher').evaluate((root) => {
    const cardRects = Array.from(root.querySelectorAll('.child-choice-grid button')).map((button) => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    });
    const primaryRects = Array.from(root.querySelectorAll('[data-testid="child-primary-choice"]')).map((button) => {
      const rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    const headerRects = Array.from(document.querySelectorAll('header[aria-label="Child navigation and sound controls"] button')).map((button) => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, right: rect.right, width: rect.width, height: rect.height };
    });
    return {
      cardRects,
      primaryRects,
      headerRects,
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
    };
  });

  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth);
  expect(metrics.bodyWidth).toBeLessThanOrEqual(metrics.viewportWidth);
  expect(metrics.primaryRects).toHaveLength(6);
  for (const rect of metrics.primaryRects) {
    expect(rect.width).toBeGreaterThanOrEqual(60);
    expect(rect.height).toBeGreaterThanOrEqual(60);
  }
  expect(metrics.cardRects[1].x - metrics.cardRects[0].right).toBeGreaterThanOrEqual(15);
  expect(metrics.cardRects[2].y - metrics.cardRects[0].bottom).toBeGreaterThanOrEqual(15);
  expect(metrics.headerRects.every((rect) => rect.width >= 52 && rect.height >= 52)).toBe(true);
  expect(metrics.headerRects[2].x - metrics.headerRects[1].right).toBeGreaterThanOrEqual(15);

  await page.getByRole('button', { name: 'Mute sound' }).click();
  const soundOnButton = page.getByRole('button', { name: 'Turn sound on' });
  await expect(soundOnButton).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}');
    return prefs.soundEnabled;
  })).toBe(false);
  await page.reload();
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('button', { name: 'Turn sound on' })).toHaveAttribute('aria-pressed', 'false');
});

test('wide child launcher stays compact and reserves the bottom-right Pip dock', async ({
  page,
}) => {
  await openChildManor(page, { width: 1540, height: 693 });

  const metrics = await page.getByTestId('child-launcher').evaluate((root) => {
    const rect = root.getBoundingClientRect();
    const buttons = Array.from(root.querySelectorAll('button')).map((button) => {
      const buttonRect = button.getBoundingClientRect();
      return {
        left: buttonRect.left,
        top: buttonRect.top,
        right: buttonRect.right,
        bottom: buttonRect.bottom,
      };
    });
    const activityRows = new Set(
      Array.from(root.querySelectorAll('.child-activity-grid button')).map(
        (button) => Math.round(button.getBoundingClientRect().top),
      ),
    );
    return {
      card: {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
      buttons,
      activityRows: activityRows.size,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });

  expect(metrics.card.width).toBeLessThanOrEqual(920);
  expect(metrics.card.height).toBeLessThanOrEqual(340);
  expect(metrics.card.top).toBeGreaterThan(340);
  expect(metrics.card.bottom).toBeLessThanOrEqual(metrics.viewport.height - 16);
  expect(metrics.card.right).toBeLessThan(metrics.viewport.width - 500);
  expect(metrics.activityRows).toBe(1);
  for (const button of metrics.buttons) {
    expect(button.left).toBeGreaterThanOrEqual(16);
    expect(button.right).toBeLessThanOrEqual(metrics.card.right);
    expect(button.top).toBeGreaterThanOrEqual(metrics.card.top);
    expect(button.bottom).toBeLessThanOrEqual(metrics.card.bottom);
  }
});

test('360×800 coarse-pointer WebGL scene stays within mobile render budgets', async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  try {
    await openChildManor(page);
    await page.waitForFunction(() => {
      const info = (window as unknown as {
        __manorRendererInfo?: { render: { calls: number; triangles: number } };
      }).__manorRendererInfo;
      return (info?.render.calls ?? 0) > 0 && (info?.render.triangles ?? 0) > 0;
    }, undefined, { timeout: 90_000 });

    const profile = await page.evaluate(() => {
      const rendererWindow = window as unknown as {
        __manorRendererInfo?: { render: { calls: number; triangles: number } };
        __manorRendererProfile?: {
          pointerTier: 'mobile' | 'desktop';
          sceneTier: 'mobile' | 'desktop';
          isSoftwareGl: boolean;
          pixelRatio: number;
          pixelRatioCap: number;
          shadowMapSize: number;
          shadowsEnabled: boolean;
          pointLightBudget: 0 | 2 | 4;
          pointLightCount: number;
          fairyTier: 'desktop' | 'mobile' | 'software';
          fairyTriangleCount: number;
          petTriangleCount: number;
          petAvatar: 'bunny' | 'fox' | 'owl' | 'cat' | null;
        };
      };
      const info = rendererWindow.__manorRendererInfo;
      const rendererProfile = rendererWindow.__manorRendererProfile;
      const canvas = document.querySelector('canvas');
      if (!info || !rendererProfile || !canvas) return null;
      const cssWidth = canvas.getBoundingClientRect().width;
      return {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        coarsePointer: window.matchMedia('(pointer: coarse)').matches,
        devicePixelRatio: window.devicePixelRatio,
        renderPixelRatio: Number((canvas.width / cssWidth).toFixed(2)),
        ...rendererProfile,
        calls: info.render.calls,
        triangles: info.render.triangles,
      };
    });
    if (!profile) throw new Error('Mobile WebGL renderer profile was unavailable.');
    await testInfo.attach('mobile-render-profile.json', {
      body: JSON.stringify(profile, null, 2),
      contentType: 'application/json',
    });

    expect(profile.viewport).toBe('360x800');
    expect(profile.coarsePointer).toBe(true);
    expect(profile.devicePixelRatio).toBe(3);
    expect(profile.pointerTier).toBe('mobile');
    expect(profile.sceneTier).toBe('mobile');
    expect(profile.shadowMapSize).toBe(1024);
    expect(profile.pointLightBudget).toBe(profile.isSoftwareGl ? 0 : 2);
    expect(profile.pointLightCount).toBe(profile.pointLightBudget);
    expect(profile.fairyTier).toBe(profile.isSoftwareGl ? 'software' : 'mobile');
    expect(profile.fairyTriangleCount).toBeLessThanOrEqual(profile.isSoftwareGl ? 2_000 : 5_000);
    expect(profile.petAvatar).toBe('owl');
    expect(profile.petTriangleCount).toBeGreaterThan(0);
    expect(profile.petTriangleCount).toBeLessThanOrEqual(240);
    expect(profile.pixelRatioCap).toBe(1.5);
    expect(profile.pixelRatio).toBeLessThanOrEqual(profile.pixelRatioCap);
    expect(profile.renderPixelRatio).toBeLessThanOrEqual(1.5);
    expect(profile.calls, `mobile profile: ${JSON.stringify(profile)}`).toBeLessThanOrEqual(80);
    expect(profile.triangles, `mobile profile: ${JSON.stringify(profile)}`).toBeLessThanOrEqual(
      profile.isSoftwareGl ? 60_000 : 80_000,
    );
    if (profile.isSoftwareGl) {
      expect(profile.pixelRatio).toBe(1);
      expect(profile.shadowsEnabled).toBe(false);
    } else {
      expect(profile.pixelRatio).toBe(1.5);
    }
  } finally {
    await context.close();
  }
});

test('adult settings and reset require the token gate; reset keeps confirmation', async ({ page }) => {
  await openChildManor(page);
  await page.getByRole('button', { name: 'Open parent check' }).click();
  await solveParentGate(page, true);
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Profile', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Profile review' })).toBeVisible();

  await page.getByRole('button', { name: 'Close parent tools' }).click();
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Profile review' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset manor' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Open parent check' }).click();
  await solveParentGate(page);
  await page.getByRole('button', { name: 'Reset manor' }).click();
  await expect(page.getByRole('button', { name: 'Confirm Reset' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Close parent tools' }).click();
  await expect(page.getByRole('button', { name: 'Reset manor' })).toHaveCount(0);
});

test('child external links require the gate and reject non-HTTP schemes', async ({ page }) => {
  await page.context().route('https://example.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Safe link test</p>' });
  });
  let payload: Record<string, unknown> | undefined;
  await page.route('**/api/child/agent', async (route) => {
    payload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `event: done\ndata: ${JSON.stringify({
        needsHumanInput: false,
        finalResponse: '[Reading page](https://example.com/reading)\n\n[Unsafe page](javascript:alert(1))',
        steps: [],
        visitedRooms: ['atelier'],
        suggestedTasks: [],
        threadId: '123e4567-e89b-42d3-a456-426614174000',
      })}\n\n`,
    });
  });
  await openChildManor(page);
  await page.getByRole('button', { name: 'Ask Pip' }).click();
  await page.getByPlaceholder('Ask Pip a question…').fill('Show me reading links');
  await page.getByTestId('child-send').click();
  await acknowledgeFirstSend(page);

  const externalLink = page.getByRole('button', { name: 'Ask a grown-up before opening Reading page' });
  await expect(externalLink).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask a grown-up before opening Unsafe page' })).toHaveCount(0);
  expect(payload).toEqual({ goal: 'Show me reading links', roomId: 'atelier' });

  const popupPromise = page.waitForEvent('popup');
  await externalLink.click();
  await solveParentGate(page);
  const popup = await popupPromise;
  await expect.poll(() => popup.url()).toContain('https://example.com/reading');
  await popup.close();
});

test('first-send notice is acknowledged locally and pictures need parent approval', async ({ page }) => {
  let agentRequests = 0;
  await page.route('**/api/child/agent', async (route) => {
    agentRequests += 1;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Mocked model failure.' }),
    });
  });
  await openChildManor(page);
  await page.getByRole('button', { name: 'Ask Pip' }).click();
  const message = page.getByPlaceholder('Ask Pip a question…');
  const send = page.getByTestId('child-send');
  await message.fill('Can you help me learn about rainbows?');
  await expect.poll(() => send.isEnabled(), { timeout: 20_000 }).toBe(true);
  await send.click();

  const notice = page.getByRole('dialog', { name: 'Before you send' });
  await expect(notice).toContainText('Pip sends your message to the configured AI provider.');
  await expect(notice).toContainText('An approved picture is sent only when a vision model is configured');
  await expect(notice).toContainText('shipped default room content only');
  await expect(notice).toContainText('fixed seven-day expiry');
  await notice.getByRole('button', { name: 'Not now' }).click();
  expect(agentRequests).toBe(0);

  await send.click();
  await notice.getByRole('button', { name: 'I understand' }).click();
  await expect.poll(() => agentRequests).toBe(1);
  await expect.poll(async () => {
    const saved = await page.evaluate(() => localStorage.getItem('manor.childPrefs.v1'));
    return saved ? JSON.parse(saved).privacyNoticeAcknowledged : false;
  }).toBe(true);

  await expect(page.getByText('Mocked model failure.')).toBeVisible();
  await page.waitForTimeout(350);
  await message.fill('What is in this picture?');
  await expect.poll(() => send.isEnabled(), { timeout: 20_000 }).toBe(true);
  await page.getByLabel('Attach a picture, drawing, or diagram').setInputFiles({
    name: 'drawing.png',
    mimeType: 'image/png',
    buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  });
  await expect(page.getByAltText('drawing.png')).toBeVisible();
  await send.click();
  await expect(page.getByRole('dialog', { name: 'Parent check' })).toBeVisible();
  expect(agentRequests).toBe(1);
  await solveParentGate(page);
  await expect.poll(() => agentRequests).toBe(2);
});

test('repeated rapid submits dispatch one agent request', async ({ page }) => {
  let agentRequests = 0;
  await page.addInitScript(() => {
    localStorage.setItem('manor.tourDone', '1');
    localStorage.setItem('manor.childPrefs.v1', JSON.stringify({
      soundEnabled: true,
      bigText: false,
      avatar: 'owl',
      activityCounts: {},
      privacyNoticeAcknowledged: true,
    }));
  });
  await page.route('**/api/child/agent', async (route) => {
    agentRequests += 1;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Mocked model failure.' }),
    });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Ask Pip' }).click();
  const message = page.getByPlaceholder('Ask Pip a question…');
  const send = page.getByTestId('child-send');
  await message.fill('Tell me one fact about the Moon.');
  await expect.poll(() => send.isEnabled(), { timeout: 20_000 }).toBe(true);
  await page.getByTestId('child-composer').evaluate((form) => {
    for (let index = 0; index < 3; index += 1) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
  });
  await expect.poll(() => agentRequests).toBe(1);
  await page.waitForTimeout(400);
  expect(agentRequests).toBe(1);
});
