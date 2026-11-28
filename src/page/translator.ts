(() => {
  const w = window as any;
  const VERSION = '0.1.1';
  const BUILD = w.__COPILOT_ZH_BUILD__ ?? 'dev';

  if (w.__copilotZh?.build === BUILD) return;
  if (w.__copilotZh) {
    try {
      w.__copilotZh.restore?.();
    } catch {
      // ignore
    }
  }

  const dict = w.__COPILOT_ZH_DICT__;
  if (!dict) return;

  const texts: Record<string, string> = dict.texts ?? {};
  const patterns: Array<{ pattern: string; replacement: string; flags?: string }> =
    dict.patterns ?? [];
  const attrs: Record<string, Record<string, string>> = dict.attrs ?? {};
  const attrPatterns: Record<string, Array<[string, string]>> = dict.attrPatterns ?? {};
  const selectorTexts: Record<string, Record<string, string>> = dict.selectorTexts ?? {};
  const wholeTexts: Record<string, string> = dict.wholeTexts ?? {};

  const GUARD_ID = 'copilot-zh-guard';
  const OVERLAY_ID = 'copilot-zh-loading';
  const initialReadyState = document.readyState;
  let startup = initialReadyState === 'loading';
  let revealed = !startup;
  let revealScheduled = false;
  let guardInstalls = 0;
  let prewarmed = false;

  const installGuard = (): void => {
    guardInstalls++;
    let style = document.getElementById(GUARD_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = GUARD_ID;
      style.textContent = [
        '#root { visibility: hidden !important; }',
        '#startup-loader { display: none !important; }',
      ].join('\n');
      (document.head ?? document.documentElement).appendChild(style);
    }

    if (!document.getElementById(OVERLAY_ID)) {
      const overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.setAttribute('aria-live', 'polite');
      overlay.textContent = '正在载入中文界面…';
      overlay.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:2147483647',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'background:#0d1117',
        'color:#c9d1d9',
        'font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
        'letter-spacing:0.02em',
        'user-select:none',
      ].join(';');
      (document.body ?? document.documentElement).appendChild(overlay);
    }

    setTimeout(() => {
      if (startup) reveal();
    }, 6000);
  };

  function prewarm(): void {
    if (prewarmed) return;
    prewarmed = true;
    const meta = document.querySelector('meta[name="copilot-router-preload"]');
    const paths = (meta?.getAttribute('content') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 400);
    if (paths.length === 0) return;

    const run = async (): Promise<void> => {
      for (const path of paths) {
        try {
          await fetch(path, { cache: 'force-cache' });
        } catch {
          // best-effort
        }
      }
    };

    const idle = (window as any).requestIdleCallback;
    if (typeof idle === 'function') idle(run, { timeout: 3000 });
    else setTimeout(run, 1500);
  }

  function reveal(): void {
    if (revealed) return;
    revealed = true;
    startup = false;
    document.getElementById(GUARD_ID)?.remove();
    document.getElementById(OVERLAY_ID)?.remove();
    prewarm();
  }

  const maybeReveal = (): void => {
    if (!startup || revealed || revealScheduled) return;
    const root = document.querySelector('#root');
    if (!root || root.children.length === 0) return;
    revealScheduled = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        revealScheduled = false;
        if (startup && root.children.length > 0) reveal();
      });
    });
  };

  if (startup) {
    installGuard();
    const guardOnReady = (): void => {
      if (startup) installGuard();
    };
    document.addEventListener('readystatechange', guardOnReady);
    document.addEventListener('DOMContentLoaded', guardOnReady, { once: true });
  }

  const DEFAULT_SKIP = [
    'pre',
    'code',
    'kbd',
    'samp',
    'textarea',
    'input',
    '[contenteditable="true"]',
    '[data-testid*="message-content"]',
    '[data-testid*="markdown"]',
    '[data-testid*="chat-message"]',
    '[data-testid*="user-message"]',
    '[data-testid*="assistant-message"]',
    '.markdown-body',
    '.cm-editor',
    '.xterm',
    '.monaco-editor',
  ];
  const SKIP = [...DEFAULT_SKIP, ...(dict.skipSelectors ?? [])].join(',');
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'data-tooltip-content'];

  const originals: Array<{ node: Text; value: string }> = [];
  const attrOriginals: Array<{ el: Element; name: string; value: string }> = [];
  const wholeOriginals: Array<{ el: Element; html: string }> = [];
  let seen: WeakSet<Node> = new WeakSet();
  let translatedCount = 0;
  let enabled = true;
  let observer: MutationObserver | undefined;

  const isSkipped = (el: Element | null): boolean => {
    if (!el) return true;
    if (el.closest(SKIP)) return true;
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select';
  };

  const looksLikeCode = (text: string): boolean => {
    if (text.length > 800) return true;
    if (/^https?:\/\//i.test(text)) return true;
    if (/^[\w./\\:-]+$/.test(text) && /[./\\]/.test(text)) return true;
    if (/=>|[{};]/.test(text)) return true;
    return false;
  };

  const translate = (text: string): string | null => {
    if (Object.prototype.hasOwnProperty.call(texts, text)) {
      return texts[text];
    }
    for (const rule of patterns) {
      try {
        const re = new RegExp(rule.pattern, rule.flags ?? '');
        if (re.test(text)) return text.replace(re, rule.replacement);
      } catch {
        // ignore a bad rule
      }
    }
    return null;
  };

  const applyTextNode = (node: Text): void => {
    const parent = node.parentElement;
    if (!parent || isSkipped(parent)) return;

    const raw = node.nodeValue ?? '';
    const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!match) return;
    const core = match[2];
    if (!core || core.length < 2 || core.length > 800) return;
    if (!/[A-Za-z]/.test(core)) return;
    if (looksLikeCode(core)) return;

    const translated = translate(core);
    if (!translated || translated === core) return;

    originals.push({ node, value: raw });
    node.nodeValue = match[1] + translated + match[3];
    if (!seen.has(node)) {
      seen.add(node);
      translatedCount++;
    }
  };

  const applyAttrs = (el: Element): void => {
    for (const name of ATTRS) {
      const value = el.getAttribute(name);
      if (!value) continue;
      const map = attrs[name];
      if (map && Object.prototype.hasOwnProperty.call(map, value)) {
        attrOriginals.push({ el, name, value });
        el.setAttribute(name, map[value]);
        continue;
      }
      for (const [pattern, replacement] of attrPatterns[name] ?? []) {
        try {
          const re = new RegExp(pattern);
          if (!re.test(value)) continue;
          attrOriginals.push({ el, name, value });
          el.setAttribute(name, value.replace(re, replacement));
          break;
        } catch {
          // ignore a bad rule
        }
      }
    }
  };

  const applySelectorTexts = (): void => {
    for (const [selector, map] of Object.entries(selectorTexts)) {
      for (const el of Array.from(document.querySelectorAll(selector))) {
        if (el.hasAttribute('data-copilot-zh-whole')) continue;
        const source = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        const translated = map[source];
        if (!translated) continue;
        wholeOriginals.push({ el, html: el.innerHTML });
        el.textContent = translated;
        el.setAttribute('data-copilot-zh-whole', '1');
      }
    }
  };

  const applyWholeTexts = (): void => {
    if (Object.keys(wholeTexts).length === 0) return;
    for (const el of Array.from(document.querySelectorAll('p,li,dd,dt,h1,h2,h3,h4,div'))) {
      if (el.hasAttribute('data-copilot-zh-whole')) continue;
      const source = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!source || source.length > 800) continue;
      const translated = wholeTexts[source];
      if (!translated) continue;
      wholeOriginals.push({ el, html: el.innerHTML });
      el.textContent = translated;
      el.setAttribute('data-copilot-zh-whole', '1');
    }
  };

  const apply = (): void => {
    if (!enabled || !document.body) return;
    // Run whole-sentence replacements first so mixed text (e.g. onboarding
    // headlines with inline links) is translated as one unit.
    applyWholeTexts();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) applyTextNode(node as Text);
    for (const el of Array.from(
      document.body.querySelectorAll(
        '[placeholder],[aria-label],[title],[alt],[data-tooltip-content]',
      ),
    )) {
      applyAttrs(el);
    }
    applySelectorTexts();
    maybeReveal();
    if (!startup) prewarm();
  };

  const handleMutations = (_records: MutationRecord[]): void => {
    if (!enabled) return;
    // MutationObserver callbacks run before paint; translate synchronously
    // so React's English output never gets a frame on screen.
    apply();
  };

  const isVisible = (el: Element): boolean => {
    if (el.getClientRects().length === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  };

  const pathOf = (el: Element): string => {
    const parts: string[] = [];
    let current: Element | null = el;
    for (let i = 0; i < 3 && current; i++) {
      const testId = current.getAttribute('data-testid');
      parts.unshift(testId ? `${current.tagName.toLowerCase()}[${testId}]` : current.tagName.toLowerCase());
      current = current.parentElement;
    }
    return parts.join(' > ');
  };

  const report = (rootArg?: Element | string): any => {
    const runtime: Array<Record<string, unknown>> = [];
    const runtimeAttrs: Array<Record<string, unknown>> = [];
    const unique = new Set<string>();
    let textNodes = 0;
    let skipped = 0;
    let translated = translatedCount;

    const root =
      typeof rootArg === 'string'
        ? document.querySelector(rootArg)
        : rootArg ?? document.body;

    if (root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        textNodes++;
        const parent = (node as Text).parentElement;
        if (!parent || isSkipped(parent)) {
          skipped++;
          continue;
        }
        const core = (node.nodeValue ?? '').trim();
        if (!core || core.length < 2 || core.length > 800) continue;
        if (!/[A-Za-z]/.test(core)) continue;
        if (/[\u3400-\u9fff]/.test(core)) continue;
        if (looksLikeCode(core)) continue;
        if (translate(core)) continue;
        if (!isVisible(parent)) continue;
        if (unique.has(core)) continue;
        unique.add(core);
        runtime.push({ text: core, tag: parent.tagName.toLowerCase(), path: pathOf(parent) });
        if (runtime.length >= 300) break;
      }
    }

    if (root) {
      for (const el of Array.from(
        root.querySelectorAll('[placeholder],[aria-label],[title],[alt],[data-tooltip-content]'),
      )) {
        if (!isVisible(el) || el.closest(SKIP)) continue;
        for (const name of ATTRS) {
          const value = el.getAttribute(name);
          if (!value || value.length < 2 || value.length > 200) continue;
          if (/[\u3400-\u9fff]/.test(value)) continue;
          if (looksLikeCode(value)) continue;
          if (attrs[name] && Object.prototype.hasOwnProperty.call(attrs[name], value)) continue;
          let matched = false;
          for (const [pattern] of attrPatterns[name] ?? []) {
            try {
              if (new RegExp(pattern).test(value)) {
                matched = true;
                break;
              }
            } catch {
              // ignore
            }
          }
          if (matched) continue;
          runtimeAttrs.push({ name, text: value, tag: el.tagName.toLowerCase(), path: pathOf(el) });
          if (runtimeAttrs.length >= 200) break;
        }
        if (runtimeAttrs.length >= 200) break;
      }
    }

    return {
      version: VERSION,
      generatedAt: new Date().toISOString(),
      stats: {
        textNodes,
        translated,
        skipped,
        untranslated: runtime.length,
        untranslatedAttrs: runtimeAttrs.length,
      },
      runtime,
      runtimeAttrs,
    };
  };

  const restore = (): void => {
    for (const item of originals) item.node.nodeValue = item.value;
    for (const item of attrOriginals) item.el.setAttribute(item.name, item.value);
    for (const item of wholeOriginals) {
      item.el.innerHTML = item.html;
      item.el.removeAttribute('data-copilot-zh-whole');
    }
    originals.length = 0;
    attrOriginals.length = 0;
    wholeOriginals.length = 0;
    seen = new WeakSet();
    translatedCount = 0;
  };

  const disable = (): void => {
    enabled = false;
    observer?.disconnect();
    restore();
  };

  const enable = (): void => {
    if (enabled) return;
    enabled = true;
    if (!document.body) return;
    observer?.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
    apply();
  };

  w.__copilotZh = {
    version: VERSION,
    build: BUILD,
    state: () => ({ initialReadyState, startup, revealed, guardInstalls }),
    apply,
    report,
    restore,
    disable,
    enable,
  };

  const startObserver = (): void => {
    if (!document.body || observer) return;
    observer = new MutationObserver(handleMutations);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
    apply();
  };

  if (document.body) {
    startObserver();
  } else {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  }
})();