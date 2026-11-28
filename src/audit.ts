import { readFileSync, writeFileSync } from 'node:fs';
import { CdpConnection, findMainTarget } from './cdp.ts';

const args = process.argv.slice(2);

const getArg = (name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const port = Number(getArg('--port') ?? 9333);
const expression = getArg('--expr');
const expressionFile = getArg('--expr-file');
const clickText = getArg('--click');
const pointerClickText = getArg('--pointer-click');
const shotPath = getArg('--shot');
const scope = getArg('--scope');

const connect = async (): Promise<{ cdp: CdpConnection; url: string }> => {
  const target = await findMainTarget(port);
  if (!target) throw new Error(`no main target on port ${port}`);
  return { cdp: await CdpConnection.connect(target.webSocketDebuggerUrl), url: target.url };
};

const evaluate = async (source: string): Promise<any> => {
  const { cdp } = await connect();
  try {
    const result = await cdp.send('Runtime.evaluate', {
      expression: source,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.text ?? 'page exception');
    }
    return result?.result?.value;
  } finally {
    cdp.close();
  }
};

const dumpSource = `(() => {
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const nodes = [...document.querySelectorAll('button,a,[role="button"],[role="menuitem"],[role="tab"],input,textarea,[data-testid]')]
    .filter(visible)
    .map((el) => ({
      tag: el.tagName.toLowerCase(),
      text: (el.innerText || '').trim().slice(0, 160),
      aria: el.getAttribute('aria-label'),
      testid: el.getAttribute('data-testid'),
      placeholder: el.getAttribute('placeholder'),
      role: el.getAttribute('role'),
    }))
    .filter((item) => item.text || item.aria || item.placeholder || item.testid);
  const seen = new Set();
  return nodes.filter((item) => {
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
})()`;

const clickSource = (text: string): string => `(() => {
  const wanted = ${JSON.stringify(text)};
  const nodes = [...document.querySelectorAll('button,a,[role="button"],[role="menuitem"],[role="tab"],[data-testid]')];
  const el = nodes.find((node) => {
    const label = (node.innerText || '').trim();
    const aria = (node.getAttribute('aria-label') || '').trim();
    return label === wanted || aria === wanted;
  });
  if (!el) return { ok: false, wanted };
  el.click();
  return { ok: true, tag: el.tagName.toLowerCase(), text: (el.innerText || '').trim(), aria: el.getAttribute('aria-label') };
})()`;

const main = async (): Promise<void> => {
  if (expression || expressionFile) {
    const source = expression ?? readFileSync(expressionFile!, 'utf8');
    console.log(JSON.stringify(await evaluate(source), null, 2));
    return;
  }

  if (clickText) {
    console.log(JSON.stringify(await evaluate(clickSource(clickText)), null, 2));
    return;
  }

  if (pointerClickText) {
    const point = await evaluate(`(() => {
      const wanted = ${JSON.stringify(pointerClickText)};
      const nodes = [...document.querySelectorAll('button,a,[role="button"],[role="menuitem"],[role="tab"],[data-testid]')];
      const el = nodes.find((node) => {
        const label = (node.innerText || '').trim();
        const aria = (node.getAttribute('aria-label') || '').trim();
        return label === wanted || aria === wanted || label.includes(wanted) || aria.includes(wanted);
      });
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, text: (el.innerText || '').trim(), aria: el.getAttribute('aria-label') };
    })()`);
    if (!point) {
      console.error('pointer target not found');
      process.exit(1);
    }
    const { cdp } = await connect();
    try {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      console.log(JSON.stringify(point, null, 2));
    } finally {
      cdp.close();
    }
    return;
  }

  if (args.includes('--dump')) {
    console.log(JSON.stringify(await evaluate(dumpSource), null, 2));
    return;
  }

  if (args.includes('--report')) {
    const call = scope
      ? `window.__copilotZh?.report?.(${JSON.stringify(scope)})`
      : 'window.__copilotZh?.report?.()';
    const raw = await evaluate(`JSON.stringify(${call} ?? null)`);
    console.log(typeof raw === 'string' ? JSON.stringify(JSON.parse(raw), null, 2) : 'null');
    return;
  }

  if (args.includes('--reload')) {
    const { cdp } = await connect();
    try {
      await cdp.send('Page.reload', { ignoreCache: false });
      console.log('reload');
    } finally {
      cdp.close();
    }
    return;
  }

  if (args.includes('--escape')) {
    const { cdp } = await connect();
    try {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      console.log('escape');
    } finally {
      cdp.close();
    }
    return;
  }

  if (shotPath) {
    const { cdp } = await connect();
    try {
      const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(shotPath, Buffer.from(result.data, 'base64'));
      console.log(shotPath);
    } finally {
      cdp.close();
    }
    return;
  }

  console.error('usage: node src/audit.ts [--port 9333] [--dump|--report|--click TEXT|--expr JS|--expr-file FILE|--shot FILE]');
  process.exit(1);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});