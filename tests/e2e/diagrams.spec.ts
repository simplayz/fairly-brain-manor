import { expect, test, type Page } from '@playwright/test';

/**
 * Slice 2 — diagrams and fairy actions browser coverage:
 * - local .svg upload renders inert (hostile files rejected pre-render),
 *   exports SVG/PNG and persists across reload;
 * - ```xyflow edit mode: diff review → Apply to chat (Cancel discards) →
 *   revision-checked autosave survives reload; exports available;
 * - task/note update suggestions: before/after review, apply once with a
 *   receipt, ambiguous/missing targets stay disabled;
 * - Mermaid renders on demand and exports a sanitized SVG download.
 */

async function waitForManorReady(page: Page) {
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-db-hydrated', 'true', { timeout: 45_000 });
}

async function solveParentGate(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Parent check' });
  await expect(dialog).toBeVisible();
  const question = await dialog.getByText(/What is \d+ \+ \d+\?/).innerText();
  const [, left, right] = question.match(/(\d+) \+ (\d+)/) ?? [];
  if (!left || !right) throw new Error(`Could not parse parent challenge: ${question}`);
  await dialog.getByLabel('Answer to the parent check').fill(String(Number(left) + Number(right)));
  await dialog.getByRole('button', { name: 'Unlock grown-up tools' }).click();
}

async function openParentTools(page: Page) {
  await waitForManorReady(page);
  const nav = page.getByRole('navigation', { name: 'Manor controls' });
  if (await nav.isVisible().catch(() => false)) return;
  await page.getByRole('button', { name: 'Open parent check' }).click();
  await solveParentGate(page);
  await expect(nav).toBeVisible({ timeout: 15_000 });
}

async function acknowledgeFirstSend(page: Page) {
  const preferences = await page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as { privacyNoticeAcknowledged?: boolean };
    } catch {
      return {};
    }
  });
  if (preferences.privacyNoticeAcknowledged) return;
  const notice = page.getByRole('dialog', { name: 'Before you send' });
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await notice.getByRole('button', { name: 'I understand' }).click();
  await expect.poll(async () => page.evaluate(() => {
    try {
      return (JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as { privacyNoticeAcknowledged?: boolean }).privacyNoticeAcknowledged === true;
    } catch {
      return false;
    }
  })).toBe(true);
}

async function gotoManor(page: Page) {
  await page.addInitScript(() => localStorage.setItem('manor.tourDone', '1'));
  await page.goto('/');
  await waitForManorReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await openParentTools(page);
}

/**
 * The e2e suite shares one server + one SQLite file across specs, so this
 * spec starts (and ends) with an empty chat history: persisted fences and
 * suggestion cards from earlier tests would otherwise duplicate controls in
 * later tests (strict-mode selector violations in smoke.spec.ts).
 */
async function resetChatHistory(page: Page) {
  const state = await (await page.request.get('/api/manor')).json() as Record<string, unknown>;
  state.chatHistory = [];
  const res = await page.request.put('/api/manor', { data: state });
  expect(res.ok(), `PUT /api/manor -> ${res.status()}`).toBeTruthy();
}

async function mockAgent(page: Page, openGoal: string, doneBody: Record<string, unknown>) {
  await page.route('**/api/agent', async (route) => {
    const body = route.request().postDataJSON() as { goal: string };
    const event = body.goal === openGoal
      ? `event: interrupt\ndata: ${JSON.stringify({ threadId: `test-${openGoal.replace(/\s+/g, '-')}-thread`, payload: { kind: 'review', title: 'Test pause' } })}\n\n`
      : `event: done\ndata: ${JSON.stringify(doneBody)}\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: event });
  });
}

async function openChat(page: Page, openGoal: string) {
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill(openGoal);
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  const composer = page.getByPlaceholder(/Ask .* a question/);
  await expect(composer).toBeVisible();
  // The send controls stay disabled until the 300 ms duplicate-submit lock is
  // released after an interrupt; don't race the lock and silently drop input.
  await expect(composer).toBeEnabled();
}

async function sendChat(page: Page, message: string) {
  await page.getByPlaceholder(/Ask .* a question/).fill(message);
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
}

test('local SVG upload renders inert, exports, and survives reload', async ({ page }) => {
  await resetChatHistory(page);
  await mockAgent(page, 'Open svg chat', { finalResponse: 'Svg ready.', steps: [], visitedRooms: [], suggestedTasks: [] });
  await gotoManor(page);
  await openChat(page, 'Open svg chat');

  const hostile = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60" onload="window.__pwned=1"><script>window.__pwned=1</script><rect width="100" height="40" fill="#6e8a64"/></svg>';
  await page.setInputFiles('input[aria-label="Attach a picture, drawing, or diagram"]', {
    name: 'hostile.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(hostile),
  });
  await expect(page.getByText('Scripts and embedded HTML are not allowed in SVG.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();

  const clean = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 60"><rect width="150" height="50" rx="6" fill="#6e8a64"/><text x="12" y="32" fill="#ffffff" font-size="14">SVG upload works</text></svg>';
  await page.setInputFiles('input[aria-label="Attach a picture, drawing, or diagram"]', {
    name: 'diagram.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(clean),
  });
  const image = page.getByRole('img', { name: 'Rendered SVG diagram' });
  await expect(image).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const rendered = await image.evaluate(async (el) => fetch((el as HTMLImageElement).src).then((r) => r.text()));
  expect(rendered).toContain('SVG upload works');
  expect(rendered).not.toMatch(/<script|onload=|onclick=/i);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();

  const [svgDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download SVG' }).click(),
  ]);
  expect(svgDownload.suggestedFilename()).toBe('manor-diagram.svg');
  const [pngDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(pngDownload.suggestedFilename()).toBe('manor-diagram.png');
  const pngPath = await pngDownload.path();
  expect(pngPath).not.toBeNull();
  const png = await import('node:fs/promises').then((fs) => fs.readFile(pngPath!));
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  await expect.poll(async () => {
    const state = await (await page.request.get('/api/manor')).json() as { chatHistory: { content: string }[] };
    return state.chatHistory.some((entry) => entry.content.includes('```svg') && entry.content.includes('SVG upload works'));
  }, { timeout: 20_000 }).toBe(true);

  await page.reload();
  await openParentTools(page);
  await openChat(page, 'Open svg chat');
  await expect(page.getByRole('img', { name: 'Rendered SVG diagram' })).toBeVisible({ timeout: 15_000 });
  await resetChatHistory(page);
});

test('xyflow edit mode rewrites the fence only after diff review and persists', async ({ page }) => {
  await resetChatHistory(page);
  const graphSource = JSON.stringify({
    nodes: [{ id: 'a', label: 'Alpha node' }, { id: 'b', label: 'Beta node' }],
    edges: [{ source: 'a', target: 'b' }],
  }, null, 2);
  const response = `Here is the graph:\n\`\`\`xyflow\n${graphSource}\n\`\`\`\nDone.`;
  await mockAgent(page, 'Open edit chat', { finalResponse: response, steps: [], visitedRooms: [], suggestedTasks: [] });
  await gotoManor(page);
  await openChat(page, 'Open edit chat');
  await sendChat(page, 'Show graph');
  await page.getByRole('button', { name: 'Show graph', exact: true }).first().click();
  await expect(page.getByRole('region', { name: /Interactive graph visualization/ })).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Edit graph', exact: true }).click();
  await expect(page.getByText('Edit graph — changes are reviewed below', { exact: false })).toBeVisible();

  // Cancel discards the local draft entirely.
  await page.getByLabel('Label for node a').fill('Should not persist');
  await expect(page.getByText('Rename node a', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Should not persist', { exact: false })).toHaveCount(0);

  // Diff review then explicit apply rewrites exactly the fence source.
  await page.getByRole('button', { name: 'Edit graph', exact: true }).click();
  await page.getByLabel('Label for node a').fill('Alpha edited');
  await expect(page.getByText('Rename node a: “Alpha node” → “Alpha edited”', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Show new source', exact: true }).click();
  await expect(page.getByText('"Alpha edited"', { exact: false })).toBeVisible();
  const [graphSvg] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download SVG', exact: true }).click(),
  ]);
  expect(graphSvg.suggestedFilename()).toBe('manor-diagram.svg');
  await page.getByRole('button', { name: 'Apply to chat', exact: true }).click();
  await expect(page.getByText('Alpha edited', { exact: false })).toBeVisible();
  await expect(page.getByText('Alpha node', { exact: false })).toHaveCount(0);

  await expect.poll(async () => {
    const state = await (await page.request.get('/api/manor')).json() as { chatHistory: { content: string }[] };
    return state.chatHistory.some((entry) => entry.content.includes('"Alpha edited"') && entry.content.includes('```xyflow'));
  }, { timeout: 20_000 }).toBe(true);

  await page.reload();
  await openParentTools(page);
  await openChat(page, 'Open edit chat');
  await expect(page.getByText('"Alpha edited"', { exact: false }).first()).toBeVisible();
  await resetChatHistory(page);
});

test('task/note update suggestions review before/after and apply once with receipts', async ({ page }) => {
  await resetChatHistory(page);
  const seed = await (await page.request.get('/api/manor')).json() as {
    rooms: { id: string; name: string; tasks: { id: string; title: string; priority: string; completed: boolean }[]; notes: { id: string; title: string; content: string; tags: string[]; pinned: boolean; updatedAt: string }[] }[];
  };
  const library = seed.rooms.find((room) => room.id === 'library')!;
  library.tasks.push({ id: 'e2e-update-task', title: 'E2E update target', priority: 'medium', completed: false });
  library.tasks.push({ id: 'e2e-ambiguous-1', title: 'E2E ambiguous', priority: 'low', completed: false });
  library.tasks.push({ id: 'e2e-ambiguous-2', title: 'E2E ambiguous', priority: 'high', completed: false });
  library.notes.push({ id: 'e2e-update-note', title: 'E2E update note', content: 'Old e2e content', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  expect((await page.request.put('/api/manor', { data: seed })).ok()).toBe(true);

  await mockAgent(page, 'Open update chat', {
    finalResponse: 'Review these edits.',
    steps: [],
    visitedRooms: [],
    suggestedTasks: [],
    suggestedTaskUpdates: [
      { roomId: 'library', title: 'E2E update target', newTitle: 'E2E update target v2', priority: 'high' },
      { roomId: 'library', title: 'E2E ambiguous', priority: 'low' },
      { roomId: 'library', title: 'E2E missing task', newTitle: 'nope' },
    ],
    suggestedNoteUpdates: [
      { roomId: 'library', title: 'E2E update note', content: 'New e2e content' },
    ],
  });
  await gotoManor(page);
  await openChat(page, 'Open update chat');
  await sendChat(page, 'Apply the edits');

  // Review cards: before → after, plus unavailable states.
  const taskCard = page.getByText('E2E update target v2', { exact: false }).first();
  await expect(taskCard).toBeVisible();
  await expect(page.getByText('Title: E2E update target → E2E update target v2')).toBeVisible();
  await expect(page.getByText('Priority: medium → high')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ambiguous target' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Target not found' })).toBeDisabled();
  await expect(page.getByText('Current content:', { exact: true })).toBeVisible();
  await expect(page.getByText('Old e2e content', { exact: true })).toBeVisible();
  await expect(page.getByText('New e2e content', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Apply update', exact: true }).first().click();
  await expect(page.getByRole('button', { name: /Applied/ }).first()).toBeDisabled();
  await page.getByRole('button', { name: 'Apply update', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Applied', exact: true })).toHaveCount(2);

  await expect.poll(async () => {
    const state = await (await page.request.get('/api/manor')).json() as {
      rooms: { id: string; tasks: { title: string; priority: string }[]; notes: { title: string; content: string }[] }[];
      chatHistory: { suggestedTaskUpdates?: { accepted?: boolean }[]; suggestedNoteUpdates?: { accepted?: boolean }[] }[];
    };
    const lib = state.rooms.find((room) => room.id === 'library')!;
    const updated = lib.tasks.find((task) => task.title === 'E2E update target v2');
    const note = lib.notes.find((entry) => entry.title === 'E2E update note');
    const message = state.chatHistory.find((entry) => (entry.suggestedTaskUpdates?.length ?? 0) > 0);
    // Only the applicable cards (index 0 of each list) were applied; the
    // ambiguous/missing cards stay unaccepted by design.
    return updated?.priority === 'high'
      && note?.content === 'New e2e content'
      && message?.suggestedTaskUpdates?.[0]?.accepted === true
      && message?.suggestedNoteUpdates?.[0]?.accepted === true;
  }, { timeout: 20_000 }).toBe(true);

  await page.reload();
  await openParentTools(page);
  await openChat(page, 'Open update chat');
  await expect(page.getByRole('button', { name: 'Applied', exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Ambiguous target' })).toBeDisabled();
  await resetChatHistory(page);
});

test('Mermaid diagrams render on demand and export a sanitized SVG download', async ({ page }) => {
  await resetChatHistory(page);
  const source = 'flowchart TD\n  A[Start here] --> B[Next step]';
  const response = `Diagram:\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`;
  await mockAgent(page, 'Open mermaid svg chat', { finalResponse: response, steps: [], visitedRooms: [], suggestedTasks: [] });
  await gotoManor(page);
  await openChat(page, 'Open mermaid svg chat');
  await sendChat(page, 'Show a diagram');
  await page.getByRole('button', { name: 'Render diagram', exact: true }).click();
  const image = page.getByRole('img', { name: 'Rendered Mermaid flowchart' });
  await expect(image).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download SVG', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('manor-diagram.svg');
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const svg = await import('node:fs/promises').then((fs) => fs.readFile(filePath!, 'utf8'));
  expect(svg).toContain('<svg');
  expect(svg).not.toMatch(/<script|<foreignObject|\son\w+=|(?:xlink:)?href=/i);
  await resetChatHistory(page);
});

test('cleanup: chat history is empty for later specs', async ({ page }) => {
  await resetChatHistory(page);
});
