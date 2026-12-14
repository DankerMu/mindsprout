import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Alert, AlertDescription } from './alert';

failOnConsoleNoise();

// Design D11 and D3: one variant per notice level, each coloured by its own token only.
const LEVEL_TOKENS = [
  { variant: 'error', token: 'destructive' },
  { variant: 'warning', token: 'warning' },
  { variant: 'info', token: 'info' },
] as const;

describe('Alert', () => {
  it.each(LEVEL_TOKENS)(
    'renders the $variant variant as an opaque alert in the $token token',
    ({ variant, token }) => {
      render(<Alert variant={variant}>提示</Alert>);
      const alert = screen.getByRole('alert');
      expect(alert.tagName).toBe('DIV');
      expect(alert.dataset.slot).toBe('alert');
      expect(alert.textContent).toBe('提示');
      const classes = alert.className.split(' ');
      expect(classes).toEqual(
        expect.arrayContaining([`border-${token}`, `text-${token}`, 'bg-background', 'border']),
      );
      for (const other of LEVEL_TOKENS.filter((level) => level.token !== token)) {
        expect(classes).not.toContain(`text-${other.token}`);
        expect(classes).not.toContain(`border-${other.token}`);
      }
      expect(classes).not.toContain('bg-card');
    },
  );

  it('lets a caller class win over a conflicting base class and passes other props through', () => {
    render(
      <Alert variant="info" data-level="info" className="px-4">
        提示
      </Alert>,
    );
    const alert = screen.getByRole('alert');
    expect(alert.dataset.level).toBe('info');
    const classes = alert.className.split(' ');
    expect(classes).toContain('px-4');
    expect(classes).not.toContain('px-2.5');
  });
});

describe('AlertDescription', () => {
  it('renders its text in the description slot, inheriting the level colour', () => {
    render(
      <Alert variant="warning">
        <AlertDescription className="flex-1">主根不能删除</AlertDescription>
      </Alert>,
    );
    const description = screen.getByText('主根不能删除', { exact: true });
    expect(description.dataset.slot).toBe('alert-description');
    expect(screen.getByRole('alert').contains(description)).toBe(true);
    const classes = description.className.split(' ');
    expect(classes).toContain('flex-1');
    expect(classes.some((name) => name.startsWith('text-') && name !== 'text-sm')).toBe(false);
  });
});
