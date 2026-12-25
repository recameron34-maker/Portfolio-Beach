import { describe, expect, it } from 'vitest';
import { place } from './placing.js';

type Asked = Parameters<typeof place>[0];

/** What the kit asks for a list of a field, and for a menu or a word beside a button. */
const asked = (className: string, options: Asked['options']): Asked => {
  const container = document.createElement('div');
  container.className = className;
  return { container, arrow: null, options };
};

describe('where a list opens', () => {
  it('is under its field or over it, never beside it, and it is cut to the room there', () => {
    const { options } = asked('fui-Listbox ___1abc', {
      position: 'below',
      align: 'start',
      autoSize: true,
      matchTargetSize: 'width',
      fallbackPositions: ['above', 'after', 'after-top', 'before', 'before-top'],
    });
    expect(place(asked('fui-Listbox ___1abc', options))).toEqual({
      position: 'below',
      align: 'start',
      autoSize: true,
      matchTargetSize: 'width',
      fallbackPositions: ['above-start'],
    });
  });

  it('leaves everything else that opens where the kit puts it', () => {
    const { options } = asked('', { position: 'after', align: 'top', autoSize: true });
    expect(place(asked('fui-MenuPopover', options))).toBe(options);
    expect(place(asked('fui-Tooltip__content', options))).toBe(options);
  });
});
