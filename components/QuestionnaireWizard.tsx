import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { QuestionnaireStep, Question, QuestionGroup, QuestionOption } from '../types';
import { ChevronLeft, ChevronRight, Check, Save, Loader2, Download, Plus, X, Info } from 'lucide-react';
import { ROOM_TYPES, ROOM_TEMPLATES, RoomType } from '../data/defaultQuestionnaire';
import {
    COLOR_MOODBOARDS,
    CUSTOM_STYLE_SLOTS,
    INTERIOR_STYLES,
    METAL_OPTIONS,
    customStyleAnswerKey,
    normalizeStyleAnswers,
    type CustomStyleSlotId,
    type StyleCustomAnswer,
} from '../data/briefAesthetics';
import { StyleCardGrid, MetalChipGrid, MoodboardGrid } from './brief/AestheticsBlocks';
import { BriefRoomIcon } from './brief/briefIcons';
import { collectStyleImagesForPdf, drawPdfColorChoices, drawPdfImageGrid } from './brief/briefPdfVisuals';
import { compressBriefStylePhoto, deleteStorageByPublicUrl, uploadBriefStylePhoto } from '../services/dataService';
import { jsPDF } from 'jspdf';
// @ts-ignore — Vite asset import
import liberationSansRegularUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url';
// @ts-ignore — Vite asset import
import liberationSansBoldUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url';

interface QuestionnaireWizardProps {
    steps: QuestionnaireStep[];
    initialAnswers: Record<string, any>;
    initialStep: number;
    isCompleted: boolean;
    saveError?: string;
    onSave: (answers: Record<string, any>, step: number) => Promise<void>;
    onComplete: (answers: Record<string, any>) => Promise<void>;
    readOnly?: boolean;
    projectId?: string;
    allowPdfDownload?: boolean;
    projectInfo?: {
        projectName: string;
        clientName: string;
        designerName: string;
        address?: string;
    };
}

// ---- Тип для выбранной комнаты ----
export interface SelectedRoom {
    id: string;      // уникальный ID экземпляра: "bedroom_1", "bedroom_2"
    type: string;     // ключ из ROOM_TYPES: "bedroom"
    label: string;    // пользовательская подпись: "Гостевая"
    index: number;    // порядковый номер среди данного типа
}

const optionGridClass = (options?: { label: string }[]) => {
    const n = options?.length || 0;
    const longest = Math.max(0, ...(options || []).map(o => o.label.length));
    return 'vz-brief-options ' + (n <= 1 ? 'vz-brief-one' : longest <= 16 && n === 3 ? 'vz-brief-three' : longest <= 28 ? 'vz-brief-two' : 'vz-brief-long');
};
const followUpFieldClass = 'vz-brief-field mt-2 w-full resize-none';
const radioTileClass = (active: boolean, readOnly?: boolean) =>
    'vz-brief-choice vz-brief-radio ' + (active ? 'is-selected ' : '') + (readOnly ? 'is-readonly' : '');
const checkboxTileClass = (active: boolean, readOnly?: boolean) =>
    'vz-brief-choice vz-brief-check ' + (active ? 'is-selected ' : '') + (readOnly ? 'is-readonly' : '');
const EXCLUSIVE_CHECKBOX_VALUES = new Set(['none', 'no', 'na', 'designer', 'all', 'unknown', 'whole_home']);
const quantityAnswerKey = (questionId: string) => `${questionId}_quantities`;
const namedInstancesAnswerKey = (questionId: string) => `${questionId}_instances`;

type NamedAnswerInstance = { id: string; type: string; name: string };

const checkboxValues = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
    return typeof value === 'string' && value ? [value] : [];
};

const positiveQuantity = (value: unknown): number => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};

const namedInstances = (value: unknown): NamedAnswerInstance[] => (
    Array.isArray(value)
        ? value.filter((item): item is NamedAnswerInstance => Boolean(
            item && typeof item.id === 'string' && typeof item.type === 'string'
        )).map((item) => ({ ...item, name: typeof item.name === 'string' ? item.name : '' }))
        : []
);

const newNamedInstanceId = (type: string) => {
    const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    return `${type}_${suffix}`;
};

// ---- Загрузка кириллического шрифта ----
const loadCyrillicFont = async (doc: jsPDF): Promise<void> => {
    try {
        const toBase64 = async (url: string): Promise<string> => {
            const resp = await fetch(url);
            const buf = await resp.arrayBuffer();
            const arr = new Uint8Array(buf);
            let bin = '';
            for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
            return btoa(bin);
        };
        const regularB64 = await toBase64(liberationSansRegularUrl);
        const boldB64 = await toBase64(liberationSansBoldUrl);
        doc.addFileToVFS('LiberationSans-Regular.ttf', regularB64);
        doc.addFont('LiberationSans-Regular.ttf', 'LiberationSans', 'normal');
        doc.addFileToVFS('LiberationSans-Bold.ttf', boldB64);
        doc.addFont('LiberationSans-Bold.ttf', 'LiberationSans', 'bold');
        doc.setFont('LiberationSans');
    } catch (err) {
        console.warn('Не удалось загрузить LiberationSans:', err);
    }
};

// ---- Генерация PDF ----
const generateQuestionnairePDF = async (
    steps: QuestionnaireStep[],
    answers: Record<string, any>,
    projectInfo?: QuestionnaireWizardProps['projectInfo']
) => {
    const doc = new jsPDF();
    const pw = doc.internal.pageSize.getWidth();
    const margin = 15;
    let y = 15;

    await loadCyrillicFont(doc);

    const checkPage = (needed: number) => {
        if (y + needed > 280) { doc.addPage(); y = 15; }
    };

    const fontName = doc.getFont().fontName === 'LiberationSans' ? 'LiberationSans' : 'helvetica';

    // Заголовок
    doc.setFont(fontName, 'bold');
    doc.setFontSize(16);
    doc.text('БРИФ-АНКЕТА', pw / 2, y, { align: 'center' });
    y += 5;
    doc.setFontSize(8);
    doc.setFont(fontName, 'normal');
    doc.text('Пространство ВИЗИУМ', pw / 2, y, { align: 'center' });
    y += 3;
    doc.setDrawColor(180);
    doc.line(margin, y, pw - margin, y);
    y += 5;

    // Информация о проекте
    if (projectInfo) {
        doc.setFontSize(9);
        const infoRows = [
            ['Проект:', projectInfo.projectName || '—'],
            ['Клиент:', projectInfo.clientName || '—'],
            ['Дизайнер:', projectInfo.designerName || '—'],
        ];
        if (projectInfo.address) {
            infoRows.push(['Адрес:', projectInfo.address.replace(/\|/g, ', ')]);
        }
        infoRows.forEach(([label, val]) => {
            doc.setFont(fontName, 'bold');
            doc.text(label, margin, y);
            doc.setFont(fontName, 'normal');
            const valLines = doc.splitTextToSize(val, pw - margin - 50);
            doc.text(valLines, 48, y);
            y += valLines.length * 4 + 1;
        });
        doc.setDrawColor(180);
        doc.line(margin, y, pw - margin, y);
        y += 4;
    }

    // Дата
    const now = new Date();
    const mskFormatter = new Intl.DateTimeFormat('ru-RU', {
        timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    });
    doc.setFontSize(7);
    doc.setFont(fontName, 'normal');
    doc.text(`Дата: ${mskFormatter.format(now)} МСК`, pw - margin, y, { align: 'right' });
    y += 5;

    // Шаги (пропускаем room_selector)
    for (const step of steps) {
        if (step.id === 'room_selector') continue;
        if (step.groups.length === 0) continue;

        checkPage(12);
        doc.setFontSize(11);
        doc.setFont(fontName, 'bold');
        doc.text(`${step.title}`, margin, y);
        y += 5;

        for (const group of step.groups) {
            checkPage(10);
            doc.setFontSize(9);
            doc.setFont(fontName, 'bold');
            doc.text(group.title, margin + 3, y);
            y += 4;

            for (const question of group.questions) {
                checkPage(10);
                doc.setFontSize(8);
                doc.setFont(fontName, 'bold');
                const qLines = doc.splitTextToSize(question.label, pw - margin * 2 - 10);
                doc.text(qLines, margin + 6, y);
                y += qLines.length * 3.2 + 1;

                doc.setFont(fontName, 'normal');
                let answerText = '—';
                const val = answers[question.id];

                if (val !== undefined && val !== null && val !== '') {
                    if (Array.isArray(val)) {
                        const quantities = (answers[quantityAnswerKey(question.id)] || {}) as Record<string, number>;
                        const labels = val.map((v: string) => {
                            if (CUSTOM_STYLE_SLOTS.some((s) => s.id === v)) return '';
                            const opt = question.options?.find(o => o.value === v)
                                || INTERIOR_STYLES.find(s => s.id === v)
                                || METAL_OPTIONS.find(m => m.id === v);
                            let lbl = opt ? opt.label : v;
                            const extra = answers[`${question.id}_${v}_text`];
                            if (extra) lbl += `: ${extra}`;
                            if (opt && 'quantity' in opt && opt.quantity) lbl += ` — ${positiveQuantity(quantities[v])} шт.`;
                            return lbl;
                        }).filter(Boolean);
                        if (question.namedInstances) {
                            const instances = namedInstances(answers[namedInstancesAnswerKey(question.id)]);
                            const namedLabels = instances.map(instance => {
                                const optionLabel = question.options?.find(option => option.value === instance.type)?.label || instance.type;
                                return instance.name.trim() ? `${optionLabel} — ${instance.name.trim()}` : `${optionLabel} — кличка не указана`;
                            });
                            answerText = namedLabels.length ? namedLabels.join('; ') : (labels.join('; ') || '—');
                        } else {
                            answerText = labels.join('; ') || '—';
                        }
                        if (question.type === 'metal_chips' && answers.metals_note) {
                            answerText += `. ${answers.metals_note}`;
                        }
                    } else if (question.type === 'moodboard_ratings' && typeof val === 'object') {
                        const notes = (answers[`${question.id}_notes`] || {}) as Record<string, string>;
                        const parts = Object.entries(val as Record<string, string>)
                            .filter(([, v]) => v)
                            .map(([id, v]) => {
                                const board = COLOR_MOODBOARDS.find(b => b.id === id);
                                const mark = v === 'liked' ? 'нравится' : v === 'disliked' ? 'не подходит' : v;
                                const note = (notes[id] || '').trim();
                                return `${board?.title || id}: ${mark}${note ? ` — ${note}` : ''}`;
                            });
                        const extraNotes = Object.entries(notes)
                            .filter(([id, note]) => note?.trim() && !(val as Record<string, string>)[id])
                            .map(([id, note]) => {
                                const board = COLOR_MOODBOARDS.find(b => b.id === id);
                                return `${board?.title || id}: ${note.trim()}`;
                            });
                        answerText = [...parts, ...extraNotes].length ? [...parts, ...extraNotes].join('; ') : '—';
                    } else if (question.options) {
                        const opt = question.options.find(o => o.value === val);
                        answerText = opt ? opt.label : String(val);
                        const extra = answers[`${question.id}_${val}_text`];
                        if (extra) answerText += `: ${extra}`;
                    } else {
                        answerText = String(val);
                    }
                }

                if (question.type === 'style_cards') {
                    const extras = CUSTOM_STYLE_SLOTS.map((slot) => {
                        const custom = (answers[customStyleAnswerKey(slot.id)] || {}) as StyleCustomAnswer;
                        const name = (custom.name || '').trim();
                        if (name) return name;
                        if (custom.url) return 'своё фото';
                        return '';
                    }).filter(Boolean);
                    const catalog = answerText === '—' ? [] : answerText.split('; ').filter(Boolean);
                    answerText = [...catalog, ...extras].join('; ') || '—';
                }

                const aLines = doc.splitTextToSize(answerText, pw - margin * 2 - 15);
                checkPage(aLines.length * 3.2 + 2);
                doc.text(aLines, margin + 10, y);
                y += aLines.length * 3.2 + 2;

                if (question.type === 'style_cards') {
                    const selected = Array.isArray(val) ? val : [];
                    const images = await collectStyleImagesForPdf(answers, selected);
                    const yRef = { y };
                    const syncedCheck = (needed: number) => {
                        y = yRef.y;
                        checkPage(needed);
                        yRef.y = y;
                    };
                    drawPdfImageGrid(doc, images.filter((img) => img.data), margin, pw, yRef, syncedCheck);
                    y = yRef.y;
                    doc.setFont(fontName, 'normal');
                }

                if (question.type === 'moodboard_ratings' && val && typeof val === 'object' && !Array.isArray(val)) {
                    const yRef = { y };
                    const syncedCheck = (needed: number) => {
                        y = yRef.y;
                        checkPage(needed);
                        yRef.y = y;
                    };
                    drawPdfColorChoices(
                        doc,
                        val as Record<string, string>,
                        (answers[`${question.id}_notes`] || {}) as Record<string, string>,
                        margin,
                        pw,
                        yRef,
                        syncedCheck,
                        fontName
                    );
                    y = yRef.y;
                    doc.setFont(fontName, 'normal');
                }
            }
            y += 1;
        }
        y += 2;
    }

    // Подвал
    checkPage(12);
    doc.setDrawColor(180);
    doc.line(margin, y, pw - margin, y);
    y += 4;
    doc.setFontSize(7);
    doc.setFont(fontName, 'normal');
    doc.text('Документ сформирован в сервисе «Пространство ВИЗИУМ»', pw / 2, y, { align: 'center' });

    return doc;
};


// ============================================================
//  ГЛАВНЫЙ КОМПОНЕНТ
// ============================================================
const fileToDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
        reader.readAsDataURL(file);
    });

const isProbablyImageFile = (file: File) =>
    file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name);

export const QuestionnaireWizard: React.FC<QuestionnaireWizardProps> = ({
    steps: baseSteps, initialAnswers, initialStep, isCompleted, saveError, onSave, onComplete, readOnly = false, projectInfo, projectId, allowPdfDownload = false
}) => {
    const [currentStep, setCurrentStep] = useState(readOnly ? 0 : initialStep);
    const [answers, setAnswers] = useState<Record<string, any>>(() => normalizeStyleAnswers(initialAnswers));
    const [savedAnswers, setSavedAnswers] = useState(answers);
    const [pending, setPending] = useState<'draft' | 'step' | 'complete' | null>(null);
    const writing = useRef(false);
    const dirty = savedAnswers !== answers; // All edits replace the answers object.
    const completing = pending === 'complete';
    const [lastSaved, setLastSaved] = useState<string | null>(null);
    const [uploadingSlot, setUploadingSlot] = useState<CustomStyleSlotId | null>(null);
    const busy = pending !== null || uploadingSlot !== null;
    const [pdfDownloading, setPdfDownloading] = useState(false);
    const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
    const [expandedOptions, setExpandedOptions] = useState<Record<string, boolean>>({});
    const wizardRef = useRef<HTMLDivElement>(null);
    const answersRef = useRef(answers);
    answersRef.current = answers;

    // ---- Выбранные комнаты (хранятся в answers['_selected_rooms']) ----
    const selectedRooms: SelectedRoom[] = useMemo(() => {
        return answers['_selected_rooms'] || [];
    }, [answers]);

    const setSelectedRooms = useCallback((rooms: SelectedRoom[]) => {
        setAnswers(prev => ({ ...prev, '_selected_rooms': rooms }));
    }, []);

    // ---- Динамические шаги ----
    const allSteps: QuestionnaireStep[] = useMemo(() => {
        const dynamicSteps: QuestionnaireStep[] = selectedRooms.map(room => {
            const roomType = ROOM_TYPES.find(rt => rt.key === room.type);
            const template = ROOM_TEMPLATES[room.type];
            if (!template) return null;

            const groups = template(room.id);
            const typeName = roomType?.label || room.type;
            const title = room.label ? `${typeName} — ${room.label}` : typeName;

            return {
                id: `room_${room.id}`,
                title,
                icon: room.type,
                groups,
            } as QuestionnaireStep;
        }).filter(Boolean) as QuestionnaireStep[];

        // Вставляем динамические шаги ПОСЛЕ room_selector
        const result: QuestionnaireStep[] = [];
        for (const step of baseSteps) {
            result.push(step);
            if (step.id === 'room_selector') {
                result.push(...dynamicSteps);
            }
        }
        return result;
    }, [baseSteps, selectedRooms]);

    const step = allSteps[currentStep];
    const isLastStep = currentStep === allSteps.length - 1;
    const isFirstStep = currentStep === 0;

    // Clamp currentStep if steps changed
    useEffect(() => {
        if (currentStep >= allSteps.length) {
            setCurrentStep(Math.max(0, allSteps.length - 1));
        }
    }, [allSteps.length, currentStep]);

    const setAnswer = useCallback((questionId: string, value: any) => {
        setAnswers(prev => ({ ...prev, [questionId]: value }));
        setValidationErrors(prev => {
            if (!prev[questionId]) return prev;
            const next = { ...prev };
            delete next[questionId];
            return next;
        });
    }, []);

    const toggleCheckbox = useCallback((question: Question, optionValue: string) => {
        setAnswers(prev => {
            const selected = checkboxValues(prev[question.id]);
            const isSelected = selected.includes(optionValue);
            const isExclusive = EXCLUSIVE_CHECKBOX_VALUES.has(optionValue);
            let nextSelected: string[];
            if (isSelected) {
                nextSelected = selected.filter(value => value !== optionValue);
            } else if (isExclusive) {
                nextSelected = [optionValue];
            } else {
                nextSelected = [...selected.filter(value => !EXCLUSIVE_CHECKBOX_VALUES.has(value)), optionValue];
            }

            // A single adult and a couple are alternative household configurations.
            // Preserve all other selections and do not rewrite stored answers on load.
            if (question.id === 'household_who' && !isSelected && (optionValue === 'one' || optionValue === 'couple')) {
                nextSelected = nextSelected.filter(item => item !== (optionValue === 'one' ? 'couple' : 'one'));
            }
            const next: Record<string, any> = { ...prev, [question.id]: nextSelected };
            const option = question.options?.find(item => item.value === optionValue);
            const quantitiesKey = quantityAnswerKey(question.id);
            const quantities = { ...(prev[quantitiesKey] || {}) } as Record<string, number>;
            if (option?.quantity && !isSelected) quantities[optionValue] = positiveQuantity(quantities[optionValue]);
            if (isSelected || isExclusive) delete quantities[optionValue];
            for (const key of Object.keys(quantities)) {
                if (!nextSelected.includes(key)) delete quantities[key];
            }
            if (Object.keys(quantities).length) next[quantitiesKey] = quantities;
            else delete next[quantitiesKey];

            if (question.namedInstances) {
                const instancesKey = namedInstancesAnswerKey(question.id);
                let instances = namedInstances(prev[instancesKey]);
                if (isSelected || isExclusive) {
                    instances = instances.filter(instance => nextSelected.includes(instance.type));
                } else if (!instances.some(instance => instance.type === optionValue)) {
                    instances = [...instances, { id: newNamedInstanceId(optionValue), type: optionValue, name: '' }];
                }
                if (instances.length) next[instancesKey] = instances;
                else delete next[instancesKey];
            }
            return next;
        });
        setValidationErrors(prev => {
            if (!prev[question.id]) return prev;
            const next = { ...prev };
            delete next[question.id];
            return next;
        });
    }, []);

    const setOptionQuantity = useCallback((questionId: string, optionValue: string, value: unknown) => {
        setAnswers(prev => ({
            ...prev,
            [quantityAnswerKey(questionId)]: {
                ...(prev[quantityAnswerKey(questionId)] || {}),
                [optionValue]: positiveQuantity(value),
            },
        }));
    }, []);

    const addNamedInstance = useCallback((questionId: string, type: string) => {
        setAnswers(prev => ({
            ...prev,
            [namedInstancesAnswerKey(questionId)]: [
                ...namedInstances(prev[namedInstancesAnswerKey(questionId)]),
                { id: newNamedInstanceId(type), type, name: '' },
            ],
        }));
    }, []);

    const setNamedInstanceName = useCallback((questionId: string, instanceId: string, type: string, name: string) => {
        setAnswers(prev => {
            const key = namedInstancesAnswerKey(questionId);
            const current = namedInstances(prev[key]);
            const exists = current.some(instance => instance.id === instanceId);
            return {
                ...prev,
                [key]: exists
                    ? current.map(instance => instance.id === instanceId ? { ...instance, name } : instance)
                    : [...current, { id: instanceId, type, name }],
            };
        });
    }, []);

    const removeNamedInstance = useCallback((questionId: string, instanceId: string) => {
        setAnswers(prev => {
            const instancesKey = namedInstancesAnswerKey(questionId);
            const remaining = namedInstances(prev[instancesKey]).filter(instance => instance.id !== instanceId);
            const next = { ...prev };
            if (remaining.length) next[instancesKey] = remaining;
            else delete next[instancesKey];
            return next;
        });
    }, []);

    const scrollWithinBrief = useCallback((target?: HTMLElement | null) => {
        const root = wizardRef.current;
        if (!root) return;
        const scrollContainer = root.closest<HTMLElement>('[data-project-scroll-container]');
        const element = target || root;
        if (!scrollContainer) {
            element.scrollIntoView({ behavior: 'auto', block: 'start' });
            return;
        }
        const containerRect = scrollContainer.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();
        const projectBar = scrollContainer.querySelector<HTMLElement>('.vz-project-mobile-bar');
        const offset = projectBar && getComputedStyle(projectBar).display !== 'none' ? projectBar.offsetHeight : 0;
        const top = scrollContainer.scrollTop + elementRect.top - containerRect.top - offset - 12;
        scrollContainer.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    }, []);

    const validateStep = useCallback((candidate: QuestionnaireStep) => {
        const errors: Record<string, string> = {};
        for (const group of candidate.groups) {
            for (const question of group.questions) {
                if (!question.required) continue;
                const value = answersRef.current[question.id];
                const empty = value === undefined || value === null || value === ''
                    || (Array.isArray(value) && value.length === 0);
                if (empty) errors[question.id] = 'Заполните обязательное поле';
            }
        }
        setValidationErrors(errors);
        const firstId = Object.keys(errors)[0];
        if (firstId) {
            window.setTimeout(() => {
                const target = wizardRef.current?.querySelector<HTMLElement>(`[data-question-id="${firstId}"]`) || null;
                scrollWithinBrief(target);
                target?.querySelector<HTMLElement>('input, textarea, select, button')?.focus({ preventScroll: true });
            }, 0);
        }
        return !firstId;
    }, [scrollWithinBrief]);

    const moveToStep = useCallback((nextStep: number) => {
        setValidationErrors({});
        setExpandedOptions({});
        setCurrentStep(nextStep);
        window.setTimeout(() => scrollWithinBrief(), 0);
    }, [scrollWithinBrief]);

    const save = useCallback(async (snapshot: typeof answers, target: number | null) => {
        if (readOnly || isCompleted || writing.current) return false;
        writing.current = true;
        setPending(target === null ? 'complete' : target === currentStep ? 'draft' : 'step');
        try {
            if (target === null) await onComplete(snapshot);
            else await onSave(snapshot, target);
            // A later keystroke during autosave must remain dirty.
            setSavedAnswers(snapshot);
            setLastSaved(new Date().toLocaleTimeString('ru-RU'));
            // Only retire a previously confirmed photo after its replacement was saved.
            for (const { id } of CUSTOM_STYLE_SLOTS) {
                const previous = savedAnswers[customStyleAnswerKey(id)]?.url;
                if (previous && !CUSTOM_STYLE_SLOTS.some(slot => snapshot[customStyleAnswerKey(slot.id)]?.url === previous)) {
                    void deleteStorageByPublicUrl(previous).catch(() => {
                        console.warn('Не удалось удалить прежнее фото брифа.');
                    });
                }
            }
            return true;
        } catch {
            // Only explicit navigation should move the viewport on failure.
            if (target !== currentStep) {
                window.setTimeout(() => {
                    const error = wizardRef.current?.querySelector<HTMLElement>('[data-save-error]');
                    error?.scrollIntoView({ block: 'nearest' });
                }, 0);
            }
            return false;
        } finally {
            writing.current = false;
            setPending(null);
        }
    }, [currentStep, isCompleted, onComplete, onSave, readOnly, savedAnswers]);

    const goToStep = async (target: number) => {
        if (busy || target === currentStep || target < 0 || target >= allSteps.length) return;
        if (readOnly || isCompleted || await save(answers, target)) moveToStep(target);
    };

    const handleComplete = async () => {
        const firstInvalidStep = allSteps.findIndex(candidate => candidate.groups.some(group => group.questions.some(question => {
            if (!question.required) return false;
            const value = answersRef.current[question.id];
            return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
        })));
        if (firstInvalidStep >= 0) {
            if (firstInvalidStep !== currentStep) {
                setCurrentStep(firstInvalidStep);
                window.setTimeout(() => validateStep(allSteps[firstInvalidStep]), 0);
            } else {
                validateStep(allSteps[firstInvalidStep]);
            }
            return;
        }
        await save(answers, null);
    };

    const handleDownloadPDF = async () => {
        setPdfDownloading(true);
        try {
            const pdf = await generateQuestionnairePDF(allSteps, answers, projectInfo);
            const projectName = (projectInfo?.projectName || 'questionnaire').replace(/\s+/g, '_');
            pdf.save(`Brief_${projectName}.pdf`);
        } catch (e) {
            console.error('PDF error:', e);
            alert('Не удалось собрать PDF. Попробуйте ещё раз.');
        } finally {
            setPdfDownloading(false);
        }
    };

    const persistAnswers = useCallback(async (next: typeof answers) => {
        setAnswers(next);
        await save(next, currentStep);
    }, [currentStep, save]);

    const handleCustomNameChange = useCallback((id: CustomStyleSlotId, name: string) => {
        setAnswers(prev => {
            const key = customStyleAnswerKey(id);
            const current = (prev[key] || {}) as StyleCustomAnswer;
            return { ...prev, [key]: { ...current, name } };
        });
    }, []);

    const handleCustomPhoto = useCallback(async (id: CustomStyleSlotId, file: File) => {
        if (readOnly || isCompleted || busy || writing.current) return;
        if (!isProbablyImageFile(file)) {
            alert('Нужно изображение (JPG, PNG или WEBP)');
            return;
        }
        const slot = CUSTOM_STYLE_SLOTS.find(s => s.id === id);
        if (!slot) return;
        setUploadingSlot(id);
        try {
            const key = customStyleAnswerKey(id);
            let url: string;
            if (projectId) {
                url = await uploadBriefStylePhoto(projectId, file, slot.slot);
            } else {
                const compressed = await compressBriefStylePhoto(file);
                url = await fileToDataUrl(compressed);
            }
            const latest = answersRef.current;
            const latestCustom = (latest[key] || {}) as StyleCustomAnswer;
            const next = {
                ...latest,
                [key]: { ...latestCustom, url },
            };
            await persistAnswers(next);
        } catch (e: any) {
            console.error(e);
            alert(e?.message || 'Не удалось загрузить фото');
        } finally {
            setUploadingSlot(null);
        }
    }, [busy, isCompleted, persistAnswers, projectId, readOnly]);

    const handleCustomPhotoRemove = useCallback(async (id: CustomStyleSlotId) => {
        if (readOnly || isCompleted || busy || writing.current) return;
        const key = customStyleAnswerKey(id);
        const latest = answersRef.current;
        const previous = (latest[key] || {}) as StyleCustomAnswer;
        const next = {
            ...latest,
            [key]: { ...previous, url: undefined },
        };
        await persistAnswers(next);
    }, [busy, isCompleted, persistAnswers, readOnly]);

    // The tab stays mounted in the background. Idle tabs must not advance the revision.
    const saveRef = useRef(save);
    useEffect(() => { saveRef.current = save; }, [save]);
    useEffect(() => {
        if (readOnly || isCompleted || !dirty || busy || saveError) return;
        const timer = window.setTimeout(() => { void saveRef.current(answers, currentStep); }, 30000);
        return () => window.clearTimeout(timer);
    }, [answers, currentStep, readOnly, isCompleted, dirty, busy, saveError]);

    // ============================================================
    //  Добавление / удаление комнат
    // ============================================================
    const addRoom = useCallback((roomType: RoomType) => {
        const existing = selectedRooms.filter(r => r.type === roomType.key);
        if (existing.length >= roomType.maxCount) return;

        const index = existing.length + 1;
        const newRoom: SelectedRoom = {
            id: newNamedInstanceId(roomType.key),
            type: roomType.key,
            label: '',
            index,
        };
        setSelectedRooms([...selectedRooms, newRoom]);
    }, [selectedRooms, setSelectedRooms]);

    const removeRoom = useCallback((roomId: string) => {
        setAnswers(prev => {
            const currentRooms = Array.isArray(prev['_selected_rooms'])
                ? prev['_selected_rooms'] as SelectedRoom[]
                : [];
            const updated = currentRooms.filter(room => room.id !== roomId);
            const reindexed = updated.map(room => {
                const sameType = updated.filter(candidate => candidate.type === room.type);
                return { ...room, index: sameType.indexOf(room) + 1 };
            });
            const next = { ...prev, '_selected_rooms': reindexed };
            for (const key of Object.keys(next)) {
                if (key.startsWith(`${roomId}_`)) delete next[key];
            }
            return next;
        });
    }, []);

    const updateRoomLabel = useCallback((roomId: string, label: string) => {
        setSelectedRooms(selectedRooms.map(r =>
            r.id === roomId ? { ...r, label } : r
        ));
    }, [selectedRooms, setSelectedRooms]);


    // ============================================================
    //  РЕНДЕРИНГ ШАГА «ВЫБОР КОМНАТ»
    // ============================================================
    const renderRoomSelector = () => {
        return (
            <div className="space-y-3">
                <p className="text-sm text-brand-500 mb-4">
                    Добавьте только те помещения, которые есть в проекте. Ненужные просто не включайте.
                    Несколько санузлов или спален можно добавить отдельно и подписать: «при спальне», «гостевой».
                </p>

                {ROOM_TYPES.map(roomType => {
                    const roomsOfType = selectedRooms.filter(r => r.type === roomType.key);
                    const canAdd = roomsOfType.length < roomType.maxCount;

                    return (
                        <div key={roomType.key} className="vz-brief-room vz-brief-surface overflow-hidden">
                            {/* Заголовок типа комнаты */}
                            <div className="flex items-center justify-between px-4 py-3 bg-white">
                                <div className="flex items-center gap-3">
                                    <BriefRoomIcon roomKey={roomType.key} />
                                    <span className="font-medium text-brand-800 text-sm">{roomType.label}</span>
                                    {roomsOfType.length > 0 && (
                                        <span className="bg-brand-800 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                                            {roomsOfType.length}
                                        </span>
                                    )}
                                </div>
                                {!readOnly && (
                                    <button
                                        onClick={() => addRoom(roomType)}
                                        disabled={!canAdd}
                                        className="vz-brief-small-action"
                                    >
                                        <Plus size={12} /> Добавить
                                    </button>
                                )}
                            </div>

                            {/* Список добавленных экземпляров */}
                            {roomsOfType.length > 0 && (
                                <div className="divide-y divide-brand-50">
                                    {roomsOfType.map(room => (
                                        <div key={room.id} className="flex items-center gap-3 px-4 py-2.5 bg-white">
                                            <span className="text-brand-400 text-xs font-bold w-5">
                                                {room.index}.
                                            </span>
                                            <input
                                                type="text"
                                                value={room.label}
                                                onChange={e => updateRoomLabel(room.id, e.target.value)}
                                                placeholder={roomType.labelPlaceholder}
                                                disabled={readOnly}
                                                className="vz-brief-field min-w-0 flex-1"
                                            />
                                            {!readOnly && (
                                                <button
                                                    onClick={() => removeRoom(room.id)}
                                                    className="p-1.5 text-brand-300 hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                                                    title="Удалить"
                                                >
                                                    <X size={14} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Подсказка с примерами */}
                            {roomType.labelExamples.length > 0 && roomsOfType.length > 0 && (
                                <div className="vz-brief-hint px-4 py-2 flex items-start gap-1.5">
                                    <Info size={12} className="flex-shrink-0 mt-0.5 text-blue-400" />
                                    <span>Примеры подписей: {roomType.labelExamples.join(', ')}</span>
                                </div>
                            )}
                        </div>
                    );
                })}

                {selectedRooms.length > 0 && (
                    <div className="mt-4 p-3 bg-green-50 border border-green-200 rounded-md">
                        <p className="text-green-700 text-xs font-medium">
                            ✓ Выбрано комнат: {selectedRooms.length}. Нажмите «Далее» чтобы заполнить детали по каждой комнате.
                        </p>
                    </div>
                )}
            </div>
        );
    };

    // ============================================================
    //  РЕНДЕРИНГ ВОПРОСОВ
    // ============================================================
    const renderQuestion = (question: Question) => {
        const value = answers[question.id];

        switch (question.type) {
            case 'text':
                return (
                    <div className="relative">
                        <input
                            type="text"
                            value={value || ''}
                            onChange={e => setAnswer(question.id, e.target.value)}
                            placeholder={question.placeholder}
                            disabled={readOnly}
                            className="vz-brief-field w-full" aria-label={question.label}
                        />
                        {question.suffix && (
                            <span className="absolute right-3 top-3 text-brand-400 text-sm">{question.suffix}</span>
                        )}
                    </div>
                );

            case 'number':
                return (
                    <div className="relative">
                        <input
                            type="number"
                            value={value || ''}
                            onChange={e => setAnswer(question.id, e.target.value)}
                            placeholder={question.placeholder}
                            disabled={readOnly}
                            className="vz-brief-field w-full" aria-label={question.label}
                        />
                        {question.suffix && (
                            <span className="absolute right-3 top-3 text-brand-400 text-sm">{question.suffix}</span>
                        )}
                    </div>
                );

            case 'textarea':
                return (
                    <textarea
                        rows={3}
                        value={value || ''}
                        onChange={e => setAnswer(question.id, e.target.value)}
                        placeholder={question.placeholder}
                        disabled={readOnly}
                        className="vz-brief-field w-full resize-none" aria-label={question.label}
                    />
                );

            case 'radio': {
                const selected = question.options?.find(opt => opt.value === value);
                return (
                    <div>
                        {(question.options?.length || 0) >= 7 ? (
                            <select className="vz-brief-field w-full" aria-label={question.label} value={value || ''} disabled={readOnly} onChange={e => setAnswer(question.id, e.target.value)}>
                                <option value="">Выберите вариант</option>
                                {question.options?.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                            </select>
                        ) : <div className={optionGridClass(question.options)} role="group" aria-label={question.label}>
                            {question.options?.map(opt => (
                                <label
                                    key={opt.value}
                                    className={radioTileClass(value === opt.value, readOnly)}
                                >
                                    <input
                                        type="radio"
                                        name={question.id}
                                        value={opt.value}
                                        checked={value === opt.value}
                                        onChange={() => !readOnly && setAnswer(question.id, opt.value)}
                                        className="sr-only"
                                        disabled={readOnly}
                                    />
                                    <span>{opt.label}</span>
                                </label>
                            ))}
                        </div>}
                        {selected?.hasInput && (
                            <textarea
                                rows={3}
                                value={answers[`${question.id}_${value}_text`] || ''}
                                onChange={e => setAnswer(`${question.id}_${value}_text`, e.target.value)}
                                placeholder={selected.inputPlaceholder || 'Уточните...'}
                                disabled={readOnly}
                                className={followUpFieldClass}
                            />
                        )}
                    </div>
                );
            }

            case 'checkbox': {
                const selectedValues = checkboxValues(value);
                const openNotes = (question.options || []).filter(
                    opt => opt.hasInput && selectedValues.includes(opt.value)
                );
                const quantities = (answers[quantityAnswerKey(question.id)] || {}) as Record<string, number>;
                const quantityOptions = (question.options || []).filter(
                    opt => opt.quantity && selectedValues.includes(opt.value)
                );
                const instances = question.namedInstances
                    ? namedInstances(answers[namedInstancesAnswerKey(question.id)])
                    : [];
                const namedTypes = (question.options || []).filter(
                    opt => selectedValues.includes(opt.value) && !EXCLUSIVE_CHECKBOX_VALUES.has(opt.value)
                );
                const options = question.options || [];
                const expanded = Boolean(expandedOptions[question.id]);
                const compact = options.length > 8;
                const visibleOptions = compact && !expanded ? options.filter((opt, index) => index < 6 || selectedValues.includes(opt.value) || opt.hasInput || EXCLUSIVE_CHECKBOX_VALUES.has(opt.value)) : options;
                const hiddenCount = options.length - visibleOptions.length;
                return (
                    <div>
                        <p className="vz-brief-choice-meta">{readOnly ? (selectedValues.length ? `Выбрано: ${selectedValues.length}` : 'Нет ответа') : `Можно выбрать несколько${selectedValues.length ? ` · выбрано: ${selectedValues.length}` : ''}`}</p>
                        <div id={`brief-options-${question.id}`} className={optionGridClass(options)} role="group" aria-label={question.label}>
                            {visibleOptions.map(opt => {
                                const checked = selectedValues.includes(opt.value);
                                return (
                                    <label
                                        key={opt.value}
                                        className={checkboxTileClass(checked, readOnly)}
                                    >
                                        <div aria-hidden="true" className={`vz-brief-checkmark w-3.5 h-3.5 rounded-sm border-2 flex items-center justify-center flex-shrink-0 transition-colors ${checked ? 'bg-brand-400 border-brand-400' : 'border-brand-300'
                                            }`}>
                                            {checked && <Check size={9} className="text-white" />}
                                        </div>
                                        <span className="min-w-0 text-left">{opt.label}</span>
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleCheckbox(question, opt.value)}
                                            className="sr-only"
                                            disabled={readOnly}
                                        />
                                    </label>
                                );
                            })}
                        </div>
                        {compact && (expanded || hiddenCount > 0) && (
                            <button type="button" className="vz-brief-expand" aria-controls={`brief-options-${question.id}`} aria-expanded={expanded} onClick={() => setExpandedOptions(prev => ({ ...prev, [question.id]: !expanded }))}>
                                {expanded ? 'Свернуть варианты' : `Ещё варианты (${hiddenCount})`} <ChevronRight size={16} aria-hidden="true"/>
                            </button>
                        )}
                        {quantityOptions.length > 0 && (
                            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {quantityOptions.map(opt => (
                                    <label key={opt.value} className="vz-brief-surface flex items-center justify-between gap-3 px-3 py-2 text-sm">
                                        <span className="min-w-0">{opt.label}</span>
                                        <span className="flex items-center gap-1.5 flex-shrink-0">
                                            <input
                                                type="number"
                                                min={1}
                                                step={1}
                                                inputMode="numeric"
                                                value={positiveQuantity(quantities[opt.value])}
                                                onChange={event => setOptionQuantity(question.id, opt.value, event.target.value)}
                                                disabled={readOnly}
                                                aria-label={`Количество: ${opt.label}`}
                                                className="vz-brief-field w-16 text-center"
                                            />
                                            <span className="text-xs text-brand-400">шт.</span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        )}
                        {openNotes.map(opt => (
                            <textarea
                                key={opt.value}
                                rows={3}
                                value={answers[`${question.id}_${opt.value}_text`] || ''}
                                onChange={e => setAnswer(`${question.id}_${opt.value}_text`, e.target.value)}
                                placeholder={opt.inputPlaceholder || 'Уточните...'}
                                disabled={readOnly}
                                className={followUpFieldClass}
                            />
                        ))}
                        {question.namedInstances && namedTypes.length > 0 && (
                            <div className="vz-brief-surface mt-3 space-y-3 p-3">
                                <p className="text-xs text-brand-500">Клички необязательны. Для нескольких животных одного вида добавьте отдельные строки.</p>
                                {namedTypes.map(typeOption => {
                                    const storedInstances = instances.filter(instance => instance.type === typeOption.value);
                                    const typeInstances = storedInstances.length
                                        ? storedInstances
                                        : [{ id: `${typeOption.value}_default`, type: typeOption.value, name: '' }];
                                    return (
                                        <div key={typeOption.value} className="space-y-2">
                                            <div className="flex items-center justify-between gap-3">
                                                <span className="text-xs font-semibold text-brand-700">{typeOption.label}</span>
                                                {!readOnly && (
                                                    <button
                                                        type="button"
                                                        onClick={() => addNamedInstance(question.id, typeOption.value)}
                                                        className="flex items-center gap-1 text-xs text-brand-600 hover:text-brand-900"
                                                    >
                                                        <Plus size={12} /> Ещё
                                                    </button>
                                                )}
                                            </div>
                                            {typeInstances.map((instance, index) => (
                                                <div key={instance.id} className="flex items-center gap-2">
                                                    <input
                                                        type="text"
                                                        value={instance.name}
                                                        onChange={event => setNamedInstanceName(question.id, instance.id, typeOption.value, event.target.value)}
                                                        placeholder={`Кличка ${index + 1}`}
                                                        disabled={readOnly}
                                                        className="vz-brief-field min-w-0 flex-1"
                                                    />
                                                    {!readOnly && typeInstances.length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => removeNamedInstance(question.id, instance.id)}
                                                            aria-label={`Удалить строку: ${typeOption.label}`}
                                                            className="rounded p-2 text-brand-300 hover:bg-red-50 hover:text-red-500"
                                                        >
                                                            <X size={14} />
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                );
            }
            case 'select':
                return (
                    <select
                        value={value || ''}
                        onChange={e => setAnswer(question.id, e.target.value)}
                        disabled={readOnly}
                        className="vz-brief-field w-full max-w-md" aria-label={question.label}
                    >
                        <option value="">Выберите...</option>
                        {question.options?.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                    </select>
                );

            case 'style_cards':
                return (
                    <StyleCardGrid
                        selected={Array.isArray(value) ? value : []}
                        disabled={readOnly || pending !== null}
                        uploadingSlot={uploadingSlot}
                        customAnswers={{
                            custom_1: answers.styles_custom_1 || {},
                            custom_2: answers.styles_custom_2 || {},
                        }}
                        onChange={(next) => setAnswer(question.id, next)}
                        onCustomNameChange={handleCustomNameChange}
                        onCustomPhoto={handleCustomPhoto}
                        onCustomPhotoRemove={handleCustomPhotoRemove}
                    />
                );

            case 'metal_chips':
                return (
                    <MetalChipGrid
                        selected={Array.isArray(value) ? value : []}
                        note={answers.metals_note || ''}
                        disabled={readOnly}
                        onChange={(next) => setAnswer(question.id, next)}
                        onNoteChange={(note) => setAnswer('metals_note', note)}
                    />
                );

            case 'moodboard_ratings':
                return (
                    <MoodboardGrid
                        ratings={(value && typeof value === 'object' && !Array.isArray(value)) ? value : {}}
                        notes={(answers[`${question.id}_notes`] && typeof answers[`${question.id}_notes`] === 'object')
                            ? answers[`${question.id}_notes`]
                            : {}}
                        disabled={readOnly}
                        onRate={(id, next) => {
                            const current = (answers[question.id] && typeof answers[question.id] === 'object' && !Array.isArray(answers[question.id]))
                                ? { ...answers[question.id] }
                                : {};
                            if (next) current[id] = next;
                            else delete current[id];
                            setAnswer(question.id, current);
                        }}
                        onNoteChange={(id, note) => {
                            const current = (answers[`${question.id}_notes`] && typeof answers[`${question.id}_notes`] === 'object')
                                ? { ...answers[`${question.id}_notes`] }
                                : {};
                            const trimmed = note.trimStart();
                            if (trimmed) current[id] = note;
                            else delete current[id];
                            setAnswer(`${question.id}_notes`, current);
                        }}
                    />
                );

            default:
                return null;
        }
    };

    const renderGroup = (group: QuestionGroup, groupIndex: number) => (
        <section key={groupIndex} className="vz-brief-group">
            <header className="vz-brief-group-heading">
                <h4 className="vz-brief-group-title">
                    {group.title}
                </h4>
                {group.description && (
                    <p className="mt-2.5 text-sm text-brand-400 leading-relaxed">{group.description}</p>
                )}
                {group.hint && (
                    <div className="vz-brief-hint mt-2 flex items-start gap-2 px-3 py-2">
                        <Info size={12} className="flex-shrink-0 mt-0.5" aria-hidden />
                        <span>{group.hint}</span>
                    </div>
                )}
            </header>
            <div>
                {group.questions.map(question => (
                    <div
                        key={question.id}
                        data-question-id={question.id}
                        aria-invalid={Boolean(validationErrors[question.id])}
                        className="vz-brief-question"
                    >
                        <h5 className="vz-brief-question-title">
                            {question.label}
                            {question.required && <span className="text-red-500 ml-1 font-normal">*</span>}
                        </h5>
                        {question.hint && (
                            <p className="vz-brief-question-hint mt-1.5 mb-2 flex items-start gap-1.5 leading-snug">
                                <Info size={12} className="flex-shrink-0 mt-0.5" aria-hidden />
                                <span>{question.hint}</span>
                            </p>
                        )}
                        <div className={question.hint ? '' : 'mt-3'}>
                            {renderQuestion(question)}
                        </div>
                        {validationErrors[question.id] && (
                            <p role="alert" className="mt-2 text-xs font-medium text-red-600">
                                {validationErrors[question.id]}
                            </p>
                        )}
                    </div>
                ))}
            </div>
        </section>
    );

    if (!step) return null;

    const isRoomSelector = step.id === 'room_selector';

    return (
        <div ref={wizardRef} data-questionnaire-wizard className="vz-brief flex flex-col">
            <div className="vz-brief-step-header">
                <div className="vz-brief-hero">
                    <div className="vz-brief-hero-copy">
                        <h3 className="vz-brief-hero-title">{step.title}</h3>
                        <p className="vz-brief-kicker">Шаг {currentStep + 1} из {allSteps.length}</p>
                        <div className="vz-brief-progress" role="progressbar" aria-label="Текущий шаг анкеты" aria-valuemin={1} aria-valuemax={allSteps.length} aria-valuenow={currentStep + 1}>
                            <span style={{width: ((currentStep+1)/allSteps.length*100) + '%'}}/>
                        </div>
                        {step.lead && <p className="vz-brief-lead">{step.lead}</p>}
                        {(isCompleted || allowPdfDownload) && (
                            <button type="button" onClick={handleDownloadPDF} disabled={pdfDownloading} className="vz-brief-secondary vz-brief-pdf" aria-label="Скачать анкету">
                                {pdfDownloading ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>} Скачать анкету
                            </button>
                        )}
                    </div>
                </div>
                <label className="vz-brief-step-selector">
                    <span className="sr-only">Все разделы анкеты</span>
                    <select aria-label="Раздел анкеты" value={currentStep} disabled={busy} onChange={e => void goToStep(Number(e.target.value))} className="vz-brief-field">
                        {allSteps.map((s, i) => <option key={s.id + '_' + i} value={i}>{i + 1}. {s.title}</option>)}
                    </select>
                </label>
            </div>

            {/* Content */}
            <fieldset disabled={completing || pending === 'step' || uploadingSlot !== null} className="min-w-0">
                {isRoomSelector
                    ? renderRoomSelector()
                    : step.groups.map((group, i) => renderGroup(group, i))
                }
            </fieldset>

            {!readOnly && !isCompleted && (
                <div className="mt-4 mb-2">
                    {saveError && !pending ? (
                        <p role="alert" data-save-error className="text-sm text-red-700">
                            {saveError}
                        </p>
                    ) : (
                        <p role="status" className="text-center text-xs text-brand-600">
                            {pending ? 'Сохраняем…' : dirty ? 'Есть несохранённые ответы' : lastSaved ? `Сохранено в ${lastSaved}` : ''}
                        </p>
                    )}
                </div>
            )}
            {/* Navigation */}
            <div className="vz-brief-nav">
                <button
                    onClick={() => void goToStep(currentStep - 1)}
                    disabled={busy || isFirstStep}
                    className="vz-brief-secondary"
                >
                    <ChevronLeft size={14} /> Назад
                </button>

                <div className="flex items-center gap-2">
                    {!readOnly && !isCompleted && (
                        <>
                            <button
                                onClick={() => void save(answers, currentStep)}
                                disabled={busy}
                                className="vz-brief-secondary flex items-center gap-1"
                            >
                                {pending === 'draft' ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                                Сохранить
                            </button>
                        </>
                    )}
                </div>

                {!readOnly && isLastStep && !isCompleted ? (
                    <button
                        onClick={handleComplete}
                        disabled={busy}
                        className="vz-brief-primary flex items-center gap-1"
                    >
                        {completing ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                        Отправить
                    </button>
                ) : (
                    <button
                        onClick={() => { if (readOnly || isCompleted || validateStep(step)) void goToStep(currentStep + 1); }}
                        disabled={busy || isLastStep}
                        className="vz-brief-primary"
                    >
                        Далее <ChevronRight size={14} />
                    </button>
                )}
            </div>

            {/* Completed badge */}
            {isCompleted && (
                <div className="vz-brief-success mt-4 p-3 text-center">
                    <p className="text-green-700 text-sm font-medium flex items-center justify-center gap-2">
                        <Check size={16} /> Анкета заполнена и отправлена
                    </p>
                </div>
            )}
        </div>
    );
};
