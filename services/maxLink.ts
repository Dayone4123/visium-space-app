import { supabase } from './supabase';

export const openMaxLink = async () => {
  const popup = window.open('about:blank', '_blank');
  if (popup) popup.opener = null;
  try {
    const { data, error } = await supabase.functions.invoke('max-link', { body: { action: 'connect' } });
    if (error || !data?.url) throw error || new Error('Не удалось получить ссылку MAX');
    if (popup) popup.location.href = data.url;
    else window.location.href = data.url;
  } catch (error) {
    popup?.close();
    throw error;
  }
};

export const disconnectMax = async () => {
  const { error } = await supabase.functions.invoke('max-link', { body: { action: 'disconnect' } });
  if (error) throw error;
};
