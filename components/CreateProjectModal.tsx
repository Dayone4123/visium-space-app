
import React, { useState, useRef } from 'react';
import { Modal } from './Modal';
import { Project, User } from '../types';
import { createNewProject, requestProjectAssignedTelegramNotify, uploadProjectCover } from '../services/dataService';
import { Camera, Image as ImageIcon, Loader2, X } from 'lucide-react';
import { toast } from 'react-hot-toast';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  designerId: string;
  onProjectCreated: (project: Project) => void;
  designers?: User[]; // When provided, shows designer selector (admin mode)
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  onClose,
  designerId,
  onProjectCreated,
  designers
}) => {
  // Basic info
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [selectedDesignerId, setSelectedDesignerId] = useState(designerId);

  // Synchronous lock for race conditions
  const isSubmittingRef = React.useRef(false);

  // Granular Address State
  const [addressParts, setAddressParts] = useState({
    city: '',
    jk: '',
    street: '',
    house: '',
    flat: ''
  });

  // Granular Area State
  const [areaParts, setAreaParts] = useState({
    size: '',
    type: 'Вторичка',
    rooms: ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      // Construct composite strings
      const finalAddress = `${addressParts.city}|${addressParts.jk}|${addressParts.street}|${addressParts.house}|${addressParts.flat}`;
      const finalArea = `${areaParts.size}|${areaParts.type}|${areaParts.rooms}`;

      const projectData = {
        name,
        description,
        clientEmail,
        address: finalAddress,
        area: finalArea
      };

      const newProject = await createNewProject(projectData, designers ? selectedDesignerId : designerId);
      let created = newProject;

      if (coverFile) {
        try {
          const coverUrl = await uploadProjectCover(newProject.id, coverFile);
          created = { ...newProject, coverUrl };
        } catch (coverErr) {
          console.error(coverErr);
          toast.error('Проект создан, но обложку загрузить не удалось. Добавьте её через «Редактировать».');
        }
      }

      if (clientEmail.trim()) {
        if (newProject.invitationDelivery === 'accepted') {
          toast.success('Проект создан. Приглашение клиенту отправлено.');
        } else {
          toast.error('Проект создан, но приглашение отправить не удалось. Клиент может войти на сайте со своей почтой.');
        }
        requestProjectAssignedTelegramNotify(created.id);
      } else {
        toast.success('Проект создан.');
      }

      onProjectCreated(created);
      handleClose();
    } catch (err) {
      setError('Не удалось создать проект.');
      console.error(err);
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleClose = () => {
    onClose();
    // Reset form
    setName('');
    setDescription('');
    setClientEmail('');
    setAddressParts({ city: '', jk: '', street: '', house: '', flat: '' });
    setAreaParts({ size: '', type: 'Вторичка', rooms: '' });
    setCoverFile(null);
    setPreviewUrl(null);
    if (coverInputRef.current) coverInputRef.current.value = '';
    if (designers?.length) setSelectedDesignerId(designers[0]?.id || '');
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Создать проект" maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-6">

        <div className="flex flex-col md:flex-row gap-6">
          <div className="w-full md:w-1/3 flex-shrink-0">
            <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-2 font-bold">Обложка</label>
            {previewUrl ? (
              <div className="relative aspect-[4/3] w-full rounded-sm overflow-hidden border border-brand-100 group">
                <img src={previewUrl} alt="Cover Preview" className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity md:flex hidden items-center justify-center gap-4">
                  <button type="button" onClick={() => coverInputRef.current?.click()} className="p-2 bg-white rounded-full text-brand-800 shadow-lg hover:scale-110 transition-transform"><Camera size={16} /></button>
                  <button type="button" onClick={() => { setCoverFile(null); setPreviewUrl(null); if (coverInputRef.current) coverInputRef.current.value = ''; }} className="p-2 bg-white rounded-full text-red-600 shadow-lg hover:scale-110 transition-transform"><X size={16} /></button>
                </div>
                <div className="absolute bottom-2 right-2 flex gap-2 md:hidden">
                  <button type="button" onClick={() => coverInputRef.current?.click()} className="p-2 bg-white rounded-full text-brand-800 shadow-lg"><Camera size={16} /></button>
                  <button type="button" onClick={() => { setCoverFile(null); setPreviewUrl(null); if (coverInputRef.current) coverInputRef.current.value = ''; }} className="p-2 bg-white rounded-full text-red-600 shadow-lg"><X size={16} /></button>
                </div>
              </div>
            ) : (
              <div onClick={() => coverInputRef.current?.click()} className="aspect-[4/3] w-full border-2 border-dashed border-brand-200 rounded-sm bg-brand-50 hover:bg-brand-100 hover:border-brand-400 transition-all flex flex-col items-center justify-center cursor-pointer group">
                <ImageIcon size={24} className="text-brand-300 group-hover:text-brand-500 mb-2" />
                <span className="text-[9px] text-brand-500 font-bold uppercase tracking-widest">Загрузить</span>
              </div>
            )}
            <input
              ref={coverInputRef}
              type="file"
              hidden
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setCoverFile(file);
                setPreviewUrl(URL.createObjectURL(file));
              }}
            />
          </div>

          <div className="flex-1 space-y-4">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Название проекта *</label>
              <input required className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors" value={name} onChange={e => setName(e.target.value)} placeholder="Напр: ЖК Столица" />
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Почта клиента</label>
              <input type="email" className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors" value={clientEmail} onChange={e => setClientEmail(e.target.value)} placeholder="client@mail.ru" />
              <p className="mt-1.5 text-[11px] leading-snug text-brand-400">Клиенту придёт письмо со ссылкой на сервис и инструкцией, как войти.</p>
            </div>
          </div>
        </div>

        {designers && designers.length > 0 && (
          <>
            <div className="h-px bg-brand-100 w-full" />
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Назначить дизайнера *</label>
              <select
                required
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={selectedDesignerId}
                onChange={e => setSelectedDesignerId(e.target.value)}
              >
                <option value="">— Выберите дизайнера —</option>
                {designers.map(d => (
                  <option key={d.id} value={d.id}>{d.name} ({d.email})</option>
                ))}
              </select>
            </div>
          </>
        )}

        <div className="h-px bg-brand-100 w-full" />

        {/* SECTION 2: PARAMETERS */}
        <div>
          <h4 className="text-xs font-bold text-brand-800 uppercase tracking-widest mb-3">Параметры объекта</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Общая площадь (м²)</label>
              <input
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors font-mono"
                value={areaParts.size}
                onChange={(e) => setAreaParts({ ...areaParts, size: e.target.value })}
                placeholder="100"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Тип жилья</label>
              <select
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={areaParts.type}
                onChange={(e) => setAreaParts({ ...areaParts, type: e.target.value })}
              >
                <option value="Вторичка">Вторичка</option>
                <option value="Новостройка">Новостройка</option>
                <option value="Коммерция">Коммерция</option>
                <option value="Дом">Дом</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Комнат</label>
              <select
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={areaParts.rooms}
                onChange={(e) => setAreaParts({ ...areaParts, rooms: e.target.value })}
              >
                <option value="">Не указано</option>
                <option value="Студия">Студия</option>
                <option value="1-комн.">1-комнатная</option>
                <option value="2-комн.">2-комнатная</option>
                <option value="3-комн.">3-комнатная</option>
                <option value="4-комн.">4-комнатная</option>
                <option value="5-комн.">5-комнатная</option>
                <option value="6-комн.">6-комнатная</option>
                <option value="7-комн.">7-комнатная</option>
                <option value="8-комн.">8-комнатная</option>
                <option value="9-комн.">9-комнатная</option>
                <option value="10-комн.">10-комнатная</option>
              </select>
            </div>
          </div>
        </div>

        <div className="h-px bg-brand-100 w-full" />

        {/* SECTION 3: LOCATION */}
        <div>
          <h4 className="text-xs font-bold text-brand-800 uppercase tracking-widest mb-3">Локация</h4>
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Город</label>
                <input
                  className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                  value={addressParts.city}
                  onChange={(e) => setAddressParts({ ...addressParts, city: e.target.value })}
                  placeholder="Москва"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Жилой Комплекс</label>
                <input
                  className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                  value={addressParts.jk}
                  onChange={(e) => setAddressParts({ ...addressParts, jk: e.target.value })}
                  placeholder="ЖК..."
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Улица</label>
              <input
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={addressParts.street}
                onChange={(e) => setAddressParts({ ...addressParts, street: e.target.value })}
                placeholder="Ленина"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Дом</label>
                <input
                  className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                  value={addressParts.house}
                  onChange={(e) => setAddressParts({ ...addressParts, house: e.target.value })}
                  placeholder="15"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Квартира</label>
                <input
                  className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                  value={addressParts.flat}
                  onChange={(e) => setAddressParts({ ...addressParts, flat: e.target.value })}
                  placeholder="101"
                />
              </div>
            </div>
          </div>
        </div>

        <div>
          <div className="flex justify-between items-center mb-1">
            <label className="block text-[10px] uppercase tracking-wider text-brand-400 font-bold">Описание / Концепция</label>
          </div>
          <textarea className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors" rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="Краткие пожелания клиента..." />
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="pt-4 flex justify-end gap-3 border-t border-brand-100">
          <button type="button" onClick={handleClose} className="px-4 py-2 text-xs font-bold uppercase tracking-widest text-brand-400 hover:text-brand-800" disabled={submitting}>Отмена</button>
          <button type="submit" className="px-8 py-2 bg-brand-800 hover:bg-brand-900 text-white rounded-sm text-xs font-bold uppercase tracking-widest transition-colors flex items-center shadow-md" disabled={submitting}>
            {submitting && <Loader2 size={14} className="animate-spin mr-2" />}
            Создать проект
          </button>
        </div>
      </form>
    </Modal>
  );
};
