import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';

interface UseCanvasPanZoomOptions {
  viewportRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  fitViewTrigger: number;
  minZoom?: number;
  maxZoom?: number;
}

export function computeCursorZoom(
  currentZoom: number,
  currentOffset: { x: number; y: number },
  cursorX: number,
  cursorY: number,
  deltaY: number,
  minZoom = 0.25,
  maxZoom = 2.5,
): { zoom: number; offset: { x: number; y: number } } {
  const clampedDelta = Math.sign(deltaY) * Math.min(Math.abs(deltaY), 120);
  const factor = Math.exp(-clampedDelta * 0.0014);
  const nextZoom = Math.min(maxZoom, Math.max(minZoom, Number((currentZoom * factor).toFixed(4))));

  if (nextZoom === currentZoom) {
    return { zoom: currentZoom, offset: currentOffset };
  }

  const worldX = (cursorX - currentOffset.x) / currentZoom;
  const worldY = (cursorY - currentOffset.y) / currentZoom;

  return {
    zoom: nextZoom,
    offset: {
      x: cursorX - worldX * nextZoom,
      y: cursorY - worldY * nextZoom,
    },
  };
}

export function useCanvasPanZoom({
  viewportRef,
  contentRef,
  fitViewTrigger,
  minZoom = 0.25,
  maxZoom = 2.5,
}: UseCanvasPanZoomOptions) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 32, y: 32 });
  const [isPanning, setIsPanning] = useState(false);

  const zoomRef = useRef(zoom);
  const offsetRef = useRef(offset);
  zoomRef.current = zoom;
  offsetRef.current = offset;

  const justPannedRef = useRef(false);

  const fitToViewport = useCallback(() => {
    const vp = viewportRef.current;
    const content = contentRef.current;
    if (!vp || !content) {
      setZoom(1);
      setOffset({ x: 32, y: 32 });
      return;
    }

    const vpW = vp.clientWidth;
    const vpH = vp.clientHeight;
    const contentW = content.offsetWidth;
    const contentH = content.offsetHeight;

    if (vpW <= 0 || vpH <= 0 || contentW <= 0 || contentH <= 0) {
      setZoom(1);
      setOffset({ x: 32, y: 32 });
      return;
    }

    const pad = 40;
    const fitScale = Math.min(1, (vpW - pad * 2) / contentW, (vpH - pad * 2) / contentH);
    const nextZoom = Math.min(maxZoom, Math.max(minZoom, Number(fitScale.toFixed(3))));
    const nextX = Math.max(pad, Math.round((vpW - contentW * nextZoom) / 2));
    const nextY = Math.max(pad, Math.round((vpH - contentH * nextZoom) / 2));

    setZoom(nextZoom);
    setOffset({ x: nextX, y: nextY });
  }, [viewportRef, contentRef, minZoom, maxZoom]);

  // Fit on initial mount and whenever fitViewTrigger increments
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      fitToViewport();
    });
    return () => cancelAnimationFrame(id);
  }, [fitViewTrigger, fitToViewport]);

  // Non-passive mouse wheel listener for smooth cursor-centered zoom
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      // Do not hijack scrolling inside floating Inspector panels or scrollable textareas
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-zoom="true"], textarea')) return;

      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      const next = computeCursorZoom(
        zoomRef.current,
        offsetRef.current,
        cursorX,
        cursorY,
        e.deltaY,
        minZoom,
        maxZoom,
      );
      zoomRef.current = next.zoom;
      offsetRef.current = next.offset;
      setZoom(next.zoom);
      setOffset(next.offset);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewportRef, minZoom, maxZoom]);

  const handlePanMouseDown = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'BUTTON' ||
        target.isContentEditable ||
        Boolean(target.closest('button, input, textarea, select, [data-no-pan="true"]')))
    ) {
      return;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = offsetRef.current.x;
    const origY = offsetRef.current.y;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) >= 3) {
        moved = true;
        setIsPanning(true);
      }
      if (moved) {
        const nextOffset = { x: origX + dx, y: origY + dy };
        offsetRef.current = nextOffset;
        setOffset(nextOffset);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) {
        justPannedRef.current = true;
        setIsPanning(false);
        setTimeout(() => {
          justPannedRef.current = false;
        }, 50);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  const zoomByStep = useCallback(
    (step: number) => {
      const vp = viewportRef.current;
      const cx = vp ? vp.clientWidth / 2 : 400;
      const cy = vp ? vp.clientHeight / 2 : 300;
      const nextZoom = Math.min(maxZoom, Math.max(minZoom, Number((zoomRef.current + step).toFixed(2))));
      if (nextZoom === zoomRef.current) return;
      const worldX = (cx - offsetRef.current.x) / zoomRef.current;
      const worldY = (cy - offsetRef.current.y) / zoomRef.current;
      const nextOffset = { x: cx - worldX * nextZoom, y: cy - worldY * nextZoom };
      zoomRef.current = nextZoom;
      offsetRef.current = nextOffset;
      setZoom(nextZoom);
      setOffset(nextOffset);
    },
    [viewportRef, minZoom, maxZoom],
  );

  const consumeJustPanned = useCallback(() => {
    if (justPannedRef.current) {
      justPannedRef.current = false;
      return true;
    }
    return false;
  }, []);

  /**
   * Pan (keeping the zoom) so that a rendered child element sits in the middle of the viewport,
   * or of the part left of `rightInset` pixels covered by an overlay.
   */
  const centerOnElement = useCallback(
    (el: HTMLElement, rightInset?: (viewportWidth: number) => number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const vpRect = vp.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const visibleW = vpRect.width - (rightInset?.(vpRect.width) ?? 0);
      const nextOffset = {
        x: offsetRef.current.x + vpRect.left + visibleW / 2 - (elRect.left + elRect.width / 2),
        y: offsetRef.current.y + vpRect.top + vpRect.height / 2 - (elRect.top + elRect.height / 2),
      };
      offsetRef.current = nextOffset;
      setOffset(nextOffset);
    },
    [viewportRef],
  );

  return {
    zoom,
    offset,
    isPanning,
    handlePanMouseDown,
    zoomIn: () => zoomByStep(0.15),
    zoomOut: () => zoomByStep(-0.15),
    fitToViewport,
    consumeJustPanned,
    centerOnElement,
  };
}
