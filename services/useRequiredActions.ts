import { useEffect, useState } from 'react';
import { RequiredAction } from '../types';
import { fetchRequiredActions } from './fileReviewService';
import { supabase } from './supabase';

export const openRequiredActions = (projectId?: string) => {
  window.dispatchEvent(new CustomEvent('vizium:open-actions', { detail: { projectId } }));
};

export const useRequiredActions = (userId: string, projectId?: string) => {
  const [actions, setActions] = useState<RequiredAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setActions([]); setLoading(true); setError(false);
    const load = async () => {
      if (!active) return;
      const request = ++sequence;
      try {
        const before = await supabase.auth.getSession();
        if (before.data.session?.user.id !== userId) throw new Error('session_user_changed');
        const next = await fetchRequiredActions(projectId);
        const after = await supabase.auth.getSession();
        if (after.data.session?.user.id !== userId) throw new Error('session_user_changed');
        if (active && request === sequence) { setActions(next); setError(false); }
      } catch {
        if (active && request === sequence) { setActions([]); setError(true); }
      } finally {
        if (active && request === sequence) setLoading(false);
      }
    };
    const reload = () => { if (!active) return; clearTimeout(timer); timer = setTimeout(() => void load(), 150); };
    void load();
    const channel = supabase.channel(`required-actions:${userId}:${projectId || 'all'}`);
    for (const table of ['files', 'file_remarks', 'project_questionnaires', 'projects']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table,
        ...(projectId ? { filter: `${table === 'projects' ? 'id' : 'project_id'}=eq.${projectId}` } : {}),
      }, reload);
    }
    channel.subscribe(status => { if (status === 'SUBSCRIBED') reload(); });
    const poll = setInterval(reload, 60000);
    window.addEventListener('focus', reload);
    window.addEventListener('online', reload);
    window.addEventListener('vizium:open-actions', reload);
    window.addEventListener('vizium:refresh-attention', reload);
    return () => {
      active = false; sequence++; clearTimeout(timer); clearInterval(poll);
      window.removeEventListener('focus', reload); window.removeEventListener('online', reload);
      window.removeEventListener('vizium:open-actions', reload);
      window.removeEventListener('vizium:refresh-attention', reload);
      void supabase.removeChannel(channel);
    };
  }, [userId, projectId]);
  return { actions, loading, error };
};