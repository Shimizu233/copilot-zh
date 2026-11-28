import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CdpConnection, findMainTarget } from './cdp.ts';

const PAGE_SCRIPT = new URL('./page/translator.ts', import.meta.url);
const DICT_FILE = new URL('../dict/zh-CN.json', import.meta.url);

type InjectorOptions = {
  port: number;
  appPid?: number;
  heartbeatMs?: number;
  auditPath?: string;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isAlive = (pid?: number): boolean => {
  if (!pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const buildSource = (): string => {
  const raw = readFileSync(PAGE_SCRIPT, 'utf8');
  const js = stripTypeScriptTypes(raw, { mode: 'strip' });
  const dict = JSON.parse(readFileSync(DICT_FILE, 'utf8'));
  const body = `window.__COPILOT_ZH_DICT__ = ${JSON.stringify(dict)};\n${js}`;
  const build = createHash('sha1').update(body).digest('hex').slice(0, 12);
  return `window.__COPILOT_ZH_BUILD__ = ${JSON.stringify(build)};\n${body}`;
};

export async function runInjector(options: InjectorOptions): Promise<void> {
  const heartbeatMs = options.heartbeatMs ?? 2500;
  const auditPath = options.auditPath ?? path.join(tmpdir(), 'copilot-zh-audit.json');
  const source = buildSource();
  let connection: CdpConnection | null = null;
  let currentTargetId: string | null = null;
  let lastStats = '';

  const closeConnection = (): void => {
    try {
      connection?.close();
    } catch {
      // ignore
    }
    connection = null;
    currentTargetId = null;
  };

  const attach = async (target: { id: string; url: string; webSocketDebuggerUrl: string }): Promise<void> => {
    closeConnection();
    connection = await CdpConnection.connect(target.webSocketDebuggerUrl);
    await connection.send('Page.enable');
    await connection.send('Runtime.enable');
    // Keep this CDP session open for the lifetime of the target: the registered
    // document-start script is session-scoped and must survive SPA reloads.
    await connection.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await connection.send('Runtime.evaluate', {
      expression: source,
      awaitPromise: true,
      returnByValue: true,
    });
    currentTargetId = target.id;
    lastStats = '';
    console.log(`[copilot-zh] injected ${target.url}`);
  };

  const readReport = async (): Promise<any | null> => {
    if (!connection) return null;
    const result = await connection.send('Runtime.evaluate', {
      expression: 'JSON.stringify(window.__copilotZh?.report?.() ?? null)',
      awaitPromise: true,
      returnByValue: true,
    });
    const value = result?.result?.value;
    if (typeof value !== 'string' || value === 'null') return null;
    return JSON.parse(value);
  };

  while (isAlive(options.appPid)) {
    try {
      const target = await findMainTarget(options.port);
      if (!target) {
        await sleep(500);
        continue;
      }

      if (!connection || target.id !== currentTargetId) {
        await attach(target);
      }

      const report = await readReport();
      if (!report) {
        if (connection) {
          await connection.send('Runtime.evaluate', {
            expression: source,
            awaitPromise: true,
            returnByValue: true,
          });
        }
      } else {
        const stats = JSON.stringify(report.stats ?? {});
        if (stats !== lastStats) {
          console.log(`[copilot-zh] ${stats}`);
          lastStats = stats;
        }
        writeFileSync(auditPath, JSON.stringify(report, null, 2), 'utf8');
      }
    } catch (error) {
      closeConnection();
      console.error(`[copilot-zh] ${(error as Error).message}`);
    }

    await sleep(heartbeatMs);
  }

  closeConnection();
  console.log('[copilot-zh] app exited');
}

const isMain =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const portIndex = process.argv.indexOf('--port');
  const pidIndex = process.argv.indexOf('--pid');
  const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 9222;
  const pid = pidIndex >= 0 ? Number(process.argv[pidIndex + 1]) : undefined;

  if (!Number.isFinite(port) || port <= 0) {
    console.error('usage: node src/injector.ts [--port 9222] [--pid 1234]');
    process.exit(1);
  }

  process.on('SIGINT', () => process.exit(0));
  runInjector({ port, appPid: pid }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}