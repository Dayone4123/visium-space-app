import { supabase } from './supabase';

const toHex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

export const sha256Hex = async (file: Blob): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return toHex(digest);
};

/** Сервер сверяет сигнатуру загруженного объекта; в TIP передаётся только хеш. */
export const reportFileHash = async (fileId: string, file: Blob, fileName?: string) => {
  const sha256 = await sha256Hex(file);
  const { data, error } = await supabase.functions.invoke('file-hash-tip', { body: { fileId, sha256, fileName } });
  if (error || !['FORMAT_VERIFIED', 'SCREENED'].includes(String(data?.contentStatus || ''))) {
    throw new Error(data?.error === 'file_content_rejected'
      ? 'Содержимое файла не соответствует безопасному формату'
      : 'Не удалось проверить содержимое файла на сервере');
  }
  return data;
};
