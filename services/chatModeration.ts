/** Лексический фильтр чата. Не заменяет юриста и не является оперативно-разыскной системой. */

export type ModerationCategory =
  | 'violence'
  | 'weapons'
  | 'drugs'
  | 'minors'
  | 'extremism';

export const MODERATION_CATEGORY_LABEL: Record<ModerationCategory, string> = {
  violence: 'призывы к насилию / теракт',
  weapons: 'оружие / взрывчатка',
  drugs: 'наркотики',
  minors: 'эксплуатация несовершеннолетних',
  extremism: 'экстремизм',
};

export const MESSAGE_EDIT_WINDOW_MS = 3 * 60 * 1000;
export const MAX_CHAT_CHARS = 4000;
export const CHAT_RATE_PER_MINUTE = 20;

type Rule = { category: ModerationCategory; needle: string };

/** Консервативный список: короткие бытовые слова (например «бомба») не включаем. */
export const MODERATION_RULES: Rule[] = [
  { category: 'extremism', needle: 'теракт' },
  { category: 'extremism', needle: 'террорист' },
  { category: 'extremism', needle: 'смертник' },
  { category: 'extremism', needle: 'джихад' },
  { category: 'extremism', needle: 'шахид' },
  { category: 'extremism', needle: 'вербовка смерт' },
  { category: 'violence', needle: 'обезглав' },
  { category: 'violence', needle: 'расстрелять' },
  { category: 'violence', needle: 'взорвать здание' },
  { category: 'violence', needle: 'взорвать школу' },
  { category: 'weapons', needle: 'купить взрывчат' },
  { category: 'weapons', needle: 'продать взрывчат' },
  { category: 'weapons', needle: 'изготовить взрывчат' },
  { category: 'weapons', needle: 'купить бомбу' },
  { category: 'weapons', needle: 'собрать бомбу' },
  { category: 'weapons', needle: 'купить автомат' },
  { category: 'weapons', needle: 'продать автомат' },
  { category: 'weapons', needle: 'самодельное взрыв' },
  { category: 'weapons', needle: 'тротил' },
  { category: 'weapons', needle: 'гексоген' },
  { category: 'drugs', needle: 'закладка герои' },
  { category: 'drugs', needle: 'продам герои' },
  { category: 'drugs', needle: 'купить герои' },
  { category: 'drugs', needle: 'мефедрон' },
  { category: 'drugs', needle: 'амфетамин' },
  { category: 'drugs', needle: 'кокаин' },
  { category: 'drugs', needle: 'фентанил' },
  { category: 'minors', needle: 'детск порно' },
  { category: 'minors', needle: 'child porn' },
  { category: 'minors', needle: 'совращ малолет' },
  { category: 'minors', needle: 'педофил' },
  { category: 'minors', needle: 'csam' },
];

export const normalizeModerationText = (raw: string): string =>
  String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const scanChatText = (raw: string): { categories: ModerationCategory[]; hits: string[] } => {
  const hay = normalizeModerationText(raw);
  if (!hay) return { categories: [], hits: [] };
  const categories = new Set<ModerationCategory>();
  const hits: string[] = [];
  for (const rule of MODERATION_RULES) {
    const needle = normalizeModerationText(rule.needle);
    if (needle && hay.includes(needle)) {
      categories.add(rule.category);
      if (!hits.includes(rule.needle)) hits.push(rule.needle);
    }
  }
  return { categories: [...categories], hits };
};

export const scanChatPayload = (text?: string | null, attachmentUrl?: string | null) =>
  scanChatText([text || '', attachmentUrl || ''].join(' '));

export const clipChatText = (raw: string): string => String(raw || '').slice(0, MAX_CHAT_CHARS);

export const messageEditRemainingMs = (createdAt: string, now = Date.now()): number => {
  const start = new Date(createdAt).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, start + MESSAGE_EDIT_WINDOW_MS - now);
};

export const canAuthorEditMessage = (createdAt: string, now = Date.now()): boolean =>
  messageEditRemainingMs(createdAt, now) > 0;

export const formatEditCountdown = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};
