
import React, { useState, useEffect, useRef } from 'react';
import { Modal } from './Modal';
import { Project, User } from '../types';
import { projectLifeLabel } from '../constants';
import { isBlankProjectConcept, requestProjectAssignedTelegramNotify, updateProject, uploadProjectCover } from '../services/dataService';
import { getSignedViewUrl } from '../services/s3Service';
import { Loader2, Camera, Image as ImageIcon, X } from 'lucide-react';
import { toast } from 'react-hot-toast';

interface EditProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  onProjectUpdated: (project: Project) => void;
  currentUser?: User;
}

export const EditProjectModal: React.FC<EditProjectModalProps> = ({
  isOpen,
  onClose,
  project,
  onProjectUpdated,
  currentUser
}) => {
  // Main fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [clientEmail, setClientEmail] = useState('');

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

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [coverRemoved, setCoverRemoved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (project && isOpen && !submittingRef.current) {
      // Reset/Set Basic Fields
      setName(project.name || '');
      setDescription(isBlankProjectConcept(project.description) ? '' : (project.description || ''));

      // 🔥 FIX: Prioritize the linked client's email if available, otherwise use the temporary email string
      // This fixes the "sticking" issue and ensures we edit the actual user's email
      setClientEmail(project.clientEmail || project.client?.email || '');

      // Parse Address
      const rawAddr = project.address || '';
      if (rawAddr.includes('|')) {
        const parts = rawAddr.split('|').map(s => s.trim());
        setAddressParts({
          city: parts[0] || '',
          jk: parts[1] || '',
          street: parts[2] || '',
          house: parts[3] || '',
          flat: parts[4] || ''
        });
      } else {
        // Legacy parse or simple string
        const parts = rawAddr.split(',').map(s => s.trim());
        setAddressParts({
          city: parts[0] || '',
          jk: '',
          street: parts[1] || '',
          house: '',
          flat: parts[2] || ''
        });
      }

      // Parse Area
      const rawArea = project.area || '';
      if (rawArea.includes('|')) {
        const parts = rawArea.split('|').map(s => s.trim());
        setAreaParts({
          size: parts[0] || '',
          type: parts[1] || 'Вторичка',
          rooms: parts[2] || ''
        });
      } else {
        setAreaParts({
          size: rawArea.replace(' м²', '') || '',
          type: 'Вторичка',
          rooms: ''
        });
      }

      // Resolve Preview URL
      const resolvePreview = async () => {
        if (project.coverUrl) {
          if (project.coverUrl.startsWith('#s3-path-')) {
            const path = project.coverUrl.replace('#s3-path-', '');
            try {
              const signed = await getSignedViewUrl(path);
              setPreviewUrl(signed);
            } catch {
              setPreviewUrl(null);
            }
          } else {
            setPreviewUrl(project.coverUrl);
          }
        } else {
          setPreviewUrl(null);
        }
      };
      resolvePreview();
      setCoverFile(null);
      setCoverRemoved(false);
    }
  }, [project, isOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setCoverFile(file);
      setCoverRemoved(false);
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
    }
  };

  const handleRemoveCover = () => {
    setCoverFile(null);
    setPreviewUrl(null);
    setCoverRemoved(true);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    let saveTimer: ReturnType<typeof setTimeout> | undefined;

    try {
      let finalCoverUrl = project.coverUrl;

      if (coverFile) {
        finalCoverUrl = await uploadProjectCover(project.id, coverFile);
      } else if (coverRemoved) {
        finalCoverUrl = '';
      }

      // Reconstruct strings with sanitization to prevent pipe injections
      const sanitize = (str: string) => str.replace(/\|/g, '').trim();

      const finalAddress = `${sanitize(addressParts.city)}|${sanitize(addressParts.jk)}|${sanitize(addressParts.street)}|${sanitize(addressParts.house)}|${sanitize(addressParts.flat)}`;
      const finalArea = `${sanitize(areaParts.size)}|${sanitize(areaParts.type)}|${sanitize(areaParts.rooms)}`;

      const updates: Partial<Project> & { clientEmail?: string } = {
        name,
        description: isBlankProjectConcept(description) ? '' : description.trim(),
        clientEmail,
        address: finalAddress,
        area: finalArea,
      };

      if (coverRemoved && !coverFile) {
        updates.coverUrl = '';
      }

      const previousEmail = (project.clientEmail || project.client?.email || '').trim().toLowerCase();
      const nextEmail = clientEmail.trim().toLowerCase();

      const updatedProject = await Promise.race([
        updateProject(project.id, updates),
        new Promise<never>((_, reject) => {
          saveTimer = setTimeout(() => reject(new Error('Не удалось сохранить проект. Если обложка уже появилась, обновите страницу.')), 25000);
        }),
      ]);

      onProjectUpdated({
        ...project,
        ...updatedProject,
        coverUrl: coverFile ? finalCoverUrl : updatedProject.coverUrl,
        files: project.files,
        designer: project.designer,
        client: updatedProject.client
      });
      if (nextEmail && nextEmail !== previousEmail) {
        if (updatedProject.invitationDelivery === 'accepted') {
          toast.success('Клиент изменён. Приглашение отправлено.');
        } else {
          toast.error('Клиент изменён, но приглашение отправить не удалось. Новый клиент может войти на сайте со своей почтой.');
        }
        requestProjectAssignedTelegramNotify(project.id);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Не удалось обновить проект.');
      console.error("Update Project Error:", err);
    } finally {
      if (saveTimer) clearTimeout(saveTimer);
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Сведения об объекте" maxWidth="max-w-5xl">
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col md:grid md:grid-cols-12 md:gap-6 md:items-start">
          <div className="w-full md:col-span-3">
            <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-2 font-bold">Обложка</label>
            {previewUrl ? (
              <div className="relative aspect-[4/3] w-full rounded-sm overflow-hidden border border-brand-100 group">
                <img src={previewUrl} alt="Cover Preview" className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity md:flex hidden items-center justify-center gap-4">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="p-2 bg-white rounded-full text-brand-800 shadow-lg hover:scale-110 transition-transform"><Camera size={16} /></button>
                  <button type="button" onClick={handleRemoveCover} className="p-2 bg-white rounded-full text-red-600 shadow-lg hover:scale-110 transition-transform"><X size={16} /></button>
                </div>
                <div className="absolute bottom-2 right-2 flex gap-2 md:hidden">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="p-2 bg-white rounded-full text-brand-800 shadow-lg"><Camera size={16} /></button>
                  <button type="button" onClick={handleRemoveCover} className="p-2 bg-white rounded-full text-red-600 shadow-lg"><X size={16} /></button>
                </div>
              </div>
            ) : (
              <div onClick={() => fileInputRef.current?.click()} className="aspect-[4/3] w-full border-2 border-dashed border-brand-200 rounded-sm bg-brand-50 hover:bg-brand-100 hover:border-brand-400 transition-all flex flex-col items-center justify-center cursor-pointer group">
                <ImageIcon size={24} className="text-brand-300 group-hover:text-brand-500 mb-2" />
                <span className="text-[9px] text-brand-500 font-bold uppercase tracking-widest">Загрузить</span>
              </div>
            )}
            <input ref={fileInputRef} type="file" hidden accept="image/*" onChange={handleFileChange} />
          </div>

          <div className="flex-1 md:col-span-9 grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3 mt-5 md:mt-0">
            <div className="md:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Название проекта *</label>
              <input required className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors" value={name} onChange={e => setName(e.target.value)} />
              <p className="mt-1 text-[10px] text-brand-400">Например: ЖК Рассказово или Квартира на Ленина</p>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Статус</label>
              <div className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm text-sm text-brand-800">
                {projectLifeLabel(project.status)}
              </div>
              <p className="mt-1 text-[10px] text-brand-400">Меняется в «Ходе работы». Этап «Выполнено» закрывает проект.</p>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Почта клиента</label>
              <input
                type="email"
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={clientEmail}
                onChange={e => setClientEmail(e.target.value)}
                placeholder="client@example.com"
              />
              <p className="mt-1 text-[10px] text-brand-400">При смене почты клиенту придёт письмо со ссылкой на сервис.</p>
            </div>
            <div className="md:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1.5 font-bold">Описание концепции</label>
              <textarea
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                rows={4}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Если оставить пустым, клиент увидит, что концепция ещё готовится"
              />
            </div>
          </div>
        </div>

        <div className="h-px bg-brand-100 w-full" />

        <div>
          <h4 className="text-xs font-bold text-brand-800 uppercase tracking-widest mb-3">Параметры объекта</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Общая площадь (м²)</label>
              <input
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors font-mono"
                value={areaParts.size}
                onChange={(e) => setAreaParts({ ...areaParts, size: e.target.value })}
                placeholder="100"
              />
              <p className="mt-1 text-[10px] text-brand-400">Площадь по плану БТИ, в м²</p>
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

        <div>
          <h4 className="text-xs font-bold text-brand-800 uppercase tracking-widest mb-3">Локация</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[1.15fr_1.15fr_1.5fr_0.7fr_0.7fr] gap-x-4 gap-y-3">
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
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Жилой комплекс</label>
              <input
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={addressParts.jk}
                onChange={(e) => setAddressParts({ ...addressParts, jk: e.target.value })}
                placeholder="ЖК..."
              />
            </div>
            <div className="sm:col-span-2 md:col-span-1">
              <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-1 font-bold">Улица</label>
              <input
                className="w-full p-2.5 bg-brand-50 border border-brand-100 rounded-sm focus:border-gray-900 outline-none text-sm transition-colors"
                value={addressParts.street}
                onChange={(e) => setAddressParts({ ...addressParts, street: e.target.value })}
                placeholder="Ленина"
              />
            </div>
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

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="pt-1 flex flex-col sm:flex-row justify-end gap-3 border-t border-brand-100">
          <button type="button" onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-brand-400 hover:text-brand-800 text-center" disabled={submitting}>Отмена</button>
          <button type="submit" className="px-6 py-3 bg-brand-800 hover:bg-brand-900 text-white rounded-sm text-[10px] font-bold uppercase tracking-widest transition-colors flex items-center justify-center shadow-md" disabled={submitting}>
            {submitting && <Loader2 size={14} className="animate-spin mr-2" />}
            {submitting && coverFile ? 'Сохранение обложки…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
