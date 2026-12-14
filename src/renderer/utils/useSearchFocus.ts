import { useEffect, useRef, type RefObject } from 'react';
import { useReactFlow, useStore, type Node } from '@xyflow/react';
import { useAppStore } from '../store/useAppStore';

/**
 * Selecting a match opens the inspector panel (272px wide, 16px from the right edge),
 * so matches are centered in the part of the canvas left of it.
 */
const INSPECTOR_INSET = 288;
/** Narrower canvases center on the whole width rather than squeeze the match into a sliver */
const MIN_INSET_VIEWPORT = 640;

export function inspectorInset(viewportWidth: number): number {
  return viewportWidth >= MIN_INSET_VIEWPORT ? INSPECTOR_INSET : 0;
}

/** Ignore a focus request made before the canvas mounted, e.g. while another tab was active. */
function useHandledSeq() {
  return useRef(useAppStore.getState().searchFocus?.seq ?? 0);
}

/**
 * Center a React Flow canvas on the node the find bar points at. Waits until the node
 * is laid out, which matters when its collapsed branch is being expanded first.
 */
export function useCenterOnSearchFocus(nodes: Node[]): void {
  const searchFocus = useAppStore((s) => s.searchFocus);
  const { setCenter, getZoom } = useReactFlow();
  const paneWidth = useStore((s) => s.width);
  const handledSeq = useHandledSeq();

  useEffect(() => {
    if (!searchFocus || searchFocus.seq === handledSeq.current) return;
    const node = nodes.find((n) => n.id === searchFocus.id);
    if (!node) return;
    handledSeq.current = searchFocus.seq;
    const w = node.width ?? node.measured?.width ?? 0;
    const h = node.height ?? node.measured?.height ?? 0;
    const zoom = Math.max(getZoom(), 0.85);
    // setCenter puts the point mid-pane; aim right of the node so it lands mid free area
    const shiftX = inspectorInset(paneWidth) / 2 / zoom;
    void setCenter(node.position.x + w / 2 + shiftX, node.position.y + h / 2, { zoom, duration: 280 });
  }, [searchFocus, nodes, setCenter, getZoom, paneWidth, handledSeq]);
}

/**
 * Center a pan/zoom board on the element tagged `data-search-id` that the find bar points at.
 */
export function useCenterOnSearchFocusElement(
  contentRef: RefObject<HTMLElement | null>,
  centerOnElement: (el: HTMLElement, rightInset?: (viewportWidth: number) => number) => void,
): void {
  const searchFocus = useAppStore((s) => s.searchFocus);
  const handledSeq = useHandledSeq();

  useEffect(() => {
    if (!searchFocus || searchFocus.seq === handledSeq.current) return;
    const el = contentRef.current?.querySelector<HTMLElement>(
      `[data-search-id="${CSS.escape(searchFocus.id)}"]`,
    );
    if (!el) return;
    handledSeq.current = searchFocus.seq;
    centerOnElement(el, inspectorInset);
  }, [searchFocus, contentRef, centerOnElement, handledSeq]);
}
