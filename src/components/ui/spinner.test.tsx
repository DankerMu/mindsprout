import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Spinner } from './spinner';

// Spec page-states "Pending content uses one loading presentation": a spinner with a text in one
// status element. The spinner adds no text, so the status reads exactly the caller's text.

failOnConsoleNoise();

describe('Spinner', () => {
  it('is one status element whose text is exactly its children', () => {
    render(<Spinner>正在打开…</Spinner>);

    const status = screen.getByRole('status');
    expect(status.tagName).toBe('P');
    expect(status.textContent).toBe('正在打开…');
    expect(status.className.split(' ')).toEqual(
      expect.arrayContaining(['flex', 'items-center', 'gap-2', 'text-sm', 'text-muted-foreground']),
    );
  });

  it('draws a hidden, textless icon that spins only when motion is allowed', () => {
    render(<Spinner>正在加载导图…</Spinner>);

    const icons = screen.getByRole('status').querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    const icon = icons[0];
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.textContent).toBe('');
    expect(icon?.querySelector('title')).toBeNull();
    expect(icon?.getAttribute('stroke')).toBe('currentColor');
    const classes = icon?.getAttribute('class')?.split(' ');
    expect(classes).toContain('motion-safe:animate-spin');
    expect(classes).not.toContain('animate-spin');
  });
});
