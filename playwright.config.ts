import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

import { chromium, defineConfig, devices } from '@playwright/test';
// Registry-hosted chromium used only when Playwright's own browser is not
// installed (the sandbox blocks Playwright's CDN; npm stays reachable).
import sparticuz from '@sparticuz/chromium';

const PORT = 3100;
const E2E_DB = '/tmp/f14-e2e-manor.db';

// Fresh database every run so default data + assertions are deterministic.
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(`${E2E_DB}${suffix}`, { force: true });
}

/**
 * Resolve a chromium executable:
 * 1. `PLAYWRIGHT_EXECUTABLE_PATH` override;
 * 2. Playwright's own installed browser (CI after `playwright install`);
 * 3. extract @sparticuz/chromium (npm-hosted) + its AL2023 libs to /tmp.
 * Returns `undefined` to use Playwright's default resolution.
 */
function resolveExecutable(): { path?: string; args?: string[] } {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    return { path: process.env.PLAYWRIGHT_EXECUTABLE_PATH, args: sparticuz.args };
  }
  try {
    const bundled = chromium.executablePath();
    if (bundled && fs.existsSync(bundled)) return {};
  } catch {
    // fall through to the sparticuz fallback
  }
  const pkgDir = path.resolve('node_modules/@sparticuz/chromium');
  if (!fs.existsSync(pkgDir)) return {};
  const exe = '/tmp/chromium';
  const libDir = '/tmp/al2023libs/lib';
  if (!fs.existsSync(path.join(libDir, 'libnss3.so'))) {
    const br = fs.readFileSync(path.join(pkgDir, 'bin/al2023.tar.br'));
    fs.writeFileSync('/tmp/al2023.tar', zlib.brotliDecompressSync(br));
    fs.mkdirSync('/tmp/al2023libs', { recursive: true });
    execFileSync('tar', ['-xf', '/tmp/al2023.tar', '-C', '/tmp/al2023libs']);
  }
  if (!fs.existsSync(exe)) {
    const br = fs.readFileSync(path.join(pkgDir, 'bin/chromium.br'));
    fs.writeFileSync(exe, zlib.brotliDecompressSync(br));
    fs.chmodSync(exe, 0o755);
  }
  // SwiftShader libs (WebGL) live next to the executable.
  for (const lib of ['swiftshader.tar.br', 'fonts.tar.br']) {
    const tarPath = `/tmp/${lib.replace('.br', '')}`;
    if (!fs.existsSync(tarPath)) {
      const br = fs.readFileSync(path.join(pkgDir, 'bin', lib));
      fs.writeFileSync(tarPath, zlib.brotliDecompressSync(br));
      execFileSync('tar', ['-xf', tarPath, '-C', '/tmp']);
    }
  }
  process.env.LD_LIBRARY_PATH = [libDir, process.env.LD_LIBRARY_PATH]
    .filter(Boolean)
    .join(':');
  return { path: exe, args: sparticuz.args };
}

const localChromium = resolveExecutable();

export default defineConfig({
  testDir: './tests/e2e',
  // The suite shares one server + one SQLite file: keep it deterministic.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    launchOptions: localChromium.path
      ? { executablePath: localChromium.path, args: localChromium.args }
      : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx next build && rm -rf .next/standalone/.next/static && mkdir -p .next/standalone/.next/static && cp -a .next/static/. .next/standalone/.next/static/ && HOSTNAME=127.0.0.1 PORT=${PORT} node .next/standalone/server.js`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      DATABASE_URL: `file:${E2E_DB}`,
      NEXT_TELEMETRY_DISABLED: '1',
      // F-04 fail-closed auth has no browser token wiring; this is the
      // documented local opt-out (.env.example) for the test deployment.
      ALLOW_LOCAL_NO_AUTH: 'true',
    },
  },
});
