import { expect, test, type Page } from '@playwright/test';
import { gotoManor, loginAdultApi, waitForSessionReady } from './auth-helpers';

async function installMobilePreferencesWithoutRandomUUID(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('manor.tourDone', '1');
    localStorage.setItem('manor.childPrefs.v1', JSON.stringify({
      soundEnabled: false,
      bigText: false,
      avatar: 'owl',
      activityCounts: {},
      privacyNoticeAcknowledged: true,
    }));
    // Plain-HTTP LAN pages expose getRandomValues but not randomUUID.
    Object.defineProperty(window.crypto, 'randomUUID', {
      configurable: true,
      value: undefined,
    });
  });
}

test('Homework and Story work when randomUUID is unavailable', async ({ page }) => {
  const pageErrors: string[] = [];
  let agentRequests = 0;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await installMobilePreferencesWithoutRandomUUID(page);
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
  expect(await page.evaluate(() => ({
    randomUUID: typeof crypto.randomUUID,
    getRandomValues: typeof crypto.getRandomValues,
  }))).toEqual({ randomUUID: 'undefined', getRandomValues: 'function' });

  await page.getByRole('button', { name: 'Homework', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  await expect(page.getByText('Mocked model failure.')).toBeVisible();
  expect(agentRequests).toBe(1);

  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Close fairy chat' }).click();
  await page.getByRole('button', { name: 'Story', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  await expect.poll(() => agentRequests).toBe(2);
  expect(pageErrors).toEqual([]);
});

test('insecure LAN pages explain HTTPS and never send an unauthenticated agent request', async ({ page }) => {
  const pageErrors: string[] = [];
  let agentRequests = 0;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await installMobilePreferencesWithoutRandomUUID(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
  });
  await page.route('**/api/child/agent', async (route) => {
    agentRequests += 1;
    await route.continue();
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/Phone chat requires HTTPS/)).toBeVisible();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-session-ready', 'false');

  await page.getByRole('button', { name: 'Homework', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  await page.getByPlaceholder('Ask Pip a question…').fill('Hello Pip');
  await expect(page.getByTestId('child-send')).toBeDisabled();
  await page.waitForTimeout(400);
  expect(agentRequests).toBe(0);
  expect(pageErrors).toEqual([]);
});

test('adult editors create UUIDv4 IDs when randomUUID is unavailable', async ({ page }) => {
  interface EditorState {
    revision?: number;
    items: { id: string; label: string }[];
    rooms: {
      notes: { id: string; title: string }[];
      tasks: { id: string; title: string }[];
    }[];
    workflow: {
      nodes: { id: string; label: string }[];
      edges: { id: string; source: string; target: string }[];
    };
  }

  const pageErrors: string[] = [];
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const hasUUID = (id: string, prefix: string) =>
    id.startsWith(prefix) && uuidV4.test(id.slice(prefix.length));
  const readState = async () => {
    const response = await page.request.get('/api/manor');
    expect(response.ok(), `GET /api/manor -> ${response.status()}`).toBeTruthy();
    return response.json() as Promise<EditorState>;
  };

  page.on('pageerror', (error) => pageErrors.push(error.message));
  await loginAdultApi(page);
  await installMobilePreferencesWithoutRandomUUID(page);
  const initialState = await readState();

  try {
    await gotoManor(page);

    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await page.getByRole('button', { name: 'Add Item', exact: true }).click();
    await page.getByRole('button', { name: /Studio Chair/ }).click();
    await expect.poll(async () => (await readState()).items.some((item) =>
      item.label === 'Studio Chair' && hasUUID(item.id, 'item-'),
    )).toBe(true);

    await page.getByRole('button', { name: 'Knowledge', exact: true }).click();
    await page.getByRole('button', { name: 'New Note', exact: true }).click();
    await page.locator('input[value="Untitled Note"]').fill('UUID fallback note');
    await page.getByRole('button', { name: /^Tasks \(/ }).click();
    const taskForm = page.locator('form').filter({
      has: page.getByPlaceholder('Add a task to this room...'),
    });
    await taskForm.getByPlaceholder('Add a task to this room...').fill('UUID fallback task');
    await taskForm.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(async () => {
      const state = await readState();
      return state.rooms.some((room) =>
        room.notes.some((note) => note.title === 'UUID fallback note' && hasUUID(note.id, 'note-'))
        && room.tasks.some((task) => task.title === 'UUID fallback task' && hasUUID(task.id, 'task-')),
      );
    }).toBe(true);

    await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    let nodeId = '';
    await expect.poll(async () => {
      const node = (await readState()).workflow.nodes.find((candidate) =>
        candidate.label === 'Room Sub-Agent' && hasUUID(candidate.id, 'node_'),
      );
      nodeId = node?.id ?? '';
      return Boolean(nodeId);
    }).toBe(true);
    await page.getByLabel('Label', { exact: true }).fill('UUID fallback node');
    await page.getByText('UUID fallback node', { exact: true })
      .locator('..')
      .getByTitle('Connect edge from this node')
      .click();
    await page.getByText('END', { exact: true }).click();
    await expect.poll(async () => (await readState()).workflow.edges.some((edge) =>
      edge.source === nodeId && edge.target === 'end' && hasUUID(edge.id, 'edge_'),
    )).toBe(true);

    expect(pageErrors).toEqual([]);
  } finally {
    await expect(page.getByTestId('manor-app')).toHaveAttribute('data-save-label', 'Synced', { timeout: 20_000 }).catch(() => {});
    const latestState = await readState();
    const restored = await page.request.put('/api/manor', {
      data: { ...initialState, revision: latestState.revision },
    });
    expect(restored.ok(), `PUT /api/manor restore -> ${restored.status()}`).toBeTruthy();
    await page.close();
  }
});

test('missing session configuration shows setup guidance without breaking offline draft', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await installMobilePreferencesWithoutRandomUUID(page);
  await page.route('**/api/session', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Session authentication is not configured.' }),
    });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/Set MANOR_API_TOKEN in \.env\.local and restart the server/)).toBeVisible();
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-session-ready', 'false');

  await page.getByRole('button', { name: 'Homework', exact: true }).click();
  await expect(page.getByTestId('child-chat-window')).toBeVisible();
  const composer = page.getByPlaceholder('Ask Pip a question…');
  await composer.fill('Hello Pip');
  await expect(page.getByTestId('child-send')).toBeDisabled();
  expect(pageErrors).toEqual([]);
});
