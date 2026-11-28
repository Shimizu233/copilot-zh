import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CdpConnection, findMainTarget } from './cdp.ts';

const args = process.argv.slice(2);
const getArg = (name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const port = Number(getArg('--port') ?? 9333);
const outPath = getArg('--out') ?? path.join(tmpdir(), 'copilot-zh-crawl.json');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const evaluate = async (source: string): Promise<any> => {
  const target = await findMainTarget(port);
  if (!target) throw new Error(`no main target on port ${port}`);
  const cdp = await CdpConnection.connect(target.webSocketDebuggerUrl);
  try {
    const result = await cdp.send('Runtime.evaluate', {
      expression: source,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text ?? 'page exception');
    return result?.result?.value;
  } finally {
    cdp.close();
  }
};

const pressEscape = async (): Promise<void> => {
  const target = await findMainTarget(port);
  if (!target) return;
  const cdp = await CdpConnection.connect(target.webSocketDebuggerUrl);
  try {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  } finally {
    cdp.close();
  }
};

const click = (text: string): Promise<any> =>
  evaluate(`(() => {
    const wanted = ${JSON.stringify(text)};
    const nodes = [...document.querySelectorAll('button,a,[role="button"],[role="menuitem"],[role="tab"],[data-testid]')];
    const el = nodes.find((node) => {
      const label = (node.innerText || '').trim();
      const aria = (node.getAttribute('aria-label') || '').trim();
      return label === wanted || aria === wanted;
    });
    if (!el) return { ok: false, wanted };
    el.click();
    return { ok: true, text: (el.innerText || '').trim(), aria: el.getAttribute('aria-label') };
  })()`);

const report = async (): Promise<any> => {
  const raw = await evaluate('JSON.stringify(window.__copilotZh?.report?.() ?? null)');
  return typeof raw === 'string' ? JSON.parse(raw) : null;
};

const closeOverlay = async (): Promise<void> => {
  await evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog) {
      const button = [...dialog.querySelectorAll('button')].find((b) => /^(close|关闭)$/i.test((b.getAttribute('aria-label') || '').trim()));
      if (button) { button.click(); return true; }
    }
    return false;
  })()`);
  await pressEscape();
  await sleep(300);
};

const sidebar = [
  ['home', '新建'],
  ['pull-requests', '拉取请求'],
  ['issues', '议题'],
  ['automations', '自动化'],
  ['customize', '自定义'],
  ['projects', '项目'],
  ['sessions', '会话'],
];

const main = async (): Promise<void> => {
  const results: Array<Record<string, unknown>> = [];

  for (const [name, label] of sidebar) {
    await closeOverlay();
    const clicked = await click(label);
    await sleep(900);
    const data = await report();
    results.push({ scenario: `page:${name}`, clicked, report: data });
    console.log(`[crawl] ${name}: ${data?.stats?.untranslated ?? '?'} untranslated`);
  }

  // 搜索/命令面板
  await closeOverlay();
  const search = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').startsWith('Search,'));
    if (!button) return { ok: false };
    button.click();
    return { ok: true };
  })()`);
  await sleep(700);
  results.push({ scenario: 'overlay:search', clicked: search, report: await report() });
  console.log('[crawl] search opened');
  await pressEscape();
  await sleep(300);

  // 用户菜单
  const userMenu = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((b) => /open user menu/i.test(b.getAttribute('aria-label') || ''));
    if (!button) return { ok: false };
    button.click();
    return { ok: true };
  })()`);
  await sleep(600);
  results.push({ scenario: 'overlay:user-menu', clicked: userMenu, report: await report() });
  console.log('[crawl] user menu opened');
  await pressEscape();
  await sleep(300);

  writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2), 'utf8');
  console.log(`[crawl] wrote ${outPath}`);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});