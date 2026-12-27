
import React, { useState } from 'react';
import { User, UserRole } from '../types';
import { updateUserProfile } from '../services/dataService';
import { Loader2, ArrowLeft, CheckCircle2, Mail } from 'lucide-react';

interface OnboardingProps {
  user: User;
  onComplete: (updatedUser: User) => void;
  onBack: () => void;
}

export const Onboarding: React.FC<OnboardingProps> = ({ user, onComplete, onBack }) => {
  const [formData, setFormData] = useState({
    phone: user.phone || '',
    education: user.education || '',
    bio: user.bio || '',
    city: user.city || '',
  });
  const [loading, setLoading] = useState(false);

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const updated = await updateUserProfile(user.id, {
        phone: formData.phone,
        education: formData.education,
        bio: formData.bio,
        city: formData.city,
      });
      onComplete(updated);
    } catch (err) {
      console.error(err);
      alert('Ошибка при сохранении данных.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#FAF8F6] flex flex-col items-center justify-center p-6 animate-fade-in">
      <div className="max-w-lg w-full bg-white shadow-xl rounded-sm p-8 border border-brand-100 relative">
        <button onClick={onBack} className="absolute top-4 left-4 text-brand-400 hover:text-brand-800 flex items-center gap-2 text-[10px] uppercase tracking-wider font-bold transition-colors duration-150">
          <ArrowLeft size={14} /> Выйти
        </button>

        <div className="text-center mb-8 pt-4">
          <h2 className="text-2xl font-serif font-bold text-brand-800 mb-2">Завершение регистрации</h2>
          <p className="text-xs text-brand-500">Почта уже привязана. Осталось указать, как с вами связаться.</p>
        </div>

        <form onSubmit={handleSubmitForm} className="space-y-4">
          <div className="border border-brand-100 rounded-sm overflow-hidden">
            <div className="flex items-center gap-3 p-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 shrink-0">
                <Mail size={14} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-widest font-bold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 size={12} /> Почта привязана
                </p>
                <p className="text-sm text-brand-800 truncate">{user.email}</p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">ФИО</label>
            <input disabled value={user.name || ''} className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm text-sm text-brand-500" />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Телефон <span className="text-red-500">*</span></label>
            <input required value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} placeholder="+7 (999) 000-00-00" className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm outline-none focus:border-gray-900 transition-colors duration-150 text-sm" />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Город <span className="text-red-500">*</span></label>
            <input required value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} placeholder="Москва" className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm outline-none focus:border-gray-900 transition-colors duration-150 text-sm" />
          </div>

          {user.role === UserRole.DESIGNER && (
            <>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Образование</label>
                <input value={formData.education} onChange={(e) => setFormData({ ...formData, education: e.target.value })} placeholder="МАРХИ" className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm outline-none focus:border-gray-900 transition-colors duration-150 text-sm" />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">О себе</label>
                <textarea rows={3} value={formData.bio} onChange={(e) => setFormData({ ...formData, bio: e.target.value })} placeholder="Опыт, стиль..." className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm outline-none focus:border-gray-900 transition-colors duration-150 text-sm" />
              </div>
            </>
          )}

          <div className="pt-4">
            <button type="submit" disabled={loading} className="w-full py-4 bg-brand-800 text-white hover:bg-brand-900 rounded-sm uppercase text-xs font-bold tracking-widest flex items-center justify-center transition-colors duration-150 shadow-lg active:scale-[0.97]">
              {loading ? <Loader2 size={18} className="animate-spin" /> : 'Перейти в кабинет'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
