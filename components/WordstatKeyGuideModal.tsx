import React, { useState, useEffect } from 'react';
import {
  X,
  HelpCircle,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Info,
  Maximize2,
} from 'lucide-react';

interface GuideImageItem {
  src: string;
  caption: string;
}

const ALL_GUIDE_IMAGES: GuideImageItem[] = [
  { src: '/assets/api_guide/step_01.png', caption: 'Шаг 1. Главная страница Yandex AI Studio — нажмите «Начать работу» или «Платформа»' },
  { src: '/assets/api_guide/step_02.png', caption: 'Шаг 2. Личный кабинет AI Studio — кнопка «Создать API-ключ» в правом верхнем углу' },
  { src: '/assets/api_guide/step_03.png', caption: 'Шаг 2. Выбор срока действия ключа (рекомендуется «Бессрочно») и кнопка «Создать»' },
  { src: '/assets/api_guide/step_04.png', caption: 'Шаг 2. Скопируйте секретный ключ сразу — после закрытия окна он скроется' },
  { src: '/assets/api_guide/step_05.png', caption: 'Шаг 2. Вставьте скопированный API-ключ в левое поле в программе' },
  { src: '/assets/api_guide/step_06.png', caption: 'Шаг 3. Yandex Cloud Console — проверьте аккаунт (слева снизу) и скопируйте ID каталога b1g... (сверху)' },
  { src: '/assets/api_guide/step_07.png', caption: 'Шаг 4. Нажмите «Платёжный аккаунт не привязан» в правом верхнем углу консоли' },
  { src: '/assets/api_guide/step_10.png', caption: 'Шаг 4 (Россия · Физ. лицо). Укажите телефон и способ оплаты' },
  { src: '/assets/api_guide/step_11.png', caption: 'Шаг 4 (Россия · Юр. лицо / ИП). Укажите ИНН, телефон и способ оплаты' },
  { src: '/assets/api_guide/step_08.png', caption: 'Шаг 4 (Беларусь · Юр. лицо / ИП). Заполните УНП, название и адреса' },
  { src: '/assets/api_guide/step_09.png', caption: 'Шаг 4 (Беларусь · Юр. лицо / ИП). Укажите телефон и выберите способ оплаты' },
  { src: '/assets/api_guide/step_12.png', caption: 'Шаг 4 (Казахстан · Физ. лицо). Добавьте телефон и выберите способ оплаты' },
  { src: '/assets/api_guide/step_13.png', caption: 'Шаг 4 (Казахстан · Юр. лицо / ИП). Заполните БИН/ИИН, название, город, КБе и юр. адрес' },
  { src: '/assets/api_guide/step_14.png', caption: 'Шаг 4 (Казахстан · Юр. лицо / ИП). Заполните почтовый адрес, ИИК, БИК, телефон и способ оплаты' },
  { src: '/assets/api_guide/step_15.png', caption: 'Шаг 5. Нажмите «Проверить» в программе — при успехе появится зелёное подтверждение' },
];

interface WordstatKeyGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const WordstatKeyGuideModal: React.FC<WordstatKeyGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [country, setCountry] = useState<'ru' | 'by' | 'kz'>('ru');
  const [ruType, setRuType] = useState<'individual' | 'company'>('individual');
  const [kzType, setKzType] = useState<'individual' | 'company'>('individual');
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [isZoomedIn, setIsZoomedIn] = useState(false);

  const lightboxIndex = lightboxSrc
    ? ALL_GUIDE_IMAGES.findIndex((img) => img.src === lightboxSrc)
    : -1;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (lightboxSrc) {
          setLightboxSrc(null);
          setIsZoomedIn(false);
        } else {
          onClose();
        }
      } else if (lightboxSrc && e.key === 'ArrowRight') {
        e.preventDefault();
        const nextIdx = (lightboxIndex + 1) % ALL_GUIDE_IMAGES.length;
        setLightboxSrc(ALL_GUIDE_IMAGES[nextIdx].src);
        setIsZoomedIn(false);
      } else if (lightboxSrc && e.key === 'ArrowLeft') {
        e.preventDefault();
        const prevIdx = (lightboxIndex - 1 + ALL_GUIDE_IMAGES.length) % ALL_GUIDE_IMAGES.length;
        setLightboxSrc(ALL_GUIDE_IMAGES[prevIdx].src);
        setIsZoomedIn(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, lightboxSrc, lightboxIndex, onClose]);

  if (!isOpen) return null;

  const openImage = (src: string) => {
    setLightboxSrc(src);
    setIsZoomedIn(false);
  };

  const renderScreenshot = (src: string, alt: string, compact = false) => (
    <button
      type="button"
      onClick={() => openImage(src)}
      className={`group relative block w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xs hover:border-blue-400 hover:shadow-md transition-all cursor-zoom-in text-left ${
        compact ? 'max-w-md' : ''
      }`}
      title="Нажмите, чтобы увеличить скриншот"
    >
      <img
        src={src}
        alt={alt}
        className="w-full h-auto max-h-[300px] object-contain bg-white"
        loading="lazy"
      />
      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/15 transition-colors flex items-end justify-end p-2.5">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold shadow-md opacity-85 group-hover:opacity-100 transition-opacity">
          <Maximize2 size={12} />
          <span>Увеличить</span>
        </span>
      </div>
    </button>
  );

  const currentLightboxItem = lightboxIndex >= 0 ? ALL_GUIDE_IMAGES[lightboxIndex] : null;

  return (
    <>
      <div
        className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Sticky Header */}
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200/80">
                <HelpCircle size={17} />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  Инструкция: как получить и активировать API-ключ Wordstat
                </h4>
                <p className="text-[11px] text-slate-500">
                  Нажмите на любой скриншот, чтобы увеличить и рассмотреть детали
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Закрыть"
            >
              <X size={18} />
            </button>
          </div>

          {/* Scrollable Guide Content */}
          <div className="p-6 space-y-6 overflow-y-auto flex-1 text-xs text-slate-700 leading-relaxed">
            {/* Overview notice */}
            <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 flex items-start gap-2.5 text-[11px] text-slate-700">
              <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <div>
                Чтобы сбор частотностей заработал, нужно получить <strong>два параметра</strong>:
                <strong> API-ключ</strong> (в Yandex AI Studio) и <strong>ID каталога / folderId</strong> (в Yandex Cloud),
                а также обязательно <strong>привязать платёжный аккаунт</strong> — без него ключ не активируется.
              </div>
            </div>

            {/* Step 1 */}
            <section className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <h5 className="text-sm font-black text-slate-900">
                  Войдите в Yandex AI Studio и откройте кабинет
                </h5>
              </div>
              <p>
                Зарегистрируйтесь или войдите в свой Яндекс-аккаунт и перейдите на сайт{' '}
                <a
                  href="https://aistudio.yandex.ru/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-700 underline"
                >
                  <span>aistudio.yandex.ru</span>
                  <ExternalLink size={11} />
                </a>
                . Нажмите кнопку <strong>«Начать работу»</strong> (или <strong>«Платформа»</strong> в правом верхнем углу), чтобы попасть в личный кабинет.
              </p>
              {renderScreenshot('/assets/api_guide/step_01.png', 'Вход в Yandex AI Studio')}
            </section>

            {/* Step 2 */}
            <section className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                  2
                </span>
                <h5 className="text-sm font-black text-slate-900">
                  Создайте и скопируйте API-ключ
                </h5>
              </div>

              <p>
                1) В правом верхнем углу кабинета AI Studio нажмите кнопку <strong>«Создать API-ключ»</strong>.
              </p>
              {renderScreenshot('/assets/api_guide/step_02.png', 'Кнопка Создать API-ключ')}

              <p>
                2) В открывшемся окне выберите срок действия — удобнее всего <strong>«Бессрочно»</strong> (либо 30, 60 или 90 дней) и нажмите <strong>«Создать»</strong>.
              </p>
              {renderScreenshot('/assets/api_guide/step_03.png', 'Выбор срока действия и создание ключа', true)}

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-start gap-2">
                <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Важно:</strong> сразу нажмите кнопку <strong>«Скопировать»</strong>! После закрытия этого окна секретный ключ больше нельзя будет увидеть повторно.
                </span>
              </div>
              {renderScreenshot('/assets/api_guide/step_04.png', 'Копирование секретного ключа', true)}

              <p>
                3) Вставьте скопированный ключ в нашей программе в <strong>левое поле</strong> («API-ключ»).
              </p>
              {renderScreenshot('/assets/api_guide/step_05.png', 'Вставка ключа в левое поле программы')}
            </section>

            {/* Step 3 */}
            <section className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                  3
                </span>
                <h5 className="text-sm font-black text-slate-900">
                  Скопируйте ID каталога (folderId)
                </h5>
              </div>
              <p>
                Откройте панель управления{' '}
                <a
                  href="https://console.yandex.cloud/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-700 underline"
                >
                  <span>console.yandex.cloud</span>
                  <ExternalLink size={11} />
                </a>
                . Обязательно проверьте по иконке профиля в левом нижнем углу, что открыт <strong>тот же самый аккаунт Яндекс</strong>, что и в AI Studio.
              </p>
              <p>
                В верхней строке рядом с названием каталога (например, <code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">default</code>) скопируйте идентификатор каталога, который начинается на <code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">b1g...</code>, и вставьте его в программе в <strong>правое поле</strong> (<code className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px]">folderId</code>).
              </p>
              {renderScreenshot('/assets/api_guide/step_06.png', 'ID каталога и проверка аккаунта в Yandex Cloud Console')}
            </section>

            {/* Step 4 with Country Selector */}
            <section className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                  4
                </span>
                <h5 className="text-sm font-black text-slate-900">
                  Привяжите платёжный аккаунт (без этого API не работает)
                </h5>
              </div>
              <p>
                Даже для бесплатных запросов аккаунт нужно активировать через платёжный профиль — иначе Яндекс заблокирует запросы.
                В правом верхнем углу консоли нажмите <strong>«Платёжный аккаунт не привязан»</strong>.
              </p>
              {renderScreenshot('/assets/api_guide/step_07.png', 'Кнопка Платёжный аккаунт не привязан', true)}

              {/* Country Tabs */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">
                    Выберите вашу страну, чтобы увидеть нужную форму:
                  </span>
                  <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setCountry('ru')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        country === 'ru'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Россия
                    </button>
                    <button
                      type="button"
                      onClick={() => setCountry('by')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        country === 'by'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Беларусь
                    </button>
                    <button
                      type="button"
                      onClick={() => setCountry('kz')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        country === 'kz'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Казахстан
                    </button>
                  </div>
                </div>

                {country === 'ru' && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-500">Тип аккаунта:</span>
                      <button
                        type="button"
                        onClick={() => setRuType('individual')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          ruType === 'individual'
                            ? 'bg-white border-blue-500 text-blue-700 shadow-2xs'
                            : 'bg-transparent border-slate-200 text-slate-600 hover:bg-white'
                        }`}
                      >
                        Физическое лицо
                      </button>
                      <button
                        type="button"
                        onClick={() => setRuType('company')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          ruType === 'company'
                            ? 'bg-white border-blue-500 text-blue-700 shadow-2xs'
                            : 'bg-transparent border-slate-200 text-slate-600 hover:bg-white'
                        }`}
                      >
                        Юр. лицо или ИП
                      </button>
                    </div>

                    {ruType === 'individual' ? (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-slate-700">
                          Выберите <strong>«Физическое лицо»</strong>, страну <strong>«Россия · RUB»</strong>, добавьте номер телефона и выберите удобный способ оплаты — <strong>«Привязать карту»</strong> (рекомендуется) или <strong>«Пополнение вручную»</strong>.
                        </p>
                        {renderScreenshot('/assets/api_guide/step_10.png', 'Создание платёжного аккаунта: Россия, физ. лицо', true)}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-slate-700">
                          Выберите <strong>«Юр. лицо или ИП»</strong>, страну <strong>«Россия · RUB»</strong>, укажите <strong>ИНН</strong>, добавьте телефон и выберите способ оплаты — <strong>«Привязать карту»</strong> или <strong>«Банковский перевод»</strong>.
                        </p>
                        {renderScreenshot('/assets/api_guide/step_11.png', 'Создание платёжного аккаунта: Россия, юр. лицо или ИП', true)}
                      </div>
                    )}
                  </div>
                )}

                {country === 'by' && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] text-slate-700">
                      Для резидентов Беларуси создание платёжного аккаунта доступно для <strong>Юр. лица или ИП</strong>. Выберите страну <strong>«Беларусь · RUB»</strong> и заполните поля:
                    </p>
                    <ul className="list-disc pl-5 text-[11px] text-slate-700 space-y-0.5">
                      <li><strong>УНП</strong> (в поле ИНН);</li>
                      <li><strong>Краткое название организации</strong> (ООО, ИП и т.д.);</li>
                      <li><strong>Фактический адрес</strong> и <strong>Юридический адрес</strong>;</li>
                      <li><strong>Номер телефона</strong>;</li>
                      <li><strong>Способ оплаты:</strong> «Привязать карту» или «Банковский перевод».</li>
                    </ul>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {renderScreenshot('/assets/api_guide/step_08.png', 'Беларусь: реквизиты организации и адреса')}
                      {renderScreenshot('/assets/api_guide/step_09.png', 'Беларусь: телефон и способ оплаты')}
                    </div>
                  </div>
                )}

                {country === 'kz' && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-500">Тип аккаунта:</span>
                      <button
                        type="button"
                        onClick={() => setKzType('individual')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          kzType === 'individual'
                            ? 'bg-white border-blue-500 text-blue-700 shadow-2xs'
                            : 'bg-transparent border-slate-200 text-slate-600 hover:bg-white'
                        }`}
                      >
                        Физическое лицо
                      </button>
                      <button
                        type="button"
                        onClick={() => setKzType('company')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          kzType === 'company'
                            ? 'bg-white border-blue-500 text-blue-700 shadow-2xs'
                            : 'bg-transparent border-slate-200 text-slate-600 hover:bg-white'
                        }`}
                      >
                        Юр. лицо или ИП
                      </button>
                    </div>

                    {kzType === 'individual' ? (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-slate-700">
                          Выберите <strong>«Физическое лицо»</strong>, страну <strong>«Казахстан · KZT»</strong>, добавьте номер телефона и выберите способ оплаты — <strong>«Привязать карту»</strong> или <strong>«Пополнение вручную»</strong>.
                        </p>
                        {renderScreenshot('/assets/api_guide/step_12.png', 'Создание платёжного аккаунта: Казахстан, физ. лицо', true)}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-slate-700">
                          Выберите <strong>«Юр. лицо или ИП»</strong>, страну <strong>«Казахстан · KZT»</strong>, заполните реквизиты организации (БИН/ИИН, название, город, код бенефициара КБе, юридический и почтовый адреса, индекс, расчётный счёт ИИК, БИК, телефон) и выберите способ оплаты — <strong>«Привязать карту»</strong> или <strong>«Банковский перевод»</strong>.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          {renderScreenshot('/assets/api_guide/step_13.png', 'Казахстан (Юр. лицо): верхняя часть формы')}
                          {renderScreenshot('/assets/api_guide/step_14.png', 'Казахстан (Юр. лицо): адреса, ИИК, БИК и оплата')}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Step 5 */}
            <section className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                  5
                </span>
                <h5 className="text-sm font-black text-slate-900">
                  Проверьте подключение в программе
                </h5>
              </div>
              <p>
                После привязки платёжного аккаунта вернитесь в программу в окно настроек API и нажмите кнопку <strong>«Проверить»</strong>. Если всё прошло успешно, появится зелёное сообщение <strong>«Соединение успешно установлено!»</strong> — нажмите <strong>«Сохранить»</strong>.
              </p>
              {renderScreenshot('/assets/api_guide/step_15.png', 'Проверка подключения в программе')}
            </section>

            {/* Billing & Quota Note */}
            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 text-emerald-950 text-[11px] space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-xs text-emerald-900">
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                <span>Важно про оплату и бесплатные лимиты</span>
              </div>
              <p>
                • Привязка платёжного аккаунта <strong>бесплатная</strong> — деньги за само подключение не списываются.
              </p>
              <p>
                • Бесплатный парсинг даёт <strong>100 запросов в час</strong> на один аккаунт (счётчик обнуляется каждый час ровно в <strong>:00 минут</strong>). Если нужно больше запросов без ожидания — баланс платёжного аккаунта можно пополнить.
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Понятно, закрыть
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Lightbox for enlarging screenshots */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 bg-slate-950/90 backdrop-blur-sm z-[150] flex flex-col items-center justify-between p-4 select-none"
          onClick={() => {
            setLightboxSrc(null);
            setIsZoomedIn(false);
          }}
        >
          {/* Top toolbar */}
          <div
            className="w-full max-w-6xl flex items-center justify-between gap-3 text-white bg-slate-900/80 border border-slate-700/80 rounded-2xl px-4 py-2.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs font-bold text-slate-200 truncate">
              {currentLightboxItem?.caption || 'Просмотр скриншота'}
              {lightboxIndex >= 0 && (
                <span className="ml-2 text-slate-400 font-mono">
                  ({lightboxIndex + 1} / {ALL_GUIDE_IMAGES.length})
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsZoomedIn((z) => !z)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer transition-colors"
                title={isZoomedIn ? 'Уменьшить под экран' : 'Показать крупнее (100%)'}
              >
                {isZoomedIn ? <ZoomOut size={14} /> : <ZoomIn size={14} />}
                <span>{isZoomedIn ? 'По экрану' : 'Крупнее'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLightboxSrc(null);
                  setIsZoomedIn(false);
                }}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-600 text-slate-300 hover:text-white transition-colors cursor-pointer"
                title="Закрыть (Esc)"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Main Image Area */}
          <div className="relative flex-1 w-full flex items-center justify-center overflow-auto my-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const prevIdx =
                  (lightboxIndex - 1 + ALL_GUIDE_IMAGES.length) % ALL_GUIDE_IMAGES.length;
                setLightboxSrc(ALL_GUIDE_IMAGES[prevIdx].src);
                setIsZoomedIn(false);
              }}
              className="fixed left-5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow-xl cursor-pointer transition-all z-10"
              title="Предыдущий скриншот (←)"
            >
              <ChevronLeft size={20} />
            </button>

            <img
              src={lightboxSrc}
              alt={currentLightboxItem?.caption || 'Скриншот'}
              onClick={(e) => {
                e.stopPropagation();
                setIsZoomedIn((z) => !z);
              }}
              className={`rounded-xl shadow-2xl border border-slate-700/60 bg-white transition-all duration-200 ${
                isZoomedIn
                  ? 'max-w-none w-auto h-auto cursor-zoom-out'
                  : 'max-w-[90vw] max-h-[80vh] object-contain cursor-zoom-in'
              }`}
            />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const nextIdx = (lightboxIndex + 1) % ALL_GUIDE_IMAGES.length;
                setLightboxSrc(ALL_GUIDE_IMAGES[nextIdx].src);
                setIsZoomedIn(false);
              }}
              className="fixed right-5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow-xl cursor-pointer transition-all z-10"
              title="Следующий скриншот (→)"
            >
              <ChevronRight size={20} />
            </button>
          </div>

          <div className="text-[11px] text-slate-400">
            Нажмите на картинку для приближения, стрелки ← → для переключения или Esc для закрытия
          </div>
        </div>
      )}
    </>
  );
};
