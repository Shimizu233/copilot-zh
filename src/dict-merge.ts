import { readFileSync, writeFileSync } from 'node:fs';

const inputPath = process.argv[2];
if (!inputPath) {
  console.error('usage: node src/dict-merge.ts <patch.json>');
  process.exit(1);
}

const dictPath = new URL('../dict/zh-CN.json', import.meta.url);
const dict = JSON.parse(readFileSync(dictPath, 'utf8'));
const patch = JSON.parse(readFileSync(inputPath, 'utf8'));

const before = Object.keys(dict.texts ?? {}).length;
dict.texts = { ...(dict.texts ?? {}), ...(patch.texts ?? {}) };

dict.attrs = dict.attrs ?? {};
for (const [name, map] of Object.entries(patch.attrs ?? {})) {
  dict.attrs[name] = { ...(dict.attrs[name] ?? {}), ...(map as Record<string, string>) };
}

if (Array.isArray(patch.patterns)) {
  dict.patterns = dict.patterns ?? [];
  for (const rule of patch.patterns) {
    if (!dict.patterns.some((item: any) => item.pattern === rule.pattern)) {
      dict.patterns.push(rule);
    }
  }
}

dict.wholeTexts = dict.wholeTexts ?? {};
for (const [source, target] of Object.entries(patch.wholeTexts ?? {})) {
  dict.wholeTexts[source] = target;
}

dict.selectorTexts = dict.selectorTexts ?? {};
for (const [selector, map] of Object.entries(patch.selectorTexts ?? {})) {
  dict.selectorTexts[selector] = { ...(dict.selectorTexts[selector] ?? {}), ...(map as Record<string, string>) };
}

dict.attrPatterns = dict.attrPatterns ?? {};
for (const [name, rules] of Object.entries(patch.attrPatterns ?? {})) {
  dict.attrPatterns[name] = dict.attrPatterns[name] ?? [];
  for (const rule of rules as Array<[string, string]>) {
    if (!dict.attrPatterns[name].some((item: any) => item[0] === rule[0])) {
      dict.attrPatterns[name].push(rule);
    }
  }
}

dict.meta = {
  ...(dict.meta ?? {}),
  updatedAt: new Date().toISOString(),
};

writeFileSync(dictPath, JSON.stringify(dict, null, 2) + '\n', 'utf8');
const after = Object.keys(dict.texts).length;
console.log(`[dict] texts ${before} -> ${after} (+${after - before})`);
console.log(`[dict] patterns ${(dict.patterns ?? []).length}`);