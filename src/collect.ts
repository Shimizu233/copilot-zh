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
const outPath = getArg('--out') ?? path.join(tmpdir(), 'copilot-zh-collect.json');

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

const report = async (scope?: string): Promise<any> => {
  const call = scope ? `window.__copilotZh?.report?.(${JSON.stringify(scope)})` : 'window.__copilotZh?.report?.()';
  const raw = await evaluate(`JSON.stringify(${call} ?? null)`);
  return typeof raw === 'string' ? JSON.parse(raw) : null;
};

const ensureSettingsOpen = async (): Promise<void> => {
  const state = await evaluate(`(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')];
    const settings = dialogs.find((d) => /(^|\\n)(常规|General)(\\n|$)/.test(d.innerText || '') || d.querySelector('[data-testid*="settings"]'));
    if (settings) return { open: true };
    const button = [...document.querySelectorAll('button')].find((b) => /^(Settings|设置)[,，]/.test((b.getAttribute('aria-label') || '')));
    if (button) { button.click(); return { open: false, clicked: true }; }
    return { open: false, clicked: false };
  })()`);
  if (!state?.open) await sleep(700);
};

const closeSettings = async (): Promise<void> => {
  await evaluate(`(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')];
    const dialog = dialogs.find((d) => /(^|\\n)(常规|General)(\\n|$)/.test(d.innerText || '') || d.querySelector('[data-testid*="settings"]'));
    if (!dialog) return false;
    const button = [...dialog.querySelectorAll('button')].find((b) => /^(close|关闭)$/i.test((b.getAttribute('aria-label') || '').trim()));
    if (button) { button.click(); return true; }
    return false;
  })()`);
  await sleep(500);
};

const settingsCategories = [
  '常规',
  '账户',
  '会话',
  '主题',
  '无障碍',
  '语音听写',
  '计算机使用',
  '模型提供商',
  '实验性功能',
  '环境',
];

const activateCategory = (label: string): Promise<any> =>
  evaluate(`(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')];
    const dialog = dialogs.find((d) => /(^|\\n)(常规|General)(\\n|$)/.test(d.innerText || '') || d.querySelector('[data-testid*="settings"]'));
    if (!dialog) return { ok: false, reason: 'no-settings' };
    const button = [...dialog.querySelectorAll('li button')].find((b) => (b.innerText || '').trim().startsWith(${JSON.stringify(label)}));
    if (!button) return { ok: false, reason: 'no-button' };
    button.click();
    return { ok: true, text: (button.innerText || '').trim() };
  })()`);

const scroller = (action: 'info' | 'top' | 'bottom' | 'scroll', value = 0): Promise<any> =>
  evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const sections = [...dialog.querySelectorAll('section')].filter((s) => s.scrollHeight > s.clientHeight + 20);
    const section = sections.sort((a, b) => b.clientHeight - a.clientHeight)[0];
    if (!section) return null;
    if (${JSON.stringify(action)} === 'info') {
      section.scrollTop = 0;
      return { clientHeight: section.clientHeight, scrollHeight: section.scrollHeight };
    }
    if (${JSON.stringify(action)} === 'top') { section.scrollTop = 0; return section.scrollTop; }
    if (${JSON.stringify(action)} === 'bottom') { section.scrollTop = section.scrollHeight; return section.scrollTop; }
    section.scrollTop = ${value};
    section.dispatchEvent(new Event('scroll', { bubbles: true }));
    return section.scrollTop;
  })()`);

const collectCurrent = async (): Promise<any> => {
  const info = await scroller('info');
  const texts = new Map<string, number>();
  const attrs = new Map<string, number>();
  if (!info) {
    const data = await report('[role="dialog"]');
    for (const item of data?.runtime ?? []) texts.set(item.text, 1);
    for (const item of data?.runtimeAttrs ?? []) attrs.set(`${item.name}\t${item.text}`, 1);
    return { runtime: [...texts.keys()], runtimeAttrs: [...attrs.keys()] };
  }
  const max = Math.max(0, info.scrollHeight - info.clientHeight);
  const step = Math.max(200, Math.floor(info.clientHeight * 0.8));
  for (let pos = 0; pos <= max + step; pos += step) {
    await scroller('scroll', Math.min(pos, max));
    await sleep(180);
    const data = await report('[role="dialog"]');
    for (const item of data?.runtime ?? []) texts.set(item.text, (texts.get(item.text) ?? 0) + 1);
    for (const item of data?.runtimeAttrs ?? []) attrs.set(`${item.name}\t${item.text}`, 1);
    if (pos >= max) break;
  }
  return { runtime: [...texts.keys()], runtimeAttrs: [...attrs.keys()] };
};

const main = async (): Promise<void> => {
  await ensureSettingsOpen();
  const results: Array<Record<string, unknown>> = [];

  for (const category of settingsCategories) {
    const clicked = await activateCategory(category);
    await sleep(900);
    const current = await collectCurrent();
    results.push({ scenario: `settings:${category}`, clicked, ...current });
    console.log(
      `[collect] ${category}: ${current.runtime.length} untranslated, ${current.runtimeAttrs.length} attrs`,
    );
  }

  const repoLabels = await evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return [];
    const known = ${JSON.stringify(settingsCategories)};
    return [...dialog.querySelectorAll('li button')]
      .map((b) => (b.innerText || '').trim())
      .filter((text) => text && !known.includes(text) && text !== '新建项目');
  })()`);
  for (const repo of Array.isArray(repoLabels) ? repoLabels : []) {
    const clicked = await evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const button = [...dialog.querySelectorAll('li button')].find((b) => (b.innerText || '').trim() === ${JSON.stringify(repo)});
      if (!button) return { ok: false };
      button.click();
      return { ok: true, text: (button.innerText || '').trim() };
    })()`);
    await sleep(900);
    const current = await collectCurrent();
    results.push({ scenario: `settings:repo:${repo}`, clicked, ...current });
    console.log(`[collect] repo ${repo}: ${current.runtime.length} untranslated, ${current.runtimeAttrs.length} attrs`);
  }

  await closeSettings();
  writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2), 'utf8');
  console.log(`[collect] wrote ${outPath}`);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});