import { useEffect } from 'react';
import {
  imageFromDataUrl,
  MAX_DSH_IMAGE_BYTES,
  MAX_DSH_IMAGES,
  mediaTypeFromName,
  type DshImage,
} from '@shared/dshBridge';
import { getActiveTab, useAppStore } from '../store/useAppStore';
import { fmt, getDict } from '../i18n';
import { observeMaps } from './history';
import { pollDeliveries } from './delivery';
export { sendActiveTabToDsh } from './delivery';

const POLL_FOCUSED_MS = 5000;
const POLL_BLURRED_MS = 30_000;
const ERROR_TOAST_MS = 5000;

export async function refreshDshStatus(): Promise<void> {
  const api = window.mermindAPI?.dsh;
  if (!api) return;
  try {
    useAppStore.getState().setDshStatus(await api.getStatus());
  } catch (error) {
    useAppStore.getState().setDshStatus({ ok: false, code: 'failed', message: String(error) });
  }
}

/** Poll the bridge status: often while Mermind has focus, rarely in the background. */
export function useDshStatusPoller(): void {
  useEffect(() => {
    if (!window.mermindAPI?.dsh) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = observeMaps();
    let stopped = false, busy = false;
    const loop = async () => {
      if (busy) return;
      busy = true;
      await refreshDshStatus();
      busy = false;
      if (stopped) return;
      timer = setTimeout(loop, pollDeliveries() ? 1200 : document.hasFocus() ? POLL_FOCUSED_MS : POLL_BLURRED_MS);
    };
    const onFocus = () => {
      clearTimeout(timer);
      void loop();
    };
    const onSend = () => {
      if (busy) return;
      clearTimeout(timer);
      timer = setTimeout(loop, 600);
    };
    void loop();
    window.addEventListener('mermind-dsh-sent', onSend);
    window.addEventListener('focus', onFocus);
    return () => {
      stopped = true;
      unsubscribe();
      clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('mermind-dsh-sent', onSend);
    };
  }, []);
}

/** Add images to the active tab and report what was skipped. */
export function attachToActiveTab(images: DshImage[], rejected: string[] = []): void {
  const store = useAppStore.getState();
  const dict = getDict(store.lang);
  const tab = getActiveTab(store);
  const added = images.length > 0 ? store.addAttachments(tab.id, images) : 0;
  if (rejected.length > 0) {
    store.showToast(fmt(dict.dsh.rejectedImages, { names: rejected.join('、') }), ERROR_TOAST_MS);
  } else if (added < images.length) {
    store.showToast(fmt(dict.dsh.attachLimit, { max: MAX_DSH_IMAGES }), ERROR_TOAST_MS);
  } else if (added > 0) {
    store.showToast(fmt(dict.dsh.attached, { count: added }));
  }
}

export async function attachFromPicker(): Promise<void> {
  const api = window.mermindAPI?.dsh;
  if (!api) return;
  const { images, rejected } = await api.pickImages();
  attachToActiveTab(images, rejected);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** True for files the bridge can send as images. */
export function isAttachableImage(file: File): boolean {
  return /^image\/(png|jpeg|gif|webp)$/.test(file.type) || mediaTypeFromName(file.name) !== null;
}

/** Read pasted or dropped image files. */
export async function readImageFiles(files: File[]): Promise<{ images: DshImage[]; rejected: string[] }> {
  const images: DshImage[] = [];
  const rejected: string[] = [];
  for (const [index, file] of files.entries()) {
    const name = file.name || `image-${Date.now()}-${index + 1}.png`;
    if (file.size > MAX_DSH_IMAGE_BYTES) {
      rejected.push(name);
      continue;
    }
    const image = imageFromDataUrl(await readAsDataUrl(file), name);
    if (image) images.push(image);
    else rejected.push(name);
  }
  return { images, rejected };
}

/** Attach clipboard images; returns true when the paste carried images. */
export function handleImagePaste(event: ClipboardEvent): boolean {
  const files = Array.from(event.clipboardData?.files ?? []).filter(isAttachableImage);
  if (files.length === 0) return false;
  event.preventDefault();
  void readImageFiles(files).then(({ images, rejected }) => attachToActiveTab(images, rejected));
  return true;
}
