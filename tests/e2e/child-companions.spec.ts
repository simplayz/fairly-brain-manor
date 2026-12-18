import { expect, test, type Page } from '@playwright/test';
import { waitForSessionReady } from './auth-helpers';

interface CompanionProfile {
  interactionMode: 'roam' | 'launcher' | 'child-chat' | 'chat' | 'hitl';
  petAvatar: 'bunny' | 'fox' | 'owl' | 'cat' | null;
  petTriangleCount: number;
  pipScreenX: number;
  pipScreenY: number;
  pipHitRadius: number;
  petScreenX: number;
  petScreenY: number;
  petHitRadius: number;
  petWorldX: number;
  petWorldY: number;
  petWorldZ: number;
  pipScale: number;
  petScale: number;
}

async function openChildManor(page: Page, viewport = { width: 360, height: 800 }) {
  await page.setViewportSize(viewport);
  await page.addInitScript(() => {
    localStorage.setItem('manor.tourDone', '1');
    localStorage.setItem('manor.childPrefs.v1', JSON.stringify({
      soundEnabled: false,
      bigText: false,
      avatar: 'owl',
      activityCounts: {},
      privacyNoticeAcknowledged: true,
    }));
  });
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
}

async function readProfile(page: Page): Promise<CompanionProfile> {
  const profile = await page.evaluate(() =>
    (window as unknown as { __manorRendererProfile?: CompanionProfile })
      .__manorRendererProfile,
  );
  if (!profile) throw new Error('Companion renderer profile is unavailable.');
  return profile;
}

async function waitForDockedCompanions(page: Page, mode: 'launcher' | 'child-chat') {
  await page.waitForFunction((expectedMode) => {
    const profile = (window as unknown as { __manorRendererProfile?: CompanionProfile })
      .__manorRendererProfile;
    const canvas = document.querySelector('canvas');
    return Boolean(
      profile &&
      profile.interactionMode === expectedMode &&
      profile.petTriangleCount > 0 &&
      profile.pipHitRadius > 0 &&
      profile.petHitRadius > 0 &&
      profile.pipScreenX > 0 &&
      profile.petScreenX > 0 &&
      canvas?.clientWidth === window.innerWidth &&
      canvas.clientHeight === window.innerHeight
    );
  }, mode, { timeout: 45_000 });
}

async function expectPetToMove(page: Page, before: CompanionProfile) {
  await expect.poll(async () => {
    const after = await readProfile(page);
    return Math.hypot(
      after.petWorldX - before.petWorldX,
      after.petWorldY - before.petWorldY,
      after.petWorldZ - before.petWorldZ,
    );
  }, { timeout: 8_000 }).toBeGreaterThan(0.0001);
}

async function expectControlHitTarget(page: Page, selector: string) {
  const result = await page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return {
      width: rect.width,
      height: rect.height,
      hitInside: Boolean(hit && (element === hit || element.contains(hit))),
    };
  });
  expect(result.width).toBeGreaterThanOrEqual(52);
  expect(result.height).toBeGreaterThanOrEqual(52);
  expect(result.hitInside, `${selector} must not be covered by a companion`).toBe(true);
}

async function expectHeaderControlsFit(page: Page, viewportWidth: number) {
  const buttons = await page.locator(
    'header[aria-label="Child navigation and sound controls"] button',
  ).evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return {
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
      hitInside: Boolean(hit && (element === hit || element.contains(hit))),
    };
  }));
  expect(buttons).toHaveLength(3);
  for (const button of buttons) {
    expect(button.left).toBeGreaterThanOrEqual(0);
    expect(button.right).toBeLessThanOrEqual(viewportWidth + 0.001);
    expect(button.width).toBeGreaterThanOrEqual(52);
    expect(button.height).toBeGreaterThanOrEqual(52);
    expect(button.hitInside).toBe(true);
  }
}

function expectBottomDock(profile: CompanionProfile, chatBottom: number, width: number, height: number) {
  expect(chatBottom).toBeLessThanOrEqual(height - 200 + 0.001);
  expect(profile.pipScreenY - profile.pipHitRadius).toBeGreaterThanOrEqual(chatBottom - 0.001);
  expect(profile.petScreenY - profile.petHitRadius - 8).toBeGreaterThanOrEqual(chatBottom - 0.001);
  expect(profile.pipScreenX + profile.pipHitRadius).toBeLessThanOrEqual(width - 24 + 0.001);
  expect(profile.petScreenX - profile.petHitRadius - 6).toBeGreaterThanOrEqual(0);
  expect(profile.petScreenX + profile.petHitRadius + 6).toBeLessThan(
    profile.pipScreenX - profile.pipHitRadius,
  );
}

test('phone chat reserves a visible animated companion dock and clickable controls', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await openChildManor(page);
  await page.getByRole('button', { name: 'Ask Pip', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  await waitForDockedCompanions(page, 'child-chat');

  const before = await readProfile(page);
  await expectPetToMove(page, before);
  const layout = await page.getByTestId('child-chat-window').evaluate((chat) => {
    const rect = chat.getBoundingClientRect();
    const title = chat.querySelector('h2')?.getBoundingClientRect();
    const privacy = chat.querySelector('summary')?.getBoundingClientRect();
    return {
      bottom: rect.bottom,
      titleRight: title?.right ?? 0,
      privacyLeft: privacy?.left ?? 0,
      width: window.innerWidth,
      height: window.innerHeight,
      bodyWidth: document.body.scrollWidth,
    };
  });
  const profile = await readProfile(page);
  expectBottomDock(profile, layout.bottom, layout.width, layout.height);
  expect(profile.pipScale).toBeGreaterThan(0.5);
  expect(profile.petScale).toBeGreaterThan(0.5);
  expect(layout.titleRight).toBeLessThanOrEqual(layout.privacyLeft);
  expect(layout.bodyWidth).toBeLessThanOrEqual(layout.width);
  await expect(page.getByRole('heading', { name: 'Pip', exact: true })).toBeVisible();

  await expectControlHitTarget(page, '[data-testid="child-chat-window"] summary');
  await expectControlHitTarget(page, '[aria-label="Close fairy chat"]');
  await expectControlHitTarget(page, '[data-testid="child-send"]');
  await expectControlHitTarget(page, 'textarea[placeholder="Ask Pip a question…"]');
  for (const button of await page.locator('header[aria-label="Child navigation and sound controls"] button').all()) {
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(52);
    expect(box?.height).toBeGreaterThanOrEqual(52);
  }

  const composer = page.getByPlaceholder('Ask Pip a question…');
  await composer.fill('Hello Pip');
  await expect(composer).toHaveValue('Hello Pip');
  await composer.clear();
  await page.locator('[data-testid="child-chat-window"] summary').click();
  await expect(page.getByText(/This browser session expires/).first()).toBeVisible();
  await page.locator('[data-testid="child-chat-window"] summary').click();
  await page.getByRole('button', { name: 'Close fairy chat' }).click();
  await expect(page.getByTestId('child-chat-window')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('320px phone keeps header controls, chat, and companions usable', async ({ page }) => {
  await openChildManor(page, { width: 320, height: 568 });
  await waitForDockedCompanions(page, 'launcher');
  await expectHeaderControlsFit(page, 320);
  await expect(page.locator('.child-header-label').first()).toBeHidden();

  // Playwright scrolls the compact launcher to reach this primary action.
  await page.getByRole('button', { name: 'Ask Pip', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  await waitForDockedCompanions(page, 'child-chat');
  await expectHeaderControlsFit(page, 320);
  await expectControlHitTarget(page, '[data-testid="child-send"]');
  await expectControlHitTarget(page, '[aria-label="Close fairy chat"]');
  const profile = await readProfile(page);
  const chat = await page.getByTestId('child-chat-window').boundingBox();
  if (!chat) throw new Error('Small-phone chat rectangle is unavailable.');
  expectBottomDock(profile, chat.y + chat.height, 320, 568);
  await expect(page.getByRole('heading', { name: 'Pip', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Close fairy chat' }).click();
  await page.getByRole('button', { name: 'Hide activity menu' }).click();
  await expect(page.getByTestId('child-launcher-reopen')).toBeVisible();
  await page.getByTestId('child-launcher-reopen').click();
  await expect(page.getByTestId('child-launcher')).toBeVisible();
});

test('hide, roam, chat, and reopen preserve the scene and selected pet', async ({ page }) => {
  await openChildManor(page);
  await waitForDockedCompanions(page, 'launcher');
  await page.getByRole('button', { name: 'Choose animal friend. Current friend: Owl' }).click();
  await expect.poll(async () => (await readProfile(page)).petAvatar).toBe('cat');
  await page.evaluate(() => {
    const testWindow = window as unknown as {
      __companionOriginalRenderer?: unknown;
      __manorRendererInfo?: unknown;
    };
    testWindow.__companionOriginalRenderer = testWindow.__manorRendererInfo;
  });

  await page.getByRole('button', { name: 'Hide activity menu' }).click();
  await expect(page.getByTestId('child-launcher')).toHaveCount(0);
  await expect(page.getByTestId('child-launcher-reopen')).toBeVisible();
  await page.waitForFunction(() =>
    (window as unknown as { __manorRendererProfile?: CompanionProfile })
      .__manorRendererProfile?.interactionMode === 'roam',
  );
  await page.waitForTimeout(1_200);
  const roaming = await readProfile(page);
  await expectPetToMove(page, roaming);

  const pip = await readProfile(page);
  await page.mouse.click(pip.pipScreenX, pip.pipScreenY);
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  await waitForDockedCompanions(page, 'child-chat');
  await page.getByRole('button', { name: 'Close fairy chat' }).click();
  await expect(page.getByTestId('child-launcher')).toHaveCount(0);
  await expect(page.getByTestId('child-launcher-reopen')).toBeVisible();

  await page.getByTestId('child-launcher-reopen').click();
  await expect(page.getByTestId('child-launcher')).toBeVisible();
  await waitForDockedCompanions(page, 'launcher');
  expect((await readProfile(page)).petAvatar).toBe('cat');
  await expect(page.getByRole('button', { name: 'Choose animal friend. Current friend: Cat' })).toBeVisible();
  expect(await page.evaluate(() => {
    const testWindow = window as unknown as {
      __companionOriginalRenderer?: unknown;
      __manorRendererInfo?: unknown;
    };
    return testWindow.__companionOriginalRenderer === testWindow.__manorRendererInfo;
  })).toBe(true);
});

test('desktop child scene stays within render budgets with the pet present', async ({ page }) => {
  await page.addInitScript(() => {
    const prototype = WebGL2RenderingContext.prototype;
    const getParameter = prototype.getParameter;
    prototype.getParameter = function (parameter) {
      if (parameter === 0x9246 || parameter === 0x1f01) {
        return 'Arena desktop companion profile test adapter';
      }
      return getParameter.call(this, parameter);
    };
  });
  await openChildManor(page, { width: 1280, height: 800 });
  await page.waitForFunction(() => {
    const testWindow = window as unknown as {
      __manorRendererInfo?: { render: { calls: number } };
      __manorRendererProfile?: {
        fairyTier: string;
        petTriangleCount: number;
      };
    };
    return testWindow.__manorRendererProfile?.fairyTier === 'desktop' &&
      testWindow.__manorRendererProfile.petTriangleCount > 0 &&
      (testWindow.__manorRendererInfo?.render.calls ?? 0) > 0;
  }, undefined, { timeout: 45_000 });
  await page.waitForTimeout(350);

  const profile = await page.evaluate(() => {
    const testWindow = window as unknown as {
      __manorRendererInfo?: { render: { calls: number; triangles: number } };
      __manorRendererProfile?: {
        sceneTier: string;
        petAvatar: string;
        petTriangleCount: number;
      };
    };
    return testWindow.__manorRendererInfo && testWindow.__manorRendererProfile
      ? { ...testWindow.__manorRendererInfo.render, ...testWindow.__manorRendererProfile }
      : null;
  });
  if (!profile) throw new Error('Desktop companion renderer profile is unavailable.');
  expect(profile.sceneTier).toBe('desktop');
  expect(profile.petAvatar).toBe('owl');
  expect(profile.petTriangleCount).toBeGreaterThan(0);
  expect(profile.petTriangleCount).toBeLessThanOrEqual(240);
  expect(profile.calls).toBeLessThanOrEqual(180);
  expect(profile.triangles).toBeLessThanOrEqual(250_000);
});

test('chat dock stays clear from the wide breakpoint through short phones', async ({ page }) => {
  await openChildManor(page, { width: 768, height: 1000 });
  await page.getByRole('button', { name: 'Ask Pip', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();

  for (const viewport of [
    { width: 768, height: 1000 },
    { width: 1024, height: 768 },
    { width: 1540, height: 693 },
    { width: 360, height: 600 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await waitForDockedCompanions(page, 'child-chat');
    await page.waitForFunction((expected) => {
      const profile = (window as unknown as { __manorRendererProfile?: CompanionProfile })
        .__manorRendererProfile;
      if (!profile) return false;
      const insideViewport =
        profile.pipScreenX <= expected.width &&
        profile.petScreenX <= expected.width &&
        profile.pipScreenY <= expected.height &&
        profile.petScreenY <= expected.height;
      const inExpectedDock = expected.width >= 768
        ? profile.petScreenX > expected.width / 2 &&
          profile.pipScreenX > expected.width / 2
        : profile.pipScreenY > expected.height - 200 &&
          profile.petScreenY > expected.height - 200;
      return insideViewport && inExpectedDock;
    }, viewport, { timeout: 45_000 });
    const profile = await readProfile(page);
    const chat = await page.getByTestId('child-chat-window').boundingBox();
    if (!chat) throw new Error('Chat rectangle is unavailable.');
    const chatBottom = chat.y + chat.height;
    const chatRight = chat.x + chat.width;

    if (viewport.width >= 768) {
      expect(chatBottom).toBeLessThanOrEqual(viewport.height - 16 + 0.001);
      expect(profile.petScreenX - profile.petHitRadius - 6).toBeGreaterThan(chatRight + 16);
      expect(profile.pipScreenX - profile.pipHitRadius).toBeGreaterThan(chatRight);
      expect(profile.pipScreenX + profile.pipHitRadius).toBeLessThanOrEqual(viewport.width - 48 + 0.001);
    } else {
      expectBottomDock(profile, chatBottom, viewport.width, viewport.height);
      await expectControlHitTarget(page, '[data-testid="child-send"]');
      await expectControlHitTarget(page, '[aria-label="Close fairy chat"]');
      await expect(page.getByRole('heading', { name: 'Pip', exact: true })).toBeVisible();
    }
  }
});
