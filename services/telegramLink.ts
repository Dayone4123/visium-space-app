import { supabase } from './supabase';

export const openTelegramLink = async () => {
  const popup = window.open('about:blank', '_blank', 'noopener,noreferrer');
  try {
    const { data, error } = await supabase.functions.invoke('telegram-link', { body: {} });
    if (error || !data?.url) throw error || new Error('Не удалось получить ссылку');
    if (popup) popup.location.href = data.url;
    else window.location.href = data.url;
  } catch (error) {
    popup?.close();
    throw error;
  }
};
