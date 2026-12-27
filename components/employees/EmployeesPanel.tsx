import { ContentSkeleton } from '../ui/LoadingSkeleton';
import React, { useEffect, useState } from 'react';
import { Copy, Loader2, Mail, RotateCw, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Invite, OrgRole, Organization, User } from '../../types';
import { Avatar } from '../Avatar';
import { InviteEmployeeModal } from './InviteEmployeeModal';
import { ORG_ROLE_LABELS, permissionLabel } from '../../services/orgPermissions';
import {
  cancelOrganizationDeletion,
  createOrganization,
  fetchMyOrganization,
  fetchOrganizationMembers,
  fetchPendingInvites,
  finalizeOrganizationDeletion,
  refreshCurrentProfile,
  requestOrganizationDeletion,
  resendInvite,
  revokeInvite,
} from '../../services/orgService';
import {
  requestStudioCreatedTelegramNotify,
  requestStudioDeletedTelegramNotify,
  requestStudioDeletionCancelledTelegramNotify,
  requestStudioDeletionRequestedTelegramNotify,
  requestStudioInviteSentTelegramNotify,
} from '../../services/dataService';

interface EmployeesPanelProps {
  currentUser: User;
  onUserUpdate: (user: User) => void;
}

const SkeletonRow = () => <ContentSkeleton kind="rows" label="Загрузка данных студии" count={1}/>;

const PermissionBadges: React.FC<{ permissions?: string[] }> = ({ permissions }) => {
  const list = permissions || [];
  if (list.length === 0) {
    return <span className="text-[10px] uppercase tracking-widest text-brand-300">Права по умолчанию</span>;
  }
  const shown = list.slice(0, 3);
  const rest = list.length - shown.length;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((key) => (
        <span
          key={key}
          className="px-1.5 py-0.5 rounded-sm bg-brand-50 border border-brand-100 text-[9px] font-bold uppercase tracking-wider text-brand-600"
        >
          {permissionLabel(key)}
        </span>
      ))}
      {rest > 0 && (
        <span className="px-1.5 py-0.5 rounded-sm bg-brand-100 text-[9px] font-bold uppercase tracking-wider text-brand-500">
          +{rest}
        </span>
      )}
    </div>
  );
};

const formatDeletionWait = (scheduledAt: string): string => {
  const ms = new Date(scheduledAt).getTime() - Date.now();
  if (ms <= 0) return 'пауза истекла — студию можно закрыть';
  const hours = Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  if (days <= 0) return `${hours} ч.`;
  if (restHours === 0) return `${days} дн.`;
  return `${days} дн. ${restHours} ч.`;
};

export const EmployeesPanel: React.FC<EmployeesPanelProps> = ({ currentUser, onUserUpdate }) => {
  const [loading, setLoading] = useState(true);
  const [org, setOrg] = useState<Organization | null>(null);
  const [members, setMembers] = useState<User[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [orgInn, setOrgInn] = useState('');
  const [creating, setCreating] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);

  const organizationId = currentUser.organizationId || org?.id || null;
  const isDirector = currentUser.orgRole === OrgRole.ORG_DIRECTOR;

  const load = async (orgId: string) => {
    setLoading(true);
    try {
      try {
        const result = await finalizeOrganizationDeletion();
        if (result.deleted) {
          requestStudioDeletedTelegramNotify(result.notificationEventId);
          const updated = await refreshCurrentProfile(currentUser.id);
          if (updated) onUserUpdate(updated);
          setOrg(null);
          setMembers([]);
          setInvites([]);
          toast.success('Студия удалена. Проекты остались у дизайнеров');
          return;
        }
      } catch {
        /* RPC ещё не накатили — просто грузим студию */
      }
      const [nextOrg, nextMembers, nextInvites] = await Promise.all([
        fetchMyOrganization(orgId),
        fetchOrganizationMembers(orgId),
        fetchPendingInvites(orgId),
      ]);
      setOrg(nextOrg);
      setMembers(nextMembers);
      setInvites(nextInvites.filter((item) => new Date(item.expiresAt).getTime() > Date.now()));
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось загрузить команду');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    load(organizationId);
  }, [organizationId]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim()) {
      toast.error('Укажите название студии');
      return;
    }
    setCreating(true);
    try {
      const name = orgName.trim();
      const organizationId = await createOrganization({ name, inn: orgInn });
      const updated = await refreshCurrentProfile(currentUser.id);
      if (updated) onUserUpdate(updated);
      requestStudioCreatedTelegramNotify(organizationId);
      toast.success('Студия создана. Теперь можно приглашать сотрудников');
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось создать организацию');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (invite: Invite) => {
    await handleResend(invite);
  };

  const handleRevoke = async (invite: Invite) => {
    if (!window.confirm(`Отозвать приглашение для ${invite.email}?`)) return;
    try {
      await revokeInvite(invite.id);
      setInvites((prev) => prev.filter((item) => item.id !== invite.id));
      toast.success('Приглашение отозвано');
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось отозвать');
    }
  };

  const handleResend = async (invite: Invite) => {
    try {
      const issued = await resendInvite(invite);
      setInvites((prev) => prev.map((item) => (item.id === invite.id ? issued.invite : item)));
      requestStudioInviteSentTelegramNotify(issued.eventId);
      try {
        await navigator.clipboard.writeText(issued.inviteUrl);
        toast.success('Предыдущая ссылка больше не действует. Новая скопирована');
      } catch {
        toast.success('Предыдущая ссылка больше не действует');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось отправить повторно');
    }
  };

  const pendingDelete = Boolean(org?.deletionScheduledAt);
  const canFinalize = pendingDelete && org?.deletionScheduledAt
    && new Date(org.deletionScheduledAt).getTime() <= Date.now();

  const handleRequestDelete = async () => {
    if (!org) return;
    if (confirmName.trim() !== org.name.trim()) {
      toast.error('Введите название студии точно, как оно указано выше');
      return;
    }
    setDeleting(true);
    try {
      const result = await requestOrganizationDeletion();
      await load(org.id);
      setConfirmName('');
      requestStudioDeletionRequestedTelegramNotify(result.notificationEventId);
      toast.success('Удаление запланировано. 3 дня студию ещё можно отменить');
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось запросить удаление');
    } finally {
      setDeleting(false);
    }
  };

  const handleCancelDelete = async () => {
    if (!org) return;
    setDeleting(true);
    try {
      const result = await cancelOrganizationDeletion();
      await load(org.id);
      requestStudioDeletionCancelledTelegramNotify(result.notificationEventId);
      toast.success('Удаление отменено');
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось отменить');
    } finally {
      setDeleting(false);
    }
  };

  const handleFinalizeDelete = async () => {
    setDeleting(true);
    try {
      const result = await finalizeOrganizationDeletion();
      if (!result.deleted) {
        toast.error('Пауза ещё не истекла');
        return;
      }
      requestStudioDeletedTelegramNotify(result.notificationEventId);
      const updated = await refreshCurrentProfile(currentUser.id);
      if (updated) onUserUpdate(updated);
      setOrg(null);
      toast.success('Студия удалена. Проекты остались у дизайнеров');
    } catch (err: any) {
      toast.error(err?.message || 'Не удалось удалить студию');
    } finally {
      setDeleting(false);
    }
  };

  if (!organizationId) {
    return (
      <div className="vz-cabinet-section vz-studio-section h-full overflow-y-auto p-6 pb-24">
        <header className="mb-4 space-y-2 max-w-lg">
          <h2 className="vz-dashboard-title">Студия</h2>
          <p className="vz-cabinet-description text-sm leading-relaxed text-brand-500">Управляйте командой, приглашайте дизайнеров и распределяйте доступ к проектам.</p>
        </header>
        <div className="vz-studio-panel max-w-lg bg-white border border-subtle rounded-xl p-6 md:p-8">
          <h3 className="vz-section-title mb-2">Создайте организацию</h3>
          <p className="vz-cabinet-description text-sm leading-relaxed text-brand-500 mb-6">После создания студии вы станете её директором.</p>
          <form onSubmit={handleCreateOrg} className="space-y-4">
            <div>
              <label className="vz-studio-label block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">Название</label>
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                required
                placeholder="Визиум Studio"
                className="vz-studio-field w-full border border-brand-200 rounded-lg p-2.5 text-sm outline-none focus:ring-1 focus:ring-brand-900"
              />
            </div>
            <div>
              <label className="vz-studio-label block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">ИНН (необязательно)</label>
              <input
                value={orgInn}
                onChange={(e) => setOrgInn(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="10 или 12 цифр"
                className="vz-studio-field w-full border border-brand-200 rounded-lg p-2.5 text-sm outline-none focus:ring-1 focus:ring-brand-900"
              />
            </div>
            <button
              type="submit"
              disabled={creating}
              className="vz-primary-action w-full py-3 bg-brand-900 text-white rounded-md text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
            >
              {creating ? <Loader2 size={16} className="animate-spin" /> : null}
              Создать студию
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="vz-cabinet-section vz-studio-section h-full overflow-y-auto p-6 pb-24 animate-fade-in">
      {isDirector && !pendingDelete && (
        <InviteEmployeeModal
          isOpen={inviteOpen}
          organizationId={organizationId}
          onClose={() => setInviteOpen(false)}
          onSent={(invite, eventId) => {
            setInvites((prev) => [invite, ...prev]);
            requestStudioInviteSentTelegramNotify(eventId);
          }}
        />
      )}

      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1">
            {org?.name || 'Организация'}
          </p>
          <h2 className="vz-dashboard-title">Сотрудники</h2>
          <p className="vz-cabinet-description text-sm leading-relaxed text-brand-500 mt-2">Участники студии, приглашения и права доступа.</p>
        </div>
        {isDirector && !pendingDelete && (
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="vz-primary-action bg-brand-800 hover:bg-brand-700 text-white px-5 py-2.5 rounded-md text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 shadow-md transition-transform duration-150 active:scale-[0.97]"
          >
            <UserPlus size={14} /> Пригласить
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <section className="vz-studio-panel bg-white/70 border border-subtle rounded-xl p-4 md:p-5">
          <div className="flex items-center gap-2 mb-4">
            <Users size={16} className="text-brand-400" />
            <h3 className="text-sm font-bold uppercase tracking-widest text-brand-800">Активные сотрудники</h3>
            <span className="ml-auto text-[10px] font-bold text-brand-400">{members.length}</span>
          </div>
          {loading ? (
            <div className="space-y-3">
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </div>
          ) : members.length === 0 ? (
            <p className="text-sm text-brand-400 py-10 text-center">В студии пока никого нет.</p>
          ) : (
            <ul className="space-y-3">
              {members.map((member) => (
                <li key={member.id} className="border border-brand-50 rounded-xl p-4 flex items-start gap-3">
                  <Avatar url={member.avatarUrl} name={member.name} ownerId={member.id} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h4 className="vz-entity-title text-brand-900 truncate">{member.name}</h4>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-brand-500">
                        {ORG_ROLE_LABELS[member.orgRole || ''] || member.orgRole || '—'}
                      </span>
                    </div>
                    <p className="text-xs text-brand-500 truncate mt-0.5">{member.email}</p>
                    <div className="mt-2">
                      <PermissionBadges permissions={member.permissions} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="vz-studio-panel bg-white/70 border border-subtle rounded-xl p-4 md:p-5">
          <div className="flex items-center gap-2 mb-4">
            <Mail size={16} className="text-brand-400" />
            <h3 className="text-sm font-bold uppercase tracking-widest text-brand-800">Ожидающие приглашения</h3>
            <span className="ml-auto text-[10px] font-bold text-brand-400">{invites.length}</span>
          </div>
          {loading ? (
            <div className="space-y-3">
              <SkeletonRow />
              <SkeletonRow />
            </div>
          ) : invites.length === 0 ? (
            <p className="text-sm text-brand-400 py-10 text-center">Нет открытых приглашений.</p>
          ) : (
            <ul className="space-y-3">
              {invites.map((invite) => (
                <li key={invite.id} className="border border-brand-50 rounded-xl p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-brand-900 truncate">{invite.email}</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-brand-500 mt-1">
                        {ORG_ROLE_LABELS[invite.role] || invite.role}
                      </p>
                      <p className="text-xs text-brand-400 mt-1">
                        Истекает {new Date(invite.expiresAt).toLocaleDateString('ru-RU')}
                      </p>
                    </div>
                    {isDirector && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="Скопировать новую ссылку"
                          onClick={() => void handleCopy(invite)}
                          className="p-2 text-brand-400 hover:text-brand-900 rounded-md hover:bg-brand-50 transition-colors active:scale-[0.97]"
                        >
                          <Copy size={14} />
                        </button>
                        <button
                          type="button"
                          title="Отправить повторно"
                          onClick={() => handleResend(invite)}
                          className="p-2 text-brand-400 hover:text-brand-900 rounded-md hover:bg-brand-50 transition-colors active:scale-[0.97]"
                        >
                          <RotateCw size={14} />
                        </button>
                        <button
                          type="button"
                          title="Отозвать"
                          onClick={() => handleRevoke(invite)}
                          className="p-2 text-brand-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors active:scale-[0.97]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {isDirector && (
        <section className="mt-8 max-w-xl border border-red-100 bg-white rounded-xl p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-red-700 mb-2">Удаление студии</h3>
          <p className="text-sm text-brand-500 mb-4">
            Удалить студию может только директор. После запроса — пауза 3 дня, чтобы её не закрыли сразу за вас.
            Проекты останутся у дизайнеров, журнал работы сохранится.
          </p>
          {pendingDelete && org?.deletionScheduledAt ? (
            <div className="space-y-3">
              <p className="text-sm text-brand-800">
                Удаление запланировано на {new Date(org.deletionScheduledAt).toLocaleString('ru-RU')}.
                Осталось: {formatDeletionWait(org.deletionScheduledAt)}.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCancelDelete}
                  disabled={deleting}
                  className="px-4 py-2.5 rounded-md text-xs font-bold uppercase tracking-widest border border-subtle text-brand-700 hover:bg-brand-50 disabled:opacity-60"
                >
                  Отменить удаление
                </button>
                {canFinalize && (
                  <button
                    type="button"
                    onClick={handleFinalizeDelete}
                    disabled={deleting}
                    className="px-4 py-2.5 rounded-md text-xs font-bold uppercase tracking-widest bg-red-600 text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    {deleting ? 'Удаление…' : 'Удалить сейчас'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">
                  Введите название студии для подтверждения
                </span>
                <input
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  placeholder={org?.name || ''}
                  className="w-full border border-brand-200 rounded-lg p-2.5 text-sm outline-none focus:ring-1 focus:ring-red-600"
                />
              </label>
              <button
                type="button"
                onClick={handleRequestDelete}
                disabled={deleting || !confirmName.trim()}
                className="px-4 py-2.5 rounded-md text-xs font-bold uppercase tracking-widest bg-red-600 text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deleting ? 'Отправка…' : 'Запросить удаление'}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
