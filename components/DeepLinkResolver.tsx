import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../services/supabase';

export const DeepLinkResolver: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('Открываем нужный материал…');

  useEffect(() => {
    let active = true;
    const resolve = async () => {
      setLoading(true);
      try {
      if (!token || !/^[0-9a-f-]{36}$/i.test(token)) {
        setMessage('Ссылка недействительна');
        return;
      }
      const { data, error } = await supabase.rpc('resolve_own_app_deep_link', { p_link_id: token });
      if (!active) return;
      if (error || !data?.projectId) {
        setMessage('Ссылка недоступна или доступ к проекту уже отозван');
        return;
      }
      const params = new URLSearchParams();
      if (data.tab) params.set('tab', data.tab);
      if (data.fileId) params.set('material', data.fileId);
      if (data.versionId) params.set('version', data.versionId);
      if (data.focus) params.set('focus', data.focus);
      navigate(`/project/${data.projectId}${params.size ? `?${params.toString()}` : ''}`, { replace: true });
      } catch {
        if (active) setMessage('Не удалось открыть ссылку. Проверьте соединение и повторите попытку.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void resolve();
    return () => { active = false; };
  }, [navigate, token]);

  return <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-brand-50 p-6 text-center">{loading && <Loader2 className="animate-spin text-brand-500" size={26} />}<p className="text-sm text-brand-600">{message}</p>{!loading && <button onClick={() => navigate('/', { replace: true })} className="rounded-lg border border-brand-200 px-4 py-2 text-sm">К проектам</button>}</div>;
};
