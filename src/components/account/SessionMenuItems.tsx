'use client';

import Link from 'next/link';
import { useTheme } from 'next-themes';
import {
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import type { SessionMenuState } from './SessionMenu';
import { THEME_OPTIONS } from './ThemeSwitch';

// The session menu's entries as items of the editor header's overflow menu (design D5, D13), in
// the inline menu's order: 管理后台 for the administrator, 模型设置, the theme switch, 退出登录. The
// username stays inline only. The state is the caller's (useSessionMenu), so a refused sign-out is
// remembered after the popup unmounts. The theme group sets the same next-themes value as
// ThemeSwitch; until the provider reports a theme no item is marked.
export function SessionMenuItems({ session, signOut }: SessionMenuState) {
  const { theme, setTheme } = useTheme();
  if (session === undefined) return null;
  return (
    <>
      {session.isAdmin && (
        <DropdownMenuLinkItem render={<Link href="/admin" />}>管理后台</DropdownMenuLinkItem>
      )}
      <DropdownMenuLinkItem render={<Link href="/settings" />}>模型设置</DropdownMenuLinkItem>
      <DropdownMenuRadioGroup
        aria-label="主题"
        value={theme ?? null}
        onValueChange={(value: string) => {
          setTheme(value);
        }}
      >
        {THEME_OPTIONS.map(({ value, label }) => (
          <DropdownMenuRadioItem key={value} value={value}>
            {label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuItem
        onClick={() => {
          void signOut();
        }}
      >
        退出登录
      </DropdownMenuItem>
    </>
  );
}
