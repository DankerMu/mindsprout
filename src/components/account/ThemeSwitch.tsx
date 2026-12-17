'use client';

import { useTheme } from 'next-themes';

// Design D5: the three states of the theme switch, in display order. The values are next-themes'
// theme names; the root layout's normaliser drops any other stored value.
export const THEME_OPTIONS = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
] as const;

// A native radio group: the browser supplies the radio role and the arrow keys, and the checked
// radio is the marked state. Until the provider reports a theme no state is marked.
export function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  return (
    <fieldset role="radiogroup" className="flex rounded-md border border-border p-0.5">
      <legend className="sr-only">主题</legend>
      {THEME_OPTIONS.map(({ value, label }) => (
        <label
          key={value}
          className="cursor-pointer rounded-sm px-2 py-0.5 text-muted-foreground has-[:checked]:bg-muted has-[:checked]:text-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
        >
          <input
            type="radio"
            name="theme"
            value={value}
            checked={theme === value}
            onChange={() => {
              setTheme(value);
            }}
            className="sr-only"
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
