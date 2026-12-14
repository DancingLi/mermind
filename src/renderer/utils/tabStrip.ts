/** Pixels scrolled per wheel "line" or "page" when a vertical wheel is redirected sideways */
const LINE_PX = 16;
const PAGE_PX = 400;

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
}

/**
 * Horizontal scroll distance for a wheel event over the tab strip: a vertical mouse wheel
 * scrolls the strip sideways, while real horizontal input (trackpad, Shift + wheel) is left
 * to the browser so it is not applied twice.
 */
export function wheelToHorizontalDelta(event: WheelLike): number {
  if (event.deltaX !== 0) return 0;
  const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? PAGE_PX : 1;
  return event.deltaY * unit;
}

export interface Box {
  left: number;
  right: number;
}

/**
 * How far the strip must scroll so `item` is fully visible, with `margin` px to spare.
 * Negative means scroll left.
 */
export function revealScrollDelta(strip: Box, item: Box, margin = 8): number {
  if (item.left < strip.left + margin) return item.left - strip.left - margin;
  if (item.right > strip.right - margin) return item.right - strip.right + margin;
  return 0;
}
