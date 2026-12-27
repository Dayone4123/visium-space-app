
import React, { useState, useMemo, useLayoutEffect, useEffect, useRef } from 'react';
import {
  Search,
  ArrowRight,
  Shield,
  CreditCard,
  MessageCircle,
  FileText,
  Settings,
  HelpCircle,
  ArrowLeft,
  Lightbulb,
  Scale,
  Lock,
  Rocket,
  CheckCircle2,
  Zap,
  MousePointerClick,
  History,
  Star,
  AlertTriangle,
  ThumbsUp,
  Truck,
  LifeBuoy,
  Send,
  FolderOpen,
  Home,
  ClipboardList,
  Ruler,
  Grid,
  Image as ImageIcon,
  Scroll,
  Folder,
  X
} from 'lucide-react';
import { EXTRA_KNOWLEDGE_DOCS } from './knowledge/extraArticles';
import { fetchKnowledgeHelpful, setKnowledgeHelpful } from '../services/knowledgeHelpful';
import { toast } from 'react-hot-toast';
import { TermsContent } from './legal/TermsPage';
import { PrivacyContent } from './legal/PrivacyPage';
import { LegalVersionBadge } from './legal/LegalVersionBadge';

interface DocItem {
  id: number;
  title: string;
  category: string;
  role: 'all' | 'designer' | 'client';
  description: string;
  content: React.ReactNode;
  icon: React.ElementType;
}

interface DocumentationCenterProps {
  onOpenSupport: () => void;
  initialDocId?: number | null;
  currentUserId?: string | null;
}

export const DocumentationCenter: React.FC<DocumentationCenterProps> = ({ onOpenSupport, initialDocId, currentUserId }) => {
  const helpRef = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeRole, setActiveRole] = useState<'all' | 'designer' | 'client'>('all');
  const [selectedDoc, setSelectedDoc] = useState<DocItem | null>(null);
  const [helpfulCount, setHelpfulCount] = useState(0);
  const [helpfulMine, setHelpfulMine] = useState(false);
  const [helpfulBusy, setHelpfulBusy] = useState(false);

  const docs: DocItem[] = [
    {
      id: 1,
      title: "Философия Пространство ВИЗИУМ: Единая среда управления",
      category: "Главное",
      role: "all",
      description: "Подробно о миссии платформы, концепции «Цифрового двойника» стройки и безопасности данных.",
      icon: Star,
      content: (
        <div className="space-y-8 text-brand-600">
          <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
            <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Что такое Пространство ВИЗИУМ?</h3>
            <p className="leading-relaxed text-sm">
              Это не просто хранилище файлов или чат. Это специализированная система ведения клиентов и проектов, разработанная дизайнерами для дизайнеров и их заказчиков. Мы создаем <strong>«Цифровой двойник»</strong> вашего будущего интерьера, где каждый документ и каждое решение зафиксированы и доступны в любой момент времени.
            </p>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <Zap size={16} className="text-brand-500" /> Почему мессенджеры больше не работают?
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <h5 className="font-bold text-red-800 text-xs mb-2 uppercase">Хаос в мессенджерах</h5>
                <ul className="list-disc pl-4 space-y-2 text-xs text-brand-500">
                  <li>Файлы теряются («Срок действия истек»).</li>
                  <li>Важные решения тонут в потоке голосовых сообщений.</li>
                  <li>Нет структуры: чертежи перемешаны с фото котиков.</li>
                  <li>Сложно найти, кто и когда утвердил тот или иной цвет стен.</li>
                </ul>
              </div>
              <div>
                <h5 className="font-bold text-green-800 text-xs mb-2 uppercase">Порядок в Пространство ВИЗИУМ</h5>
                <ul className="list-disc pl-4 space-y-2 text-xs text-brand-500">
                  <li>Вечное хранение файлов в структурированных папках.</li>
                  <li>Прозрачная история согласований (кто нажал кнопку и когда).</li>
                  <li>Разделение потоков: чертежи отдельно, переписка отдельно.</li>
                  <li>Доступ 24/7 с любого устройства без необходимости скачивания архивов.</li>
                </ul>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <Shield size={16} className="text-brand-800" /> Безопасность и Приватность
            </h4>
            <p className="text-sm mb-4">
              Мы понимаем, что дизайн-проект — это приватная информация, часто содержащая персональные данные и адреса.
            </p>
            <div className="bg-white border border-brand-200 p-4 rounded-sm shadow-sm space-y-3">
              <div className="flex gap-3">
                <div className="min-w-[4px] bg-brand-800 rounded-full"></div>
                <p className="text-xs"><strong>Шифрование:</strong> Все данные передаются по защищенному протоколу SSL, а файлы хранятся в зашифрованном виде (AES-256).</p>
              </div>
              <div className="flex gap-3">
                <div className="min-w-[4px] bg-brand-800 rounded-full"></div>
                <p className="text-xs"><strong>Изолированный доступ:</strong> Чертежи видят участники проекта: дизайнер (в студии — ведущий и сотрудники с правом на вкладку), клиент и администратор платформы только для техподдержки.</p>
              </div>
              <div className="flex gap-3">
                <div className="min-w-[4px] bg-brand-800 rounded-full"></div>
                <p className="text-xs"><strong>Хранение в РФ:</strong> Серверы и файлы размещаются на территории России. Файлы шифруются (AES-256), передача — по SSL.</p>
              </div>
              <div className="flex gap-3">
                <div className="min-w-[4px] bg-brand-800 rounded-full"></div>
                <p className="text-xs"><strong>Резервное копирование:</strong> Ежедневные зашифрованные копии базы и файлов хранятся в объектном хранилище Timeweb Cloud в РФ. Срок хранения копий — 30 дней. Пароль расшифровки есть только у Оператора.</p>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <Rocket size={16} className="text-brand-500" /> Кто работает в кабинете
            </h4>
            <p className="text-sm mb-3">Роли платформы — клиент, дизайнер и администратор. Дизайнер может работать один или открыть <strong>студию</strong>: директор, ведущие дизайнеры и сотрудники с правами по вкладкам. Клиент всегда видит ведущего дизайнера своего объекта, а не всю студию сразу.</p>
            <p className="text-xs text-brand-400">Подробно: статьи «Первый вход», «Студия и сотрудники», «Кабинет дизайнера».</p>
          </section>
        </div>
      )
    },
    {
      id: 2,
      title: "Гид для Клиента: От идеи до новоселья",
      category: "Инструкции",
      role: "client",
      description: "Подробная инструкция по взаимодействию с платформой на всех этапах ремонта. Как давать обратную связь и принимать работы.",
      icon: CheckCircle2,
      content: (
        <div className="space-y-10 text-brand-600">

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">1. Начало работы</h4>
            <p className="text-sm mb-4">
              Вход — по коду с почты, пароля нет. После регистрации укажите имя и телефон: они видны дизайнеру в карточке проекта.
              Если у вас один объект, кабинет сразу открывает его: вкладки «Проекты» в шапке нет. Когда появится второй — список вернётся.
            </p>
            <ul className="space-y-2 text-sm bg-blue-50 p-4 rounded-sm border border-blue-100 text-blue-900">
              <li>✅ <strong>Почта:</strong> та же, которую назвал дизайнер. На неё приходит код входа и приглашение.</li>
              <li>✅ <strong>Уведомления в кабинете:</strong> новые события появляются под значком колокольчика и в счетчиках непрочитанных сообщений.</li>
              <li>✅ <strong>Профиль:</strong> аватар в правом верхнем углу шапки, не в боковом меню.</li>
            </ul>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">2. Как работать с чертежами и визуализациями</h4>
            <p className="text-sm mb-4">
              Планировки, визуализации и чертежи открываются как альбом: кадры и листы листаются, правки пишутся к конкретному кадру. Подробно — в статье «Альбомы».
            </p>

            <div className="grid grid-cols-1 gap-4">
              <div className="border-l-4 border-green-500 pl-4 py-1">
                <h5 className="font-bold text-brand-800 text-xs uppercase">Кнопка «Утвердить»</h5>
                <p className="text-xs mt-1">Нажимайте, когда сомнений нет. По кадру визуализации это решение именно по этому ракурсу. По файлу — фиксация этапа: дизайнер идёт дальше.</p>
              </div>
              <div className="border-l-4 border-yellow-500 pl-4 py-1">
                <h5 className="font-bold text-brand-800 text-xs uppercase">Кнопка «Доработать» / «Нужны правки»</h5>
                <p className="text-xs mt-1">Открывает комментарий. Пишите всё сразу списком. Например: <em>«1. Диван хотим светлее. 2. Шкаф передвинуть вправо. 3. Убрать ковер.»</em>.</p>
              </div>
              <div className="border-l-4 border-red-400 pl-4 py-1">
                <h5 className="font-bold text-brand-800 text-xs uppercase">«Не устраивает» / «Отклонить»</h5>
                <p className="text-xs mt-1">Редко: концепция не та. Нужна переработка, а не мелкие правки цвета.</p>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Совет: Как давать конструктивную критику</h4>
            <div className="text-xs grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-red-50 p-4 rounded-sm">
                <strong className="text-red-700 block mb-2">❌ Плохо (Непонятно):</strong>
                <ul className="list-disc pl-4 space-y-1 text-brand-500">
                  <li>«Мне не нравится, сделайте красиво.»</li>
                  <li>«Что-то не то с цветом.»</li>
                  <li>«Поиграйте со шрифтами.»</li>
                </ul>
              </div>
              <div className="bg-green-50 p-4 rounded-sm">
                <strong className="text-green-700 block mb-2">✅ Хорошо (Полезно):</strong>
                <ul className="list-disc pl-4 space-y-1 text-brand-500">
                  <li>«Этот стиль кажется мне слишком холодным, добавьте теплого дерева.»</li>
                  <li>«Цвет стен слишком темный для нашей северной стороны.»</li>
                  <li>«Нам нужно больше места для хранения книг в гостиной.»</li>
                </ul>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">3. На стройке и в чате</h4>
            <p className="text-sm mb-2">
              Кабинет ставится на домашний экран телефона как приложение. На объекте:
            </p>
            <ol className="list-decimal pl-5 space-y-2 text-sm text-brand-600">
              <li>Откройте вкладку <strong>«Чертежи»</strong> — листы листаются как альбом, зум щипком.</li>
              <li>Скачайте файл или отправьте прорабу ссылкой / скачиванием.</li>
              <li>Справа на «Об объекте» виден <strong>ход работы</strong> — какие этапы дизайнер уже отметил.</li>
              <li>В чате можно наговорить голосовое (до 5 минут), если поле ввода пустое. Подробно — статья «Голосовые сообщения».</li>
              <li>Если строитель спрашивает артикул — вкладка <strong>«Комплектация»</strong>.</li>
            </ol>
          </section>
        </div>
      )
    },
    {
      id: 3,
      title: "Гид для Дизайнера: Системный подход",
      category: "Инструкции",
      role: "designer",
      description: "Как настроить работу в сервисе, чтобы снять с себя рутину, защитить авторские права и ускорить согласования.",
      icon: Rocket,
      content: (
        <div className="space-y-10 text-brand-600">

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">1. Онбординг клиента</h4>
            <p className="text-sm mb-3">
              Успех использования сервиса зависит от того, как вы презентуете его клиенту. Не просто «скиньте почту», а объясните ценность.
            </p>
            <div className="bg-brand-50 border border-brand-200 p-4 rounded-sm italic text-sm">
              <p>«Иван Иванович, мы ведем проект в личном кабинете Пространство ВИЗИУМ. Это ваше персональное цифровое пространство. Там вы будете видеть все чертежи и согласовывать этапы нажатием одной кнопки. Это исключает потерю файлов в мессенджерах и гарантирует, что строители всегда получат актуальную версию чертежей.»</p>
            </div>
            <p className="text-xs text-brand-400 mt-3">Пошагово: статья «Как создать проект и пригласить клиента». Кабинет: «Кабинет дизайнера». Команда: «Студия и сотрудники».</p>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">2. Структура и версионность</h4>
            <p className="text-sm mb-4">
              Порядок в файлах = порядок в голове и на стройке.
            </p>
            <ul className="list-disc pl-5 space-y-3 text-sm">
              <li>
                <strong>Именование файлов:</strong> Называйте файлы понятно для клиента.
                <br /><span className="text-red-500 text-xs">Плохо:</span> <code>Plan_v3_final_final_print.pdf</code>
                <br /><span className="text-green-600 text-xs">Хорошо:</span> <code>Планировка_Вариант3_С_островом.pdf</code>
              </li>
              <li>
                <strong>Работа с версиями:</strong> Если клиент попросил правки, не удаляйте старый файл (если он был просмотрен), а загружайте новый. В Пространство ВИЗИУМ лучше держать актуальное + 1-2 предыдущих варианта для сравнения.
              </li>
              <li>
                <strong>Обложка проекта:</strong> Загрузите рендер или мудборд на обложку. Это первое, что видит клиент.
              </li>
              <li>
                <strong>Альбомы:</strong> визуализации раскладывайте по комнатам, планировки — по вариантам («Вариант 1», «1 этаж»). Видео — только во вкладку «Прочие файлы», до 70 МБ.
              </li>
            </ul>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">3. Порядок согласований</h4>
            <p className="text-sm mb-4">
              Пространство ВИЗИУМ помогает фиксировать решения.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">Фиксация дат</h5>
                <p className="text-xs text-brand-500">Система фиксирует дату загрузки файла. Если клиент затягивает согласование, у вас есть лог, подтверждающий, что вы свою работу сдали вовремя.</p>
              </div>
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">Фиксация решений</h5>
                <p className="text-xs text-brand-500">Если клиент утвердил планировку, а через месяц просит снести стену — откройте журнал работы или статус в альбоме и покажите дату решения.</p>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">4. Закрытие проекта и удаление</h4>
            <p className="text-sm mb-3">
              По завершении загрузите в <strong>«Итоговый проект»</strong> единый альбом (чертежи + визуализации). Отметьте этап «Выполнено» в ходе работы — проект закроется.
            </p>
            <p className="text-sm">
              Клиента или весь объект дизайнер не удаляет сразу: подтверждение, комментарий (не короче нескольких слов) — запрос администратору. Файлы внутри проекта ведущий обычно удаляет сам; сотрудник студии чаще отправляет запрос на подтверждение. Подробно — «Удаление данных».
            </p>
          </section>
        </div>
      )
    },
    {
      id: 4,
      title: "Статусы и Регламент согласований",
      category: "Процессы",
      role: "all",
      description: "Глубокое погружение в логику кнопок «OK» и «Правки». Как избежать бесконечных итераций и конфликтов.",
      icon: MousePointerClick,
      content: (
        <div className="space-y-8 text-brand-600">
          <p className="text-sm">
            Система статусов в Пространство ВИЗИУМ помогает понять, на каком этапе находится каждая часть проекта.
          </p>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest">Расшифровка статусов</h4>
            <div className="space-y-4">
              <div className="flex items-start gap-4 p-4 bg-green-50/50 border border-green-100 rounded-sm">
                <div className="mt-1"><ThumbsUp className="text-green-600" size={20} /></div>
                <div>
                  <h5 className="font-bold text-green-900 text-sm">Утверждено</h5>
                  <p className="text-xs mt-1 text-brand-600">
                    <strong>Для клиента:</strong> «Меня всё устраивает, делайте дальше именно так».<br />
                    <strong>Для дизайнера:</strong> сигнал к следующему этапу. В альбоме визуализаций решение ставится по каждому кадру.<br />
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4 p-4 bg-yellow-50/50 border border-yellow-100 rounded-sm">
                <div className="mt-1"><AlertTriangle className="text-yellow-600" size={20} /></div>
                <div>
                  <h5 className="font-bold text-yellow-900 text-sm">Доработать / нужны правки</h5>
                  <p className="text-xs mt-1 text-brand-600">
                    <strong>Для клиента:</strong> концепция нравится, но нужны детали (цвет, размер, передвинуть мебель). В интерфейсе файла — «Доработать», у кадра визуализации — «Нужны правки».<br />
                    <strong>Лимит итераций:</strong> давайте полный список замечаний за один раз.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4 p-4 bg-red-50/50 border border-red-100 rounded-sm">
                <div className="mt-1"><History className="text-red-600" size={20} /></div>
                <div>
                  <h5 className="font-bold text-red-900 text-sm">Не устраивает / отклонить</h5>
                  <p className="text-xs mt-1 text-brand-600">
                    Редко. Вариант категорически не подходит (не то ТЗ, не тот стиль). Для файла в списке — «Не устраивает», для кадра в альбоме — «Отклонить». Нужна переработка концепции, а не косметика.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section className="border-t border-brand-100 pt-6">
            <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <Lightbulb size={16} className="text-brand-500" /> Золотые правила согласования
            </h4>
            <ul className="list-decimal pl-5 space-y-3 text-sm">
              <li><strong>Не спешите.</strong> После загрузки визуализаций возьмите паузу 24 часа. Посмотрите на картинки утром, вечером, покажите семье. Первое впечатление бывает обманчивым.</li>
              <li><strong>Смотрите на большом экране.</strong> Телефон искажает цвета и скрывает детали. Финальное «ОК» лучше нажимать, просмотрев проект на компьютере или планшете.</li>
              <li><strong>Аргументируйте.</strong> Комментарий «Переделайте» не поможет дизайнеру. Комментарий «Здесь узкий проход, я боюсь задеть угол» — поможет найти решение.</li>
            </ul>
          </section>
        </div>
      )
    },
    {
      id: 5,
      title: "Комплектация: Материалы и Мебель",
      category: "Ресурсы",
      role: "all",
      description: "Как управлять закупками и списками товаров. Работа с таблицей комплектации и спецификациями.",
      icon: CreditCard,
      content: (
        <div className="space-y-8 text-brand-600">
          <p className="text-sm">
            Раздел «Комплектация» — это центр управления материальными ресурсами проекта. Здесь картинки превращаются в реальные товары.
          </p>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">1. Структура закупок</h4>
            <p className="text-sm mb-3">Мы рекомендуем загружать файлы (спецификации, фото образцов) в этот раздел, группируя их по типам:</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-medium text-brand-700">
              <div className="bg-white border border-brand-200 p-3 rounded text-center">Сантехника</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">Свет</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">Плитка/Пол</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">Мебель</div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">2. Алгоритм подбора</h4>
            <ol className="list-decimal pl-5 space-y-4 text-sm">
              <li>
                <strong>Выбор и утверждение:</strong> Дизайнер загружает спецификацию ("Карточка товара"). Клиент утверждает внешний вид.
              </li>
              <li>
                <strong>Детализация:</strong> Загружаются дополнительные технические карты, инструкции по монтажу.
              </li>
              <li>
                <strong>Доставка:</strong> Статус меняется на "На объекте", когда товар получен.
              </li>
            </ol>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <Truck size={16} className="text-brand-800" /> Советы по логистике (Для Клиента)
            </h4>
            <ul className="space-y-2 text-sm bg-brand-50 p-4 rounded-sm">
              <li>📦 <strong>Проверяйте при получении!</strong> У вас есть 24-48 часов на рекламацию по бою (плитка, стекло). Если коробки не вскрыть сразу, потом доказать вину доставки невозможно.</li>
              <li>📦 <strong>Сохраняйте упаковку.</strong> До конца сборки мебели или установки техники не выбрасывайте коробки — они могут понадобиться для возврата.</li>
              <li>📦 <strong>Сверяйте артикулы.</strong> Строители могут по ошибке вскрыть не ту краску. Сверяйте этикетку с проектом.</li>
            </ul>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <AlertTriangle size={16} className="text-brand-500" /> Форс-мажоры (Снято с производства)
            </h4>
            <p className="text-sm">
              Если выбранной плитки нет в наличии, дизайнер предложит <strong>аналог</strong>. Он загружается новым файлом с пометкой "Альтернатива".
            </p>
          </section>
        </div>
      )
    },
    {
      id: 6,
      title: "Настройка Уведомлений: Будьте в курсе",
      category: "Настройки",
      role: "all",
      description: "Как не пропустить важное сообщение: центр уведомлений и счетчики непрочитанных событий.",
      icon: Settings,
      content: (
        <div className="space-y-8 text-brand-600">

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Где появляются уведомления?</h4>
            <p className="text-sm mb-4">
              Код входа приходит на почту. Оперативные события сохраняются в центре уведомлений внутри кабинета и отображаются под значком колокольчика.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-white border border-brand-200 p-3 rounded-sm shadow-sm">
                <strong>Вы получите уведомление, когда:</strong>
                <ul className="list-disc pl-4 mt-2 space-y-1 text-brand-500">
                  <li>Дизайнер загрузил новые планировки или кадры.</li>
                  <li>Клиент оставил комментарий к чертежу или кадру.</li>
                  <li>Пришло новое сообщение в чат проекта (текст или голосовое).</li>
                  <li>Изменился статус файла («Доработать», «Утверждено»).</li>
                  <li>Появилось обращение в поддержку или ответ администратора.</li>
                  <li>Дизайнер запросил удаление клиента или проекта (администратору и клиенту).</li>
                </ul>
              </div>
              <div className="bg-white border border-brand-200 p-3 rounded-sm shadow-sm">
                <strong>Вы НЕ получите уведомление, когда:</strong>
                <ul className="list-disc pl-4 mt-2 space-y-1 text-brand-500">
                  <li>Вы сами совершили действие (загрузили файл, написали сообщение).</li>
                  <li>Событие создано вами — собственные действия не дублируются.</li>
                </ul>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Как открыть событие</h4>
            <p className="text-sm mb-3">Нажмите на колокольчик в верхней панели. Непрочитанные события отмечены точкой; выбор события откроет нужный проект и раздел.</p>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Порядок работы</h4>
            <ol className="list-decimal pl-5 space-y-4 text-sm">
              <li>
                Войдите в кабинет и следите за счетчиком на колокольчике.
              </li>
              <li>
                Нажмите колокольчик, чтобы увидеть последние события.
              </li>
              <li>
                Выберите уведомление, чтобы перейти к проекту или разделу.
              </li>
              <li>
                После просмотра событие отмечается прочитанным.
              </li>
              <li>
                Красные счетчики у чатов продолжают отдельно показывать непрочитанные сообщения.
              </li>
            </ol>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <HelpCircle size={16} className="text-brand-500" /> Если уведомления не приходят
            </h4>
            <ul className="list-disc pl-5 space-y-2 text-sm text-brand-600">
              <li>Обновите страницу и снова откройте колокольчик.</li>
              <li>Проверьте красный счетчик у проекта или чата поддержки.</li>
              <li>Если событие по-прежнему не отображается, напишите в поддержку из кабинета.</li>
            </ul>
          </section>
        </div>
      )
    },
    {
      id: 7,
      title: "Пользовательское соглашение (Публичная оферта)",
      category: "Юридическое",
      role: "all",
      description: "Официальная оферта, правила использования сервиса и разграничение ответственности сторон.",
      icon: Scale,
      content: (
        <div className="space-y-4 text-brand-600 text-xs md:text-sm">
          <LegalVersionBadge doc="TERMS_OF_SERVICE" compact />
          <TermsContent />
        </div>
      )
    },
    {
      id: 8,
      title: "Политика в отношении обработки персональных данных",
      category: "Юридическое",
      role: "all",
      description: "Правила обработки персональных данных, цели сбора информации и меры по её защите.",
      icon: Lock,
      content: (
        <div className="space-y-4 text-brand-600 text-xs md:text-sm">
          <LegalVersionBadge doc="PRIVACY_POLICY" compact />
          <PrivacyContent />
        </div>
      )
    },
    {
      id: 9,
      title: "Анкета (Техническое задание): Полный гид",
      category: "Инструкции",
      role: "all",
      description: "Как работает анкета-визард для сбора пожеланий по интерьеру. Создание, заполнение, сброс и экспорт.",
      icon: FileText,
      content: (
        <div className="space-y-10 text-brand-600">

          <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
            <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Что такое Анкета?</h3>
            <p className="leading-relaxed text-sm">
              Анкета — это пошаговый опросник, который помогает дизайнеру собрать все пожелания клиента по интерьеру в структурированном виде. Вместо длинных переписок в мессенджерах клиент заполняет удобный визард, а дизайнер получает готовое техническое задание.
            </p>
          </section>

          {/* Для дизайнера */}
          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Для дизайнера: Создание и управление</h4>
            <div className="space-y-4">
              <div className="border-l-4 border-brand-800 pl-4 py-1">
                <h5 className="font-bold text-brand-800 text-xs uppercase">Шаг 1: Создание анкеты</h5>
                <p className="text-xs mt-1">Откройте проект → вкладка <strong>«Анкета»</strong>. Вам будет предложено два варианта:</p>
                <ul className="list-disc pl-5 mt-2 space-y-1 text-xs text-brand-500">
                  <li><strong>Анкета по умолчанию</strong> — доработанный шаблон: прежние вопросы (адрес, бюджет, стиль, материалы, комнаты) плюс жизнь, комплектация, свет, инженерия и контакты. Большинство пунктов — выбор из вариантов.</li>
                  <li><strong>Загрузить свою</strong> — если у вас есть собственный бриф, загрузите PDF или другой файл.</li>
                </ul>
              </div>

              <div className="border-l-4 border-brand-800 pl-4 py-1">
                <h5 className="font-bold text-brand-800 text-xs uppercase">Шаг 2: Клиент заполняет</h5>
                <p className="text-xs mt-1">После создания анкеты клиент увидит её в своём личном кабинете в разделе проекта. Он проходит шаги визарда в удобном темпе — прогресс сохраняется автоматически.</p>
              </div>

              <div className="border-l-4 border-brand-800 pl-4 py-1">
                <h5 className="font-bold text-brand-800 text-xs uppercase">Шаг 3: Просмотр ответов</h5>
                <p className="text-xs mt-1">Когда клиент завершит анкету, вы увидите все ответы во вкладке «Анкета». Можно экспортировать результат в PDF для удобства.</p>
              </div>

              <div className="bg-yellow-50 border border-yellow-100 p-4 rounded-sm mt-4">
                <h5 className="font-bold text-yellow-800 text-xs uppercase mb-2">⚠️ Сброс анкеты</h5>
                <p className="text-xs text-brand-600">
                  Если нужно начать заново — нажмите кнопку <strong>«Сбросить анкету»</strong>. Система запросит подтверждение. После сброса вы вернётесь к экрану выбора типа анкеты (по умолчанию или загрузка своей).
                </p>
              </div>
            </div>
          </section>

          {/* Для клиента */}
          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Для клиента: Заполнение анкеты</h4>
            <p className="text-sm mb-4">
              Анкета состоит из нескольких шагов. Заполняйте их в любом порядке — прогресс сохраняется автоматически.
            </p>

            <ol className="list-decimal pl-5 space-y-4 text-sm">
              <li>
                <strong>Как живёте</strong> — кто дома, гости, планы, питомцы, работа из дома.
              </li>
              <li>
                <strong>Пространство</strong> — адрес, площадь, конструкция, окна, логистика, привычные высоты.
              </li>
              <li>
                <strong>Уровень и комплекты</strong> — материалы, марки, свои подрядчики.
              </li>
              <li>
                <strong>Характер интерьера</strong> — стиль по карточкам с фото (неоклассика, ар-деко, эклектика, минимализм, эко, джапанди, скандинавский, индустриальный, шале, этнический). Можно отметить несколько, добавить до двух своих направлений с картинкой или выбрать «на усмотрение дизайнера» для металлов и техники.
              </li>
              <li>
                <strong>Отделка и свет</strong> — стены, пол, потолок, двери, сценарии освещения, шторы.
              </li>
              <li>
                <strong>Комнаты</strong> — отметьте нужные помещения и подпишите их (например: «Главная спальня», «Гостевой санузел»). Для каждой выбранной комнаты появится свой шаг.
              </li>
              <li>
                <strong>Инженерия и контакты</strong> — отопление, вода, воздух, электрика, умный дом и как с вами связаться.
              </li>
            </ol>
          </section>

          {/* Типы комнат */}
          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Доступные типы комнат</h4>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-medium text-brand-700">
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🚪 Прихожая</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🍳 Кухня-гостиная</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🍽️ Кухня</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🍷 Столовая</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🛋️ Гостиная</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🛏️ Спальня</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">👶 Детская</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🚿 Санузел</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🌿 Терраса / Балкон</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">💼 Кабинет</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🧺 Постирочная</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">👗 Гардеробная</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">🪜 Лестница</div>
              <div className="bg-white border border-brand-200 p-3 rounded text-center">📦 Другое</div>
            </div>
            <p className="text-xs text-brand-400 mt-3 italic">
              Каждый тип имеет свой набор элементов: мебель, техника, освещение, отделка, окна. Например, для кухни — плита, духовой шкаф, посудомойка, фильтр воды; для детской — спортивный уголок, доска для рисования, ночник.
            </p>
          </section>

          {/* Что в каждом шаге */}
          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Что заполняет клиент по каждой комнате</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">📝 Описание</h5>
                <p className="text-xs text-brand-500">Свободное описание видения пространства: стиль, цвет, настроение, функция.</p>
              </div>
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">🛋️ Мебель и техника</h5>
                <p className="text-xs text-brand-500">Чекбоксы: диван, кровать, стол, шкаф, ТВ, камин, барная стойка и другие — в зависимости от типа комнаты.</p>
              </div>
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">💡 Освещение</h5>
                <p className="text-xs text-brand-500">Люстра, споты, трековое, бра, торшер, скрытая подсветка, диммер и другие варианты.</p>
              </div>
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">🎨 Отделка</h5>
                <p className="text-xs text-brand-500">Материалы и цвета для стен, пола и потолка.</p>
              </div>
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">🪟 Окна</h5>
                <p className="text-xs text-brand-500">Шторы, тюль, жалюзи, римские, рулонные, блэкаут, карниз.</p>
              </div>
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">📐 Доп. параметры</h5>
                <p className="text-xs text-brand-500">Для спальни — размер кровати и матрас. Для кухни — количество персон и форма стола. Для гостиной — размер ТВ.</p>
              </div>
            </div>
          </section>

          {/* Советы */}
          <section className="border-t border-brand-100 pt-6">
            <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
              <Lightbulb size={16} className="text-brand-500" /> Советы
            </h4>
            <div className="text-xs grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-blue-50 p-4 rounded-sm">
                <strong className="text-blue-700 block mb-2">Для дизайнера:</strong>
                <ul className="list-disc pl-4 space-y-1 text-brand-500">
                  <li>Создавайте анкету до первой встречи — так вы придёте подготовленными.</li>
                  <li>Если клиент не заполняет анкету, напомните ему через чат проекта.</li>
                  <li>Используйте экспорт в PDF для сохранения в архив проекта.</li>
                </ul>
              </div>
              <div className="bg-green-50 p-4 rounded-sm">
                <strong className="text-green-700 block mb-2">Для клиента:</strong>
                <ul className="list-disc pl-4 space-y-1 text-brand-500">
                  <li>Не торопитесь — обсудите с семьёй, что нужно в каждой комнате.</li>
                  <li>Если не уверены — пропустите вопрос, вернитесь позже или отметьте «на усмотрение дизайнера».</li>
                  <li>Стиль удобнее выбирать по картинкам: несколько направлений можно комбинировать, своё — загрузить фото.</li>
                  <li>Чем подробнее ответы, тем точнее дизайнер попадёт в ожидания.</li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      )
    },
    {
      id: 10,
      title: "Рабочее пространство проекта",
      category: "Инструкции",
      role: "all",
      description: "Все разделы (вкладки) проекта и их предназначение. Как перемещаться по проекту.",
      icon: FolderOpen,
      content: (
        <div className="space-y-10 text-brand-600">
          <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
            <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Структура рабочего пространства</h3>
            <p className="leading-relaxed text-sm">
              Проект в Пространство ВИЗИУМ организован в виде вкладок. Каждая вкладка (раздел) отражает определенный этап дизайн-проекта. Это позволяет держать документы в строгом порядке, не путая чертежи с визуализациями.
            </p>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Основные вкладки</h4>

            <div className="space-y-3">
              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><Home size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1 shrink-0">Об объекте</h5>
                  <p className="text-xs text-brand-500">Основная информация: адрес, площадь, обложка. В «Ходе работы» проект либо активен, либо выполнен — этап «Выполнено» закрывает его.</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-amber-50 flex items-center justify-center shrink-0 border-r border-amber-100"><ClipboardList size={18} className="text-amber-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Анкета</h5>
                  <p className="text-xs text-brand-500">Техническое задание и пожелания клиента. Подробнее — в статье «Анкета: Полный гид».</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><Ruler size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Замеры / Договор</h5>
                  <p className="text-xs text-brand-500">Первичные документы: обмерные планы, юридические договоры, квитанции об оплате аванса. (Вкладки «Замеры» и «Договор»)</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><Grid size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Планировки</h5>
                  <p className="text-xs text-brand-500">Варианты расстановки, демонтаж/монтаж. Листы — альбомом. Кнопки «Утвердить» или «Доработать». Группы вроде «Вариант 1», «1 этаж», «Перепланировка».</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><ImageIcon size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Визуализации</h5>
                  <p className="text-xs text-brand-500">Рендеры по комнатам. Кадры листаются как альбом, решение и комментарий — к конкретному кадру. PDF открывается целиком.</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><Scroll size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Чертежи / Комплектация</h5>
                  <p className="text-xs text-brand-500">Рабочая документация для строителей. Спецификации мебели и освещения со ссылками на магазины.</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-green-50 flex items-center justify-center shrink-0 border-r border-green-100"><CheckCircle2 size={18} className="text-green-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Итоговый проект</h5>
                  <p className="text-xs text-brand-500">Финальный альбом со всеми чертежами и визуализациями, готовый для передачи прорабу.</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><Folder size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Прочие файлы</h5>
                  <p className="text-xs text-brand-500">Паспорта, видеообходы, всё, что не легло в другие разделы. Видео (MP4, MOV, WebM) принимается только здесь, до 70 МБ. Остальные вкладки — изображения, PDF и документы, тоже до 70 МБ.</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><History size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Журнал работы</h5>
                  <p className="text-xs text-brand-500">История объекта: загрузки, статусы, запросы на удаление. Подробно — статья «Ход работы и журнал».</p>
                </div>
              </div>

              <div className="flex border border-brand-100 rounded-sm overflow-hidden">
                <div className="w-12 bg-brand-50 flex items-center justify-center shrink-0 border-r border-brand-100"><MessageCircle size={18} className="text-brand-500" /></div>
                <div className="p-3">
                  <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Связь с дизайнером / клиентом</h5>
                  <p className="text-xs text-brand-500">Чат этого объекта: текст, файлы, голосовые. Не путать с «Поддержкой» в шапке сайта — там пишут платформе, не по ремонту.</p>
                </div>
              </div>
            </div>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Как листать вкладки</h4>
            <p className="text-sm">На телефоне ряд вкладок проекта свайпается влево-вправо. У дизайнера так же листаются вкладки кабинета (Проекты, Клиенты, Студия, Сообщения).</p>
          </section>
        </div>
      )
    },
    {
      id: 11,
      title: "Чаты и уведомления",
      category: "Инструкции",
      role: "all",
      description: "Как общаться с дизайнером/клиентом внутри проекта. Прикрепление файлов к сообщениям.",
      icon: MessageCircle,
      content: (
        <div className="space-y-10 text-brand-600">
          <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
            <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Связь внутри проекта</h3>
            <p className="leading-relaxed text-sm">
              Для каждого проекта создается отдельный чат. Обсуждайте объект здесь, не переключаясь в сторонние мессенджеры. Чат поддержки в шапке сайта — про платформу, не про цвет стен.
            </p>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Возможности чата</h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">📎 Отправка файлов</h5>
                <p className="text-xs text-brand-500 mb-2">Иконка скрепки слева от поля ввода — картинка, референс или документ. Файл прикрепляется к сообщению.</p>
                <div className="bg-brand-50 p-2 text-[10px] rounded">Обычно: JPG, PNG, WEBP, PDF, документы. Тяжёлые видео — во вкладку «Прочие файлы» проекта (до 70 МБ).</div>
              </div>

              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">🎤 Голосовые</h5>
                <p className="text-xs text-brand-500 mb-2">Если поле ввода пустое, справа — микрофон. Запись до 5 минут. В Chrome и Яндекс.Браузере часто появляется расшифровка на русском. Подробно — статья «Голосовые сообщения».</p>
              </div>

              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">❌ Удаление сообщений</h5>
                <p className="text-xs text-brand-500 mb-2">Наведите на своё сообщение — появится корзина. Можно удалить ошибочное вместе со вложением.</p>
              </div>

              <div className="border border-brand-200 p-4 rounded-sm">
                <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">🔔 История и непрочитанные</h5>
                <p className="text-xs text-brand-500">История не пропадает. Красная точка у вкладки связи — есть новые сообщения. У дизайнера точка также на вкладке «Сообщения» в кабинете.</p>
              </div>
            </div>
          </section>
        </div>
      )
    },
    {
      id: 12,
      title: "Настройки профиля",
      category: "Инструкции",
      role: "all",
      description: "Настройка профиля: контактные данные, загрузка аватара и удаление аккаунта.",
      icon: Settings,
      content: (
        <div className="space-y-10 text-brand-600">
          <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
            <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Личный кабинет</h3>
            <p className="leading-relaxed text-sm">
              Профиль — ваше лицо на платформе. Открывается по клику на аватар в <strong>правом верхнем углу шапки</strong>, не в боковом меню.
            </p>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Основные параметры</h4>
            <ul className="list-disc pl-5 space-y-4 text-sm text-brand-600">
              <li>
                <strong>Фото (аватар):</strong> кликните на заглушку в окне профиля. JPG или PNG, лучше квадрат. Аватар виден в чатах и у клиентов.
              </li>
              <li>
                <strong>Имя:</strong> реальные данные — так проще обращаться.
              </li>
              <li>
                <strong>Телефон:</strong> для связи по договору. После регистрации его предлагают указать на экране завершения профиля.
              </li>
              <li>
                <strong>Почта:</strong> вход по одноразовому коду, пароля нет. Почту после регистрации не меняют в кабинете.
              </li>
              <li>
                <strong>Уведомления:</strong> оперативные события доступны под значком колокольчика в верхней панели.
              </li>
            </ul>
          </section>

          <section>
            <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Удаление профиля</h4>
            <div className="bg-red-50 border border-red-100 p-4 rounded-sm text-xs text-brand-600">
              <p className="mb-2">Внизу окна профиля — удаление кабинета. Нужно ввести слово <strong>УДАЛИТЬ</strong> заглавными буквами. Действие необратимо: профиль, файлы и переписка уходят из рабочего контура сразу, без заявки администратору.</p>
              <p className="mb-2">Удаление клиента или целого проекта дизайнером устроено иначе — через запрос администратору. См. статью «Удаление данных».</p>
            </div>
          </section>
        </div>
      )
    },
    ...EXTRA_KNOWLEDGE_DOCS,
  ];

  useLayoutEffect(() => {
    if (initialDocId == null) {
      setSelectedDoc(null);
      return;
    }
    const found = docs.find((doc) => doc.id === initialDocId);
    if (found) setSelectedDoc(found);
  }, [initialDocId]);

  useEffect(() => {
    if (!selectedDoc) {
      setHelpfulCount(0);
      setHelpfulMine(false);
      return;
    }
    let cancelled = false;
    fetchKnowledgeHelpful(selectedDoc.id, currentUserId)
      .then((result) => {
        if (cancelled) return;
        setHelpfulCount(result.count);
        setHelpfulMine(result.mine);
      })
      .catch(() => {
        if (!cancelled) {
          setHelpfulCount(0);
          setHelpfulMine(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDoc?.id, currentUserId]);

  useLayoutEffect(() => {
    const scroll = helpRef.current?.parentElement;
    if (scroll) scroll.scrollTop = selectedDoc ? 0 : listScroll.current;
  }, [selectedDoc?.id]);

  const openDoc = (doc: DocItem) => {
    listScroll.current = helpRef.current?.parentElement?.scrollTop || 0;
    setSelectedDoc(doc);
  };

  const toggleHelpful = async () => {
    if (!selectedDoc || helpfulBusy) return;
    if (!currentUserId) {
      toast('Войдите в кабинет, чтобы отметить статью полезной');
      return;
    }
    const nextMine = !helpfulMine;
    setHelpfulBusy(true);
    setHelpfulMine(nextMine);
    setHelpfulCount((value) => Math.max(0, value + (nextMine ? 1 : -1)));
    try {
      await setKnowledgeHelpful(selectedDoc.id, currentUserId, nextMine);
    } catch {
      setHelpfulMine(!nextMine);
      setHelpfulCount((value) => Math.max(0, value + (nextMine ? -1 : 1)));
      toast.error('Не удалось сохранить оценку');
    } finally {
      setHelpfulBusy(false);
    }
  };

  const filteredDocs = useMemo(() => {
    const seen = new Set<number>();
    return docs.filter(doc => {
      if (seen.has(doc.id)) return false;
      seen.add(doc.id);
      const matchesSearch =
        doc.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        doc.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        doc.category.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesRole = activeRole === 'all' || doc.role === activeRole || doc.role === 'all';
      return matchesSearch && matchesRole;
    });
  }, [searchQuery, activeRole, docs]);

  if (selectedDoc) {
    return (
      <div ref={helpRef} className="vz-help vz-knowledge">
        <button type="button" onClick={() => setSelectedDoc(null)} className="vz-help-back"><ArrowLeft size={17} /> Все статьи</button>
        <article className="vz-help-article">
          <header className="vz-help-article-header">
            <span className="vz-help-icon"><selectedDoc.icon size={23} strokeWidth={1.6} /></span>
            <span className="vz-help-category">{selectedDoc.category}</span>
            <h2>{selectedDoc.title}</h2>
            <p>{selectedDoc.description}</p>
          </header>
          <div className="vz-help-prose">{selectedDoc.content}</div>
          <footer className="vz-help-article-footer">
            <button type="button" className="vz-help-secondary" aria-pressed={helpfulMine} onClick={toggleHelpful} disabled={helpfulBusy}><ThumbsUp size={16}/> Полезно{helpfulCount > 0 ? ' · '+helpfulCount : ''}</button>
            <button type="button" className="vz-help-secondary" onClick={onOpenSupport}>Задать вопрос <ArrowRight size={16}/></button>
          </footer>
        </article>
      </div>
    );
  }
  return (
    <div ref={helpRef} className="vz-help vz-knowledge">
      <header className="vz-help-intro">
        <h2>Как пользоваться ВИЗИУМ</h2>
        <p>Инструкции, ответы на вопросы и документы сервиса.</p>
      </header>
      <div className="vz-help-search">
        <Search size={19} aria-hidden="true"/>
        <input type="search" aria-label="Поиск по документации" placeholder="Поиск по документации…" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/>
        {searchQuery&&<button type="button" aria-label="Очистить поиск" onClick={()=>setSearchQuery('')}><X size={16}/></button>}
      </div>
      <div className="vz-help-segments" role="group" aria-label="Для кого инструкции">
        {([{id:'all',label:'Все'},{id:'designer',label:'Дизайнерам'},{id:'client',label:'Клиентам'}] as const).map(tab=><button type="button" key={tab.id} aria-pressed={activeRole===tab.id} onClick={()=>setActiveRole(tab.id)}>{tab.label}</button>)}
      </div>
      <div className="vz-help-results"><span>Статьи</span><span aria-live="polite">{filteredDocs.length}</span></div>
      {filteredDocs.length>0?<div className="vz-help-grid">
        {filteredDocs.map(doc=><button key={doc.id} type="button" className="vz-help-topic" onClick={()=>openDoc(doc)}>
          <span className="vz-help-icon"><doc.icon size={21} strokeWidth={1.6}/></span>
          <span className="vz-help-topic-copy"><span className="vz-help-category">{doc.category}</span><strong>{doc.title}</strong><span className="vz-help-description">{doc.description}</span></span>
          <ArrowRight size={17} className="vz-help-arrow" aria-hidden="true"/>
        </button>)}
      </div>:<div className="vz-help-empty vz-action-empty"><Search size={28} aria-hidden="true"/><p>По вашему запросу ничего не найдено</p><span>Попробуйте другое слово или посмотрите все статьи.</span><button type="button" onClick={()=>{setSearchQuery('');setActiveRole('all');}}>Показать все статьи</button></div>}
      <div className="vz-help-contact"><span className="vz-help-icon"><LifeBuoy size={22}/></span><div><h3>Остались вопросы?</h3><p>Напишите в службу поддержки.</p></div><button type="button" className="vz-help-primary" onClick={onOpenSupport}>Задать вопрос</button></div>
    </div>
  );
};
