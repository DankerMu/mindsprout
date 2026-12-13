import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Textarea } from './textarea';

failOnConsoleNoise();

function classesOf(element: HTMLElement): string[] {
  return element.className.split(' ');
}

describe('Textarea', () => {
  it('renders a native textarea with the token classes and forwards rows and the native props', () => {
    render(<Textarea aria-label="粘贴文本" placeholder="粘贴一段文字" rows={3} name="paste" />);
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '粘贴文本' });
    expect(textarea.tagName).toBe('TEXTAREA');
    expect(textarea.dataset.slot).toBe('textarea');
    expect(textarea.rows).toBe(3);
    expect(textarea.name).toBe('paste');
    expect(textarea.placeholder).toBe('粘贴一段文字');
    expect(textarea.readOnly).toBe(false);
    expect(classesOf(textarea)).toEqual(
      expect.arrayContaining(['w-full', 'border-border', 'focus-visible:ring-ring/50']),
    );
  });

  // In Chromium field-sizing: content and a min-height override rows, so rows={3} would not
  // govern the height (fixture #682 Revision 1).
  it('carries no content sizing and no minimum height, so rows decides the height', () => {
    render(<Textarea aria-label="笔记" rows={3} />);
    const classes = classesOf(screen.getByRole('textbox', { name: '笔记' }));
    expect(classes).not.toContain('field-sizing-content');
    expect(classes.filter((name) => name.startsWith('min-h-'))).toEqual([]);
  });

  it('follows the value its caller controls and takes typed text, Enter included', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [value, setValue] = useState('');
      return (
        <Textarea
          aria-label="文章"
          value={value}
          onChange={(event) => {
            setValue(event.currentTarget.value.toUpperCase());
          }}
        />
      );
    }
    render(<Controlled />);
    await user.tab();
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '文章' });
    expect(document.activeElement).toBe(textarea);
    await user.keyboard('ab{Enter}c');
    expect(textarea.value).toBe('AB\nC');
  });

  it('keeps its value and refuses typing while read-only', async () => {
    const user = userEvent.setup();
    render(<Textarea aria-label="只读" readOnly defaultValue="原文" />);
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '只读' });
    expect(textarea.readOnly).toBe(true);
    await user.type(textarea, '改动');
    expect(textarea.value).toBe('原文');
  });

  it('lets a caller class win over a conflicting class', () => {
    render(<Textarea aria-label="备注" className="resize-y rounded-none" />);
    const classes = classesOf(screen.getByRole('textbox', { name: '备注' }));
    expect(classes).toEqual(expect.arrayContaining(['resize-y', 'rounded-none']));
    expect(classes).not.toContain('rounded-md');
  });
});
