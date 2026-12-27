import { Question, QuestionnaireStep } from '../types';

/** Типичные ответы брифа: эргономика (столешница ~900 мм, раковина ~850, тропический душ ~2100), свет 2700–4000 K. */

const YN_UNSURE: NonNullable<Question['options']> = [
    { value: 'yes', label: 'Да' },
    { value: 'no', label: 'Нет' },
    { value: 'unsure', label: 'Пока не ясно' },
];

const YN_DESIGNER: NonNullable<Question['options']> = [
    { value: 'yes', label: 'Да' },
    { value: 'no', label: 'Нет' },
    { value: 'designer', label: 'На усмотрение дизайнера' },
];

const CONTRACTOR: NonNullable<Question['options']> = [
    { value: 'own', label: 'Свои специалисты' },
    { value: 'find', label: 'Нужно подобрать' },
    { value: 'later', label: 'Решим позже' },
    { value: 'na', label: 'Не нужно' },
];

const trade = (id: string, label: string): Question => ({
    id,
    label,
    type: 'radio',
    options: CONTRACTOR,
});

const heightChoice = (id: string, label: string, standardMm: string): Question => ({
    id,
    label,
    type: 'radio',
    hint: 'Если своя высота важна — выберите «Своё» и укажите миллиметры.',
    options: [
        { value: standardMm, label: `Как принято, ${standardMm} мм` },
        { value: 'custom', label: 'Своё', hasInput: true, inputPlaceholder: 'Высота, мм' },
    ],
});

export const BASE_STEPS: QuestionnaireStep[] = [
    // 1 / 9
    {
        id: 'lifestyle',
        title: 'Как живёте',
        icon: '🏡',
        lead: 'Отметьте то, что уже ясно. Неизвестное можно пропустить или оставить «пока не ясно» — к цифрам вернёмся позже.',
        groups: [
            {
                title: 'Кто дома',
                hint: 'Имена и рост можно дописать своими словами — этого достаточно, чтобы заложить эргономику.',
                questions: [
                    {
                        id: 'household_who',
                        label: 'Кто будет жить в доме',
                        type: 'checkbox',
                        options: [
                            { value: 'couple', label: 'Пара' },
                            { value: 'one', label: 'Один взрослый' },
                            { value: 'kids', label: 'Дети' },
                            { value: 'parents', label: 'Родители / старшее поколение' },
                            { value: 'guests_long', label: 'Частые гости надолго' },
                            { value: 'nanny', label: 'Няня / помощник по дому' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Кто ещё' },
                        ],
                    },
                    {
                        id: 'residents',
                        label: 'Возраст, рост и особенности жильцов',
                        type: 'textarea',
                        placeholder: '2 взрослых, 1 ребёнок. Анна 34, Михаил 36, дочь 6 лет, рост 118 см',
                        hint: 'Укажите только то, что важно для мебели, хранения и удобства. Имена необязательны.',
                    },
                    {
                        id: 'left_handed',
                        label: 'Есть ли левши',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Нет' },
                            { value: 'yes', label: 'Да' },
                            { value: 'unsure', label: 'Неважно' },
                        ],
                    },
                    {
                        id: 'hobbies',
                        label: 'Чем занимаетесь дома',
                        type: 'checkbox',
                        options: [
                            { value: 'cook', label: 'Готовим часто и с удовольствием' },
                            { value: 'remote', label: 'Работа или учёба за столом' },
                            { value: 'sport', label: 'Спорт / йога / растяжка' },
                            { value: 'music', label: 'Музыка / инструмент' },
                            { value: 'cinema', label: 'Кино и сериалы' },
                            { value: 'plants', label: 'Растения' },
                            { value: 'reading', label: 'Чтение / библиотека' },
                            { value: 'craft', label: 'Творчество / рукоделие' },
                            { value: 'collect', label: 'Коллекции / витрины' },
                            { value: 'games', label: 'Игры / консоль' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Что предусмотреть' },
                        ],
                    },
                ],
            },
            {
                title: 'Ритм жизни',
                questions: [
                    {
                        id: 'guests_how_often',
                        label: 'Как часто бывают гости',
                        type: 'radio',
                        options: [
                            { value: 'rarely', label: 'Редко' },
                            { value: 'sometimes', label: 'Иногда' },
                            { value: 'often', label: 'Часто' },
                            { value: 'always', label: 'Почти каждую неделю' },
                        ],
                    },
                    {
                        id: 'guests_stay',
                        label: 'Нужно ли спальное место для гостей',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Нет' },
                            { value: 'sofa', label: 'Достаточно раскладного дивана' },
                            { value: 'room', label: 'Отдельная комната' },
                            { value: 'unsure', label: 'Пока не ясно' },
                        ],
                    },
                    {
                        id: 'future_plans',
                        label: 'Что может измениться в ближайшие годы',
                        type: 'checkbox',
                        options: [
                            { value: 'kids', label: 'Появление детей' },
                            { value: 'remote', label: 'Постоянная удалёнка' },
                            { value: 'parents', label: 'Переезд родителей' },
                            { value: 'pets', label: 'Появление питомца' },
                            { value: 'office', label: 'Кабинет или студия' },
                            { value: 'sale', label: 'Возможная продажа / сдача' },
                            { value: 'none', label: 'Существенных перемен не ждём' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Что учесть' },
                        ],
                    },
                    {
                        id: 'pets',
                        label: 'Животные',
                        type: 'checkbox',
                        namedInstances: true,
                        options: [
                            { value: 'none', label: 'Нет' },
                            { value: 'cat', label: 'Кошка' },
                            { value: 'dog', label: 'Собака' },
                            { value: 'bird', label: 'Птицы' },
                            { value: 'fish', label: 'Аквариум' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Кто и что учесть' },
                        ],
                    },
                    {
                        id: 'allergy',
                        label: 'Есть ли ограничения по материалам из-за аллергии',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Нет' },
                            { value: 'yes', label: 'Да', hasInput: true, inputPlaceholder: 'Каких материалов или покрытий лучше избегать' },
                            { value: 'unsure', label: 'Не знаем точно' },
                        ],
                    },
                    {
                        id: 'wfh',
                        label: 'Работа из дома',
                        type: 'radio',
                        options: [
                            { value: 'none', label: 'Почти не работаем дома' },
                            { value: 'sometimes', label: 'Иногда, несколько часов' },
                            { value: 'one', label: 'Один человек — постоянно' },
                            { value: 'several', label: 'Несколько человек одновременно' },
                        ],
                    },
                    {
                        id: 'smoking',
                        label: 'Курение',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Не курим' },
                            { value: 'balcony', label: 'Только на балконе / улице' },
                            { value: 'inside', label: 'Бывает внутри' },
                        ],
                    },
                ],
            },
            {
                title: 'Как нас нашли',
                questions: [
                    {
                        id: 'heard_from',
                        label: 'Откуда узнали о студии',
                        type: 'select',
                        options: [
                            { value: 'friends', label: 'Рекомендация знакомых' },
                            { value: 'instagram', label: 'Instagram / соцсети' },
                            { value: 'search', label: 'Поиск в интернете' },
                            { value: 'ad', label: 'Реклама' },
                            { value: 'partner', label: 'Партнёр / застройщик' },
                            { value: 'repeat', label: 'Уже работали с нами' },
                            { value: 'other', label: 'Другое' },
                        ],
                    },
                    {
                        id: 'why_us',
                        label: 'Что понравилось в работе студии',
                        type: 'textarea',
                        placeholder: 'Стиль портфолио, подход, отзывы, знакомство…',
                    },
                ],
            },
        ],
    },

    // 2 / 9
    {
        id: 'object',
        title: 'Пространство',
        icon: '📐',
        lead: 'Заполните известные данные об объекте. Технические параметры можно уточнить после обмеров.',
        groups: [
            {
                title: 'Адрес и тип',
                questions: [
                    { id: 'city', label: 'Город', type: 'text', placeholder: 'Москва', required: true },
                    { id: 'street', label: 'Улица', type: 'text', placeholder: 'ул. Примерная', required: true },
                    { id: 'house', label: 'Дом / корпус / квартира', type: 'text', placeholder: 'д. 10, кв. 5' },
                    { id: 'location_hint', label: 'Ориентир', type: 'text', placeholder: 'Район, ЖК, ближайшая станция' },
                    {
                        id: 'object_type',
                        label: 'Тип объекта',
                        type: 'select',
                        required: true,
                        options: [
                            { value: 'apartment', label: 'Квартира' },
                            { value: 'apartments', label: 'Апартаменты' },
                            { value: 'townhouse', label: 'Таунхаус' },
                            { value: 'house', label: 'Дом / коттедж' },
                            { value: 'commercial', label: 'Коммерческое помещение' },
                            { value: 'other', label: 'Другое' },
                        ],
                    },
                    {
                        id: 'object_use',
                        label: 'Как будете пользоваться',
                        type: 'radio',
                        options: [
                            { value: 'live', label: 'Жить сами' },
                            { value: 'rent', label: 'Сдавать' },
                            { value: 'invest', label: 'Под продажу' },
                            { value: 'mix', label: 'Жить и иногда сдавать' },
                        ],
                    },
                    {
                        id: 'floor_info',
                        label: 'Этаж и этажность',
                        type: 'text',
                        placeholder: '5 из 12',
                    },
                    {
                        id: 'total_area',
                        label: 'Общая площадь',
                        type: 'number',
                        placeholder: '78',
                        suffix: 'м²',
                        required: true,
                    },
                    {
                        id: 'design_area',
                        label: 'Площадь под проект',
                        type: 'number',
                        placeholder: '70',
                        suffix: 'м²',
                        hint: 'Если часть помещений не входит в проект — укажите меньшую цифру.',
                    },
                    {
                        id: 'budget_range',
                        label: 'Диапазон бюджета на ремонт и мебель',
                        type: 'select',
                        options: [
                            { value: 'open', label: 'Пока без рамки — сначала концепция' },
                            { value: 'upto_3', label: 'До 3 млн ₽' },
                            { value: '3_6', label: '3–6 млн ₽' },
                            { value: '6_10', label: '6–10 млн ₽' },
                            { value: '10_plus', label: 'От 10 млн ₽' },
                        ],
                    },
                    {
                        id: 'budget',
                        label: 'Уточнение бюджета (необязательно)',
                        type: 'text',
                        placeholder: 'Например, 2 млн на ремонт и 1 млн на мебель',
                        hint: 'Примерный бюджет на ремонт и мебель. Можно разделить: отделка отдельно, мебель отдельно.',
                    },
                ],
            },
            {
                title: 'Конструкция',
                hint: 'Если цифр нет — оставьте пустым. Дизайнер уточнит на обмере.',
                questions: [
                    { id: 'year_built', label: 'Год постройки', type: 'number', placeholder: '2019' },
                    {
                        id: 'ceiling_height',
                        label: 'Высота потолка (черновая)',
                        type: 'radio',
                        options: [
                            { value: '2500', label: 'Около 2500 мм' },
                            { value: '2700', label: 'Около 2700 мм' },
                            { value: '3000', label: 'Около 3000 мм' },
                            { value: '3200plus', label: 'Выше 3200 мм' },
                            { value: 'custom', label: 'Своё', hasInput: true, inputPlaceholder: 'мм' },
                            { value: 'unknown', label: 'Не знаю' },
                        ],
                    },
                    {
                        id: 'screed',
                        label: 'Толщина стяжки, если известна',
                        type: 'number',
                        placeholder: '80',
                        suffix: 'мм',
                    },
                    {
                        id: 'wall_material',
                        label: 'Несущие стены',
                        type: 'select',
                        options: [
                            { value: 'unknown', label: 'Пока не знаю' },
                            { value: 'monolith', label: 'Монолит' },
                            { value: 'brick', label: 'Кирпич' },
                            { value: 'panel', label: 'Панель' },
                            { value: 'block', label: 'Газоблок / пеноблок' },
                            { value: 'wood', label: 'Дерево / каркас' },
                            { value: 'mix', label: 'Смешанная конструкция' },
                        ],
                    },
                    {
                        id: 'floor_structure',
                        label: 'Перекрытия',
                        type: 'select',
                        options: [
                            { value: 'unknown', label: 'Пока не знаю' },
                            { value: 'monolith', label: 'Монолитная плита' },
                            { value: 'prefab', label: 'Сборные плиты' },
                            { value: 'wood', label: 'Деревянные' },
                            { value: 'other', label: 'Другое' },
                        ],
                    },
                    {
                        id: 'building_utilities',
                        label: 'Что уже есть в доме',
                        type: 'checkbox',
                        options: [
                            { value: 'central_heat', label: 'Центральное отопление' },
                            { value: 'central_hw', label: 'Горячая вода от дома' },
                            { value: 'gas', label: 'Газ' },
                            { value: 'central_vent', label: 'Общедомовая вентиляция' },
                            { value: 'own_boiler', label: 'Свой котёл' },
                            { value: 'septic', label: 'Септик / своя канализация' },
                            { value: 'unknown', label: 'Не разбирались' },
                        ],
                    },
                ],
            },
            {
                title: 'Окна и подъём',
                questions: [
                    {
                        id: 'windows_replace',
                        label: 'Окна',
                        type: 'radio',
                        options: [
                            { value: 'keep', label: 'Оставляем как есть' },
                            { value: 'replace', label: 'Планируем замену' },
                            { value: 'unsure', label: 'Решим после осмотра' },
                        ],
                    },
                    {
                        id: 'sills_replace',
                        label: 'Подоконники',
                        type: 'radio',
                        options: [
                            { value: 'keep', label: 'Оставляем' },
                            { value: 'replace', label: 'Меняем' },
                            { value: 'unsure', label: 'Пока не решили' },
                        ],
                    },
                    {
                        id: 'freight_lift',
                        label: 'Грузовой лифт',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Есть' },
                            { value: 'passenger', label: 'Только пассажирский' },
                            { value: 'none', label: 'Лифта нет' },
                            { value: 'house', label: 'Частный дом, без лифта' },
                        ],
                    },
                    {
                        id: 'landing_width',
                        label: 'Ширина площадки / проёмов',
                        type: 'text',
                        placeholder: 'Например: 1,2 м, узкий тамбур',
                    },
                    {
                        id: 'large_turn',
                        label: 'Пройдёт ли крупная мебель и плитка',
                        type: 'radio',
                        options: YN_UNSURE,
                    },
                    {
                        id: 'lift_comment',
                        label: 'Комментарий по логистике',
                        type: 'textarea',
                        placeholder: 'Этажность, кран, ограничения УК, узкие лестницы',
                    },
                ],
            },
            {
                title: 'Привычные высоты',
                hint: 'Стандарты удобны большинству, но если рост или привычка другие — лучше сразу сказать.',
                questions: [
                    heightChoice('kitchen_counter_h', 'Столешница кухни', '900'),
                    heightChoice('basin_h', 'Раковина в санузле', '850'),
                    heightChoice('rain_shower_h', 'Тропический душ', '2100'),
                ],
            },
        ],
    },

    // 3 / 9
    {
        id: 'spec',
        title: 'Бюджет и комплектация',
        icon: '🪑',
        lead: 'Уточните уровень материалов и мебели, любимые марки и кто будет выполнять работы.',
        groups: [
            {
                title: 'Материалы и марки',
                questions: [
                    {
                        id: 'spec_level',
                        label: 'Какой уровень отделки ближе',
                        type: 'radio',
                        options: [
                            { value: 'practical', label: 'Практичный, без лишнего' },
                            { value: 'mid', label: 'Средний, проверенные бренды' },
                            { value: 'premium', label: 'Премиум, хочется тактильности' },
                            { value: 'mix', label: 'Смешать: акцент в ключевых зонах' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'material_feel',
                        label: 'Какие поверхности откликаются',
                        type: 'checkbox',
                        options: [
                            { value: 'wood', label: 'Дерево и шпон' },
                            { value: 'stone', label: 'Камень и керамогранит под камень' },
                            { value: 'microcement', label: 'Микроцемент / штукатурка' },
                            { value: 'metal', label: 'Металл' },
                            { value: 'glass', label: 'Стекло' },
                            { value: 'textile', label: 'Текстиль и мягкие панели' },
                            { value: 'concrete', label: 'Бетон / индустриальные фактуры' },
                            { value: 'designer', label: 'Пусть предложит дизайнер' },
                        ],
                    },
                    {
                        id: 'brands_furniture',
                        label: 'Мебель: любимые марки или магазины',
                        type: 'text',
                        placeholder: 'Если нет любимых — оставьте пустым',
                    },
                    {
                        id: 'brands_lighting',
                        label: 'Свет: ориентиры по производителям',
                        type: 'text',
                        placeholder: 'Можно не заполнять',
                    },
                    {
                        id: 'brands_plumbing',
                        label: 'Сантехника: есть ли свои марки',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Нет предпочтений' },
                            { value: 'yes', label: 'Да', hasInput: true, inputPlaceholder: 'Какие марки' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'brands_doors',
                        label: 'Двери: есть ли свои марки',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Нет предпочтений' },
                            { value: 'yes', label: 'Да', hasInput: true, inputPlaceholder: 'Какие марки' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
            {
                title: 'Кто будет делать',
                hint: 'По каждому направлению отметьте, есть ли уже люди или их нужно искать.',
                questions: [
                    trade('trade_repair', 'Ремонтная бригада'),
                    trade('trade_appliances', 'Бытовая техника'),
                    trade('trade_plumbing', 'Сантехника'),
                    trade('trade_hvac', 'Кондиционеры и вентиляция'),
                    trade('trade_furniture', 'Мебель'),
                    trade('trade_doors', 'Двери'),
                    trade('trade_windows', 'Окна'),
                    trade('trade_textiles', 'Шторы и текстиль'),
                    trade('trade_light', 'Свет'),
                    trade('trade_decor', 'Декор'),
                    {
                        id: 'trade_other',
                        label: 'Другие работы',
                        type: 'radio',
                        options: CONTRACTOR,
                    },
                    {
                        id: 'trade_other_note',
                        label: 'Если есть ещё направление',
                        type: 'text',
                        placeholder: 'Ландшафт, бассейн, умный дом…',
                    },
                ],
            },
        ],
    },

    // 4 / 9
    {
        id: 'aesthetics',
        title: 'Характер интерьера',
        icon: '🎨',
        lead: 'Отмечайте то, что нравится, даже если стили «не чистые». Из этого соберём один образ, а не витрину трендов.',
        groups: [
            {
                title: 'Стиль',
                questions: [
                    {
                        id: 'style_unified',
                        label: 'Один язык во всём доме или разные настроения по комнатам',
                        type: 'radio',
                        options: [
                            { value: 'one', label: 'Один характер везде' },
                            { value: 'related', label: 'Общая база, нюансы в комнатах' },
                            { value: 'different', label: 'Комнаты могут звучать по-разному' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'styles',
                        label: 'Что ближе по настроению',
                        type: 'style_cards',
                        hint: 'Отметьте то, что откликается. Можно несколько. Если своего нет в сетке — загрузите фото или напишите словами в двух окошках ниже.',
                    },
                    {
                        id: 'style',
                        label: 'Стиль своими словами',
                        type: 'text',
                        placeholder: 'Скандинавский, лофт, минимализм...',
                        hint: 'Если в списке выше не хватило — напишите здесь или дайте ссылку на примеры.',
                    },
                    {
                        id: 'interior_tone',
                        label: 'Тон интерьера',
                        type: 'radio',
                        options: [
                            { value: 'light', label: 'Светлый' },
                            { value: 'dark', label: 'Тёмный' },
                            { value: 'contrast', label: 'Контрастный' },
                            { value: 'neutral', label: 'Нейтральный' },
                        ],
                    },
                    {
                        id: 'refs',
                        label: 'Ссылки на референсы',
                        type: 'textarea',
                        placeholder: 'Pinterest, папка на Диске, Telegram — что удобно',
                        hint: 'Файлы можно прислать дизайнеру в чат проекта, здесь достаточно ссылки.',
                    },
                    {
                        id: 'bold_ok',
                        label: 'Готовы ли к смелым ходам',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да, если обоснованно' },
                            { value: 'soft', label: 'Слегка, без эпатажа' },
                            { value: 'no', label: 'Лучше спокойные проверенные решения' },
                            { value: 'designer', label: 'Доверяем дизайнеру' },
                        ],
                    },
                    {
                        id: 'concept',
                        label: 'Какое ощущение должно быть, когда заходите',
                        type: 'textarea',
                        placeholder: 'Например: тихий светлый дом после работы, много дерева, ничего не кричит',
                    },
                    {
                        id: 'style_avoid',
                        label: 'Чего лучше избегать',
                        type: 'textarea',
                        placeholder: 'Глянец, золото, открытые полки, тёмный потолок…',
                    },
                    {
                        id: 'keep_item',
                        label: 'Есть вещь, которую переносим в новый интерьер',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Нет, начинаем с чистого листа' },
                            { value: 'yes', label: 'Да', hasInput: true, inputPlaceholder: 'Что именно и где должно жить' },
                        ],
                    },
                    {
                        id: 'existing_items',
                        label: 'Учесть уже имеющиеся предметы',
                        type: 'textarea',
                        placeholder: 'Перечислите мебель или технику, которую нужно оставить...',
                        hint: 'Например: диван в гостиной, холодильник Samsung',
                    },
                ],
            },
            {
                title: 'Цвет',
                questions: [
                    {
                        id: 'color_moodboards',
                        label: 'Сочетания цветов',
                        type: 'moodboard_ratings',
                        hint: 'Отметьте, какие сочетания вам нравятся, а какие нет. Справа можно коротко дописать, почему.',
                    },
                    {
                        id: 'color_palette',
                        label: 'Цветовая гамма своими словами',
                        type: 'text',
                        placeholder: 'Тёплые тона, нейтральные...',
                    },
                    {
                        id: 'fav_colors',
                        label: 'Любимые оттенки',
                        type: 'checkbox',
                        options: [
                            { value: 'warm_beige', label: 'Тёплый беж' },
                            { value: 'sand', label: 'Песок / карамель' },
                            { value: 'white', label: 'Молочный и белый' },
                            { value: 'grey', label: 'Серый, камень' },
                            { value: 'green', label: 'Зелёный, лес, оливка' },
                            { value: 'blue', label: 'Синий, пыльный голубой' },
                            { value: 'terracotta', label: 'Терракота / охра' },
                            { value: 'black', label: 'Графит и чёрный' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Какие ещё' },
                        ],
                    },
                    {
                        id: 'palette_feel',
                        label: 'Своими словами про цвет',
                        type: 'textarea',
                        placeholder: 'Какое чувство должен давать цвет: тепло, прохлада, собранность…',
                    },
                    {
                        id: 'bg_colors',
                        label: 'Фон стен и крупных плоскостей',
                        type: 'checkbox',
                        options: [
                            { value: 'beige', label: 'Бежевый' },
                            { value: 'white', label: 'Белый' },
                            { value: 'grey', label: 'Серый' },
                            { value: 'warm', label: 'Тёплые сложные' },
                            { value: 'cool', label: 'Прохладные' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'accent_colors',
                        label: 'Акценты, которые не против',
                        type: 'checkbox',
                        options: [
                            { value: 'terracotta', label: 'Терракота' },
                            { value: 'ochre', label: 'Охра' },
                            { value: 'emerald', label: 'Изумруд' },
                            { value: 'navy', label: 'Глубокий синий' },
                            { value: 'wine', label: 'Бордо / вино' },
                            { value: 'none', label: 'Почти без акцентов' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'avoid_colors',
                        label: 'Цвета, которые лучше не использовать',
                        type: 'checkbox',
                        options: [
                            { value: 'bright_red', label: 'Яркий красный' },
                            { value: 'neon', label: 'Кислотные' },
                            { value: 'cold_white', label: 'Холодный синеватый белый' },
                            { value: 'gold_flash', label: 'Крикливое золото' },
                            { value: 'pink', label: 'Розовый' },
                            { value: 'none', label: 'Жёстких запретов нет' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Какие' },
                        ],
                    },
                    {
                        id: 'tone_temp',
                        label: 'Температура оттенков',
                        type: 'radio',
                        options: [
                            { value: 'warm', label: 'Тёплые' },
                            { value: 'cool', label: 'Прохладные' },
                            { value: 'mix', label: 'Смешанные' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'contrast',
                        label: 'Контраст',
                        type: 'radio',
                        options: [
                            { value: 'soft', label: 'Мягкий, тональный' },
                            { value: 'medium', label: 'Умеренный' },
                            { value: 'high', label: 'Выразительный, графичный' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
            {
                title: 'Металлы и крупные цвета',
                questions: [
                    {
                        id: 'metals',
                        label: 'Предпочтительные металлы',
                        type: 'metal_chips',
                        hint: 'Металл фурнитуры, света и смесителей. Можно несколько.',
                    },
                    {
                        id: 'wall_color_pref',
                        label: 'Стены — общее направление',
                        type: 'radio',
                        options: [
                            { value: 'light', label: 'Светлые' },
                            { value: 'mid', label: 'Средние, пыльные' },
                            { value: 'dark', label: 'Тёмные акцентные' },
                            { value: 'mix', label: 'Разные в разных комнатах' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'floor_color_pref',
                        label: 'Пол',
                        type: 'radio',
                        options: [
                            { value: 'light_wood', label: 'Светлое дерево' },
                            { value: 'mid_wood', label: 'Средний дуб / орех' },
                            { value: 'dark_wood', label: 'Тёмное дерево' },
                            { value: 'stone', label: 'Камень / керамогранит' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'ceiling_color_pref',
                        label: 'Потолок',
                        type: 'radio',
                        options: [
                            { value: 'white', label: 'Белый / чуть теплее стен' },
                            { value: 'same', label: 'В цвет стен' },
                            { value: 'accent', label: 'Может быть темнее или цветным' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
        ],
    },

    // 5 / 9
    {
        id: 'finishes',
        title: 'Отделка',
        icon: '🧱',
        lead: 'Укажите общие предпочтения по материалам. В отдельных комнатах можно уточнить исключения; повторять общие ответы необязательно.',
        groups: [
            {
                title: 'Что важнее',
                questions: [
                    {
                        id: 'finish_priority',
                        label: 'Главный критерий в материалах',
                        type: 'radio',
                        options: [
                            { value: 'look', label: 'Как выглядит и ощущается' },
                            { value: 'wear', label: 'Износостойкость и уборка' },
                            { value: 'eco', label: 'Состав и экология' },
                            { value: 'budget', label: 'Уложиться в бюджет' },
                            { value: 'designer', label: 'Полностью на усмотрение дизайнера' },
                        ],
                    },
                ],
            },
            {
                title: 'Стены, пол, потолок',
                questions: [
                    {
                        id: 'walls_material',
                        label: 'Стены',
                        type: 'checkbox',
                        options: [
                            { value: 'paint', label: 'Покраска' },
                            { value: 'wallpaper', label: 'Обои' },
                            { value: 'decorative_plaster', label: 'Декоративная штукатурка' },
                            { value: 'microcement', label: 'Микроцемент' },
                            { value: 'panels', label: 'Панели / рейки' },
                            { value: 'tile', label: 'Плитка (в мокрых зонах)' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Что ещё' },
                        ],
                    },
                    {
                        id: 'plinth',
                        label: 'Плинтус',
                        type: 'checkbox',
                        options: [
                            { value: 'hidden', label: 'Скрытый / вровень со стеной' },
                            { value: 'high', label: 'Высокий классический' },
                            { value: 'wood', label: 'Деревянный в цвет пола' },
                            { value: 'shadow', label: 'Теневой профиль' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'floor_material',
                        label: 'Пол',
                        type: 'checkbox',
                        options: [
                            { value: 'laminate', label: 'Ламинат' },
                            { value: 'vinyl', label: 'Кварцвинил' },
                            { value: 'engineered_wood', label: 'Инженерная доска' },
                            { value: 'parquet', label: 'Паркет / штучный' },
                            { value: 'porcelain', label: 'Керамогранит' },
                            { value: 'microcement', label: 'Микроцемент' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                            { value: 'other_floor', label: 'Другое', hasInput: true, inputPlaceholder: 'Укажите' },
                        ],
                    },
                    {
                        id: 'ceiling_material',
                        label: 'Потолок',
                        type: 'checkbox',
                        options: [
                            { value: 'stretch', label: 'Натяжной' },
                            { value: 'drywall', label: 'Гипсокартон' },
                            { value: 'paint', label: 'Под покраску' },
                            { value: 'wood', label: 'Дерево / рейки' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Что ещё' },
                        ],
                    },
                    {
                        id: 'multilevel_ceiling',
                        label: 'Многоуровневые потолки',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да, если помогают свету и зонам' },
                            { value: 'no', label: 'Нет, хочется одной плоскости' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
            {
                title: 'Двери',
                questions: [
                    {
                        id: 'doors_type',
                        label: 'Двери',
                        type: 'radio',
                        options: [
                            { value: 'hidden', label: 'Скрытого монтажа' },
                            { value: 'regular', label: 'Обычные' },
                            { value: 'mix', label: 'Разные в разных зонах' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'doors_height',
                        label: 'Высота дверей',
                        type: 'radio',
                        options: [
                            { value: '2000', label: 'Стандарт (2000 мм)' },
                            { value: '2100', label: '2100 мм' },
                            { value: '2300', label: '2300 мм' },
                            { value: '2500', label: '2500 мм' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'doors_mount',
                        label: 'Как ставим двери',
                        type: 'radio',
                        options: [
                            { value: 'hidden', label: 'Скрытый короб, вровень со стеной' },
                            { value: 'classic', label: 'Обычный наличник' },
                            { value: 'mix', label: 'Разные в разных зонах' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'doors_material',
                        label: 'Материал дверей',
                        type: 'checkbox',
                        options: [
                            { value: 'enamel', label: 'Эмаль' },
                            { value: 'veneer', label: 'Шпон' },
                            { value: 'glass', label: 'Со стеклом' },
                            { value: 'paint', label: 'Под покраску в цвет стен' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'locks_where',
                        label: 'Где нужны замки',
                        type: 'checkbox',
                        options: [
                            { value: 'entry', label: 'Входная' },
                            { value: 'bedroom', label: 'Спальня' },
                            { value: 'office', label: 'Кабинет' },
                            { value: 'bath', label: 'Санузлы' },
                            { value: 'kids', label: 'Детская' },
                            { value: 'none', label: 'Только входная' },
                        ],
                    },
                ],
            },
            {
                title: 'Ограничения',
                questions: [
                    {
                        id: 'forbidden_materials',
                        label: 'Каких материалов быть не должно',
                        type: 'checkbox',
                        options: [
                            { value: 'laminate', label: 'Ламинат' },
                            { value: 'linoleum', label: 'Линолеум' },
                            { value: 'pvc', label: 'ПВХ-панели' },
                            { value: 'fake_gold', label: 'Дешёвый глянец «под золото»' },
                            { value: 'carpet', label: 'Ковролин' },
                            { value: 'none', label: 'Жёстких запретов нет' },
                            { value: 'other', label: 'Другое', hasInput: true, inputPlaceholder: 'Что исключить' },
                        ],
                    },
                    {
                        id: 'exclude_items',
                        label: 'Чего не должно быть в интерьере',
                        type: 'textarea',
                        placeholder: 'Перечислите...',
                        hint: 'Материалы, цвета или элементы, которые вы категорически не хотите',
                    },
                ],
            },
        ],
    },

    // 6 / 9
    {
        id: 'lighting',
        title: 'Свет и окна',
        icon: '💡',
        lead: 'Выберите общие предпочтения по свету и окнам. Особые требования по комнатам укажите на соответствующих шагах.',
        groups: [
            {
                title: 'Свет',
                questions: [
                    {
                        id: 'light_trust',
                        label: 'Сценарии освещения',
                        type: 'radio',
                        options: [
                            { value: 'designer', label: 'Полностью на усмотрение дизайнера' },
                            { value: 'together', label: 'Хотим обсудить ключевые зоны' },
                            { value: 'own', label: 'Есть свои жёсткие требования' },
                        ],
                    },
                    {
                        id: 'light_cct',
                        label: 'Температура света',
                        type: 'radio',
                        hint: 'Для жилья чаще берут тёплый 2700–3000 K, на кухне и в кабинете иногда 4000 K.',
                        options: [
                            { value: '2700', label: 'Тёплый, ~2700 K' },
                            { value: '3000', label: 'Нейтрально-тёплый, ~3000 K' },
                            { value: '4000', label: 'Нейтральный, ~4000 K' },
                            { value: 'mix', label: 'Разная в разных зонах' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'ceiling_lights',
                        label: 'Свет на потолке',
                        type: 'checkbox',
                        options: [
                            { value: 'spots', label: 'Точки' },
                            { value: 'track', label: 'Треки' },
                            { value: 'linear', label: 'Линии' },
                            { value: 'chandelier', label: 'Люстра' },
                            { value: 'cove', label: 'Закарнизная подсветка' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'wall_lights',
                        label: 'Свет на стенах',
                        type: 'checkbox',
                        options: [
                            { value: 'sconce', label: 'Бра' },
                            { value: 'picture', label: 'Подсветка картин' },
                            { value: 'mirror', label: 'У зеркал' },
                            { value: 'none', label: 'Почти без настенного' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'floor_lights',
                        label: 'Свет в полу и низах',
                        type: 'checkbox',
                        options: [
                            { value: 'path', label: 'Подсветка пути' },
                            { value: 'plinth', label: 'В плинтусе' },
                            { value: 'none', label: 'Не нужно' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'stand_lights',
                        label: 'Отдельностоящие и декоративные',
                        type: 'checkbox',
                        options: [
                            { value: 'floor', label: 'Торшеры' },
                            { value: 'table', label: 'Настольные' },
                            { value: 'pendants', label: 'Подвесы над столом' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'dimmers',
                        label: 'Диммеры',
                        type: 'radio',
                        options: [
                            { value: 'everywhere', label: 'Почти везде, где есть сценарии' },
                            { value: 'key', label: 'Только в жилых комнатах' },
                            { value: 'no', label: 'Не принципиально' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'night_light',
                        label: 'Ночной свет / дежурная подсветка',
                        type: 'radio',
                        options: YN_DESIGNER,
                    },
                    {
                        id: 'light_sensors',
                        label: 'Датчики включения',
                        type: 'radio',
                        options: [
                            { value: 'tech', label: 'В технических зонах и кладовых' },
                            { value: 'hallway', label: 'Ещё в коридоре' },
                            { value: 'no', label: 'Не нужны' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'night_where',
                        label: 'Где особенно нужен тихий ночной свет',
                        type: 'checkbox',
                        options: [
                            { value: 'hallway', label: 'Коридор' },
                            { value: 'kids', label: 'Детская' },
                            { value: 'bath', label: 'Путь до санузла' },
                            { value: 'stairs', label: 'Лестница' },
                            { value: 'other', label: 'Другое место', hasInput: true, inputPlaceholder: 'Укажите места' },
                            { value: 'none', label: 'Не нужно' },
                        ],
                    },
                ],
            },
            {
                title: 'Шторы',
                questions: [
                    {
                        id: 'curtains',
                        label: 'Оформление окон',
                        type: 'checkbox',
                        options: [
                            { value: 'drapes', label: 'Портьеры' },
                            { value: 'tulle', label: 'Тюль / вуаль' },
                            { value: 'roman', label: 'Римские' },
                            { value: 'roller', label: 'Рулонные' },
                            { value: 'blinds', label: 'Жалюзи' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'blackout_where',
                        label: 'Где нужен блэкаут',
                        type: 'checkbox',
                        options: [
                            { value: 'bedroom', label: 'Спальня' },
                            { value: 'kids', label: 'Детская' },
                            { value: 'guest', label: 'Гостевая' },
                            { value: 'media', label: 'Зона кино' },
                            { value: 'none', label: 'Нигде' },
                            { value: 'all', label: 'Почти во всех жилых' },
                        ],
                    },
                ],
            },
        ],
    },

    // 7 / 9 — динамические комнаты вставляются сразу после этого шага
    {
        id: 'room_selector',
        title: 'Выбор комнат',
        icon: '🏠',
        lead: 'Добавьте помещения, которые есть в проекте. Лишние не включайте. Заполнять комнаты можно в любом порядке.',
        groups: [],
    },

    // 8 / 9
    {
        id: 'engineering',
        title: 'Инженерия и сети',
        icon: '🔌',
        lead: 'Если не уверены в технике — выбирайте «на усмотрение дизайнера». Специалист предложит схему после обмеров.',
        groups: [
            {
                title: 'Планировка',
                questions: [
                    {
                        id: 'replan',
                        label: 'Перепланировка',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да, хотим менять стены' },
                            { value: 'maybe', label: 'Возможно, если это улучшит жизнь' },
                            { value: 'no', label: 'Нет, оставляем как есть' },
                            { value: 'unsure', label: 'Пока не ясно' },
                        ],
                    },
                    {
                        id: 'balcony_join',
                        label: 'Балкон / лоджия',
                        type: 'radio',
                        options: [
                            { value: 'keep', label: 'Оставляем отдельно' },
                            { value: 'join', label: 'Хотим присоединить' },
                            { value: 'none', label: 'Нет балкона' },
                            { value: 'unsure', label: 'Пока не ясно' },
                        ],
                    },
                ],
            },
            {
                title: 'Отопление',
                questions: [
                    {
                        id: 'heat_type',
                        label: 'Тип отопления',
                        type: 'radio',
                        options: [
                            { value: 'central', label: 'Центральное' },
                            { value: 'own', label: 'Свой котёл' },
                            { value: 'mix', label: 'Смешанное' },
                            { value: 'unknown', label: 'Не знаю' },
                        ],
                    },
                    {
                        id: 'heat_zones',
                        label: 'Регулировка по комнатам',
                        type: 'radio',
                        options: YN_DESIGNER,
                    },
                    {
                        id: 'warm_floor',
                        label: 'Общее пожелание по тёплому полу',
                        type: 'radio',
                        hint: 'Выбор для каждой добавленной комнаты задаётся отдельно в её разделе.',
                        options: [
                            { value: 'yes', label: 'Да, во всех помещениях' },
                            { value: 'partial', label: 'Да, там где керамогранит' },
                            { value: 'wet', label: 'Только в мокрых зонах' },
                            { value: 'living', label: 'Ещё в жилых, где ходим босиком' },
                            { value: 'no', label: 'Нет' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'radiators',
                        label: 'Радиаторы и конвекторы',
                        type: 'radio',
                        options: [
                            { value: 'replace', label: 'Меняем на новые' },
                            { value: 'keep', label: 'Оставляем, если позволяют' },
                            { value: 'hidden', label: 'Хотим максимально спрятать' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'radiator_look',
                        label: 'Внешний вид приборов',
                        type: 'checkbox',
                        options: [
                            { value: 'panel', label: 'Панельные, спокойные' },
                            { value: 'tubular', label: 'Трубчатые' },
                            { value: 'in_floor', label: 'В полу' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
            {
                title: 'Вода',
                questions: [
                    {
                        id: 'water_heater',
                        label: 'Водонагреватель',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Не нужен' },
                            { value: 'small', label: 'Небольшой запасной' },
                            { value: 'tank', label: 'Накопительный', hasInput: true, inputPlaceholder: 'Ориентир, литров' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'water_nodes',
                        label: 'Узлы и подготовка воды',
                        type: 'checkbox',
                        options: [
                            { value: 'meter', label: 'Удобный водомерный узел' },
                            { value: 'manifold', label: 'Коллекторы (полы, радиаторы)' },
                            { value: 'filter', label: 'Фильтрация и умягчение' },
                            { value: 'boiler_room', label: 'Котельная (дом)' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'leak_sensors',
                        label: 'Датчики протечки',
                        type: 'radio',
                        options: YN_DESIGNER,
                    },
                    {
                        id: 'water_equip_place',
                        label: 'Где прятать оборудование',
                        type: 'text',
                        placeholder: 'Шкаф под мойкой, ниша в санузле, кладовая…',
                    },
                ],
            },
            {
                title: 'Воздух',
                questions: [
                    {
                        id: 'ventilation',
                        label: 'Вентиляция',
                        type: 'radio',
                        options: [
                            { value: 'keep', label: 'Оставляем штатную' },
                            { value: 'upgrade', label: 'Хотим усилить / приток' },
                            { value: 'full', label: 'Полноценная система' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'conditioning',
                        label: 'Кондиционирование',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да' },
                            { value: 'key', label: 'Только в ключевых комнатах' },
                            { value: 'no', label: 'Нет' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'ac_rooms',
                        label: 'Где кондиционер особенно нужен',
                        type: 'checkbox',
                        options: [
                            { value: 'bedroom', label: 'Спальня' },
                            { value: 'living', label: 'Гостиная' },
                            { value: 'office', label: 'Кабинет' },
                            { value: 'kids', label: 'Детская' },
                            { value: 'all', label: 'Почти везде' },
                        ],
                    },
                    {
                        id: 'ac_outdoor',
                        label: 'Ограничения по наружным блокам',
                        type: 'text',
                        placeholder: 'Только двор, нельзя на фасад, уже есть места…',
                    },
                    {
                        id: 'humidify',
                        label: 'Увлажнение',
                        type: 'radio',
                        options: YN_DESIGNER,
                    },
                    {
                        id: 'breezer',
                        label: 'Локальный приток (бризер и аналоги)',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да, в спальнях и кабинете' },
                            { value: 'maybe', label: 'Рассмотрим' },
                            { value: 'no', label: 'Нет' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'climate_note',
                        label: 'Комментарий по воздуху и потолкам',
                        type: 'textarea',
                        placeholder: 'Низкий потолок, короба скрыть, шум с улицы…',
                    },
                ],
            },
            {
                title: 'Акустический комфорт и шумоизоляция',
                hint: 'Отметьте источники шума и помещения, где особенно нужна тишина. Конструктивное решение подбирают после обследования стен, перекрытий, окон и инженерных коммуникаций.',
                questions: [
                    {
                        id: 'soundproof',
                        label: 'Насколько шумоизоляция важна для проекта',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Высокий приоритет — закладываем в проект' },
                            { value: 'neighbors', label: 'Нужна точечно в проблемных местах' },
                            { value: 'inspect', label: 'Сначала оценить объект и предложить варианты' },
                            { value: 'no', label: 'Не приоритет' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'noise_sources',
                        label: 'Какие источники шума беспокоят',
                        type: 'checkbox',
                        hint: 'Можно выбрать несколько. Шаги и удары требуют другого решения, чем голоса, музыка или шум с улицы.',
                        options: [
                            { value: 'upstairs_impact', label: 'Шаги, удары и передвижение мебели сверху' },
                            { value: 'neighbors_airborne', label: 'Голоса, музыка или телевизор соседей' },
                            { value: 'street', label: 'Транспорт, двор или другие звуки с улицы' },
                            { value: 'common_areas', label: 'Подъезд, лифт, лестница или общий коридор' },
                            { value: 'engineering', label: 'Стояки, трубы, вентиляция, насосы или другое оборудование' },
                            { value: 'inside_home', label: 'Звуки между комнатами внутри дома' },
                            { value: 'vibration', label: 'Вибрация или низкочастотный гул' },
                            { value: 'unknown', label: 'Источник пока не понятен' },
                            { value: 'none', label: 'Явных проблем сейчас нет' },
                        ],
                    },
                    {
                        id: 'quiet_rooms',
                        label: 'Где особенно нужна тишина',
                        type: 'checkbox',
                        options: [
                            { value: 'bedroom', label: 'Спальня' },
                            { value: 'kids', label: 'Детская' },
                            { value: 'office', label: 'Кабинет / место для звонков' },
                            { value: 'guest', label: 'Гостевая' },
                            { value: 'living', label: 'Гостиная / зона отдыха' },
                            { value: 'whole_home', label: 'По всему дому' },
                            { value: 'none', label: 'Особых зон нет' },
                        ],
                    },
                    {
                        id: 'own_noise_sources',
                        label: 'Какие шумные сценарии будут внутри',
                        type: 'checkbox',
                        hint: 'Это помогает защитить соседние комнаты и заранее выбрать место для оборудования.',
                        options: [
                            { value: 'home_cinema', label: 'Домашний кинотеатр / мощная аудиосистема' },
                            { value: 'music', label: 'Музыкальные инструменты или вокал' },
                            { value: 'work_calls', label: 'Частые рабочие звонки и онлайн-встречи' },
                            { value: 'kids_play', label: 'Активные игры детей' },
                            { value: 'laundry', label: 'Стиральная и сушильная машины' },
                            { value: 'equipment', label: 'Насосы, котёл, вентиляция или другое оборудование' },
                            { value: 'none', label: 'Шумных сценариев не планируется' },
                        ],
                    },
                    {
                        id: 'soundproof_scope',
                        label: 'Что готовы рассматривать в проекте',
                        type: 'checkbox',
                        hint: 'Окончательный состав определяет специалист: изоляция одной поверхности не всегда решает проблему из-за передачи звука по смежным конструкциям.',
                        options: [
                            { value: 'walls', label: 'Стены и перегородки' },
                            { value: 'ceiling', label: 'Потолок' },
                            { value: 'floor', label: 'Пол / плавающая стяжка / акустическая подложка' },
                            { value: 'windows', label: 'Окна и примыкания' },
                            { value: 'doors', label: 'Двери, пороги и уплотнения' },
                            { value: 'engineering', label: 'Трубы, стояки, вентиляция и крепления оборудования' },
                            { value: 'survey', label: 'Нужна консультация специалиста по акустике' },
                            { value: 'designer', label: 'На усмотрение дизайнера после обследования' },
                        ],
                    },
                    {
                        id: 'soundproof_constraints',
                        label: 'Ограничения и дополнительные пожелания',
                        type: 'textarea',
                        placeholder: 'Важно сохранить высоту потолка и площадь; нельзя поднимать уровень пола; особенно мешает лифт ночью…',
                        hint: 'Шумоизоляционные конструкции могут уменьшить высоту или площадь, поэтому ограничения лучше обозначить заранее.',
                    },
                ],
            },
            {
                title: 'Электрика и сети',
                questions: [
                    {
                        id: 'master_switch',
                        label: 'Мастер-клавиша «уходим из дома»',
                        type: 'radio',
                        options: YN_DESIGNER,
                    },
                    {
                        id: 'led_drivers',
                        label: 'Блоки питания подсветки',
                        type: 'radio',
                        options: [
                            { value: 'hidden', label: 'Спрятать, доступ для сервиса' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'extra_sockets',
                        label: 'Розетки и выключатели сверх базовой схемы',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да, лучше с запасом' },
                            { value: 'base', label: 'Достаточно продуманной базы' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'switch_priority',
                        label: 'Что важнее в электрике',
                        type: 'radio',
                        options: [
                            { value: 'look', label: 'Как выглядят рамки и клавиши' },
                            { value: 'feel', label: 'Тактильность и сценарии' },
                            { value: 'budget', label: 'Не переплачивать' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'motorized',
                        label: 'Электропривод (шторы, экраны, фасады)',
                        type: 'radio',
                        options: YN_DESIGNER,
                    },
                    {
                        id: 'lan_where',
                        label: 'Где нужны интернет-розетки',
                        type: 'checkbox',
                        options: [
                            { value: 'office', label: 'Кабинет' },
                            { value: 'living', label: 'Гостиная / ТВ' },
                            { value: 'bedroom', label: 'Спальня' },
                            { value: 'kids', label: 'Детская' },
                            { value: 'wifi_only', label: 'Хватит Wi-Fi' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
            {
                title: 'Безопасность и сценарии',
                questions: [
                    {
                        id: 'security',
                        label: 'Видеонаблюдение и охрана',
                        type: 'radio',
                        options: [
                            { value: 'yes', label: 'Да, закладываем' },
                            { value: 'entry', label: 'Только вход / домофон' },
                            { value: 'no', label: 'Не нужно' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'cameras_where',
                        label: 'Если камеры — где',
                        type: 'checkbox',
                        options: [
                            { value: 'entry', label: 'Вход' },
                            { value: 'parking', label: 'Парковка / гараж' },
                            { value: 'yard', label: 'Участок' },
                            { value: 'none', label: 'Нигде' },
                        ],
                    },
                    {
                        id: 'smart_home',
                        label: 'Умный дом',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Не нужен' },
                            { value: 'light', label: 'Свет и немного сценариев' },
                            { value: 'full', label: 'Хотим развитую систему' },
                            { value: 'later', label: 'Закладываем кабель, систему позже' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'eng_extra',
                        label: 'Ещё по инженерии',
                        type: 'textarea',
                        placeholder: 'Особые пожелания, ограничения УК, уже купленное оборудование',
                    },
                ],
            },
        ],
    },

    // 9 / 9
    {
        id: 'contacts',
        title: 'Контакты и пожелания',
        icon: '✉️',
        lead: 'Укажите удобные контакты и дополнительные пожелания. Паспорт и другие документы не нужны.',
        groups: [
            {
                title: 'Контакты',
                questions: [
                    {
                        id: 'contact_name',
                        label: 'Имя и фамилия',
                        type: 'text',
                        placeholder: 'Анна Иванова',
                        required: true,
                    },
                    {
                        id: 'contact_phone',
                        label: 'Телефон',
                        type: 'text',
                        placeholder: '+7 900 000-00-00',
                        required: true,
                    },
                    {
                        id: 'contact_email',
                        label: 'Email',
                        type: 'text',
                        placeholder: 'name@mail.ru',
                        required: true,
                    },
                    {
                        id: 'contact_channel',
                        label: 'Как удобнее писать по проекту',
                        type: 'radio',
                        options: [
                            { value: 'chat', label: 'Чат в кабинете' },
                            { value: 'telegram', label: 'Telegram' },
                            { value: 'phone', label: 'Звонок' },
                            { value: 'email', label: 'Почта' },
                        ],
                    },
                    {
                        id: 'extra_wishes',
                        label: 'Особые условия и пожелания',
                        type: 'textarea',
                        placeholder: 'Сроки, согласования с семьёй, что ещё важно сказать',
                    },
                ],
            },
            {
                title: 'Дополнительно по дому',
                hint: 'Если чего-то не было в комнатах — отметьте здесь.',
                questions: [
                    {
                        id: 'home_library',
                        label: 'Домашняя библиотека',
                        type: 'radio',
                        options: [
                            { value: 'no', label: 'Не нужна' },
                            { value: 'shelf', label: 'Несколько стеллажей' },
                            { value: 'room', label: 'Отдельная зона или комната' },
                        ],
                    },
                    {
                        id: 'safe',
                        label: 'Сейф',
                        type: 'radio',
                        options: YN_UNSURE,
                    },
                    {
                        id: 'plants_home',
                        label: 'Озеленение',
                        type: 'radio',
                        options: [
                            { value: 'few', label: 'Немного растений' },
                            { value: 'many', label: 'Много зелени' },
                            { value: 'no', label: 'Почти без живых растений' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                    {
                        id: 'decor_level',
                        label: 'Декор',
                        type: 'radio',
                        options: [
                            { value: 'minimal', label: 'Почти без декора' },
                            { value: 'measured', label: 'Сдержанно, точечно' },
                            { value: 'rich', label: 'Хочется слоя искусства и вещей' },
                            { value: 'designer', label: 'На усмотрение дизайнера' },
                        ],
                    },
                ],
            },
        ],
    },
];
