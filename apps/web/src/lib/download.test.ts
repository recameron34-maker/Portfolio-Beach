import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadBytes } from './download.js';

describe('downloadBytes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("hands the bytes to the browser under the file's name, then lets the address go", async () => {
    vi.useFakeTimers();
    const created: Blob[] = [];
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:file';
      },
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clicked: { href: string; download: string; rel: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download, rel: this.rel });
    });
    const bytes = new Uint8Array([80, 75, 3, 4, 0, 255, 128]);
    downloadBytes('2025-q2-gross-v1.xlsx', bytes, 'application/x-test');
    expect(created).toHaveLength(1);
    expect(created[0]?.type).toBe('application/x-test');
    // The file is the bytes as they came, none re-encoded as text.
    expect(new Uint8Array((await created[0]?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(bytes);
    expect(clicked).toEqual([
      { href: 'blob:file', download: '2025-q2-gross-v1.xlsx', rel: 'noopener' },
    ]);
    // Nothing of the download stays on the page, and the address is released after the click.
    expect(document.querySelector('a[download]')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:file');
  });

  it('takes a text as it takes bytes', () => {
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:text';
      },
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    downloadBytes('board.csv', 'a,b\n1,2\n', 'text/csv');
    expect(created[0]?.size).toBe(8);
    expect(created[0]?.type).toBe('text/csv');
  });
});
