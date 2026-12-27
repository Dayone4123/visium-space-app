import { ContentSkeleton } from './ui/LoadingSkeleton';
import React, { useState, useEffect, useRef } from 'react';
import { User, UserRole, Questionnaire } from '../types';
import { fetchQuestionnaire, createQuestionnaire, updateQuestionnaireAnswers, completeQuestionnaire, uploadQuestionnaireFile, requestQuestionnaireRestart, confirmQuestionnaireRestart, requestQuestionnaireReadyTelegramNotify, requestQuestionnaireFileTelegramNotify, requestQuestionnaireDoneTelegramNotify } from '../services/dataService';
import { QuestionnaireWizard } from './QuestionnaireWizard';
import { DEFAULT_QUESTIONNAIRE } from '../data/defaultQuestionnaire';
import { Loader2, Upload, Download, FileText, ClipboardList, CheckCircle, AlertCircle, File as FileIcon, RotateCcw } from 'lucide-react';
import { safeHref } from '../services/safeUrl';
import { Modal } from './Modal';
import { toast } from 'react-hot-toast';

interface QuestionnaireTabProps {
    projectId: string;
    currentUser: User;
    canManage?: boolean;
    designerId?: string;
    clientId?: string | null;
    projectInfo?: {
        projectName: string;
        clientName: string;
        designerName: string;
        address?: string;
    };
}

export const QuestionnaireTab: React.FC<QuestionnaireTabProps> = ({ projectId, currentUser, canManage, projectInfo, clientId }) => {
    const [questionnaire, setQuestionnaire] = useState<Questionnaire | null>(null);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
    const [restartRequest, setRestartRequest] = useState<{ id: string; expiresAt: string } | null>(null);
    const [restartText, setRestartText] = useState('');
    const [restartError, setRestartError] = useState('');
    const [loadError, setLoadError] = useState('');
    const [saveError, setSaveError] = useState('');
    const questionnaireRef = useRef<Questionnaire | null>(null);
    const saveQueue = useRef<Promise<void>>(Promise.resolve());
    const loadRequest = useRef(0);
    const projectRef = useRef(projectId); projectRef.current = projectId;
    const acceptQuestionnaire = (q: Questionnaire | null) => { questionnaireRef.current = q; setQuestionnaire(q); };
    const fileInputRef = useRef<HTMLInputElement>(null);
    const clientFileRef = useRef<HTMLInputElement>(null);

    const isDesigner = currentUser.role === UserRole.DESIGNER || currentUser.role === UserRole.ADMIN;
    const isClient = currentUser.role === UserRole.CLIENT;
    const mayManage = currentUser.role === UserRole.DESIGNER && currentUser.id !== clientId && (canManage ?? true);
    const mayRestart = mayManage && currentUser.role === UserRole.DESIGNER;

    useEffect(() => {
        acceptQuestionnaire(null); setRestartRequest(null); setShowResetConfirm(false); setSaveError('');
        void loadQuestionnaire();
        return () => { loadRequest.current++; };
    }, [projectId, currentUser.id]);

    const loadQuestionnaire = async () => {
        const request = ++loadRequest.current;
        setLoading(true);
        setLoadError('');
        try {
            const data = await fetchQuestionnaire(projectId);
            if (request === loadRequest.current && projectRef.current === projectId) acceptQuestionnaire(data);
        } catch (e) {
            if (request === loadRequest.current) setLoadError('Не удалось загрузить бриф. Повторите загрузку — создавать анкету заново не нужно.');
        } finally {
            if (request === loadRequest.current) setLoading(false);
        }
    };

    // Дизайнер выбирает режим "по умолчанию"
    const handleChooseDefault = async () => {
        setCreating(true);
        try {
            const q = await createQuestionnaire(projectId, 'default');
            acceptQuestionnaire(q);
            if (!q.isCompleted) requestQuestionnaireReadyTelegramNotify(q.id);
        } catch (e: any) {
            console.error(e);
            alert('Ошибка: ' + e.message);
        } finally {
            setCreating(false);
        }
    };

    // Дизайнер загружает свой бриф (PDF/Word)
    const handleUploadCustom = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setUploading(true);
        try {
            // Сначала создаём запись
            const q = await createQuestionnaire(projectId, 'custom');
            // Загружаем файл
            const url = await uploadQuestionnaireFile(projectId, file, 'designer');
            await loadQuestionnaire();
            requestQuestionnaireFileTelegramNotify(q.id, 'designer');
        } catch (e: any) {
            console.error(e);
            alert('Ошибка при загрузке: ' + e.message);
        } finally {
            setUploading(false);
        }
    };

    // Клиент загружает ответ (заполненный документ)
    const handleClientUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setUploading(true);
        try {
            const url = await uploadQuestionnaireFile(projectId, file, 'client');
            await loadQuestionnaire();
            if (questionnaire?.id) {
                requestQuestionnaireFileTelegramNotify(questionnaire.id, 'client');
            }
        } catch (e: any) {
            console.error(e);
            alert('Ошибка при загрузке: ' + e.message);
        } finally {
            setUploading(false);
        }
    };

    // Сохранение прогресса анкеты
    const handleSaveProgress = async (answers: Record<string, any>, step: number) => {
        const operation = saveQueue.current.catch(() => undefined).then(async () => {
            const q = questionnaireRef.current;
            if (!q || q.projectId !== projectId) throw new Error('Обновите страницу перед сохранением брифа.');
            const next = await updateQuestionnaireAnswers(q, answers, step);
            if (projectRef.current === projectId) { acceptQuestionnaire(next); setSaveError(''); }
        });
        saveQueue.current = operation;
        try { await operation; } catch (e) { if (projectRef.current === projectId) setSaveError(e instanceof Error ? e.message : 'Бриф не сохранён. Обновите страницу.'); throw e; }
    };

    // Завершение анкеты
    const handleCompleteQuestionnaire = async (answers: Record<string, any>) => {
        const operation = saveQueue.current.catch(() => undefined).then(async () => {
            const q = questionnaireRef.current;
            if (!q || q.projectId !== projectId) throw new Error('Обновите страницу перед завершением брифа.');
            const next = await completeQuestionnaire(q, answers);
            if (projectRef.current === projectId) { acceptQuestionnaire(next); setSaveError(''); requestQuestionnaireDoneTelegramNotify(q.id); }
        });
        saveQueue.current = operation;
        try { await operation; } catch (e) { if (projectRef.current === projectId) setSaveError(e instanceof Error ? e.message : 'Бриф не сохранён. Обновите страницу.'); throw e; }
    };

    const handleRequestRestart = async () => {
        const q = questionnaireRef.current;
        if (!q || !mayRestart) return;
        setResetting(true); setRestartError(''); setRestartText('');
        try {
            const request = await requestQuestionnaireRestart(q);
            if (projectRef.current === projectId) { setRestartRequest(request); setShowResetConfirm(true); }
        } catch (e) { toast.error(e instanceof Error ? e.message : 'Не удалось создать запрос.'); }
        finally { if (projectRef.current === projectId) setResetting(false); }
    };

    // Сброс анкеты (дизайнер)
    const handleResetQuestionnaire = async () => {
        setResetting(true);
        try {
            if (!restartRequest) return;
            await confirmQuestionnaireRestart(restartRequest.id, restartText.trim());
            if (projectRef.current === projectId) {
                acceptQuestionnaire(null); setSaveError(''); setRestartRequest(null); setShowResetConfirm(false);
                toast.success('Перезапуск подтверждён. Выберите тип анкеты.');
            }
        } catch (e) {
            setRestartError(e instanceof Error ? e.message : 'Перезапуск не выполнен.');
        } finally {
            setResetting(false);
        }
    };

    const restartButton = mayRestart && <button type="button" disabled={resetting} onClick={() => void handleRequestRestart()} className="min-h-[44px] flex items-center gap-1 px-2 text-xs text-brand-500 hover:text-brand-800"><RotateCcw size={14}/>{resetting ? 'Создание запроса…' : 'Запросить перезапуск'}</button>;
    const restartDialog = <Modal isOpen={showResetConfirm && !!restartRequest} onClose={() => { if (!resetting) { setShowResetConfirm(false); setRestartRequest(null); } }} title="Подтвердить перезапуск анкеты">
        <p className="text-sm text-brand-700 mb-3">Запрос создан, ответы пока не изменены. После подтверждения клиент начнёт заполнение заново. Прежние ответы сохранятся в защищённой истории, общие помещения проекта останутся.</p>
        <label className="block text-sm text-brand-700">Для подтверждения введите ПЕРЕЗАПУСТИТЬ<input autoComplete="off" className="block mt-2 w-full min-h-[44px] border border-brand-200 rounded-lg px-3 py-2 text-base" value={restartText} onChange={e => setRestartText(e.target.value)}/></label>
        <p className="text-xs text-brand-500 mt-2">Запрос действует 10 минут. Если ответы изменятся, понадобится новый запрос.</p>
        {restartError && <p role="alert" className="text-sm text-red-700 mt-3">{restartError}</p>}
        <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" disabled={resetting} className="min-h-[44px] border border-brand-200 rounded-lg text-sm" onClick={() => { setShowResetConfirm(false); setRestartRequest(null); }}>Отмена</button><button type="button" disabled={resetting || restartText.trim() !== 'ПЕРЕЗАПУСТИТЬ'} onClick={() => void handleResetQuestionnaire()} className="min-h-[44px] px-2 rounded-lg bg-brand-900 text-white text-sm disabled:opacity-50">{resetting ? 'Перезапуск…' : 'Подтвердить перезапуск'}</button></div>
    </Modal>;

    if (loading) {
        return (
            <ContentSkeleton kind="brief" label="Загрузка анкеты" count={2}/>
        );
    }
    if (loadError) return <div role="alert" className="pt-6 text-sm text-brand-700"><p>{loadError}</p><button type="button" onClick={() => void loadQuestionnaire()} className="mt-3 min-h-[44px] px-3 border border-brand-200 rounded-lg">Повторить загрузку</button></div>;

    // ==========================
    // СОСТОЯНИЕ: Анкета не создана → Дизайнер выбирает
    // ==========================
    if (!questionnaire) {
        if (mayManage) {
            return (
                <div className="vz-brief-shell max-w-2xl mx-auto pt-4">
                    <div className="text-center mb-8">
                        <ClipboardList size={40} className="mx-auto text-brand-300 mb-3" />
                        <h3 className="text-xl font-serif font-bold text-brand-800 mb-2">Выберите тип анкеты</h3>
                        <p className="text-sm text-brand-500">Клиент получит выбранную анкету для заполнения</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Вариант 1: Анкета по умолчанию */}
                        <button
                            onClick={handleChooseDefault}
                            disabled={creating}
                            className="vz-brief-surface group p-4 text-left"
                        >
                            <div className="flex items-center gap-3 mb-3">
                                <div className="w-10 h-10 bg-brand-800 rounded-sm flex items-center justify-center group-hover:scale-110 transition-transform">
                                    <ClipboardList size={20} className="text-white" />
                                </div>
                                <h4 className="font-bold text-brand-800">Анкета по умолчанию</h4>
                            </div>
                            <p className="text-xs text-brand-500 leading-relaxed">
                                Интерактивный бриф из 9 разделов: прежний шаблон (адрес, стиль, материалы, комнаты) плюс жизнь, комплектация, свет, инженерия и контакты. Большинство пунктов — выбор из вариантов. Прогресс сохраняется.
                            </p>
                            {creating && <Loader2 size={16} className="animate-spin text-brand-400 mt-3" />}
                        </button>

                        {/* Вариант 2: Своя анкета */}
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploading}
                            className="vz-brief-surface group p-4 text-left"
                        >
                            <div className="flex items-center gap-3 mb-3">
                                <div className="w-10 h-10 bg-brand-100 rounded-sm flex items-center justify-center group-hover:bg-brand-800 transition-colors">
                                    <Upload size={20} className="text-brand-600 group-hover:text-white transition-colors" />
                                </div>
                                <h4 className="font-bold text-brand-800">Загрузить свою</h4>
                            </div>
                            <p className="text-xs text-brand-500 leading-relaxed">
                                Загрузите свой бриф в формате PDF или Word. Клиент скачает его, заполнит и загрузит обратно.
                            </p>
                            {uploading && <Loader2 size={16} className="animate-spin text-brand-400 mt-3" />}
                        </button>
                    </div>

                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={handleUploadCustom}
                        className="hidden"
                    />
                </div>
            );
        }

        // Клиент: анкета ещё не назначена
        return (
            <div className="flex flex-col items-center justify-center h-64 text-center">
                <AlertCircle size={32} className="text-brand-300 mb-3" />
                <h3 className="text-lg font-serif font-bold text-brand-800 mb-1">Анкета ещё не готова</h3>
                <p className="text-sm text-brand-500">Дизайнер пока не добавил анкету для этого проекта</p>
            </div>
        );
    }

    // ==========================
    // РЕЖИМ: Своя анкета (custom)
    // ==========================
    if (questionnaire.mode === 'custom') {
        return (
            <div className="vz-brief-shell max-w-2xl mx-auto pt-4 space-y-4 relative">
                {mayManage && (
                    <div className="flex justify-end">
                        {restartButton}
                    </div>
                )}

                {/* Модалка подтверждения сброса для кастомной анкеты */}
                {restartDialog}

                <div className="text-center mb-4 pt-4">
                    <FileText size={32} className="mx-auto text-brand-400 mb-2" />
                    <h3 className="text-lg font-serif font-bold text-brand-800">Бриф-анкета от дизайнера</h3>
                </div>

                {/* Файл дизайнера */}
                {questionnaire.designerFileUrl && (
                    <div className="vz-brief-surface p-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <FileIcon size={20} className="text-brand-600" />
                                <div>
                                    <p className="text-sm font-medium text-brand-800">Анкета от дизайнера</p>
                                    <p className="text-[10px] text-brand-400 uppercase tracking-wider">Скачайте, заполните и загрузите ответ</p>
                                </div>
                            </div>
                            <a
                                href={safeHref(questionnaire.designerFileUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="vz-brief-primary flex items-center gap-1"
                            >
                                <Download size={14} /> Скачать
                            </a>
                        </div>
                    </div>
                )}

                {/* Ответ клиента */}
                {questionnaire.clientResponseUrl ? (
                    <div className="vz-brief-success p-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <CheckCircle size={20} className="text-green-600" />
                                <div>
                                    <p className="text-sm font-medium text-green-800">Ответ клиента загружен</p>
                                </div>
                            </div>
                            <a
                                href={safeHref(questionnaire.clientResponseUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="vz-brief-primary flex items-center gap-1"
                            >
                                <Download size={14} /> Скачать ответ
                            </a>
                        </div>
                    </div>
                ) : isClient ? (
                    <div className="vz-brief-surface p-4 text-center">
                        <Upload size={28} className="mx-auto text-brand-300 mb-2" />
                        <p className="text-sm text-brand-600 mb-3">Загрузите заполненную анкету</p>
                        <button
                            onClick={() => clientFileRef.current?.click()}
                            disabled={uploading}
                            className="vz-brief-primary"
                        >
                            {uploading ? <Loader2 size={14} className="animate-spin" /> : 'Загрузить ответ'}
                        </button>
                        <input
                            ref={clientFileRef}
                            type="file"
                            accept=".pdf,.doc,.docx"
                            onChange={handleClientUpload}
                            className="hidden"
                        />
                    </div>
                ) : (
                    <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-sm text-center">
                        <p className="text-sm text-yellow-700">Клиент ещё не загрузил заполненную анкету</p>
                    </div>
                )}
            </div>
        );
    }

    // ==========================
    // РЕЖИМ: Анкета по умолчанию (default) → Интерактивный визард
    // ==========================
    const readOnly = isDesigner || questionnaire.isCompleted;

    return (
        <div className="vz-brief-shell">
            {mayManage && !questionnaire.isCompleted && (
                <div className="mb-4 p-3 vz-brief-notice flex flex-wrap gap-2 items-center justify-between flex-shrink-0">
                    <p className="text-xs text-yellow-700">
                        ⏳ Клиент ещё заполняет анкету (шаг {questionnaire.currentStep + 1})
                    </p>
                    {restartButton}
                </div>
            )}

            {mayManage && questionnaire.isCompleted && (
                <div className="mb-4 p-3 vz-brief-success flex flex-wrap gap-2 items-center justify-between flex-shrink-0">
                    <p className="text-xs text-green-700 flex items-center gap-1">
                        <CheckCircle size={14} /> Клиент заполнил анкету. Ниже — ответы.
                    </p>
                    {restartButton}
                </div>
            )}

            {/* Модалка подтверждения сброса */}
            {restartDialog}

            <QuestionnaireWizard
                key={questionnaire.id + ":" + (questionnaire.restartGeneration || 0)}
                steps={DEFAULT_QUESTIONNAIRE}
                initialAnswers={questionnaire.answers}
                initialStep={questionnaire.currentStep}
                isCompleted={questionnaire.isCompleted}
                saveError={saveError}
                onSave={handleSaveProgress}
                onComplete={handleCompleteQuestionnaire}
                readOnly={readOnly}
                projectInfo={projectInfo}
                projectId={projectId}
            />
        </div>
    );
};
