import { expect, type Page } from '@playwright/test';
import { E2E_MANOR_TOKEN } from './test-config';

export async function waitForSessionReady(page: Page) {
  await expect(page.getByTestId('manor-app')).toHaveAttribute(
    'data-session-ready',
    'true',
    { timeout: 45_000 },
  );
}

export async function waitForAdultHydrated(page: Page) {
  await expect(page.getByTestId('manor-app')).toHaveAttribute(
    'data-db-hydrated',
    'true',
    { timeout: 45_000 },
  );
}

/** Some adult specs seed the API before their first page navigation. */
export async function loginAdultApi(page: Page) {
  const response = await page.request.post('/api/parent/session', {
    data: { token: E2E_MANOR_TOKEN },
  });
  expect(response.ok(), `POST /api/parent/session -> ${response.status()}`).toBeTruthy();
}

export async function solveParentGate(page: Page, tryWrongToken = false) {
  const dialog = page.getByRole('dialog', { name: 'Parent check' });
  await expect(dialog).toBeVisible();
  const input = dialog.getByLabel('Manor API token');
  const submit = dialog.getByRole('button', { name: 'Unlock grown-up tools' });
  if (tryWrongToken) {
    await input.fill('definitely-not-the-manor-token');
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('Parent token was not accepted.');
  }
  await input.fill(E2E_MANOR_TOKEN);
  await submit.click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
}

export async function openParentTools(page: Page) {
  await waitForSessionReady(page);
  const app = page.getByTestId('manor-app');
  const nav = page.getByRole('navigation', { name: 'Manor controls' });
  if (!(await nav.isVisible().catch(() => false))) {
    const needsToken = await app.getAttribute('data-adult-authenticated') !== 'true';
    await page.getByRole('banner', { name: 'Child navigation and sound controls' })
      .getByRole('button', { name: 'Open parent check' })
      .click();
    if (needsToken) await solveParentGate(page);
  }
  await expect(nav).toBeVisible({ timeout: 15_000 });
  await waitForAdultHydrated(page);
}

export async function gotoManor(page: Page) {
  await page.addInitScript(() => localStorage.setItem('manor.tourDone', '1'));
  await page.goto('/');
  await waitForSessionReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await openParentTools(page);
}

export async function acknowledgeFirstSend(page: Page) {
  const preferences = await page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as {
        privacyNoticeAcknowledged?: boolean;
      };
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
      return (JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as {
        privacyNoticeAcknowledged?: boolean;
      }).privacyNoticeAcknowledged === true;
    } catch {
      return false;
    }
  })).toBe(true);
}
