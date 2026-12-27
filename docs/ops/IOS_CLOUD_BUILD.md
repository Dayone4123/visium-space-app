# Сборка iOS-приложения VIZIUM в облаке (Codemagic)

iOS-приложение собирается из того же Capacitor-проекта, что и Android: `capacitor.config.ts`,
`ios/App/` (Xcode-проект, bundle id `ru.viziumspace.app`, iOS 16+, SPM).

На Windows собрать `.ipa` невозможно: нужен macOS с Xcode. Облачная сборка делает это
на macOS-машине Codemagic и загружает билд в TestFlight.

## Что нужно один раз

1. **Apple Developer Program** (99 $/год). Без платного аккаунта TestFlight и App Store
   недоступны: бесплатный Apple ID умеет только локальную сборку на Mac на 7 дней.
2. **Репозиторий на GitHub / GitLab / Bitbucket**, куда выложен `vizium-space-main`.
   Codemagic подключается только к git-хостингам (GitFlic не поддерживается).
   Ветка по умолчанию — та, из которой собираем (например, `main`).
3. **Запись приложения в App Store Connect**: My Apps → `+` → New App,
   Bundle ID `ru.viziumspace.app`, имя VIZIUM.
4. **App Store Connect API key** с ролью App Manager:
   Users and Access → Integrations → App Store Connect API → `+`.
   Сохраните `.p8` (скачивается один раз), Issuer ID и Key ID.
5. **Аккаунт Codemagic** (бесплатный тариф даёт ограниченное число минут macOS).

## Если нет Apple Developer аккаунта

- **Проверка сборки без Apple-аккаунта**: workflow `ios-simulator` в `codemagic.yaml`
  собирает приложение под симулятор без подписи. Apple Developer Program не нужна,
  нужен только бесплатный аккаунт Codemagic. Сборка доказывает, что Xcode-проект
  компилируется, но `.app` для симулятора нельзя установить на iPhone.
- **Установка на свой iPhone без $99**: нужен Mac с Xcode и бесплатный Apple ID —
  сборка живёт 7 дней и только на одном устройстве (Codemagic для этого не подходит).
  Вариант — аренда Mac в облаке (MacinCloud, AWS EC2 Mac).
- **App Store и TestFlight**: только с платным Apple Developer Program (99 $/год).
  Оформление — developer.apple.com/programs/enroll; оплата из РФ может быть затруднена
  (нужна карта, принимающая международные платежи).
- **Бесплатная альтернатива прямо сейчас**: PWA. Открыть сайт vizium-space.ru в Safari →
  «Поделиться» → «На экран „Домой“». Работает без сборки и Apple-аккаунта,
  но не попадает в App Store.

## Настройка Codemagic

1. Добавьте приложение: Codemagic → Add application → выберите репозиторий и ветку.
2. Team settings → Integrations → Developer Portal → Connect:
   имя интеграции `vizium_app_store_connect`, Issuer ID, Key ID, файл `.p8`.
3. App settings → Environment variables → создайте группу `vizium_web_env`:
   - `VITE_SUPABASE_URL` = `https://api.vizium-space.ru`
   - `VITE_SUPABASE_ANON_KEY` = anon key проекта (тот же, что у веб-сборки;
     значение лежит в локальном `vizium-space-main/.env.local`)
   Группу нужно именно создать в разделе **Environment variables** и добавить в неё
   обе переменные — без них `vite.config.ts` падает с
   `Supabase configuration is missing`, и сборка останавливается на шаге
   `Build web app`. Обе переменные нужны и для `ios-simulator`, и для `ios-testflight`.
4. В репозитории уже лежит `codemagic.yaml` с workflow `ios-testflight`:
   `npm ci` → `npm run build` → `npx cap sync ios` → `xcode-project use-profiles` →
   `xcode-project build-ipa` → загрузка в TestFlight.
5. Запустите сборку вручную (Start new build → `ios-testflight`).
   После успешной загрузки билд появится в App Store Connect → TestFlight.

## Что проверить на iPhone после первой сборки

- Верхняя панель и панель проекта под строкой состояния (safe area через
  `viewport-fit=cover` и `env(safe-area-inset-*)`).
- Запись голосовых: iOS спросит доступ к микрофону
  (`NSMicrophoneUsageDescription` в `ios/App/App/Info.plist`).
- Выбор фото/файлов: `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`.
- Сеть: `CapacitorHttp` включён в `capacitor.config.ts`, CORS не мешает.

## Локальная сборка на Mac (альтернатива)

```bash
npm ci
npm run ios:sync      # build + cap sync ios
npm run ios:open      # открыть ios/App/App.xcodeproj в Xcode
```

В Xcode: Signing & Capabilities → выбрать Team, затем Run на подключённом iPhone.

## Версия и номер сборки

`MARKETING_VERSION` = 1.0, `CURRENT_PROJECT_VERSION` = 1 заданы в
`ios/App/App.xcodeproj/project.pbxproj`. Перед повторной загрузкой в TestFlight
номер сборки (`CURRENT_PROJECT_VERSION`) нужно увеличивать.
