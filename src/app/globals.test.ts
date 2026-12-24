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
const NODE_FILLS = REQUIRED_TOKENS.filter(
  (token) => token.startsWith('node-') && !token.endsWith('-foreground'),
);
const EXPORT_TOKENS = ['background', 'foreground', 'border', 'edge', ...NODE_FILLS].map(
  (token) => `export-${token}`,
);

describe('globals.css semantic colour tokens', () => {
  describe.each(Object.entries(themes))('%s theme', (_theme, declarations) => {
    it.each(REQUIRED_TOKENS)('gives --%s exactly one non-empty value', (token) => {
      const values = declarations.get(token) ?? [];
      expect(values).toHaveLength(1);
      expect(values[0]).not.toBe('');
    });
  });

  it('pairs every theme token and keeps only the fixed export palette on :root alone', () => {
    expect([...themes.light.keys()].sort()).toEqual(
      [...themes.dark.keys(), ...EXPORT_TOKENS].sort(),
    );
  });
});

describe('globals.css export palette', () => {
  it('defines exactly ten hex colours once each directly on :root', () => {
    const names: string[] = [];
    stylesheet.walkDecls(/^--export-/, (decl) => {
      expect(decl.parent).toMatchObject({
        type: 'rule',
        selector: ':root',
        parent: { type: 'root' },
      });
      expect(decl.value.trim()).toMatch(/^#[0-9a-f]{6}$/i);
      names.push(decl.prop.slice(2));
    });
    expect(names).toHaveLength(10);
    expect(names.sort()).toEqual([...EXPORT_TOKENS].sort());
  });

  it('exports on a white background', () => {
    expect(themes.light.get('export-background')).toEqual([expect.stringMatching(/^#f{6}$/i)]);
  });

  it.each(NODE_FILLS)('takes the light --%s fill from its export colour', (token) => {
    expect(themes.light.get(token)).toEqual([`var(--export-${token})`]);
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

// Layout changes slide between deterministic positions (design D10); useNodeDrag sets the class on
// the React Flow root only while no drag gesture is live.
describe('globals.css canvas layout motion', () => {
  const SELECTOR = '.canvas-motion .react-flow__node';

  // The at-rules wrapping a rule, innermost first.
  function wrappers(rule: postcss.Rule | undefined): string[] {
    const found: string[] = [];
    let parent: postcss.Node | undefined = rule?.parent;
    while (parent instanceof postcss.AtRule) {
      found.push(`@${parent.name} ${parent.params}`);
      parent = parent.parent;
    }
    return found;
  }

  const rules: postcss.Rule[] = [];
  stylesheet.walkRules(SELECTOR, (rule) => {
    rules.push(rule);
  });

  it('declares exactly one rule for the nodes under the motion class', () => {
    expect(rules).toHaveLength(1);
  });

  it('nests it in the components layer, only for users who allow motion', () => {
    expect(wrappers(rules[0])).toStrictEqual([
      '@media (prefers-reduced-motion: no-preference)',
      '@layer components',
    ]);
  });

  it('transitions the node transform over 200 ms ease-out', () => {
    const values: string[] = [];
    rules[0]?.walkDecls((decl) => {
      values.push(`${decl.prop}: ${decl.value}`);
    });
    expect(values).toStrictEqual(['transition: transform 200ms ease-out']);
  });
});
