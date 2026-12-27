import { QuestionnaireStep, QuestionGroup } from '../types';
import { BASE_STEPS } from './briefBaseSteps';

export { BASE_STEPS };

/**
 * Анкета «Техническое задание»
 *
 * BASE_STEPS — 9 разделов (жизнь, объект, комплектация, характер, отделка, свет, комнаты, инженерия, контакты)
 * ROOM_TEMPLATES — вопросы по выбранным помещениям, вставляются после шага «Комнаты»
 */

// ============================================================
//  ТИПЫ КОМНАТ — для шага «Выбор комнат»
// ============================================================
export interface RoomType {
    key: string;          // уникальный ключ (bedroom, bathroom, ...)
    label: string;        // название для UI
    maxCount: number;     // макс. кол-во экземпляров
    labelPlaceholder: string; // подсказка для подписи
    labelExamples: string[];  // примеры подписей
}

export const ROOM_TYPES: RoomType[] = [
    { key: 'hallway', label: 'Прихожая', maxCount: 2, labelPlaceholder: 'Подпись (необязательно)', labelExamples: ['Основная', 'Тамбур'] },
    { key: 'kitchen_living', label: 'Кухня-гостиная', maxCount: 2, labelPlaceholder: 'Подпись (необязательно)', labelExamples: ['Основная', 'Летняя'] },
    { key: 'kitchen', label: 'Кухня', maxCount: 2, labelPlaceholder: 'Подпись (необязательно)', labelExamples: ['Основная', 'Техническая', 'Летняя'] },
    { key: 'dining', label: 'Столовая', maxCount: 2, labelPlaceholder: 'Подпись (необязательно)', labelExamples: ['Основная', 'Завтраки'] },
    { key: 'living_room', label: 'Гостиная', maxCount: 2, labelPlaceholder: 'Подпись (необязательно)', labelExamples: ['Основная', 'Каминная'] },
    { key: 'bedroom', label: 'Спальня', maxCount: 5, labelPlaceholder: 'например: для гостей', labelExamples: ['Основная', 'Гостевая', 'Для родителей'] },
    { key: 'kids_room', label: 'Детская', maxCount: 5, labelPlaceholder: 'например: для мальчика', labelExamples: ['Для мальчика', 'Для девочки', 'Общая'] },
    { key: 'bathroom', label: 'Санузел', maxCount: 6, labelPlaceholder: 'например: гостевой', labelExamples: ['Основной', 'Гостевой', 'При спальне', 'При детской'] },
    { key: 'wardrobe_room', label: 'Гардеробная', maxCount: 4, labelPlaceholder: 'например: при спальне', labelExamples: ['При спальне', 'При детской', 'В прихожей'] },
    { key: 'office', label: 'Кабинет', maxCount: 2, labelPlaceholder: 'Подпись (необязательно)', labelExamples: ['Рабочий', 'Библиотека'] },
    { key: 'laundry', label: 'Постирочная', maxCount: 2, labelPlaceholder: '', labelExamples: [] },
    { key: 'stairs', label: 'Лестница', maxCount: 2, labelPlaceholder: 'например: на второй этаж', labelExamples: ['Основная', 'Винтовая'] },
    { key: 'terrace', label: 'Терраса / Балкон', maxCount: 4, labelPlaceholder: 'например: летняя', labelExamples: ['Летняя', 'Зимняя', 'Лоджия'] },
    { key: 'other', label: 'Другое', maxCount: 6, labelPlaceholder: 'Название комнаты', labelExamples: ['Кладовая', 'Зимний сад', 'Бассейн', 'Винный погреб'] },
];

// ============================================================
//  ШАБЛОНЫ КОМНАТ — вопросы для каждого типа
// ============================================================

/** Освещение */
const LIGHTING_GROUP = (prefix: string): QuestionGroup => ({
    title: 'Освещение',
    hint: 'Уточните свет именно в этой комнате. Если подходят общие пожелания, можно оставить пустым.',
    questions: [{
        id: `${prefix}_lighting`, label: 'Освещение', type: 'checkbox', options: [
            { value: 'chandelier', label: 'Люстра' },
            { value: 'spot', label: 'Точечное освещение' },
            { value: 'track', label: 'Трековое освещение' },
            { value: 'linear', label: 'Линейный свет' },
            { value: 'pendant', label: 'Подвесные светильники' },
            { value: 'sconce', label: 'Бра' },
            { value: 'table_lamp', label: 'Настольный светильник' },
            { value: 'floor_lamp', label: 'Торшер' },
            { value: 'hidden', label: 'Скрытая подсветка' },
            { value: 'dimmer', label: 'Диммер (регулировка яркости)' },
            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
        ]
    }]
});

/** Элементы отделки */
const FINISHES_GROUP = (prefix: string): QuestionGroup => ({
    title: 'Элементы отделки',
    hint: 'Укажите отличия от общих пожеланий по отделке. Цвет можно уточнить в описании комнаты.',
    questions: [
        {
            id: `${prefix}_walls`, label: 'Стены', type: 'checkbox', options: [
                { value: 'paint', label: 'Покраска' },
                { value: 'wallpaper', label: 'Обои' },
                { value: 'decorative_plaster', label: 'Декоративная штукатурка' },
                { value: 'microcement', label: 'Микроцемент' },
                { value: 'panels', label: 'Панели / рейки' },
                { value: 'tile', label: 'Плитка' },
                { value: 'designer', label: 'На усмотрение дизайнера' },
                { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Материал и цвет' },
            ]
        },
        {
            id: `${prefix}_ceiling`, label: 'Потолок', type: 'checkbox', options: [
                { value: 'stretch', label: 'Натяжной' },
                { value: 'drywall', label: 'Гипсокартон' },
                { value: 'paint', label: 'Под покраску' },
                { value: 'wood', label: 'Дерево / рейки' },
                { value: 'designer', label: 'На усмотрение дизайнера' },
                { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Материал и цвет' },
            ]
        },
        {
            id: `${prefix}_floor`, label: 'Пол', type: 'checkbox', options: [
                { value: 'laminate', label: 'Ламинат' },
                { value: 'vinyl', label: 'Кварцвинил' },
                { value: 'engineered_wood', label: 'Инженерная доска' },
                { value: 'parquet', label: 'Паркет' },
                { value: 'porcelain', label: 'Керамогранит' },
                { value: 'designer', label: 'На усмотрение дизайнера' },
                { value: 'other_floor', label: 'Другое', hasInput: true, inputPlaceholder: 'Материал и цвет' },
            ]
        },
    ]
});

/** Оформление окон */
const WINDOWS_GROUP = (prefix: string): QuestionGroup => ({
    title: 'Оформление окон',
    questions: [{
        id: `${prefix}_windows`, label: 'Оформление окон', type: 'checkbox', options: [
            { value: 'curtains', label: 'Шторы' },
            { value: 'tulle', label: 'Тюль' },
            { value: 'blinds', label: 'Жалюзи' },
            { value: 'roman', label: 'Римские шторы' },
            { value: 'roller', label: 'Рулонные шторы' },
            { value: 'blackout', label: 'Блэкаут (светонепроницаемые)' },
            { value: 'cornice', label: 'Карниз (скрытый / потолочный)' },
            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
        ]
    }]
});

/** Климат */
const CLIMATE_GROUP = (prefix: string): QuestionGroup => ({
    title: 'Климат',
    questions: [{
        id: `${prefix}_climate`, label: 'Климатическое оборудование', type: 'checkbox', options: [
            { value: 'ac', label: 'Кондиционер' },
            { value: 'breezer', label: 'Бризер (приточная вентиляция)' },
            { value: 'air_purifier', label: 'Очиститель воздуха' },
            { value: 'fan', label: 'Потолочный вентилятор' },
        ]
    }]
});

/** Тёплый пол привязан к устойчивому ID экземпляра комнаты. */
const ROOM_WARM_FLOOR_GROUP = (prefix: string): QuestionGroup => ({
    title: 'Тёплый пол',
    questions: [{
        id: `${prefix}_warm_floor`,
        label: 'Нужен ли тёплый пол в этой комнате',
        type: 'radio',
        options: [
            { value: 'yes', label: 'Да' },
            { value: 'no', label: 'Нет' },
            { value: 'designer', label: 'На усмотрение дизайнера' },
        ],
    }],
});
/**
 * Шаблоны для каждого типа комнаты.
 * Функция принимает prefix (уникальный ID экземпляра комнаты) и возвращает группы вопросов.
 */
export const ROOM_TEMPLATES: Record<string, (prefix: string) => QuestionGroup[]> = {

    // ==================== ПРИХОЖАЯ ====================
    hallway: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Опишите ваше видение прихожей', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Как вы представляете идеальную прихожую? Что для вас важно: простор, хранение, функциональность?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель и оборудование', hint: 'Отметьте всё, что должно быть в прихожей', questions: [{
                id: `${p}_furniture`, label: 'Мебель и оборудование', type: 'checkbox', options: [
                    { value: 'wardrobe', quantity: true, label: 'Встроенный шкаф / гардеробный шкаф' },
                    { value: 'open_hanger', label: 'Открытая вешалка / крючки' },
                    { value: 'bench', quantity: true, label: 'Банкетка / пуф для обувания' },
                    { value: 'console', quantity: true, label: 'Консольный столик' },
                    { value: 'mirror', label: 'Зеркало настенное' },
                    { value: 'floor_mirror', label: 'Зеркало в полный рост' },
                    { value: 'shoe_rack', quantity: true, label: 'Обувница (открытая / закрытая)' },
                    { value: 'umbrella_stand', label: 'Подставка для зонтов' },
                    { value: 'key_holder', label: 'Ключница / полка для мелочей' },
                    { value: 'rug', label: 'Коврик / ковровая дорожка' },
                    { value: 'intercom', label: 'Домофон / видеодомофон' },
                    { value: 'alarm', label: 'Охранная панель / датчики' },
                    { value: 'mail_shelf', label: 'Полка для почты / корреспонденции' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
    ],

    // ==================== КУХНЯ-ГОСТИНАЯ ====================
    kitchen_living: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Опишите ваше видение кухни-гостиной', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Что для вас главное — готовка, общение, отдых? Как зонировать?' }] },
        {
            title: 'Планировка кухни', questions: [{
                id: `${p}_kitchen_layout`, label: 'Какая схема удобнее', type: 'radio', options: [
                    { value: 'linear', label: 'В одну линию' },
                    { value: 'u', label: 'П-образная' },
                    { value: 'l', label: 'Угловая' },
                    { value: 'island', label: 'С островом' },
                    { value: 'parallel', label: 'Два ряда' },
                    { value: 'designer', label: 'На усмотрение дизайнера' },
                ]
            }]
        },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель', hint: 'Какая мебель нужна в зоне кухни и в зоне гостиной', questions: [{
                id: `${p}_furniture`, label: 'Мебель', type: 'checkbox', options: [
                    { value: 'bar', label: 'Барная стойка / кухонный остров' },
                    { value: 'dining_table', quantity: true, label: 'Обеденный стол' },
                    { value: 'sofa', quantity: true, label: 'Диван' },
                    { value: 'armchair', quantity: true, label: 'Кресло' },
                    { value: 'pouf', quantity: true, label: 'Пуф / оттоманка' },
                    { value: 'coffee_table', quantity: true, label: 'Журнальный столик' },
                    { value: 'tv_stand', quantity: true, label: 'Тумба под телевизор' },
                    { value: 'fireplace', label: 'Камин (декоративный / биокамин)' },
                    { value: 'bookshelf', quantity: true, label: 'Шкаф / стеллаж' },
                    { value: 'console', quantity: true, label: 'Консоль / комод' },
                    { value: 'wine_cabinet', label: 'Винный шкаф / бар' },
                    { value: 'sideboard', quantity: true, label: 'Буфет / витрина' },
                    { value: 'rug', label: 'Ковёр в зоне гостиной' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Обеденная зона', questions: [
                { id: `${p}_table_seats`, label: 'Количество персон за столом', type: 'number', placeholder: '4' },
                {
                    id: `${p}_table_shape`, label: 'Форма стола', type: 'radio', options: [
                        { value: 'round', label: 'Круглый' },
                        { value: 'rectangular', label: 'Прямоугольный' },
                        { value: 'oval', label: 'Овальный' },
                        { value: 'square', label: 'Квадратный' },
                    ]
                },
            ]
        },
        {
            title: 'Техника', hint: 'Отметьте всю бытовую технику, которая должна быть', questions: [{
                id: `${p}_appliances`, label: 'Техника', type: 'checkbox', options: [
                    { value: 'stove_gas', label: 'Плита газовая' },
                    { value: 'stove_electric', label: 'Плита электрическая / индукция' },
                    { value: 'hood', label: 'Вытяжка' },
                    { value: 'sink', label: 'Мойка' },
                    { value: 'fridge', label: 'Холодильник' },
                    { value: 'oven', label: 'Духовой шкаф' },
                    { value: 'dishwasher', label: 'Посудомоечная машина' },
                    { value: 'microwave', label: 'Микроволновая печь' },
                    { value: 'coffee', label: 'Кофемашина (встроенная / отдельная)' },
                    { value: 'tv', label: 'Телевизор' },
                    { value: 'washer', label: 'Стиральная машина' },
                    { value: 'water_filter', label: 'Фильтр для воды' },
                    { value: 'trash_system', label: 'Система сортировки мусора' },
                    { value: 'wine_cooler', label: 'Винный холодильник' },
                    { value: 'freezer_col', label: 'Отдельная морозильная колонна' },
                    { value: 'steam', label: 'Пароварка / комби-пар' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Параметры плиты', questions: [{
                id: `${p}_stove_burners`, label: 'Количество конфорок', type: 'radio', options: [
                    { value: '2', label: '2 конфорки' },
                    { value: '4', label: '4 конфорки' },
                    { value: '5', label: '5 конфорок' },
                    { value: '6', label: '6 конфорок (профессиональная)' },
                ]
            }]
        },
        CLIMATE_GROUP(p),
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== КУХНЯ (отдельная) ====================
    kitchen: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Опишите ваше видение кухни', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Какую кухню вы хотите — большую, компактную, уютную? Много ли готовите?' }] },
        {
            title: 'Планировка', questions: [{
                id: `${p}_kitchen_layout`, label: 'Какая схема удобнее', type: 'radio', options: [
                    { value: 'linear', label: 'В одну линию' },
                    { value: 'u', label: 'П-образная' },
                    { value: 'l', label: 'Угловая' },
                    { value: 'island', label: 'С островом' },
                    { value: 'parallel', label: 'Два ряда' },
                    { value: 'designer', label: 'На усмотрение дизайнера' },
                ]
            }]
        },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель', hint: 'Какая мебель нужна на кухне', questions: [{
                id: `${p}_furniture`, label: 'Мебель', type: 'checkbox', options: [
                    { value: 'bar', label: 'Барная стойка / остров' },
                    { value: 'dining_table', quantity: true, label: 'Обеденный стол' },
                    { value: 'sofa', quantity: true, label: 'Диван / мягкий уголок' },
                    { value: 'storage', label: 'Шкафы / полки верхние' },
                    { value: 'lower_cabinets', label: 'Нижние шкафы' },
                    { value: 'sideboard', quantity: true, label: 'Буфет / витрина' },
                    { value: 'wine_cabinet', label: 'Винный шкаф' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Обеденная зона', questions: [
                { id: `${p}_table_seats`, label: 'Количество персон за столом', type: 'number', placeholder: '4' },
                {
                    id: `${p}_table_shape`, label: 'Форма стола', type: 'radio', options: [
                        { value: 'round', label: 'Круглый' },
                        { value: 'rectangular', label: 'Прямоугольный' },
                        { value: 'oval', label: 'Овальный' },
                        { value: 'square', label: 'Квадратный' },
                    ]
                },
            ]
        },
        {
            title: 'Техника', hint: 'Отметьте всю бытовую технику', questions: [{
                id: `${p}_appliances`, label: 'Техника', type: 'checkbox', options: [
                    { value: 'stove_gas', label: 'Плита газовая' },
                    { value: 'stove_electric', label: 'Плита электрическая / индукция' },
                    { value: 'hood', label: 'Вытяжка' },
                    { value: 'sink', label: 'Мойка' },
                    { value: 'fridge', label: 'Холодильник' },
                    { value: 'oven', label: 'Духовой шкаф' },
                    { value: 'dishwasher', label: 'Посудомоечная машина' },
                    { value: 'microwave', label: 'Микроволновая печь' },
                    { value: 'coffee', label: 'Кофемашина' },
                    { value: 'tv', label: 'Телевизор' },
                    { value: 'washer', label: 'Стиральная машина' },
                    { value: 'water_filter', label: 'Фильтр для воды' },
                    { value: 'trash_system', label: 'Система сортировки мусора' },
                    { value: 'wine_cooler', label: 'Винный холодильник' },
                    { value: 'freezer_col', label: 'Отдельная морозильная колонна' },
                    { value: 'steam', label: 'Пароварка / комби-пар' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Параметры плиты', questions: [{
                id: `${p}_stove_burners`, label: 'Количество конфорок', type: 'radio', options: [
                    { value: '2', label: '2 конфорки' },
                    { value: '4', label: '4 конфорки' },
                    { value: '5', label: '5 конфорок' },
                    { value: '6', label: '6 конфорок (профессиональная)' },
                ]
            }]
        },
        CLIMATE_GROUP(p),
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== СТОЛОВАЯ ====================
    dining: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Как видите столовую', type: 'textarea', placeholder: 'Отдельная комната или ниша, праздники или каждый день...' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Стол и хранение', questions: [
                { id: `${p}_table_seats`, label: 'Сколько мест за столом', type: 'number', placeholder: '8' },
                {
                    id: `${p}_table_shape`, label: 'Форма стола', type: 'radio', options: [
                        { value: 'round', label: 'Круглый' },
                        { value: 'rectangular', label: 'Прямоугольный' },
                        { value: 'oval', label: 'Овальный' },
                        { value: 'square', label: 'Квадратный' },
                        { value: 'designer', label: 'На усмотрение дизайнера' },
                    ]
                },
                {
                    id: `${p}_furniture`, label: 'Что ещё нужно', type: 'checkbox', options: [
                        { value: 'sideboard', quantity: true, label: 'Буфет / витрина' },
                        { value: 'bar', label: 'Бар / сервант' },
                        { value: 'wine', label: 'Винный шкаф' },
                        { value: 'extend', label: 'Стол-трансформер' },
                        { value: 'chandelier', label: 'Люстра над столом' },
                        { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                    ]
                },
            ]
        },
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== ГОСТИНАЯ (отдельная) ====================
    living_room: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Опишите ваше видение гостиной', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Что для вас главное — отдых, общение, кинозал, приём гостей?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель', hint: 'Выберите мебель для гостиной', questions: [{
                id: `${p}_furniture`, label: 'Мебель', type: 'checkbox', options: [
                    { value: 'sofa', quantity: true, label: 'Диван' },
                    { value: 'corner_sofa', label: 'Угловой диван' },
                    { value: 'armchair', quantity: true, label: 'Кресло' },
                    { value: 'pouf', quantity: true, label: 'Пуф / оттоманка' },
                    { value: 'coffee_table', quantity: true, label: 'Журнальный столик' },
                    { value: 'dining_table', quantity: true, label: 'Обеденный стол' },
                    { value: 'tv_stand', quantity: true, label: 'Тумба под телевизор / медиа-стена' },
                    { value: 'fireplace', label: 'Камин (декоративный / биокамин)' },
                    { value: 'bookshelf', quantity: true, label: 'Шкаф / стеллаж / библиотека' },
                    { value: 'console', quantity: true, label: 'Консоль / комод' },
                    { value: 'bar_cart', label: 'Барная тележка / мини-бар' },
                    { value: 'sideboard', quantity: true, label: 'Буфет / витрина' },
                    { value: 'mirror', label: 'Декоративное зеркало' },
                    { value: 'rug', label: 'Ковёр' },
                    { value: 'aquarium', label: 'Аквариум' },
                    { value: 'piano', label: 'Пианино / рояль' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Параметры', questions: [
                { id: `${p}_tv_size`, label: 'Телевизор — размер (если нужен)', type: 'text', placeholder: '55 дюймов или проектор', hint: 'Укажите диагональ, «проектор» или «не нужен»' },
                { id: `${p}_guests`, label: 'Сколько гостей обычно принимаете', type: 'radio', options: [
                    { value: 'few', label: '2–4' },
                    { value: 'mid', label: '5–8' },
                    { value: 'many', label: 'Больше восьми' },
                    { value: 'rarely', label: 'Почти не принимаем здесь' },
                    { value: 'custom', label: 'Своё', hasInput: true, inputPlaceholder: '4–6 человек' },
                ] },
            ]
        },
        CLIMATE_GROUP(p),
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== СПАЛЬНЯ ====================
    bedroom: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Опишите ваше видение спальни', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Какая атмосфера важна: уют, минимализм, романтика, функциональность?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель', hint: 'Выберите необходимую мебель для спальни', questions: [{
                id: `${p}_furniture`, label: 'Мебель', type: 'checkbox', options: [
                    { value: 'bed', quantity: true, label: 'Кровать' },
                    { value: 'nightstands', quantity: true, label: 'Прикроватные тумбочки' },
                    { value: 'wardrobe', quantity: true, label: 'Шкаф / гардеробная зона' },
                    { value: 'chest_of_drawers', quantity: true, label: 'Комод' },
                    { value: 'vanity', quantity: true, label: 'Туалетный столик' },
                    { value: 'armchair', quantity: true, label: 'Кресло / кресло для чтения' },
                    { value: 'ottoman', quantity: true, label: 'Пуф / банкетка у кровати' },
                    { value: 'desk', quantity: true, label: 'Рабочий стол' },
                    { value: 'bookshelf', quantity: true, label: 'Полки / стеллаж' },
                    { value: 'floor_mirror', label: 'Напольное зеркало' },
                    { value: 'tv', label: 'Телевизор' },
                    { value: 'safe', label: 'Сейф' },
                    { value: 'humidifier', label: 'Увлажнитель воздуха' },
                    { value: 'rug', label: 'Ковёр / прикроватные коврики' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Параметры', questions: [
                {
                    id: `${p}_bed_size`, label: 'Размер кровати', type: 'radio', options: [
                        { value: '120', label: '120×200' },
                        { value: '140', label: '140×200' },
                        { value: '160', label: '160×200' },
                        { value: '180', label: '180×200' },
                        { value: '200', label: '200×200' },
                    ]
                },
            ]
        },
        CLIMATE_GROUP(p),
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== ДЕТСКАЯ ====================
    kids_room: (p) => [
        {
            title: 'Описание', questions: [
                { id: `${p}_desc`, label: 'Описание детской', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Укажите возраст и пол ребёнка, увлечения, любимые цвета и персонажи' },
                { id: `${p}_child_age`, label: 'Возраст ребёнка', type: 'radio', options: [
                    { value: '0_3', label: 'До 3 лет' },
                    { value: '4_7', label: '4–7' },
                    { value: '8_12', label: '8–12' },
                    { value: 'teen', label: 'Подросток' },
                    { value: 'custom', label: 'Своё', hasInput: true, inputPlaceholder: 'Возраст' },
                ], hint: 'Это поможет заложить зоны и мебель на вырост' },
                {
                    id: `${p}_child_gender`, label: 'Пол ребёнка', type: 'radio', options: [
                        { value: 'boy', label: 'Мальчик' },
                        { value: 'girl', label: 'Девочка' },
                        { value: 'skip', label: 'Не указывать' },
                    ]
                },
            ]
        },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель и зоны', hint: 'Отметьте всё необходимое для ребёнка', questions: [{
                id: `${p}_furniture`, label: 'Мебель и зоны', type: 'checkbox', options: [
                    { value: 'bed', quantity: true, label: 'Кровать' },
                    { value: 'bunk_bed', quantity: true, label: 'Двухъярусная кровать' },
                    { value: 'trundle_bed', quantity: true, label: 'Кровать-чердак' },
                    { value: 'desk', quantity: true, label: 'Рабочий стол / парта' },
                    { value: 'chair', quantity: true, label: 'Стул / кресло' },
                    { value: 'wardrobe', quantity: true, label: 'Шкаф для одежды' },
                    { value: 'chest_of_drawers', quantity: true, label: 'Комод' },
                    { value: 'bookshelf', quantity: true, label: 'Полки / стеллаж для книг' },
                    { value: 'toy_storage', label: 'Корзины / ящики для игрушек' },
                    { value: 'play_zone', label: 'Игровая зона' },
                    { value: 'sports_corner', label: 'Спортивный уголок / шведская стенка' },
                    { value: 'creative_zone', label: 'Зона для творчества (рисование, лепка)' },
                    { value: 'reading_nook', label: 'Уголок для чтения' },
                    { value: 'blackboard', label: 'Доска для рисования (меловая / маркерная)' },
                    { value: 'tent_canopy', label: 'Игровой домик / палатка / балдахин' },
                    { value: 'tv', label: 'Телевизор / монитор' },
                    { value: 'nightlight', label: 'Ночник' },
                    { value: 'soft_carpet', label: 'Мягкий ковёр' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        CLIMATE_GROUP(p),
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== САНУЗЕЛ ====================
    bathroom: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Описание санузла', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Ванная или душ? Совместный или раздельный? Сколько человек пользуется?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Сантехника', hint: 'Отметьте всё сантехническое оборудование', questions: [{
                id: `${p}_equipment`, label: 'Сантехника', type: 'checkbox', options: [
                    { value: 'toilet', label: 'Унитаз (напольный / подвесной)' },
                    { value: 'bidet', label: 'Биде / гигиенический душ' },
                    { value: 'sink_single', label: 'Раковина одинарная' },
                    { value: 'sink_double', label: 'Раковина двойная' },
                    { value: 'shower', label: 'Душевая кабина / перегородка' },
                    { value: 'rain_shower', label: 'Тропический душ (верхний)' },
                    { value: 'bathtub', label: 'Ванна' },
                    { value: 'jacuzzi', label: 'Джакузи / гидромассаж' },
                    { value: 'towel_warmer', label: 'Полотенцесушитель' },
                    { value: 'heated_floor', label: 'Тёплый пол' },
                    { value: 'heated_wall', label: 'Тёплая стена' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        {
            title: 'Мебель и аксессуары', hint: 'Дополнительные элементы ванной комнаты', questions: [{
                id: `${p}_accessories`, label: 'Мебель и аксессуары', type: 'checkbox', options: [
                    { value: 'vanity', quantity: true, label: 'Тумба под раковину' },
                    { value: 'mirror_cabinet', label: 'Зеркальный шкафчик' },
                    { value: 'heated_mirror', label: 'Зеркало с подогревом / подсветкой' },
                    { value: 'shelf_niche', label: 'Ниши / полочки в стене' },
                    { value: 'tall_cabinet', label: 'Пенал / высокий шкаф' },
                    { value: 'laundry_basket', label: 'Корзина для белья' },
                    { value: 'hooks', label: 'Крючки для полотенец / халатов' },
                    { value: 'hair_dryer_holder', label: 'Держатель для фена' },
                    { value: 'trash', label: 'Мусорное ведро (встроенное)' },
                    { value: 'washer', label: 'Стиральная машина' },
                    { value: 'dryer', label: 'Сушильная машина' },
                    { value: 'bath_rug', label: 'Коврик для ванной' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
    ],

    // ==================== ТЕРРАСА / БАЛКОН ====================
    terrace: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Описание террасы / балкона', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Будет ли остекление? Как планируете использовать: отдых, обеды, работа, сад?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель и оборудование', hint: 'Что должно быть на террасе / балконе', questions: [{
                id: `${p}_furniture`, label: 'Мебель и оборудование', type: 'checkbox', options: [
                    { value: 'sofa', quantity: true, label: 'Диван / кресло уличное' },
                    { value: 'lounge', quantity: true, label: 'Шезлонг / лежак' },
                    { value: 'dining_set', quantity: true, label: 'Обеденный стол со стульями' },
                    { value: 'coffee_table', quantity: true, label: 'Журнальный столик' },
                    { value: 'hammock', quantity: true, label: 'Гамак / качели / подвесное кресло' },
                    { value: 'bbq', label: 'Мангал / гриль / барбекю' },
                    { value: 'outdoor_kitchen', label: 'Летняя кухня / мойка' },
                    { value: 'fire_pit', label: 'Костровая чаша / уличный камин' },
                    { value: 'hot_tub', label: 'Джакузи / мини-бассейн' },
                    { value: 'planters', quantity: true, label: 'Кашпо / цветочные ящики / вертикальный сад' },
                    { value: 'awning', label: 'Маркиза / навес / зонт' },
                    { value: 'heater', quantity: true, label: 'Обогреватель / инфракрасный' },
                    { value: 'storage', label: 'Шкаф / ящик для хранения' },
                    { value: 'outdoor_rug', label: 'Уличный ковёр' },
                    { value: 'lighting_garland', label: 'Гирлянда / декоративная подсветка' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== КАБИНЕТ ====================
    office: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Описание кабинета', type: 'textarea', placeholder: 'Стиль, цвет, функция...', hint: 'Для какой работы: IT, рисование, чтение, переговоры, домашний офис?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель и оборудование', hint: 'Что должно быть в кабинете', questions: [{
                id: `${p}_furniture`, label: 'Мебель и оборудование', type: 'checkbox', options: [
                    { value: 'desk', quantity: true, label: 'Рабочий стол' },
                    { value: 'sit_stand_desk', quantity: true, label: 'Стол с регулировкой высоты' },
                    { value: 'chair', quantity: true, label: 'Рабочее кресло (эргономичное)' },
                    { value: 'guest_chairs', quantity: true, label: 'Гостевые кресла / стулья' },
                    { value: 'bookshelf', quantity: true, label: 'Полки / стеллаж / библиотека' },
                    { value: 'filing_cabinet', quantity: true, label: 'Шкаф / тумба для документов' },
                    { value: 'sofa', quantity: true, label: 'Диван (для отдыха / чтения)' },
                    { value: 'coffee_table', quantity: true, label: 'Журнальный столик' },
                    { value: 'wardrobe', quantity: true, label: 'Шкаф для одежды' },
                    { value: 'whiteboard', label: 'Магнитно-маркерная / пробковая доска' },
                    { value: 'printer', quantity: true, label: 'Место для принтера / сканера' },
                    { value: 'monitor_arm', label: 'Кронштейн для монитора' },
                    { value: 'cable_management', label: 'Система кабель-менеджмента' },
                    { value: 'safe', label: 'Сейф' },
                    { value: 'mini_bar', label: 'Мини-бар / кофезона' },
                    { value: 'coat_rack', label: 'Вешалка' },
                    { value: 'rug', label: 'Ковёр' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
        WINDOWS_GROUP(p),
    ],

    // ==================== ПОСТИРОЧНАЯ ====================
    laundry: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Описание постирочной', type: 'textarea', placeholder: 'Стиль, функция...', hint: 'Что должно быть: стирка, сушка, глажка, хранение бытовой химии?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Оборудование и мебель', hint: 'Отметьте всё необходимое', questions: [{
                id: `${p}_equipment`, label: 'Оборудование и мебель', type: 'checkbox', options: [
                    { value: 'washer', label: 'Стиральная машина' },
                    { value: 'dryer', label: 'Сушильная машина' },
                    { value: 'ironing', label: 'Гладильная доска / система (выдвижная / складная)' },
                    { value: 'steamer', label: 'Отпариватель' },
                    { value: 'sink', label: 'Раковина' },
                    { value: 'drying_rack', label: 'Сушилка для белья (выдвижная / потолочная)' },
                    { value: 'clothes_rail', label: 'Штанга для одежды' },
                    { value: 'storage', label: 'Шкаф / полки для хранения' },
                    { value: 'detergent_shelf', label: 'Полка для бытовой химии' },
                    { value: 'sorting_baskets', label: 'Корзины для сортировки белья' },
                    { value: 'counter', label: 'Столешница для складывания' },
                    { value: 'waste_bin', label: 'Мусорное ведро' },
                    { value: 'hooks', label: 'Крючки / вешалки' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
    ],

    // ==================== ГАРДЕРОБНАЯ ====================
    wardrobe_room: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Описание гардеробной', type: 'textarea', placeholder: 'Стиль, функция...', hint: 'Системы хранения: открытые полки, закрытые секции, штанги. Сколько человек пользуется?' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Наполнение', hint: 'Выберите элементы системы хранения', questions: [{
                id: `${p}_fill`, label: 'Наполнение', type: 'checkbox', options: [
                    { value: 'shelves', label: 'Полки' },
                    { value: 'long_hangers', label: 'Штанги для длинной одежды' },
                    { value: 'short_hangers', label: 'Штанги для короткой одежды (двойные)' },
                    { value: 'drawers', label: 'Выдвижные ящики' },
                    { value: 'shoe', label: 'Обувные полки / наклонные' },
                    { value: 'bags_section', label: 'Секция для сумок' },
                    { value: 'ties_belts', label: 'Вешалки для галстуков / ремней / шарфов' },
                    { value: 'jewelry', label: 'Органайзер для украшений' },
                    { value: 'pants_rack', label: 'Брючница' },
                    { value: 'pull_out_baskets', label: 'Выдвижные корзины' },
                    { value: 'mirror', label: 'Зеркало в полный рост' },
                    { value: 'island', label: 'Островок / комод' },
                    { value: 'seating', label: 'Пуф / банкетка' },
                    { value: 'laundry_basket', label: 'Корзина для белья' },
                    { value: 'lighting_system', label: 'Внутренняя подсветка (LED)' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
    ],

    // ==================== ЛЕСТНИЦА ====================
    stairs: (p) => [
        { title: 'Описание', questions: [{ id: `${p}_desc`, label: 'Как должна выглядеть лестница', type: 'textarea', placeholder: 'Марш, консоль, ограждение, хранение под ступенями...' }] },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Наполнение', questions: [{
                id: `${p}_fill`, label: 'Что предусмотреть', type: 'checkbox', options: [
                    { value: 'storage', label: 'Хранение под маршем' },
                    { value: 'handrail', label: 'Поручень, удобный детям и взрослым' },
                    { value: 'glass', label: 'Стеклянное ограждение' },
                    { value: 'wood', label: 'Деревянное ограждение' },
                    { value: 'metal', label: 'Металлическое ограждение' },
                    { value: 'night', label: 'Подсветка ступеней' },
                    { value: 'runner', label: 'Дорожка' },
                    { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                ]
            }]
        },
        LIGHTING_GROUP(p),
    ],

    // ==================== ДРУГОЕ ПОМЕЩЕНИЕ ====================
    other: (p) => [
        {
            title: 'Описание', questions: [
                { id: `${p}_name`, label: 'Название помещения', type: 'text', placeholder: 'Например: кладовая, зимний сад, бассейн, домашний кинотеатр...', required: true },
                { id: `${p}_desc`, label: 'Описание и назначение', type: 'textarea', placeholder: 'Опишите назначение и ваше видение этого помещения...' },
            ]
        },
        FINISHES_GROUP(p),
        ROOM_WARM_FLOOR_GROUP(p),
        {
            title: 'Мебель и оборудование', questions: [{
                id: `${p}_furniture`, label: 'Что должно быть в этом помещении?', type: 'textarea', placeholder: 'Перечислите мебель, оборудование, особые пожелания...'
            }]
        },
        LIGHTING_GROUP(p),
    ],
};

// Для обратной совместимости — пустой DEFAULT_QUESTIONNAIRE
// QuestionnaireWizard теперь использует BASE_STEPS + динамические шаги
export const DEFAULT_QUESTIONNAIRE: QuestionnaireStep[] = BASE_STEPS;
