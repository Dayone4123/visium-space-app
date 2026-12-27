export interface InteriorStyleCard {
  id: string;
  label: string;
  image: string;
}

export interface MetalOption {
  id: string;
  label: string;
  hex?: string;
  designerChoice?: boolean;
}

export interface ColorMoodboard {
  id: string;
  title: string;
  palette: string[];
}

export const INTERIOR_STYLES: InteriorStyleCard[] = [
  { id: 'modern_classic', label: 'Неоклассика', image: '/brief-styles/neoclassic.jpg' },
  { id: 'deco', label: 'Ар-деко', image: '/brief-styles/deco.jpg' },
  { id: 'eclectic', label: 'Эклектика', image: '/brief-styles/eclectic.jpg' },
  { id: 'minimal', label: 'Минимализм', image: '/brief-styles/minimal.jpg' },
  { id: 'nature', label: 'Эко-стиль', image: '/brief-styles/eco.jpg' },
  { id: 'east_north', label: 'Джапанди', image: '/brief-styles/japandi.jpg' },
  { id: 'scandi', label: 'Скандинавский', image: '/brief-styles/scandi.jpg' },
  { id: 'loft', label: 'Индустриальный', image: '/brief-styles/industrial.jpg' },
  { id: 'alpine', label: 'Шале', image: '/brief-styles/chalet.jpg' },
  { id: 'craft', label: 'Этнический', image: '/brief-styles/ethnic.jpg' },
];

export const CUSTOM_STYLE_SLOTS = [
  { id: 'custom_1', slot: 1 as const, label: 'Своё направление' },
  { id: 'custom_2', slot: 2 as const, label: 'Своё направление' },
] as const;

export type CustomStyleSlotId = (typeof CUSTOM_STYLE_SLOTS)[number]['id'];

export type StyleCustomAnswer = { url?: string; name?: string };

export const customStyleAnswerKey = (id: CustomStyleSlotId): `styles_${CustomStyleSlotId}` =>
  `styles_${id}`;

export const normalizeStyleAnswers = (answers: Record<string, any> | null | undefined): Record<string, any> => {
  if (!answers || typeof answers !== 'object') return {};
  const styles = Array.isArray(answers.styles) ? [...answers.styles] : [];
  if (!styles.includes('other') && !answers.styles_other_text) return answers;

  const next = { ...answers };
  if (styles.includes('other')) {
    next.styles = styles.filter((id: string) => id !== 'other');
    if (!next.styles.includes('custom_1')) next.styles.push('custom_1');
  }
  if (answers.styles_other_text && !next.styles_custom_1?.name) {
    next.styles_custom_1 = {
      ...(next.styles_custom_1 || {}),
      name: answers.styles_other_text,
    };
  }
  return next;
};

export const METAL_OPTIONS: MetalOption[] = [
  { id: 'matte_gold', label: 'Золото', hex: '#C9A24A' },
  { id: 'brass', label: 'Латунь', hex: '#B5A642' },
  { id: 'bronze', label: 'Бронза', hex: '#8C5A32' },
  { id: 'copper', label: 'Медь', hex: '#B87333' },
  { id: 'aged', label: 'Состаренные', hex: '#6B5344' },
  { id: 'chrome', label: 'Хром', hex: '#C5C8CC' },
  { id: 'nickel', label: 'Никель', hex: '#A8A9AD' },
  { id: 'silver', label: 'Серебро', hex: '#C0C4C8' },
  { id: 'black_metal', label: 'Чёрный металл', hex: '#2A2A2A' },
  { id: 'iron', label: 'Железо', hex: '#5C5854' },
  { id: 'designer', label: 'На усмотрение дизайнера', designerChoice: true },
];

export const COLOR_MOODBOARDS: ColorMoodboard[] = [
  { id: 'warm_mineral', title: 'Тёплое минеральное', palette: ['#E8D5C4', '#C4A484', '#8B5E3C', '#3F2A1D'] },
  { id: 'sun_stone', title: 'Свет и камень', palette: ['#F2E6C9', '#E0B04A', '#C47A3A', '#6E6258'] },
  { id: 'dark_wine', title: 'Глубокий контраст', palette: ['#D9D3C8', '#A89F91', '#7A2E3A', '#1F1C1A'] },
  { id: 'umber_gold', title: 'Умбра и охра', palette: ['#4A3728', '#D4A358', '#F2D8C7', '#321E1A'] },
  { id: 'wine_ebony', title: 'Вино и эбен', palette: ['#3D1B1B', '#0F0F0F', '#856545', '#C2BCB3'] },
  { id: 'terra_cream', title: 'Терракота и крем', palette: ['#3B322E', '#A43A25', '#EBE0D0', '#A38977'] },
  { id: 'sage_linen', title: 'Шалфей и лён', palette: ['#E7E4DC', '#B7C3B0', '#6B7F6A', '#3E463A'] },
  { id: 'scandi_light', title: 'Светлый север', palette: ['#F5F1EA', '#D9D2C5', '#A8A094', '#4A4540'] },
  { id: 'japandi_wood', title: 'Дерево и бумага', palette: ['#EFE8DC', '#C9B8A0', '#8A7A66', '#2C2A28'] },
  { id: 'coastal', title: 'Камень и вода', palette: ['#F3F0EA', '#C5D4D2', '#7A9AA0', '#2F3E42'] },
  { id: 'terracotta', title: 'Глина', palette: ['#F0E4D4', '#D4A574', '#C45C3A', '#4A2C22'] },
  { id: 'graphite', title: 'Графит', palette: ['#E8E6E3', '#B0ADA8', '#6A6762', '#1A1918'] },
  { id: 'olive', title: 'Оливка', palette: ['#EDE6D4', '#C4B48A', '#7A7A3A', '#3A3A24'] },
  { id: 'dusty_blue', title: 'Пыльный голубой', palette: ['#E8E4DC', '#A8B4C0', '#5A6A7A', '#2A3238'] },
  { id: 'blush', title: 'Пыльная роза', palette: ['#F5E8E0', '#E0C4B8', '#C48A7A', '#5A3A38'] },
  { id: 'forest', title: 'Лес', palette: ['#E4E8DC', '#8A9A78', '#4A5A3A', '#1E2418'] },
  { id: 'sand', title: 'Песок', palette: ['#F4EDE0', '#E0C9A4', '#C4A070', '#6A5240'] },
  { id: 'ink', title: 'Чернила', palette: ['#E6E2DC', '#9A9A98', '#4A4A4C', '#121214'] },
  { id: 'clay', title: 'Шамот', palette: ['#EDE0D4', '#C9A090', '#8A5A48', '#3A2820'] },
  { id: 'moss', title: 'Мох', palette: ['#E8E4D4', '#A8B090', '#5A6A48', '#2A3020'] },
  { id: 'night_wine', title: 'Ночное вино', palette: ['#E8DCD4', '#A08078', '#6A2838', '#1A1414'] },
  { id: 'warm_grey', title: 'Тёплый серый', palette: ['#F0ECE6', '#C8C0B8', '#8A8278', '#3A3632'] },
  { id: 'ochre', title: 'Охра', palette: ['#F2E8D0', '#E0B050', '#A87840', '#4A3A28'] },
  { id: 'deep_green', title: 'Глубокий зелёный', palette: ['#E8E4DC', '#8A9A88', '#2A4A3A', '#1A221C'] },
];
