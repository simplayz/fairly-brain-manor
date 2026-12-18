/** Non-production credential shared only by the local Playwright deployment. */
export const E2E_MANOR_TOKEN =
  process.env.E2E_MANOR_API_TOKEN || 'local-playwright-manor-token';
