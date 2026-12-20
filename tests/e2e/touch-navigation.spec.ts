import { expect, test, type Page } from '@playwright/test';
import type { ManorState } from '@/lib/types';
import {
  gotoManor,
  loginAdultApi,
  waitForSessionReady,
} from './auth-helpers';

interface MovementProfile {
  interactionMode: string;
  frame: number;
  pipWorldX: number;
  pipWorldY: number;
  pipWorldZ: number;
}

async function openChild(page: Page, viewport = { width: 360, height: 800 }) {
  await page.setViewportSize(viewport);
  await page.addInitScript(() => {
    localStorage.setItem('manor.tourDone', '1');
    if (!localStorage.getItem('manor.childPrefs.v1')) {
      localStorage.setItem('manor.childPrefs.v1', JSON.stringify({
        soundEnabled: false,
        bigText: false,
        avatar: 'owl',
        activityCounts: {},
        privacyNoticeAcknowledged: true,
      }));
    }
  });
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
}

async function hideLauncher(page: Page) {
  await page.getByRole('button', { name: 'Hide activity menu' }).click();
  await expect(page.getByTestId('child-launcher')).toHaveCount(0);
  await expect(page.getByTestId('touch-navigation-toggle')).toBeVisible();
}

async function readMovement(page: Page): Promise<MovementProfile> {
  return page.evaluate(() => {
    const profile = (window as unknown as { __manorRendererProfile?: MovementProfile })
      .__manorRendererProfile;
    if (!profile) throw new Error('Movement renderer profile is unavailable.');
    return {
      interactionMode: profile.interactionMode,
      frame: (window as unknown as {
        __manorRendererInfo?: { render: { frame: number } };
      }).__manorRendererInfo?.render.frame ?? 0,
      pipWorldX: profile.pipWorldX,
      pipWorldY: profile.pipWorldY,
      pipWorldZ: profile.pipWorldZ,
    };
  });
}

function distance(a: MovementProfile, b: MovementProfile) {
  return Math.hypot(
    a.pipWorldX - b.pipWorldX,
    a.pipWorldY - b.pipWorldY,
    a.pipWorldZ - b.pipWorldZ,
  );
}

async function waitForRenderedFrames(page: Page, frame: number) {
  await page.waitForFunction((previousFrame) =>
    ((window as unknown as {
      __manorRendererInfo?: { render: { frame: number } };
    }).__manorRendererInfo?.render.frame ?? 0) > previousFrame + 3,
  frame,
  { timeout: 15_000 },
  );
}

async function waitForMovementSettled(page: Page) {
  await page.waitForFunction(() =>
    (window as unknown as { __manorRendererProfile?: MovementProfile })
      .__manorRendererProfile?.interactionMode === 'roam',
  );
  let previous = await readMovement(page);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await waitForRenderedFrames(page, previous.frame);
    const current = await readMovement(page);
    if (distance(current, previous) < 0.001) return;
    previous = current;
  }
  throw new Error('Fairy movement did not settle after leaving the launcher dock.');
}

async function expectHitTarget(page: Page, locator: ReturnType<Page['getByRole']>) {
  const metrics = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      hitInside: Boolean(hit && (hit === element || element.contains(hit))),
    };
  });
  expect(metrics.width).toBeGreaterThanOrEqual(52);
  expect(metrics.height).toBeGreaterThanOrEqual(52);
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(360);
  expect(metrics.hitInside).toBe(true);
  return metrics;
}

test.describe('touch navigation', () => {
  test.use({ hasTouch: true });

  test('auto-detects touch, moves and stops Pip, and persists manual hiding', async ({ page }) => {
    await openChild(page);

    await page.getByRole('button', { name: 'Reset furniture positions', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Furniture positions restored');
    await expect(page.getByTestId('child-launcher')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Parent check' })).toHaveCount(0);

    await hideLauncher(page);
    const pad = page.getByTestId('touch-navigation-pad');
    await expect(pad).toBeVisible();
    await expect(page.locator('.touch-navigation')).toHaveAttribute('data-override', 'auto');
    const padBox = await pad.boundingBox();
    if (!padBox) throw new Error('Touch pad rectangle is unavailable.');
    expect(padBox.x).toBeGreaterThanOrEqual(0);
    expect(padBox.x + padBox.width / 2).toBeLessThan(180);
    expect(padBox.y + padBox.height).toBeLessThanOrEqual(800);
    expect(padBox.y + padBox.height).toBeGreaterThan(770);

    const directionMetrics: Record<string, {
      left: number;
      top: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
    }> = {};
    for (const name of ['Move forward', 'Move backward', 'Move left', 'Move right']) {
      directionMetrics[name] = await expectHitTarget(
        page,
        page.getByRole('button', { name, exact: true }),
      );
    }
    const forward = directionMetrics['Move forward'];
    const backward = directionMetrics['Move backward'];
    const leftDirection = directionMetrics['Move left'];
    const rightDirection = directionMetrics['Move right'];
    expect(forward.left + forward.width / 2).toBeCloseTo(padBox.x + padBox.width / 2, 0);
    expect(backward.left + backward.width / 2).toBeCloseTo(padBox.x + padBox.width / 2, 0);
    expect(leftDirection.top).toBeCloseTo(rightDirection.top, 0);
    expect(leftDirection.right).toBeLessThan(forward.left);
    expect(rightDirection.left).toBeGreaterThan(forward.right);
    expect(backward.top).toBeGreaterThan(leftDirection.bottom);
    await expectHitTarget(page, page.getByRole('button', { name: 'Hide navigation pad' }));
    await expectHitTarget(page, page.getByTestId('child-launcher-reopen'));

    await page.waitForFunction(() =>
      (window as unknown as { __manorRendererProfile?: MovementProfile })
        .__manorRendererProfile?.interactionMode === 'roam',
    );
    const touch = await page.context().newCDPSession(page);
    const before = await readMovement(page);
    const left = await page.getByRole('button', { name: 'Move left', exact: true }).boundingBox();
    if (!left) throw new Error('Move-left button rectangle is unavailable.');
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: left.x + left.width / 2, y: left.y + left.height / 2, id: 1 }],
    });
    try {
      await expect.poll(async () => distance(await readMovement(page), before), {
        timeout: 15_000,
      }).toBeGreaterThan(0.05);
    } finally {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }

    const released = await readMovement(page);
    await waitForRenderedFrames(page, released.frame);
    expect(distance(await readMovement(page), released)).toBeLessThan(0.001);

    // A cancelled touch must not leave a direction latched on.
    const cancelBefore = await readMovement(page);
    const right = await page.getByRole('button', { name: 'Move right', exact: true }).boundingBox();
    if (!right) throw new Error('Move-right button rectangle is unavailable.');
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: right.x + right.width / 2, y: right.y + right.height / 2, id: 2 }],
    });
    try {
      await expect.poll(async () => distance(await readMovement(page), cancelBefore), {
        timeout: 15_000,
      }).toBeGreaterThan(0.05);
    } finally {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    }
    const cancelled = await readMovement(page);
    await waitForRenderedFrames(page, cancelled.frame);
    expect(distance(await readMovement(page), cancelled)).toBeLessThan(0.001);

    // Losing window focus is another exit path that must release input.
    const blurBefore = await readMovement(page);
    const forwardButton = await page.getByRole('button', { name: 'Move forward', exact: true }).boundingBox();
    if (!forwardButton) throw new Error('Move-forward button rectangle is unavailable.');
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{
        x: forwardButton.x + forwardButton.width / 2,
        y: forwardButton.y + forwardButton.height / 2,
        id: 3,
      }],
    });
    try {
      await expect.poll(async () => distance(await readMovement(page), blurBefore), {
        timeout: 15_000,
      }).toBeGreaterThan(0.05);
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      const blurred = await readMovement(page);
      await waitForRenderedFrames(page, blurred.frame);
      expect(distance(await readMovement(page), blurred)).toBeLessThan(0.001);
    } finally {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }

    await page.getByRole('button', { name: 'Hide navigation pad' }).click();
    await expect(pad).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show navigation pad' })).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}').navigationPadVisible,
    )).toBe(false);

    await page.reload();
    await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
    await hideLauncher(page);
    await expect(page.getByTestId('touch-navigation-pad')).toHaveCount(0);
    await expect(page.locator('.touch-navigation')).toHaveAttribute('data-override', 'hide');
  });

  test('maps all six touch controls to independent X, Y, and Z world axes', async ({ page }) => {
    test.setTimeout(120_000);
    await openChild(page);
    await hideLauncher(page);
    await expect(page.getByRole('group', { name: 'Vertical movement' })).toBeVisible();

    const cases = [
      { name: 'Move left', axis: 'pipWorldX', sign: -1, label: 'X−' },
      { name: 'Move right', axis: 'pipWorldX', sign: 1, label: 'X+' },
      { name: 'Move down', axis: 'pipWorldY', sign: -1, label: 'Y−' },
      { name: 'Move up', axis: 'pipWorldY', sign: 1, label: 'Y+' },
      { name: 'Move forward', axis: 'pipWorldZ', sign: -1, label: 'Z−' },
      { name: 'Move backward', axis: 'pipWorldZ', sign: 1, label: 'Z+' },
    ] as const;
    const touch = await page.context().newCDPSession(page);

    for (const [index, testCase] of cases.entries()) {
      await waitForMovementSettled(page);
      const button = page.getByRole('button', { name: testCase.name, exact: true });
      await expect(button).toHaveAttribute('data-axis', testCase.label);
      await expectHitTarget(page, button);
      const box = await button.boundingBox();
      if (!box) throw new Error(`${testCase.name} rectangle is unavailable.`);
      const before = await readMovement(page);
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: index + 10 }],
      });
      try {
        await expect.poll(async () => {
          const after = await readMovement(page);
          return (after[testCase.axis] - before[testCase.axis]) * testCase.sign;
        }, { timeout: 15_000 }).toBeGreaterThan(0.05);
        const after = await readMovement(page);
        for (const axis of ['pipWorldX', 'pipWorldY', 'pipWorldZ'] as const) {
          if (axis !== testCase.axis) {
            expect(after[axis], `${testCase.name} must not change ${axis}`).toBeCloseTo(before[axis], 3);
          }
        }
      } finally {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      const released = await readMovement(page);
      await waitForRenderedFrames(page, released.frame);
    }
  });
});

test('a fine-pointer device can manually show the pad at 320px and keep the choice', async ({ page }) => {
  await openChild(page, { width: 320, height: 568 });
  await hideLauncher(page);
  await expect(page.getByTestId('touch-navigation-pad')).toHaveCount(0);
  await expect(page.locator('.touch-navigation')).toHaveAttribute('data-override', 'auto');

  await page.getByRole('button', { name: 'Show navigation pad' }).click();
  await expect(page.getByTestId('touch-navigation-pad')).toBeVisible();
  await expect(page.locator('.touch-navigation')).toHaveAttribute('data-override', 'show');
  const metrics = await page.getByTestId('touch-navigation-pad').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, bottom: rect.bottom, viewport: window.innerWidth };
  });
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.bottom).toBeLessThanOrEqual(568);
  for (const name of ['Move forward', 'Move backward', 'Move left', 'Move right', 'Move up', 'Move down']) {
    const target = page.getByRole('button', { name, exact: true });
    const box = await target.boundingBox();
    if (!box) throw new Error(`${name} rectangle is unavailable.`);
    expect(box.width).toBeGreaterThanOrEqual(52);
    expect(box.height).toBeGreaterThanOrEqual(52);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }

  await page.reload();
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await hideLauncher(page);
  await expect(page.getByTestId('touch-navigation-pad')).toBeVisible();
  await expect(page.locator('.touch-navigation')).toHaveAttribute('data-override', 'show');
});

test('reset furniture positions saves original transforms without deleting content', async ({ page }) => {
  await loginAdultApi(page);
  const originalResponse = await page.request.get('/api/manor');
  expect(originalResponse.ok()).toBe(true);
  const original = await originalResponse.json() as ManorState;
  const seeded = structuredClone(original);
  const builtIn = seeded.items.find((item) => item.id === 'item-lib-table')!;
  const originalTransform = {
    roomId: builtIn.roomId,
    x: builtIn.x,
    y: builtIn.y,
    z: builtIn.z,
    rotationY: builtIn.rotationY,
    scale: builtIn.scale,
  };
  Object.assign(builtIn, {
    roomId: 'parlor',
    x: 2.75,
    y: 0.65,
    z: -1.8,
    rotationY: 2.2,
    scale: 1.55,
    label: 'My renamed table',
    primaryColor: '#112233',
    accentColor: '#445566',
  });
  const custom = {
    ...builtIn,
    id: 'item-touch-reset-custom',
    label: 'Custom keeps its position',
    x: 1.75,
    z: 1.25,
  };
  seeded.items.push(custom);
  seeded.rooms[0].tasks.push({
    id: 'task-touch-reset-preserved',
    title: 'This task must survive layout reset',
    completed: false,
    priority: 'medium',
  });
  const seedResponse = await page.request.put('/api/manor', { data: seeded });
  expect(seedResponse.ok()).toBe(true);

  await gotoManor(page);
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-save-label', 'Synced');
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await page.getByRole('button', { name: 'Reset furniture positions', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Furniture positions restored');

  await expect.poll(async () => {
    const response = await page.request.get('/api/manor');
    const state = await response.json() as ManorState;
    return state.items.find((item) => item.id === builtIn.id)?.x;
  }, { timeout: 20_000 }).toBe(originalTransform.x);

  const savedResponse = await page.request.get('/api/manor');
  const saved = await savedResponse.json() as ManorState;
  const restored = saved.items.find((item) => item.id === builtIn.id)!;
  expect(restored).toMatchObject({
    ...originalTransform,
    label: 'My renamed table',
    primaryColor: '#112233',
    accentColor: '#445566',
  });
  expect(saved.items.find((item) => item.id === custom.id)).toMatchObject({
    x: custom.x,
    z: custom.z,
    label: custom.label,
  });
  expect(saved.rooms).toEqual(seeded.rooms);
  expect(saved.chatHistory).toEqual(seeded.chatHistory);

  // Leave the shared suite database as we found it.
  const restoreResponse = await page.request.put('/api/manor', {
    data: { ...original, revision: saved.revision },
  });
  expect(restoreResponse.ok()).toBe(true);
});
