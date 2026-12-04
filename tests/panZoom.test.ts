import { describe, expect, it } from 'vitest';
import { computeCursorZoom } from '../src/renderer/utils/useCanvasPanZoom';

describe('computeCursorZoom', () => {
  it('zooms in on negative deltaY and keeps the cursor world point anchored', () => {
    const startOffset = { x: 100, y: 50 };
    const cursorX = 300;
    const cursorY = 200;
    const worldBefore = {
      x: (cursorX - startOffset.x) / 1,
      y: (cursorY - startOffset.y) / 1,
    };

    const res = computeCursorZoom(1, startOffset, cursorX, cursorY, -100);
    expect(res.zoom).toBeGreaterThan(1);

    const worldAfter = {
      x: (cursorX - res.offset.x) / res.zoom,
      y: (cursorY - res.offset.y) / res.zoom,
    };
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 4);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 4);
  });

  it('zooms out on positive deltaY and clamps within minZoom/maxZoom bounds', () => {
    const out = computeCursorZoom(1, { x: 0, y: 0 }, 200, 200, 100);
    expect(out.zoom).toBeLessThan(1);

    const minClamped = computeCursorZoom(0.25, { x: 0, y: 0 }, 200, 200, 120, 0.25, 2.5);
    expect(minClamped.zoom).toBe(0.25);

    const maxClamped = computeCursorZoom(2.5, { x: 0, y: 0 }, 200, 200, -120, 0.25, 2.5);
    expect(maxClamped.zoom).toBe(2.5);
  });
});
