import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { ManorState } from '@/lib/types';
import {
  openParentTools,
  solveParentGate,
  waitForAdultHydrated,
  waitForSessionReady,
} from './auth-helpers';
import { E2E_MANOR_TOKEN } from './test-config';

const authHeaders = { authorization: `Bearer ${E2E_MANOR_TOKEN}` };
let originalState: ManorState;
let releaseHandlers: (() => void)[] = [];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  releaseHandlers.push(resolve);
  return { promise, release: resolve };
}

async function readAdult(page: Page): Promise<ManorState> {
  const response = await page.request.get('/api/manor', { headers: authHeaders });
  expect(response.ok(), `GET /api/manor -> ${response.status()}`).toBeTruthy();
  return response.json() as Promise<ManorState>;
}

async function writeAdult(page: Page, state: ManorState) {
  const response = await page.request.put('/api/manor', {
    headers: authHeaders,
    data: state,
  });
  expect(response.ok(), `PUT /api/manor -> ${response.status()}`).toBeTruthy();
}

async function installChildPreferences(page: Page) {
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
}

async function openChild(page: Page) {
  await installChildPreferences(page);
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
}

async function sendChild(page: Page, goal: string) {
  const composer = page.getByPlaceholder('Ask Pip a question…');
  if (!(await composer.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Ask Pip' }).click();
  }
  await composer.fill(goal);
  await page.getByTestId('child-send').click();
}

function doneEvent(finalResponse: string, threadId = randomUUID()) {
  return `event: done\ndata: ${JSON.stringify({
    needsHumanInput: false,
    finalResponse,
    steps: [],
    visitedRooms: ['atelier'],
    suggestedTasks: [],
    threadId,
  })}\n\n`;
}

test.beforeEach(async ({ page }) => {
  releaseHandlers = [];
  originalState = await readAdult(page);
});

test.afterEach(async ({ page }) => {
  for (const release of releaseHandlers) release();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const current = await readAdult(page);
  await writeAdult(page, { ...originalState, revision: current.revision });
});

test('failed child-session bootstrap disables sending and retry recovers without manor hydration', async ({ page }) => {
  let sessionCalls = 0;
  let manorGets = 0;
  let manorPuts = 0;
  await page.route('**/api/session', async (route) => {
    sessionCalls += 1;
    if (sessionCalls === 1) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Unavailable"}' });
    } else {
      await route.continue();
    }
  });
  await page.route('**/api/manor', async (route) => {
    if (route.request().method() === 'GET') manorGets += 1;
    if (route.request().method() === 'PUT') manorPuts += 1;
    await route.continue();
  });
  await installChildPreferences(page);
  await page.goto('/');
  await expect(page.getByText('Could not start a scoped Pip session.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-session-ready', 'false');

  await page.getByRole('button', { name: 'Ask Pip' }).click();
  const composer = page.getByPlaceholder('Ask Pip a question…');
  await composer.fill('Hello Pip');
  await expect(page.getByTestId('child-send')).toBeDisabled();
  expect(manorGets).toBe(0);

  await page.getByRole('button', { name: 'Close fairy chat' }).click();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await waitForSessionReady(page);
  await page.getByRole('button', { name: 'Ask Pip' }).click();
  await composer.fill('Hello Pip');
  await expect(page.getByTestId('child-send')).toBeEnabled();
  expect(sessionCalls).toBe(2);
  expect(manorGets).toBe(0);
  expect(manorPuts).toBe(0);
});

test('failed adult hydration returns to child, never arms child saves, and can retry', async ({ page }) => {
  const marker = `Saved adult sentinel ${randomUUID()}`;
  const seeded = structuredClone(originalState);
  seeded.chatHistory = [];
  seeded.rooms[0].notes.push({
    id: `note-${randomUUID()}`,
    title: marker,
    content: 'Adult-only saved content',
    tags: [],
    pinned: false,
    updatedAt: new Date().toISOString(),
  });
  await writeAdult(page, seeded);

  let failNextGet = true;
  let manorPuts = 0;
  await page.route('**/api/manor', async (route) => {
    if (route.request().method() === 'PUT') manorPuts += 1;
    if (route.request().method() === 'GET' && failNextGet) {
      failNextGet = false;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Injected"}' });
      return;
    }
    await route.continue();
  });
  await page.route('**/api/child/agent', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: doneEvent('Child local answer') });
  });
  await openChild(page);
  await page.getByRole('banner', { name: 'Child navigation and sound controls' })
    .getByRole('button', { name: 'Open parent check' })
    .click();
  await solveParentGate(page);
  await expect(page.getByText('Auto-save is paused to protect your data.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-parent-access', 'false');
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-db-hydrated', 'false');
  await expect(page.getByTestId('child-launcher')).toBeVisible();

  await sendChild(page, 'Keep this on the child surface');
  await expect(page.getByText('Child local answer', { exact: true })).toBeVisible();
  await page.waitForTimeout(800);
  expect(manorPuts).toBe(0);

  await page.getByRole('banner', { name: 'Child navigation and sound controls' })
    .getByRole('button', { name: 'Open parent check' })
    .click();
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toBeVisible();
  await waitForAdultHydrated(page);
  await page.getByRole('button', { name: 'Knowledge' }).click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  const saved = await readAdult(page);
  expect(JSON.stringify(saved)).toContain(marker);
  expect(JSON.stringify(saved.chatHistory)).not.toContain('Child local answer');
  await page.waitForTimeout(800);
  expect(manorPuts).toBe(0);
});

test('a stale child completion cannot cross surfaces or release a newer run lock', async ({ page }) => {
  const firstSeen = deferred();
  const firstRelease = deferred();
  const secondSeen = deferred();
  const secondRelease = deferred();
  let manorPuts = 0;
  await page.route('**/api/manor', async (route) => {
    if (route.request().method() === 'PUT') manorPuts += 1;
    await route.continue();
  });
  await page.route('**/api/child/agent', async (route) => {
    const body = route.request().postDataJSON() as { goal: string };
    if (body.goal === 'first') {
      firstSeen.release();
      await firstRelease.promise;
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: doneEvent('STALE CHILD ANSWER') });
      return;
    }
    if (body.goal === 'second') {
      secondSeen.release();
      await secondRelease.promise;
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: doneEvent('FRESH CHILD ANSWER') });
      return;
    }
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Unexpected goal"}' });
  });
  await openChild(page);
  await sendChild(page, 'first');
  await firstSeen.promise;

  await openParentTools(page);
  await page.getByRole('button', { name: 'Close parent tools' }).click();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-parent-access', 'false');
  const composer = page.getByPlaceholder('Ask Pip a question…');
  await expect(composer).toBeEnabled({ timeout: 10_000 });
  await composer.fill('second');
  await page.getByTestId('child-send').click();
  await secondSeen.promise;

  firstRelease.release();
  await page.waitForTimeout(500);
  await expect(page.getByText('STALE CHILD ANSWER', { exact: true })).toHaveCount(0);
  await expect(composer).toBeDisabled();

  secondRelease.release();
  await expect(page.getByText('FRESH CHILD ANSWER', { exact: true })).toBeVisible();
  await expect(composer).toBeEnabled({ timeout: 10_000 });
  await expect(page.getByText('STALE CHILD ANSWER', { exact: true })).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(manorPuts).toBe(0);
});

test('failed parent logout fails closed and a retry actually clears adult access', async ({ page }) => {
  let failDelete = true;
  await page.route('**/api/parent/session', async (route) => {
    if (route.request().method() === 'DELETE' && failDelete) {
      failDelete = false;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Injected"}' });
      return;
    }
    await route.continue();
  });
  await openChild(page);
  await openParentTools(page);
  await page.getByRole('button', { name: 'Close parent tools' }).click();
  await expect(page.getByText('Parent tools are still unlocked because logout failed.', { exact: false })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toBeVisible();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-parent-access', 'true');

  await page.getByRole('button', { name: 'Close parent tools' }).click();
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toHaveCount(0);
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-parent-access', 'false');
  const anonymous = await page.request.get('/api/manor');
  expect(anonymous.status()).toBe(401);
});

test('child supervisor resume sends only the same thread and bounded answer fields', async ({ page }) => {
  const threadId = '123e4567-e89b-42d3-a456-426614174000';
  const requests: Record<string, unknown>[] = [];
  await page.route('**/api/child/agent', async (route) => {
    requests.push(route.request().postDataJSON() as Record<string, unknown>);
    if (requests.length === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `event: interrupt\ndata: ${JSON.stringify({
          threadId,
          payload: {
            kind: 'supervisor',
            hitlRequest: {
              title: 'Choose an activity',
              reason: 'Pick one small next step.',
              requiredInputs: ['Your choice'],
              options: [
                { label: 'Reading', value: 'reading' },
                { label: 'Riddle', value: 'riddle' },
              ],
              approvalLabel: 'Continue with reading',
              targetRoomId: 'observatory',
            },
          },
        })}\n\n`,
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: doneEvent('Resumed safely', threadId) });
  });
  await openChild(page);
  await sendChild(page, 'Choose an activity');
  const approve = page.getByRole('button', { name: 'Continue with reading', exact: true });
  await expect(approve).toBeEnabled({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Reading', exact: true }).click();
  await approve.click();
  await expect(page.getByText('Resumed safely', { exact: true })).toBeVisible();

  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual({ goal: 'Choose an activity', roomId: 'atelier' });
  expect(requests[1]).toEqual({
    threadId,
    resume: {
      kind: 'supervisor',
      reply: 'Proceed with: Reading',
      selectedOption: 'Reading',
    },
  });
  expect(JSON.stringify(requests[1])).not.toContain('observatory');
  expect(JSON.stringify(requests[1])).not.toContain('allowConfirmedProfile');
});

test('a forged review interrupt never renders adult mutation controls on child', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/child/agent', async (route) => {
    requests += 1;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `event: interrupt\ndata: ${JSON.stringify({
        threadId: randomUUID(),
        payload: { kind: 'review', title: 'Private adult review', plan: 'Approve private changes' },
      })}\n\n`,
    });
  });
  await openChild(page);
  await sendChild(page, 'Forge a review');
  await page.waitForTimeout(500);
  await expect(page.getByText('Private adult review', { exact: false })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Approve plan' })).toHaveCount(0);
  expect(requests).toBe(1);
});

test('adult HITL stays pending and cannot resume after a save conflict', async ({ page }) => {
  const seeded = structuredClone(originalState);
  seeded.chatHistory = [];
  await writeAdult(page, seeded);
  await openChild(page);
  await openParentTools(page);

  let agentRequests = 0;
  const threadId = randomUUID();
  await page.route('**/api/agent', async (route) => {
    agentRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `event: interrupt\ndata: ${JSON.stringify({
        threadId,
        payload: { kind: 'review', title: 'Adult review', plan: 'Wait for a parent' },
      })}\n\n`,
    });
  });
  const hitlSaved = page.waitForResponse((response) =>
    response.url().endsWith('/api/manor') &&
    response.request().method() === 'PUT' &&
    (response.request().postData() ?? '').includes('Adult review'),
  );
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Pause for review');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  const approve = page.getByRole('button', { name: 'Approve plan', exact: true });
  await expect(approve).toBeEnabled({ timeout: 10_000 });
  expect((await hitlSaved).ok()).toBeTruthy();

  const externallyChanged = await readAdult(page);
  externallyChanged.manorName = `${externallyChanged.manorName} external revision`;
  await writeAdult(page, externallyChanged);
  const conflictResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/manor') &&
    response.request().method() === 'PUT' &&
    response.status() === 409,
  );
  await page.getByTitle('Change manor color theme').click();
  await page.getByRole('menu', { name: 'Color theme presets' }).getByRole('button').first().click();
  expect((await conflictResponse).status()).toBe(409);
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-save-label', 'Conflict');
  await expect(approve).toBeDisabled();

  await approve.evaluate((button: HTMLButtonElement) => button.click());
  await page.waitForTimeout(350);
  expect(agentRequests).toBe(1);
  await expect(approve).toBeVisible();
  await expect(page.getByText('Response:', { exact: false })).toHaveCount(0);
});

test('a late reset response cannot overwrite the restored child snapshot', async ({ page }) => {
  await openChild(page);
  await openParentTools(page);
  const resetSeen = deferred();
  const resetRelease = deferred();
  let manorPuts = 0;
  const staleReset = structuredClone(originalState);
  staleReset.fairy.greeting = 'STALE RESET GREETING';
  staleReset.chatHistory = [{
    id: 'stale-reset-message',
    role: 'assistant',
    content: 'STALE RESET CHAT',
    timestamp: new Date().toISOString(),
  }];
  await page.route('**/api/manor', async (route) => {
    if (route.request().method() === 'PUT') manorPuts += 1;
    if (route.request().method() === 'POST') {
      resetSeen.release();
      await resetRelease.promise;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(staleReset) });
      return;
    }
    await route.continue();
  });

  await page.getByRole('button', { name: 'Reset manor' }).click();
  await page.getByRole('button', { name: 'Confirm Reset' }).click();
  await resetSeen.promise;
  await page.getByRole('button', { name: 'Close parent tools' }).click();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-parent-access', 'false');
  resetRelease.release();
  await page.waitForTimeout(500);

  await page.getByRole('button', { name: 'Ask Pip' }).click();
  await expect(page.getByText('STALE RESET CHAT', { exact: true })).toHaveCount(0);
  await expect(page.getByText('STALE RESET GREETING', { exact: false })).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(manorPuts).toBe(0);
});
