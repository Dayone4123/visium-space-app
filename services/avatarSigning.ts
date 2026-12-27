import { AVATAR_BUCKET } from './avatar';
import { supabase } from './supabase';

export async function signAvatarObject(path: string, ttlSeconds: number): Promise<string> {
  const { data, error } = await supabase.storage.from(AVATAR_BUCKET).createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) throw new Error('avatar sign failed');
  return data.signedUrl;
}
