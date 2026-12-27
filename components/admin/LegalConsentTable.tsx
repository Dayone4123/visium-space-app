import React, { useEffect, useState } from 'react';
import { SUPABASE_URL } from '../../services/supabase';
import { Download, CheckCircle, ShieldCheck, RefreshCw, Loader2 } from 'lucide-react';
import { CONSENT_TYPE_LABELS, type ConsentType } from '../../services/legalConfig';
import { matchesSearch, SearchInput } from '../SearchInput';
import { ContentSkeleton } from '../ui/LoadingSkeleton';

interface LegalConsentTableProps {
  supabase: any;
}

export const LegalConsentTable: React.FC<LegalConsentTableProps> = ({ supabase }) => {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generatingPdf, setGeneratingPdf] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const visibleLogs = logs.filter((log) => matchesSearch(searchQuery, [
    log.full_name,
    log.email,
    log.consent_type,
    CONSENT_TYPE_LABELS[log.consent_type as ConsentType],
    log.document_version,
    log.user_id,
  ]));

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('consent_logs')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setLogs(data || []);
    } catch (err) {
      console.error('Error fetching consent logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (supabase) fetchLogs();
  }, [supabase]);

  const handleDownloadCert = async (log: any) => {
    setGeneratingPdf(log.id);
    setDownloadError('');
    try {
      const { data, error } = await supabase.functions.invoke('consent-certificate', { body: { logId: log.id } });
      if (error) {
        const body = await error.context?.json?.().catch(() => null);
        throw new Error(body?.error || 'Не удалось получить сертификат');
      }
      if (!data?.url) throw new Error(data?.error || 'Не удалось получить ссылку');
      // Download a blob so the cabinet stays open, including on mobile.
      const signedUrl = new URL(data.url);
      if (!signedUrl.pathname.startsWith('/storage/v1/object/sign/')) {
        throw new Error('Некорректная ссылка на сертификат');
      }
      const publicOrigin = new URL(SUPABASE_URL);
      signedUrl.protocol = publicOrigin.protocol;
      signedUrl.host = publicOrigin.host;
      signedUrl.port = publicOrigin.port;
      const response = await fetch(signedUrl.toString());
      if (!response.ok) throw new Error('Не удалось скачать сертификат. Попробуйте ещё раз.');
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `consent_${log.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (err: any) {
      console.error(err);
      setDownloadError(err?.message || 'Не удалось скачать сертификат');
    } finally {
      setGeneratingPdf(null);
    }
  };

  if (loading) {
    return (
      <ContentSkeleton kind="rows" label="Загрузка реестра согласий" heading/>
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {downloadError && <p role="alert" className="p-3 rounded-lg bg-red-50 text-red-700 text-sm">{downloadError}</p>}
      <div className="flex justify-between items-start gap-2">
        <div className="flex items-center gap-3">
          <ShieldCheck className="text-green-600" size={24} />
          <div>
            <h2 className="vz-dashboard-title">Реестр согласий</h2>
            <p className="vz-cabinet-description mt-2">152-ФЗ / 63-ФЗ · Серверная фиксация: IP, редакция, SHA-256, PDF</p>
          </div>
        </div>
        <button onClick={fetchLogs} className="vz-admin-icon-action" aria-label="Обновить реестр">
          <RefreshCw size={18} />
        </button>
      </div>

      <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Поиск в реестре" className="vz-cabinet-search" />

      <div className="vz-admin-panel w-full overflow-x-auto">
        {visibleLogs.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2">
            <p className="text-sm font-medium text-brand-700">{searchQuery.trim() ? 'Ничего не найдено' : 'Пока нет зафиксированных согласий'}</p>
            {!searchQuery.trim() && (
            <p className="text-xs text-brand-500 max-w-md mx-auto leading-relaxed">
              Записи появляются после новой регистрации (или принятия оферты/политики через edge-функцию).
              Старые аккаунты без прохода через обновлённый экран согласия сюда не попадают.
            </p>
            )}
          </div>
        ) : (
        <table role="table" className="vz-admin-legal-table w-full text-sm text-left text-brand-500" aria-label="Реестр согласий">
          <thead role="rowgroup" className="text-xs text-brand-400 bg-brand-50 border-b border-brand-100">
            <tr role="row">
              <th role="columnheader" scope="col" className="px-6 py-4 font-bold">Время (MSK)</th>
              <th role="columnheader" scope="col" className="px-6 py-4 font-bold">Субъект</th>
              <th role="columnheader" scope="col" className="px-6 py-4 font-bold">IP / SHA-256</th>
              <th role="columnheader" scope="col" className="px-6 py-4 font-bold">Документ</th>
              <th role="columnheader" scope="col" className="px-6 py-4 font-bold text-right">Действие</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-brand-50">
            {visibleLogs.map((log) => {
              const label = CONSENT_TYPE_LABELS[log.consent_type as ConsentType] || log.consent_type;
              const when = log.created_at ? new Date(log.created_at) : null;
              return (
                <tr role="row" key={log.id} className="hover:bg-brand-50 transition-colors">
                  <td role="cell" data-label="Время (МСК)" className="px-6 py-4 whitespace-nowrap">
                    <div className="text-brand-800 font-medium">
                      {when ? when.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' }) : '—'}
                    </div>
                    <div className="text-[10px] text-brand-400">
                      {when ? when.toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow' }) : ''}
                    </div>
                    <div className="text-[10px] text-brand-400">{log.document_version}</div>
                  </td>
                  <td role="cell" data-label="Субъект" className="px-6 py-4">
                    <div className="text-xs font-bold text-brand-700">{log.full_name || '—'}</div>
                    <div className="text-[10px] text-brand-400">{log.email}</div>
                  </td>
                  <td role="cell" data-label="IP / SHA-256" className="px-6 py-4">
                    <div className="text-[10px] font-mono text-brand-500">{log.ip_address}</div>
                    <div className="text-[9px] text-brand-400 font-mono break-all max-w-[220px]">{log.sha256_hash}</div>
                  </td>
                  <td role="cell" data-label="Документ" className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle className="w-3 h-3 text-green-500" />
                      <span className="text-xs font-bold text-brand-700">{label}</span>
                    </div>
                    {log.document_sha256 && (
                      <div className="text-[9px] text-brand-400 font-mono mt-1" title={log.document_sha256}>
                        текст: {String(log.document_sha256).slice(0, 16)}…
                      </div>
                    )}
                    {log.document_effective_from && (
                      <div className="text-[9px] text-brand-400 mt-0.5">
                        действует с {new Date(log.document_effective_from).toLocaleDateString('ru-RU')}
                      </div>
                    )}
                  </td>
                  <td role="cell" data-label="Действие" className="px-6 py-4 text-right">
                    <button
                      onClick={() => handleDownloadCert(log)}
                      disabled={generatingPdf !== null}
                      className="vz-secondary-action inline-flex items-center gap-2 px-4 py-2 disabled:opacity-50"
                    >
                      {generatingPdf === log.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                      Сертификат
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
      </div>
    </div>
  );
};
