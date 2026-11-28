import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { findMainTarget } from './cdp.ts';
import { runInjector } from './injector.ts';

const APP_PATH =
  process.env.COPILOT_APP ??
  path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'GitHub Copilot', 'github.exe');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isAppRunning = (): boolean => {
  try {
    const output = execFileSync(
      'tasklist',
      ['/FI', 'IMAGENAME eq github.exe', '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', windowsHide: true },
    );
    return output.toLowerCase().includes('github.exe');
  } catch {
    return false;
  }
};

const getFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('failed to allocate a local port'));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });

const waitForMainTarget = async (port: number, timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const target = await findMainTarget(port);
      if (target) return target;
    } catch {
      // CDP endpoint is not ready yet
    }
    await sleep(300);
  }
  throw new Error(`timed out waiting for http://tauri.localhost (CDP port ${port})`);
};

const main = async (): Promise<void> => {
  if (!existsSync(APP_PATH)) {
    console.error(`[copilot-zh] app not found: ${APP_PATH}`);
    process.exit(1);
  }
  if (isAppRunning()) {
    console.error('[copilot-zh] GitHub Copilot is already running. Exit it from the tray first.');
    process.exit(1);
  }

  const port = await getFreePort();
  const env: Record<string, string | undefined> = { ...process.env };
  const extra = `--remote-debugging-port=${port} --remote-allow-origins=http://127.0.0.1:${port}`;
  env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = [
    env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS,
    extra,
  ]
    .filter(Boolean)
    .join(' ');

  console.log(`[copilot-zh] starting ${APP_PATH}`);
  console.log(`[copilot-zh] CDP port ${port}`);

  const child = spawn(APP_PATH, [], {
    env,
    stdio: 'ignore',
    windowsHide: false,
  });

  if (!child.pid) {
    console.error('[copilot-zh] failed to start the app');
    process.exit(1);
  }

  const stop = () => {
    try {
      child.kill();
    } catch {
      // ignore
    }
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    const target = await waitForMainTarget(port, 30000);
    console.log(`[copilot-zh] target ${target.url}`);
    await runInjector({ port, appPid: child.pid });
  } catch (error) {
    console.error(`[copilot-zh] ${(error as Error).message}`);
    try {
      child.kill();
    } catch {
      // ignore
    }
    process.exit(1);
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});