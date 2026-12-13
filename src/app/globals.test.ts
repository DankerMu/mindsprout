import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

// The token list of the spec "Semantic colour tokens serve both themes" (design D3).
const REQUIRED_TOKENS = [
  'background',
  'foreground',
  'muted',
  'border',
  'ring',
  'primary',
  'destructive',
  'info',
  'warning',
  'node-red',
  'node-red-foreground',
  'node-orange',
  'node-orange-foreground',
  'node-yellow',
  'node-yellow-foreground',
  'node-green',
  'node-green-foreground',
  'node-blue',
  'node-blue-foreground',
  'node-purple',
  'node-purple-foreground',
];

const stylesheet = postcss.parse(readFileSync(new URL('./globals.css', import.meta.url), 'utf8'));

// Custom properties of the top-level rule with exactly this selector, each with every value it is given.
function themeDeclarations(selector: string): Map<string, string[]> {
  const declarations = new Map<string, string[]>();
  stylesheet.each((node) => {
    if (node.type !== 'rule' || node.selector !== selector) return;
    node.walkDecls(/^--/, (decl) => {
      const name = decl.prop.slice(2);
      declarations.set(name, [...(declarations.get(name) ?? []), decl.value.trim()]);
    });
  });
  return declarations;
}

const themes = { light: themeDeclarations(':root'), dark: themeDeclarations('.dark') };

describe('globals.css semantic colour tokens', () => {
  describe.each(Object.entries(themes))('%s theme', (_theme, declarations) => {
    it.each(REQUIRED_TOKENS)('gives --%s exactly one non-empty value', (token) => {
      const values = declarations.get(token) ?? [];
      expect(values).toHaveLength(1);
      expect(values[0]).not.toBe('');
    });
  });

  it('declares the same tokens in the light and the dark theme', () => {
    expect([...themes.dark.keys()].sort()).toEqual([...themes.light.keys()].sort());
  });
});

// Tailwind 4 ships no fade keyframes; the node's `motion-safe:animate-node-enter` (design D8)
// resolves to these.
describe('globals.css node enter animation', () => {
  it('defines a node-enter fade from opacity 0 to 1', () => {
    const frames: Record<string, string> = {};
    stylesheet.walkAtRules('keyframes', (rule) => {
      if (rule.params !== 'node-enter') return;
      rule.walkRules((frame) => {
        frame.walkDecls('opacity', (decl) => {
          frames[frame.selector] = decl.value;
        });
      });
    });
    expect(frames).toStrictEqual({ from: '0', to: '1' });
  });

  it('declares --animate-node-enter as a 200 ms ease-out run of it in a theme block', () => {
    const values: string[] = [];
    stylesheet.walkAtRules('theme', (rule) => {
      rule.walkDecls('--animate-node-enter', (decl) => {
        values.push(decl.value);
      });
    });
    expect(values).toStrictEqual(['node-enter 200ms ease-out']);
  });
});
