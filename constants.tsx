
import React from 'react';
import { 
  Home, 
  Ruler, 
  FileText, 
  ClipboardList, 
  Grid, 
  Image as ImageIcon, 
  CheckCircle, 
  Folder, 
  MessageCircle,
  Scroll,
  ShoppingBag,
  History
} from 'lucide-react';
import { TabId, ProjectStatus } from './types';

export const BRAND_NAME = 'Пространство ВИЗИУМ';
export const BRAND_BETA = 'Бета';
export const BRAND_EMAIL = 'support@vizium-space.ru';
export const TELEGRAM_BOT_USERNAME = 'vizium_bot';
export const telegramBotUrl = `https://t.me/${TELEGRAM_BOT_USERNAME}`;
export const MAX_BOT_USERNAME = 'se14531948_bot';
export const maxBotUrl = `https://max.ru/${MAX_BOT_USERNAME}`;
export const BRAND_OPERATOR_EMAIL = BRAND_EMAIL;
export const BRAND_SITE = 'https://vizium-space.ru';
export const BRAND_OPERATOR = 'Козловская Виолетта Сергеевна';
export const BRAND_OPERATOR_FORM = 'самозанятый';
export const BRAND_INN = '165710273891';

export interface TabConfig {
  id: TabId;
  label: string;
  icon: React.ReactNode;
  description: string;
}

export const TABS: TabConfig[] = [
  { 
    id: TabId.ABOUT, 
    label: 'Об объекте', 
    icon: <Home size={20} />,
    description: 'Основные сведения об объекте, адрес и концептуальное видение вашего будущего интерьера.'
  },
  { 
    id: TabId.MEASUREMENTS, 
    label: 'Замеры', 
    icon: <Ruler size={20} />,
    description: 'Результаты точного обмера всех помещений и детальная фотофиксация текущего состояния объекта.'
  },
  { 
    id: TabId.QUESTIONNAIRE, 
    label: 'Анкета', 
    icon: <ClipboardList size={20} />,
    description: 'Ваши пожелания, техническое задание и ответы на ключевые вопросы, формирующие основу проекта.'
  },
  { 
    id: TabId.CONTRACT, 
    label: 'Договор', 
    icon: <FileText size={20} />,
    description: 'Юридические документы, графики выполнения работ и согласованные финансовые условия.'
  },
  { 
    id: TabId.LAYOUTS, 
    label: 'Планировки', 
    icon: <Grid size={20} />,
    description: 'Варианты планировок: листы листаются как альбом, корректировки и утверждение — в трёх окнах.'
  },
  { 
    id: TabId.VISUALIZATIONS, 
    label: 'Визуализации', 
    icon: <ImageIcon size={20} />,
    description: 'Рендеры по комнатам: фото листаются как альбом, PDF открывается целиком, корректировки — рядом с кадром.'
  },
  { 
    id: TabId.DRAWINGS, 
    label: 'Чертежи', 
    icon: <Scroll size={20} />,
    description: 'Планы и развёртки проекта: просмотр, замечания и согласование'
  },
  { 
    id: TabId.PROCUREMENT, 
    label: 'Комплектация', 
    icon: <ShoppingBag size={20} />,
    description: 'Подробные спецификации отделочных материалов, мебели, освещения и сантехнического оборудования.'
  },
  { 
    id: TabId.FINAL_PROJECT, 
    label: 'Итоговый проект', 
    icon: <CheckCircle size={20} />,
    description: 'Готовый проект: просмотр и скачивание итоговых документов'
  },
  { 
    id: TabId.OTHER, 
    label: 'Прочие файлы', 
    icon: <Folder size={20} />,
    description: 'Дополнительные материалы проекта: видео, фотографии и документы. Здесь можно оставить комментарий к файлу'
  },
  { 
    id: TabId.ACTIVITY_LOG, 
    label: 'Журнал работы', 
    icon: <History size={20} />,
    description: 'История действий по проекту: загрузки, статусы, запросы и согласование удаления.'
  },
  { 
    id: TabId.CONTACT, 
    label: 'Связь с дизайнером', 
    icon: <MessageCircle size={20} />,
    description: 'История ваших обсуждений, оперативные вопросы и прямая связь с ведущим дизайнером проекта.'
  },
];

export const STATUS_COLORS = {
  PENDING: 'bg-brand-50 text-brand-500 border-rule',
  APPROVED: 'bg-positive-soft text-positive border-positive/20',
  REVISION: 'bg-white text-accent-ink border-accent/40',
  REJECTED: 'bg-critical-soft text-critical border-critical/20',
};

export const STATUS_LABELS = {
  PENDING: 'На согласовании',
  APPROVED: 'Утверждено',
  REVISION: 'Нужны правки',
  REJECTED: 'Отклонено',
};

export const VIZ_DECISION_LABELS = STATUS_LABELS;

export const VIZ_DECISION_BADGE = {
  PENDING: 'bg-brand-50 text-brand-500 border-brand-200',
  APPROVED: 'bg-green-50 text-green-700 border-green-200',
  REVISION: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
};

export type AlbumKind = 'visualizations' | 'layouts' | 'drawings';

export const LAYOUT_ROOM_PRESETS = [
  'Вариант 1',
  'Вариант 2',
  '1 этаж',
  '2 этаж',
  'Перепланировка',
];

export const ALBUM_COPY = {
  visualizations: {
    item: 'кадр',
    itemPrep: 'кадру',
    items: 'Кадры',
    all: 'Все фото',
    emptyRoom: (room: string) => `В комнате «${room}» пока нет визуализаций`,
    emptyAll: 'В этом разделе пока нет файлов',
    emptyDecision: 'Нет кадров с таким решением',
    emptyHintUpload: 'Создайте комнату и загрузите рендеры',
    emptyHintWait: 'Документы появятся здесь после загрузки дизайнером',
    uploadNeedRoom: '«Все» — альбом без привязки к комнате. Чтобы загрузить кадры, выберите комнату.',
    uploadInRoom: (room: string) => `Загрузка в «${room}»: несколько изображений листаются как альбом.`,
    uploadFree: 'Несколько изображений листаются как альбом.',
    deleteConfirm: 'Удалить этот кадр? Комментарии к нему тоже пропадут.',
    albumRoom: 'Нажмите на кадр — листать альбом этой комнаты',
    albumAll: 'Нажмите на кадр — листать все фото, без привязки к комнате',
    commentsTitle: 'Корректировки к кадру',
    commentsDesigner: 'Клиент пишет слева. Ответьте здесь — он увидит ответ у этого кадра.',
    decisionTitle: 'Решение по кадру',
    decisionClient: 'Выберите решение по этому кадру',
  },
  layouts: {
    item: 'лист',
    itemPrep: 'планировке',
    items: 'Листы',
    all: 'Все планировки',
    emptyRoom: (room: string) => `В «${room}» пока нет планировок`,
    emptyAll: 'В этом разделе пока нет файлов',
    emptyDecision: 'Нет планировок с таким решением',
    emptyHintUpload: 'Загрузите планировки',
    emptyHintWait: 'Документы появятся здесь после загрузки дизайнером',
    uploadNeedRoom: '«Все» — альбом без привязки. Чтобы загрузить планировки, выберите комнату или вариант.',
    uploadInRoom: (room: string) => `Загрузка в «${room}»: несколько листов листаются как альбом.`,
    uploadFree: 'Несколько листов листаются как альбом. Нажмите на лист — комментарии и решение рядом.',
    deleteConfirm: 'Удалить эту планировку? Комментарии к ней тоже пропадут.',
    albumRoom: 'Нажмите на лист — листать альбом этой группы',
    albumAll: 'Нажмите на лист — листать все планировки, без привязки к группе',
    commentsTitle: 'Корректировки к планировке',
    commentsDesigner: 'Клиент пишет слева. Ответьте здесь — он увидит ответ у этой планировки.',
    decisionTitle: 'Решение по планировке',
    decisionClient: 'Выберите решение по этой планировке',
  },
  drawings: {
    item: 'чертёж',
    itemPrep: 'чертежу',
    items: 'Листы',
    all: 'Все чертежи',
    emptyRoom: (room: string) => `В «${room}» пока нет чертежей`,
    emptyAll: 'В этом разделе пока нет файлов',
    emptyDecision: 'Нет чертежей с таким решением',
    emptyHintUpload: 'Загрузите чертежи',
    emptyHintWait: 'Документы появятся здесь после загрузки дизайнером',
    uploadNeedRoom: '«Все» — альбом без привязки к комнате. Чтобы загрузить листы в комнату, выберите её.',
    uploadInRoom: (room: string) => `Загрузка в «${room}».`,
    uploadFree: 'Несколько листов листаются как альбом. Нажмите на чертёж — комментарии и решение рядом.',
    deleteConfirm: 'Удалить этот чертёж? Комментарии к нему тоже пропадут.',
    albumRoom: 'Нажмите на лист — листать альбом',
    albumAll: 'Нажмите на лист — листать все чертежи',
    commentsTitle: 'Корректировки к чертежу',
    commentsDesigner: 'Клиент пишет слева. Ответьте здесь — он увидит ответ у этого чертежа.',
    decisionTitle: 'Решение по чертежу',
    decisionClient: 'Выберите решение по этому чертежу',
  },
} as const;

export const isProjectCompleted = (status?: string) => status === ProjectStatus.COMPLETED;

export const projectLifeLabel = (status?: string, kind: 'short' | 'full' = 'short') => {
  const done = isProjectCompleted(status);
  if (kind === 'full') return done ? 'Проект выполнен' : 'Проект активен';
  return done ? 'Выполнен' : 'Активен';
};

export const PROJECT_STATUS_LABELS = {
  NEW: 'Активен',
  IN_PROGRESS: 'Активен',
  APPROVAL: 'Активен',
  COMPLETED: 'Выполнен',
};
