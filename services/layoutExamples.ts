import { supabase } from './supabase';
import { uploadObject } from './s3Service';

export const LAYOUT_EXAMPLE_LIMIT = 6;
const imageExtensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const validateLayoutExamples = (images: File[]) => {
  if (images.length > LAYOUT_EXAMPLE_LIMIT) throw new Error('Можно прикрепить до 6 изображений');
  if (images.some(image => !imageExtensions[image.type] || image.size < 1 || image.size > 10 * 1024 * 1024)) {
    throw new Error('Выберите JPG, PNG или WebP до 10 МБ каждый');
  }
};

export const uploadLayoutExamples = async (images: File[], userId: string, projectId: string, requestId: string) => {
  validateLayoutExamples(images);
  const paths: string[] = [];
  for (const [index, image] of images.entries()) {
    const path = `${userId}/projects/${projectId}/LAYOUTS/layout-examples/${requestId}/${index}.${imageExtensions[image.type]}`;
    // Resume only our previously verified immutable object, never overwrite it.
    try { await uploadObject('project-files', path, image, { upsert: false }); }
    catch (uploadError) {
      const { data, error } = await supabase.functions.invoke('validate-storage-object', { body: { bucket: 'project-files', path } });
      if (error || !['FORMAT_VERIFIED', 'SCREENED'].includes(data?.status || '')) throw uploadError;
    }
    paths.push(path);
  }
  return paths;
};
