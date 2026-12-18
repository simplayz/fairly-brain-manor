import { expect, test } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { createServer } from 'node:net';
import path from 'node:path';
import { E2E_MANOR_TOKEN } from './test-config';

// Separate server and database: the regular webServer stays alive throughout.
test('room and furniture edits survive a server process restart', async () => {
  test.setTimeout(90_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-restart-'));
  const port = await new Promise<number>((resolve, reject) => {
    const listener = createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const address = listener.address();
      if (!address || typeof address === 'string') {
        listener.close();
        reject(new Error('Unable to allocate test port'));
        return;
      }
      listener.close(() => resolve(address.port));
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const authHeaders = { authorization: `Bearer ${E2E_MANOR_TOKEN}` };
  let server: ChildProcess | undefined;
  const start = async () => {
    const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
      env: { ...process.env, DATABASE_URL: `file:${path.join(dir, 'manor.db')}`, MANOR_API_TOKEN: E2E_MANOR_TOKEN, NEXT_TELEMETRY_DISABLED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server = child;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Restart test server did not start')), 30_000);
      const onOutput = (data: Buffer) => {
        if (data.toString().includes('Ready in')) {
          clearTimeout(timer);
          resolve();
        }
      };
      child.stdout?.on('data', onOutput);
      child.stderr?.on('data', onOutput);
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Test server exited early: ${code}`)); });
    });
  };
  const stop = async () => {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const child = server;
    await new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
      child.kill('SIGTERM');
    });
    server = undefined;
  };
  try {
    await start();
    const initialResponse = await fetch(`${base}/api/manor`, { headers: authHeaders });
    expect(initialResponse.ok).toBe(true);
    const state = await initialResponse.json();
    const room = state.rooms.find((r: { id: string }) => r.id === 'observatory');
    const item = state.items.find((i: { roomId: string }) => i.roomId === 'observatory');
    expect(room).toBeTruthy();
    expect(item).toBeTruthy();
    room.name = 'Restart Observatory';
    item.label = 'Restart chair';
    item.x = 1.35;
    item.rotationY = 0.8;
    item.scale = 1.3;
    const save = await fetch(`${base}/api/manor`, {
      method: 'PUT', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify(state),
    });
    expect(save.ok).toBe(true);
    await stop();
    await start();
    const reloaded = await (await fetch(`${base}/api/manor`, { headers: authHeaders })).json();
    expect(reloaded.rooms.find((r: { id: string }) => r.id === room.id)).toMatchObject({ name: room.name, hidden: true });
    expect(reloaded.items.find((i: { id: string }) => i.id === item.id)).toMatchObject({
      label: item.label, roomId: room.id, x: 1.35, rotationY: 0.8, scale: 1.3,
    });
  } finally {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
