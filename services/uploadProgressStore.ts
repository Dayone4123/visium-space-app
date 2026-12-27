export type UploadItemStatus = 'queued' | 'uploading' | 'done' | 'error';

export type UploadItem = {
  id: string;
  name: string;
  size: number;
  loaded: number;
  status: UploadItemStatus;
};

export type UploadProgressState = {
  items: UploadItem[];
  dismissed: boolean;
};

const EMPTY: UploadProgressState = { items: [], dismissed: false };

let state: UploadProgressState = EMPTY;
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((listener) => listener());
};

export const subscribeUploadProgress = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getUploadProgress = () => state;

export const startUploadBatch = (files: File[]) => {
  state = {
    dismissed: false,
    items: files.map((file, index) => ({
      id: `${Date.now()}-${index}-${file.name}`,
      name: file.name,
      size: file.size,
      loaded: 0,
      status: index === 0 ? 'uploading' : 'queued',
    })),
  };
  emit();
};

export const updateUploadItem = (index: number, patch: Partial<UploadItem>) => {
  if (!state.items[index]) return;
  state = {
    ...state,
    items: state.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
  };
  emit();
};

export const dismissUploadProgress = () => {
  if (!state.items.length) return;
  state = { ...state, dismissed: true };
  emit();
};

export const clearUploadProgress = () => {
  state = EMPTY;
  emit();
};
