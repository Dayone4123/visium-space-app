
import React, { useState, useEffect, useRef } from 'react';
import { Modal } from './Modal';
import { User, UserRole } from '../types';
import { AvatarUploadError, inspectAvatarFile } from '../services/avatar';
import {
  updateUserProfile,
  uploadUserAvatar,
  terminateOwnAccount,
  revokeMarketingConsent,
  fetchOwnProfile,
} from '../services/dataService';
import { Loader2, Camera, Trash2, AlertTriangle, CheckCircle2, Mail, Bell, LogOut, ChevronDown } from 'lucide-react';
import { Avatar } from './Avatar';
import toast from 'react-hot-toast';
import { disconnectMax, openMaxLink } from '../services/maxLink';
import { PasswordSettings } from './PasswordSettings';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  onUpdate: (user: User) => void;
  onLogout: () => void;
}

const roleLabel = (role?: UserRole) => {
  if (role === UserRole.DESIGNER) return 'Дизайнер';
  if (role === UserRole.ADMIN) return 'Модератор';
  return 'Клиент';
};

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onUpdate,
  onLogout,
}) => {
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    education: '',
    bio: '',
    city: '',
  });
  const [loading, setLoading] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [maxLoading, setMaxLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const isDesigner = user.role === UserRole.DESIGNER;

  useEffect(() => {
    if (!user) return;
    setFormData({
      name: user.name || '',
      phone: user.phone || '',
      education: user.education || '',
      bio: user.bio || '',
      city: user.city || '',
    });
  }, [user, isOpen]);

  useEffect(() => () => {
    mountedRef.current = false;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const refreshBinding = async () => {
      const fresh = await fetchOwnProfile(user.id);
      if (active && fresh && (
        fresh.maxUserId !== user.maxUserId || fresh.maxChatId !== user.maxChatId
      )) onUpdate(fresh);
    };
    void refreshBinding();
    window.addEventListener('focus', refreshBinding);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshBinding);
    };
  }, [isOpen, onUpdate, user.id, user.maxChatId, user.maxUserId]);

  const clearPreview = () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreviewUrl(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const updated = await updateUserProfile(user.id, {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        education: formData.education.trim(),
        bio: formData.bio.trim(),
        city: formData.city.trim(),
      });
      onUpdate(updated);
      toast.success('Профиль сохранён');
      onClose();
    } catch (err) {
      console.error(err);
      toast.error('Не удалось сохранить профиль');
    } finally {
      setLoading(false);
    }
  };

  const handleRevokeMarketing = async () => {
    try {
      setLoading(true);
      const updated = await revokeMarketingConsent(user.id);
      onUpdate(updated);
      toast.success('Согласие на рекламные сообщения отозвано');
    } catch (err) {
      console.error(err);
      toast.error('Не удалось отозвать согласие');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (confirmPhrase.trim() !== 'УДАЛИТЬ') {
      toast.error('Введите слово УДАЛИТЬ заглавными буквами.');
      return;
    }

    setIsDeleting(true);
    try {
      await terminateOwnAccount('УДАЛИТЬ');
      onLogout();
    } catch (err: any) {
      console.error(err);
      toast.error('Ошибка при удалении: ' + (err.message || 'Попробуйте позже'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConnectMax = async () => {
    setMaxLoading(true);
    try {
      await openMaxLink();
      toast.success('Завершите подключение в MAX, затем снова откройте профиль');
    } catch (err) {
      console.error(err);
      toast.error('Не удалось открыть подключение MAX');
    } finally {
      setMaxLoading(false);
    }
  };

  const handleDisconnectMax = async () => {
    setMaxLoading(true);
    try {
      await disconnectMax();
      onUpdate({ ...user, maxUserId: undefined, maxChatId: undefined, maxLinkedAt: undefined });
      toast.success('Уведомления MAX отключены');
    } catch (err) {
      console.error(err);
      toast.error('Не удалось отключить MAX');
    } finally {
      setMaxLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingAvatar) return;
    try {
      await inspectAvatarFile(file);
    } catch (err) {
      console.error('avatar upload failed');
      toast.error(err instanceof AvatarUploadError ? err.message : 'Не удалось обновить фото. Прежнее фото сохранено.');
      return;
    }
    const preview = URL.createObjectURL(file);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = preview;
    setPreviewUrl(preview);
    setUploadingAvatar(true);
    try {
      const objectPath = await uploadUserAvatar(user.id, file);
      if (!mountedRef.current) return;
      onUpdate({ ...user, avatarUrl: objectPath });
      clearPreview();
    } catch (err) {
      if (!mountedRef.current) return;
      clearPreview();
      console.error('avatar upload failed');
      toast.error(err instanceof AvatarUploadError ? err.message : 'Не удалось обновить фото. Прежнее фото сохранено.');
    } finally {
      if (mountedRef.current) setUploadingAvatar(false);
    }
  };

  const fieldLabel = 'vz-profile-label block mb-1.5';
  const fieldInput = 'vz-profile-input w-full';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Профиль" maxWidth="max-w-2xl" panelClassName="vz-profile-modal" followVisualViewport>
      <div className="vz-profile-content">
        <form onSubmit={handleSubmit} className="vz-profile-content">
          <div className="vz-profile-identity">
            <button
              type="button"
              className="vz-profile-photo relative group shrink-0 active:scale-[0.97] transition-transform duration-150 disabled:cursor-wait"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              aria-busy={uploadingAvatar}
              aria-label="Сменить фото"
            >
              <Avatar url={previewUrl || user.avatarUrl} name={formData.name || user.name} ownerId={user.id} size="2xl" className="vz-profile-portrait" />
              <span className="vz-profile-camera">
                {uploadingAvatar ? <Loader2 className="animate-spin text-white" size={18} /> : <Camera className="text-white" size={18} />}
              </span>
              {uploadingAvatar && <span className="sr-only">Загрузка фото</span>}
              <input
                ref={fileInputRef}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingAvatar}
                onChange={handleFileChange}
              />
            </button>
            <div className="min-w-0 flex-1">
              <p className="vz-profile-name">{formData.name || 'Без имени'}</p>
              <p className="vz-profile-description mt-1">
                {roleLabel(user.role)}
                {formData.city ? ` · ${formData.city}` : ''}
              </p>
            </div>
          </div>

          <section className="vz-profile-section">
            <h4 className="vz-profile-heading">Каналы связи</h4>
            <div className="vz-profile-channels">
              <div className="vz-profile-channel">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 shrink-0">
                  <Mail size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="vz-profile-channel-name">Почта</span>
                    <span className="vz-profile-status inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 size={12} /> Привязана
                    </span>
                  </div>
                  <p className="vz-profile-email mt-1">{user.email || '—'}</p>
                  <p className="vz-profile-description mt-1">Почта для входа. Изменить её нельзя.</p>
                </div>
              </div>

              <div className="vz-profile-channel">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-brand-600 shrink-0">
                  <Bell size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="vz-profile-channel-name">Уведомления</span>
                    <span className="vz-profile-status inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 size={12} /> В кабинете
                    </span>
                  </div>
                  <p className="vz-profile-description mt-1">
                    События проекта в центре внимания.
                  </p>
                </div>
              </div>

              <div className="vz-profile-channel">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f4f1ff] shrink-0">
                  <img src="/max-logo.svg" alt="" className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="vz-profile-channel-name">MAX</span>
                    {user.maxUserId ? (
                      <span className="vz-profile-status inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 size={12} /> Подключён
                      </span>
                    ) : (
                      <span className="vz-profile-description">По желанию</span>
                    )}
                  </div>
                  <p className="vz-profile-description mt-1">
                    Файлы, комментарии, согласования и этапы проекта.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={user.maxUserId ? handleDisconnectMax : handleConnectMax}
                  disabled={maxLoading}
                  className="vz-profile-secondary vz-profile-channel-action disabled:opacity-50"
                >
                  {maxLoading ? <Loader2 size={14} className="animate-spin" /> : user.maxUserId ? 'Отключить' : 'Подключить'}
                </button>
              </div>
            </div>
            {user.consentMarketing && (
              <div className="mt-3 flex items-center justify-between gap-3 border border-brand-100 rounded-sm p-3.5">
                <div><p className="text-xs font-bold text-brand-800">Рекламные сообщения</p><p className="text-[11px] text-brand-400">Согласие можно отозвать в любое время.</p></div>
                <button type="button" onClick={handleRevokeMarketing} disabled={loading} className="text-[10px] font-bold uppercase tracking-wider text-red-600 disabled:opacity-50">Отозвать</button>
              </div>
            )}
          </section>

          <section className="vz-profile-section">
          <h4 className="vz-profile-heading">Личные данные</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
            <div className="sm:col-span-2">
              <label htmlFor="vz-profile-name" className={fieldLabel}>Имя / ФИО</label>
              <input
                className={fieldInput}
                id="vz-profile-name" autoComplete="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="vz-profile-phone" className={fieldLabel}>Телефон</label>
              <input
                className={fieldInput}
                id="vz-profile-phone" autoComplete="tel" type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="+7..."
              />
            </div>
            <div>
              <label htmlFor="vz-profile-city" className={fieldLabel}>Город</label>
              <input
                className={fieldInput}
                id="vz-profile-city" autoComplete="address-level2"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
              />
            </div>
            {isDesigner && (
              <div className="sm:col-span-2">
                <label htmlFor="vz-profile-education" className={fieldLabel}>Образование</label>
                <input
                  className={fieldInput}
                  id="vz-profile-education"
                value={formData.education}
                  onChange={(e) => setFormData({ ...formData, education: e.target.value })}
                />
              </div>
            )}
            {isDesigner && (
              <div className="sm:col-span-2">
                <label htmlFor="vz-profile-bio" className={fieldLabel}>О себе</label>
                <textarea
                  className={fieldInput}
                  rows={2}
                  id="vz-profile-bio"
                value={formData.bio}
                  onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || isDeleting}
            className="vz-primary-action vz-profile-save w-full mt-4 px-6 disabled:opacity-50"
          >
            {loading ? <Loader2 size={16} className="animate-spin mx-auto" /> : 'Сохранить профиль'}
          </button>
          </section>
        </form>

        {isOpen && <PasswordSettings key={user.id} userId={user.id} />}

        <section className="vz-profile-section">
          <h4 className="vz-profile-heading">Аккаунт</h4>
          <button type="button" disabled={loading || uploadingAvatar || isDeleting || maxLoading}
            onClick={() => { onClose(); onLogout(); }}
            className="vz-profile-secondary flex w-full items-center justify-center gap-2 disabled:opacity-50">
            <LogOut size={16} /> Выйти из аккаунта
          </button>
        </section>

        <details className="vz-profile-section vz-profile-accordion vz-profile-danger">
          <summary className="vz-profile-summary"><span className="vz-profile-icon text-red-600"><AlertTriangle size={18} /></span><span className="min-w-0 flex-1"><span className="vz-profile-summary-title">Удаление аккаунта</span><span className="vz-profile-description block">Необратимое действие</span></span><ChevronDown size={18} className="vz-profile-chevron shrink-0" /></summary>
          <div className="vz-profile-expanded">
            {!showDeleteConfirm ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-start md:items-center gap-3 text-red-700 min-w-0 md:flex-1">
                  <AlertTriangle size={18} className="shrink-0 mt-0.5 md:mt-0" />
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold">Опасная зона</h4>
                    <p className="text-xs text-brand-500 leading-snug mt-1 md:mt-0.5">
                      Удаление безвозвратно стирает профиль, файлы и переписку. Журнал согласий может храниться в обезличенном виде по закону.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="vz-profile-delete text-red-600 hover:text-red-700 flex items-center justify-center gap-2 border border-red-200 px-3 py-2 hover:bg-red-50 transition-colors"
                >
                  <Trash2 size={14} /> Удалить профиль и все данные
                </button>
              </div>
            ) : (
              <div className="vz-profile-confirm rounded-xl border border-red-100 p-3">
                <div className="md:flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-red-700 mb-2">
                    <AlertTriangle size={16} />
                    <h4 className="text-sm font-semibold">Опасная зона</h4>
                  </div>
                  <p className="text-xs text-red-800 font-medium mb-2 leading-snug">
                    Это действие нельзя отменить. Введите слово <span className="font-bold">УДАЛИТЬ</span> для подтверждения.
                  </p>
                  <input
                    type="text"
                    value={confirmPhrase}
                    onChange={(e) => setConfirmPhrase(e.target.value)}
                    placeholder="УДАЛИТЬ"
                    className="vz-profile-input w-full"
                  />
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mt-3 md:mt-0 shrink-0">
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    disabled={isDeleting || confirmPhrase.trim() !== 'УДАЛИТЬ'}
                    className="bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2.5 rounded-sm text-[10px] font-bold uppercase tracking-widest transition-colors duration-150 shadow-sm flex items-center justify-center gap-2 active:scale-[0.97]"
                  >
                    {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    Удалить безвозвратно
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowDeleteConfirm(false); setConfirmPhrase(''); }}
                    disabled={isDeleting}
                    className="text-slate-500 hover:text-slate-800 px-4 py-2.5 border border-slate-200 hover:bg-slate-50 rounded-sm text-[10px] font-bold uppercase tracking-widest text-center transition-colors duration-150"
                  >
                    Отмена
                  </button>
                </div>
              </div>
            )}
          </div>
        </details>
      </div>
    </Modal>
  );
};
