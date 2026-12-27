import React from 'react';
import {
  Building2,
  FolderOpen,
  History,
  Layers,
  LifeBuoy,
  Lightbulb,
  Mic,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';

export const EXTRA_KNOWLEDGE_DOCS = [
  {
    id: 13,
    title: 'Студия и сотрудники',
    category: 'Студия',
    role: 'designer' as const,
    description: 'Как открыть студию, пригласить ведущих дизайнеров и сотрудников, настроить права и закрыть студию с паузой 3 дня.',
    icon: Building2,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Зачем студия</h3>
          <p className="leading-relaxed text-sm">
            Если вы работаете не один, кабинет можно превратить в студию. Клиенты по-прежнему видят «ведущего дизайнера» своего проекта.
            Внутри студии появляются роли, приглашения и права на вкладки. Одиночный дизайнер может вести проекты без студии — это не обязательно.
          </p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Роли</h4>
          <div className="space-y-3 text-sm">
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Директор</h5>
              <p className="text-xs text-brand-500">Создаёт студию, приглашает людей, задаёт права, может запросить закрытие студии. Проекты после закрытия остаются у дизайнеров.</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Ведущий дизайнер</h5>
              <p className="text-xs text-brand-500">Ведёт свои объекты: загрузка файлов, чат, анкета, согласования. Клиент видит именно его в карточке «Ведущий дизайнер».</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Сотрудник</h5>
              <p className="text-xs text-brand-500">Помогает по проекту в рамках выданных прав: обычно чтение вкладок, иногда загрузка. Удаление файлов у сотрудника, как правило, идёт запросом на подтверждение директору или ведущему.</p>
            </div>
          </div>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Как открыть студию</h4>
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>После входа откройте вкладку <strong>«Студия»</strong> (если организации ещё нет) или <strong>«Сотрудники»</strong>.</li>
            <li>Укажите название студии и подтвердите создание. Вы становитесь директором.</li>
            <li>Нажмите приглашение: почта, роль (ведущий дизайнер или сотрудник), при необходимости — права по вкладкам.</li>
            <li>Коллега получает ссылку, входит по коду с почты и принимает приглашение.</li>
          </ol>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Права по вкладкам</h4>
          <p className="text-sm mb-3">Для сотрудника можно отдельно включить чтение или редактирование разделов: объект, замеры, анкета, договор, планировки, визуализации, чертежи, комплектация, итоговый проект, прочие файлы, переписка.</p>
          <p className="text-sm">Дополнительно: запрос на удаление файла и подтверждение удаления. Если права нет — кнопки удаления не видно или вместо удаления уходит запрос в очередь.</p>
        </section>

        <section className="bg-yellow-50 border border-yellow-100 p-4 rounded-sm">
          <h5 className="font-bold text-yellow-800 text-xs uppercase mb-2">Закрытие студии</h5>
          <p className="text-xs text-brand-600 mb-2">Директор запрашивает удаление. Дальше пауза <strong>3 дня</strong>: заявку можно отменить. После паузы студию закрывают окончательно.</p>
          <p className="text-xs text-brand-600">Проекты не «сгорают» вместе со студией — они остаются у дизайнеров. Журнал работы по объектам сохраняется.</p>
        </section>
      </div>
    ),
  },
  {
    id: 14,
    title: 'Первый вход: роли, почта и телефон',
    category: 'Главное',
    role: 'all' as const,
    description: 'Как войти по коду с почты, чем кабинет клиента отличается от кабинета дизайнера, установка на телефон.',
    icon: Smartphone,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Вход без пароля</h3>
          <p className="leading-relaxed text-sm">
            Пароля в сервисе нет. Указываете почту — на неё приходит одноразовый код. Так безопаснее: нечего забыть и нечего подобрать.
            Регистрация и вход — с той же формы. Нужна реальная почта: на неё же приходят приглашения в проект и в студию.
          </p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Три кабинета</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 uppercase mb-2">Клиент</h5>
              <p className="text-brand-500">Видит свои проекты, согласовывает файлы, заполняет анкету, пишет в чат. Если проект один — сразу открывается его кабинет, вкладки «Проекты» в шапке нет. Появится второй объект — вкладка вернётся.</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 uppercase mb-2">Дизайнер</h5>
              <p className="text-brand-500">Создаёт проекты, приглашает клиентов, загружает файлы, ведёт чаты. Если есть студия — вкладка «Сотрудники». Баннер тестового режима можно скрыть до следующего входа.</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 uppercase mb-2">Администратор</h5>
              <p className="text-brand-500">Техподдержка платформы: пользователи, все проекты, чат поддержки, реестр согласий и реестр удаления. Это не «ещё один дизайнер» вашего объекта.</p>
            </div>
          </div>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Шапка сайта</h4>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>Логотип слева — на список проектов (у клиента с одним проектом снова откроется этот же объект).</li>
            <li>Меню: поддержка, база знаний, документы (оферта и политика).</li>
            <li>Аватар справа — профиль: имя, телефон, фото и удаление кабинета.</li>
          </ul>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Телефон и «приложение»</h4>
          <p className="text-sm mb-3">Кабинет ставится на домашний экран как веб-приложение (PWA): в браузере телефона — «На экран Домой». Вкладки проектов у дизайнера листаются влево-вправо.</p>
          <p className="text-sm">Файлы и переписка сохраняются в проекте. Предложения пишите в поддержку — каждое читаем.</p>
        </section>
      </div>
    ),
  },
  {
    id: 15,
    title: 'Альбомы: визуализации, планировки, чертежи',
    category: 'Инструкции',
    role: 'all' as const,
    description: 'Как листать кадры и листы, писать правки к конкретному кадру и принимать решение по каждому изображению.',
    icon: Layers,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Не папка файлов, а альбом</h3>
          <p className="leading-relaxed text-sm">
            Планировки, визуализации и чертежи открываются как альбом: несколько изображений листаются, PDF смотрится целиком.
            У визуализаций дизайнер раскладывает кадры по комнатам. Клиент пишет корректировку к конкретному кадру и ставит решение именно по нему.
          </p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Визуализации</h4>
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>Дизайнер создаёт комнату (гостиная, спальня…) и загружает рендеры в неё.</li>
            <li>Нажмите кадр — альбом этой комнаты. Можно смотреть все фото подряд.</li>
            <li>Справа (на большом экране) — корректировки к этому кадру и решение: утвердить, правки, отклонить.</li>
            <li>На телефоне решение и комментарии — под кадром, листать можно свайпом.</li>
          </ol>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Планировки и чертежи</h4>
          <p className="text-sm mb-3">Листы тоже альбомом. Планировки удобно группировать: «Вариант 1», «1 этаж», «Перепланировка». Чертежи — рабочие листы для стройки: зум, скачивание, отправка прорабу.</p>
          <p className="text-sm">Видео (до 70 МБ) загружается только во вкладку <strong>«Прочие файлы»</strong>, не в визуализации.</p>
        </section>

        <section className="border-t border-brand-100 pt-6">
          <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
            <Lightbulb size={16} className="text-brand-500" /> Как не запутаться
          </h4>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>Пишите правки к тому кадру, на который смотрите, а не «вообще по гостиной» в чат — так ничего не потеряется.</li>
            <li>Список замечаний лучше одним сообщением: «1. Диван светлее. 2. Торшер убрать.»</li>
            <li>«Утвердить» по кадру — сигнал дизайнеру, что этот ракурс можно считать согласованным.</li>
          </ul>
        </section>
      </div>
    ),
  },
  {
    id: 16,
    title: 'Ход работы и журнал',
    category: 'Процессы',
    role: 'all' as const,
    description: 'Полоса этапов на вкладке «Об объекте» и журнал действий: кто что загрузил, согласовал или запросил удалить.',
    icon: History,
    content: (
      <div className="space-y-10 text-brand-600">
        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Ход работы</h4>
          <p className="text-sm mb-3">Справа на вкладке «Об объекте» — этапы от замеров до «Выполнено». Это не автоматический статус файла, а отметки по проекту.</p>
          <p className="text-sm mb-3">Дизайнер и администратор нажимают этап, чтобы отметить или снять выполнение. Остальные этапы не сдвигаются сами. Этап «Выполнено» закрывает проект.</p>
          <p className="text-xs text-brand-400">Клиент видит прогресс, но не переключает этапы.</p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Журнал работы</h4>
          <p className="text-sm mb-3">Вкладка <strong>«Журнал работы»</strong> — история объекта: загрузки, статусы, комментарии, запросы на удаление файлов. Удобно вспомнить, когда утвердили планировку, если через месяц просят «вернуть стену».</p>
          <p className="text-sm">Журнал не заменяет договор и не является судом. Это внутренняя память кабинета, чтобы не спорить по переписке в мессенджере.</p>
        </section>
      </div>
    ),
  },
  {
    id: 17,
    title: 'Удаление данных: клиент, проект, файлы',
    category: 'Настройки',
    role: 'all' as const,
    description: 'Кто может удалить файл, проект или кабинет, куда уходит запрос администратору и что остаётся в архиве.',
    icon: Trash2,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Почему удаление не «сразу в корзину»</h3>
          <p className="leading-relaxed text-sm">
            В проекте лежат договоры, обмеры и переписка. Поэтому дизайнер не удаляет клиента или весь объект одним кликом.
            Сначала подтверждение, затем комментарий — запрос уходит администратору. После одобрения данные убираются из рабочего кабинета, копия остаётся в архиве на случай обращения.
          </p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Файлы внутри проекта</h4>
          <ul className="list-disc pl-5 space-y-2 text-sm">
            <li>Директор студии, ведущий дизайнер и дизайнер без студии обычно удаляют файл сразу (с подтверждением).</li>
            <li>Сотрудник с правом «запрос на удаление» отправляет заявку — её подтверждают в очереди на объекте.</li>
            <li>Клиент файлы проекта не удаляет: это рабочий архив дизайнера.</li>
          </ul>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Клиент или весь проект</h4>
          <p className="text-sm mb-3">Дизайнер нажимает удаление → окно «действительно?» → пишет, зачем. Администратор видит запрос в разделе <strong>«Удаления»</strong>, а участники получают уведомление в кабинете.</p>
          <p className="text-sm">Пока администратор не подтвердил — данные на месте. После подтверждения — рабочая база очищается, архив доступен только администратору.</p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Свой кабинет</h4>
          <p className="text-sm mb-2">В профиле внизу — удаление аккаунта. Нужно ввести слово <strong>УДАЛИТЬ</strong> заглавными буквами. Это необратимо: профиль, файлы и переписка стираются из рабочего контура.</p>
          <p className="text-xs text-brand-400">Журнал согласий при регистрации может храниться в обезличенном виде по закону.</p>
        </section>
      </div>
    ),
  },
  {
    id: 18,
    title: 'Поддержка и куда писать',
    category: 'Главное',
    role: 'all' as const,
    description: 'Чем чат поддержки отличается от чата проекта, как скрыть баннер тестового режима и куда писать, если что-то сломалось.',
    icon: LifeBuoy,
    content: (
      <div className="space-y-10 text-brand-600">
        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Два разных чата</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">Чат проекта</h5>
              <p className="text-xs text-brand-500">Только участники объекта: дизайнер и клиент. Сюда — про планировку, цвет, сроки по этому адресу. Голосовые тоже сюда.</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-2">Центр поддержки</h5>
              <p className="text-xs text-brand-500">Вопрос к платформе: не открывается файл, не пришёл код, идея по кабинету. Меню «Поддержка» в шапке. Можно написать гостем с экрана входа.</p>
            </div>
          </div>
        </section>

<section className="bg-blue-50 border border-blue-100 p-4 rounded-sm text-sm">
          <p className="mb-2"><strong>Почта поддержки:</strong> support@vizium-space.ru</p>
          <p className="mb-2"><strong>Поддержка:</strong> обращения доступны в центре поддержки внутри кабинета, через подключённого MAX-бота и по электронной почте.</p>
          <p>Юридически значимые письма (удаление данных, претензии) — на почту оператора из пользовательского соглашения.</p>
        </section>
      </div>
    ),
  },
  {
    id: 19,
    title: 'Кабинет дизайнера: проекты, клиенты, сообщения',
    category: 'Студия',
    role: 'designer' as const,
    description: 'Четыре вкладки кабинета: объекты, карточки клиентов, студия или сотрудники и лента переписок.',
    icon: Users,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">С чего начинается рабочий день</h3>
          <p className="leading-relaxed text-sm">
            После входа дизайнер видит свой кабинет, а не один объект. Слева сверху — вкладки. На телефоне их можно листать пальцем влево-вправо.
            Если студии ещё нет, третья вкладка называется «Студия». Когда организация создана — «Сотрудники».
          </p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Четыре вкладки</h4>
          <div className="space-y-3 text-sm">
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Проекты</h5>
              <p className="text-xs text-brand-500">Карточки объектов: обложка, адрес, клиент, статус. Новый проект создаётся отсюда. Клик по карточке открывает рабочее пространство со вкладками.</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Клиенты</h5>
              <p className="text-xs text-brand-500">Список заказчиков, с которыми вы уже работаете. Можно открыть их проекты, посмотреть почту и телефон — без поиска по мессенджеру.</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Студия / Сотрудники</h5>
              <p className="text-xs text-brand-500">Создание студии, приглашения, роли и права. Подробно — в статье «Студия и сотрудники».</p>
            </div>
            <div className="border border-brand-200 p-4 rounded-sm">
              <h5 className="font-bold text-brand-800 text-xs uppercase mb-1">Сообщения</h5>
              <p className="text-xs text-brand-500">Все чаты проектов в одной ленте. Красная точка — есть непрочитанное. Удобно не заходить в каждый объект по очереди.</p>
            </div>
          </div>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Баннер беты</h4>
          <p className="text-sm">После входа может появиться плашка тестового режима. Кнопка <strong>«Скрыть»</strong> убирает её до следующего входа, а галочка «Больше не показывать» сохраняет выбор в профиле. Это не удаляет проекты.</p>
        </section>
      </div>
    ),
  },
  {
    id: 20,
    title: 'Как создать проект и пригласить клиента',
    category: 'Инструкции',
    role: 'designer' as const,
    description: 'Новый объект, почта клиента, обложка и что видит заказчик после первого входа по коду.',
    icon: FolderOpen,
    content: (
      <div className="space-y-10 text-brand-600">
        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Создание объекта</h4>
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>Вкладка <strong>«Проекты»</strong> → создать новый.</li>
            <li>Название, адрес, площадь — то, что клиент сразу узнает в карточке.</li>
            <li>Укажите почту клиента. На неё уйдёт приглашение. Клиент входит тем же способом, что и вы: код с почты, без пароля.</li>
            <li>Загрузите обложку: рендер, мудборд или фото объекта. Это первое, что видит заказчик в списке и на вкладке «Об объекте».</li>
          </ol>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Что видит клиент</h4>
          <p className="text-sm mb-3">Если у клиента один проект — кабинет открывается сразу в этом объекте, вкладки «Проекты» в шапке нет. Появится второй объект — список вернётся.</p>
          <p className="text-sm">В карточке «Ведущий дизайнер» клиент видит вас (или ведущего дизайнера студии), а не директора и не сотрудника.</p>
        </section>

        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Как объяснить ценность за 30 секунд</h3>
          <p className="italic text-sm">
            «Мы ведём проект в личном кабинете Пространство ВИЗИУМ. Там все чертежи, визуализации и согласования. Вы нажимаете „Утвердить“ или пишете правки к конкретному кадру. Строители всегда получают актуальную версию, ничего не тонет в мессенджере.»
          </p>
        </section>
      </div>
    ),
  },
  {
    id: 21,
    title: 'Голосовые сообщения',
    category: 'Инструкции',
    role: 'all' as const,
    description: 'Как записать голосовое в чате проекта, сколько длится запись и где появляется расшифровка.',
    icon: Mic,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">Когда удобнее голос</h3>
          <p className="leading-relaxed text-sm">
            На объекте проще наговорить замечание, чем печатать. Голосовое остаётся в чате проекта вместе с текстом, если браузер умеет распознавать речь.
            Расшифровка нужна, чтобы через месяц найти фразу поиском, а не переслушивать минуту шума стройки.
          </p>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Как записать</h4>
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>Откройте вкладку связи в проекте. Поле ввода должно быть пустым — тогда справа вместо «отправить» видна иконка микрофона.</li>
            <li>Нажмите микрофон и разрешите доступ, если браузер спросит.</li>
            <li>Говорите. Сверху идёт таймер. Максимум — <strong>5 минут</strong> (300 секунд), дальше запись остановится сама.</li>
            <li>Отправьте. Сообщение появится как голосовое; если распознавание сработало — рядом будет текст.</li>
          </ol>
        </section>

        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Расшифровка</h4>
          <p className="text-sm mb-3">Текст строится в браузере, язык — русский. Обычно работает в Chrome, Яндекс.Браузере и Edge. В Safari на iPhone расшифровки может не быть — само голосовое всё равно уйдёт.</p>
          <p className="text-sm">Мы не отправляем запись на зарубежные сервисы распознавания. Если текста нет — откройте плеер и послушайте, либо напишите короткое текстовое рядом.</p>
        </section>

        <section className="border-t border-brand-100 pt-6">
          <h4 className="text-brand-800 font-bold mb-3 uppercase text-[11px] tracking-widest flex items-center gap-2">
            <Lightbulb size={16} className="text-brand-500" /> Совет
          </h4>
          <p className="text-sm">Важные решения (снос стены, бюджет, утверждение планировки) лучше продублировать текстом или кнопкой статуса в альбоме. Голос удобен для нюансов, кнопка «Утвердить» — для фиксации этапа.</p>
        </section>
      </div>
    ),
  },
  {
    id: 22,
    title: 'MAX: уведомления и поддержка',
    category: 'Настройки',
    role: 'all' as const,
    description: 'Как подключить MAX, получать события проектов и написать в поддержку прямо из бота.',
    icon: Smartphone,
    content: (
      <div className="space-y-10 text-brand-600">
        <section className="bg-brand-50 p-6 rounded-sm border border-brand-100">
          <h3 className="text-lg font-serif font-bold text-brand-800 mb-3">MAX дополняет личный кабинет</h3>
          <p className="leading-relaxed text-sm">Бот сообщает о новых файлах, комментариях, решениях и сообщениях. Все материалы и действия по проекту остаются в пространстве ВИЗИУМ.</p>
        </section>
        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Как подключить</h4>
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>Откройте профиль и нажмите подключение MAX или воспользуйтесь предложением после входа.</li>
            <li>В открывшемся диалоге MAX запустите бота. Ссылка одноразовая и привязывает только ваш профиль.</li>
            <li>После подтверждения уведомления начнут приходить автоматически. Отключить MAX можно в профиле.</li>
          </ol>
        </section>
        <section>
          <h4 className="text-brand-800 font-bold mb-4 uppercase text-[11px] tracking-widest bg-brand-100 p-2 rounded-sm inline-block">Поддержка прямо в MAX</h4>
          <p className="text-sm mb-3">После привязки отправьте боту обычное текстовое сообщение. Оно появится у администратора в центре поддержки ВИЗИУМ.</p>
          <p className="text-sm">Ответ администратора придёт в MAX и сохранится в центре поддержки кабинета. Команды <strong>/support</strong> и <strong>/help</strong> показывают короткую подсказку.</p>
        </section>
        <section className="border-t border-brand-100 pt-6 text-sm">
          <p>Если окно подключения закрыть, оно появится при следующем входе. Галочка «Больше не показывать» сохраняет выбор для профиля.</p>
        </section>
      </div>
    ),
  },
];
