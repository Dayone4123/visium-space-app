export type KnowledgeArticle = {
  id: number;
  label: string;
};

const SHARED: KnowledgeArticle[] = [
  { id: 1, label: 'Философия сервиса' },
  { id: 14, label: 'Первый вход' },
  { id: 10, label: 'Рабочее пространство' },
  { id: 15, label: 'Альбомы' },
  { id: 9, label: 'Анкета' },
  { id: 4, label: 'Статусы и согласования' },
  { id: 5, label: 'Комплектация' },
  { id: 11, label: 'Чаты' },
  { id: 21, label: 'Голосовые' },
  { id: 6, label: 'Уведомления' },
  { id: 22, label: 'MAX: уведомления и поддержка' },
  { id: 16, label: 'Ход работы и журнал' },
  { id: 12, label: 'Профиль' },
  { id: 17, label: 'Удаление данных' },
  { id: 18, label: 'Поддержка' },
];

export const KNOWLEDGE_NAV = {
  designer: [
    { id: 3, label: 'Гид для дизайнера' },
    { id: 19, label: 'Кабинет дизайнера' },
    { id: 20, label: 'Проект и приглашение' },
    { id: 13, label: 'Студия и сотрудники' },
    ...SHARED,
  ],
  client: [
    { id: 2, label: 'Гид для клиента' },
    ...SHARED,
  ],
} as const;
