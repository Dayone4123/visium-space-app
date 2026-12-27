import { supabase } from './supabase';

export const openFileApprovalCertificate = async (fileId: string, approvalVersion: number) => {
  const target = window.open('about:blank', '_blank');
  if (target) target.opener = null;
  try {
    const { data, error } = await supabase.functions.invoke('file-approval-certificate', { body: { fileId, approvalVersion } });
    if (error || !data?.url) throw error || new Error('Не удалось сформировать подтверждение');
    if (target) target.location.href = String(data.url);
    else window.location.assign(String(data.url));
  } catch (error) {
    target?.close();
    throw error;
  }
};
