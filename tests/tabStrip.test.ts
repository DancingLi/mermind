import { describe, expect, it } from 'vitest';
import { revealScrollDelta, wheelToHorizontalDelta } from '../src/renderer/utils/tabStrip';

describe('title-bar tab strip scrolling', () => {
  it('turns a vertical mouse wheel into horizontal scrolling', () => {
    expect(wheelToHorizontalDelta({ deltaX: 0, deltaY: 100, deltaMode: 0 })).toBe(100);
    expect(wheelToHorizontalDelta({ deltaX: 0, deltaY: -100, deltaMode: 0 })).toBe(-100);
    // Line-based wheels (deltaMode 1) scroll by roughly a line height per notch
    expect(wheelToHorizontalDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 })).toBe(48);
  });

  it('leaves native horizontal trackpad scrolling alone', () => {
    expect(wheelToHorizontalDelta({ deltaX: 40, deltaY: 5, deltaMode: 0 })).toBe(0);
  });

  it('scrolls just enough to reveal a tab hidden on either side', () => {
    const strip = { left: 100, right: 500 };
    expect(revealScrollDelta(strip, { left: 200, right: 300 })).toBe(0);
    expect(revealScrollDelta(strip, { left: 520, right: 640 }, 8)).toBe(148);
    expect(revealScrollDelta(strip, { left: 40, right: 150 }, 8)).toBe(-68);
  });
});
