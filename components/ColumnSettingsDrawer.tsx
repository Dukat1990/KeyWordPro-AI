import React, { useEffect } from 'react';
import { X, Columns3, Lock, Check, AlertTriangle, Sparkles, BarChart2, Info } from 'lucide-react';
import { VisibleColumns } from '../types';

interface ColumnSettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  visibleColumns: VisibleColumns;
  onChangeColumns: (columns: VisibleColumns) => void;
}

export const ColumnSettingsDrawer: React.FC<ColumnSettingsDrawerProps> = ({
  isOpen,
  onClose,
  visibleColumns,
  onChangeColumns,
}) => {
  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggleFrequency = () => {
    onChangeColumns({
      ...visibleColumns,
      frequency: !visibleColumns.frequency,
    });
  };

  const toggleExactFrequency = () => {
    onChangeColumns({
      ...visibleColumns,
      exactFrequency: !visibleColumns.exactFrequency,
    });
  };

  const toggleSerpIntent = () => {
    onChangeColumns({
      ...visibleColumns,
      serpIntent: !visibleColumns.serpIntent,
    });
  };

  const toggleDuplicateGroups = () => {
    onChangeColumns({
      ...visibleColumns,
      duplicateGroups: !visibleColumns.duplicateGroups,
    });
  };

  const toggleNegativeMatches = () => {
    onChangeColumns({
      ...visibleColumns,
      negativeMatches: visibleColumns.negativeMatches === false ? true : false,
    });
  };

  const handleSelectAll = () => {
    onChangeColumns({
      phrase: true,
      frequency: true,
      exactFrequency: true,
      serpIntent: true,
      duplicateGroups: true,
      negativeMatches: true,
    });
  };

  const areBothFrequenciesDisabled = !visibleColumns.frequency && !visibleColumns.exactFrequency;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] transition-opacity duration-300 animate-in fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over panel */}
      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-sm sm:max-w-md bg-white shadow-2xl border-l border-slate-200 flex flex-col transform transition-transform duration-300 ease-out animate-in slide-in-from-right">
          
          {/* Header */}
          <div className="px-6 py-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shadow-2xs">
                <Columns3 size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  Настройка столбцов
                </h3>
                <p className="text-xs text-slate-400 font-medium">
                  Отображение и сбор данных
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-white border border-transparent hover:border-slate-200 transition-all cursor-pointer shadow-2xs"
              title="Закрыть (Esc)"
            >
              <X size={18} />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            
            <div className="text-xs text-slate-500 font-medium leading-relaxed">
              Отметьте галочками столбцы, которые должны отображаться в таблице. Выключенные столбцы также исключаются из сбора в Wordstat, экономя лимиты API.
            </div>

            {/* List of Columns */}
            <div className="space-y-3">
              
              {/* 1. Фраза (Always enabled) */}
              <div 
                className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-start gap-3.5 select-none"
                title="Столбец «Фраза» обязателен для отображения ключевых слов и не может быть отключен"
              >
                <div className="pt-0.5">
                  <div className="w-5 h-5 rounded-md bg-blue-600 text-white flex items-center justify-center opacity-80 cursor-not-allowed">
                    <Check size={14} strokeWidth={3} />
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-800 uppercase tracking-wide">
                      Фраза
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[9px] font-black uppercase tracking-wider">
                      <Lock size={10} /> Обязательный
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-normal">
                    Основной текст поискового запроса / фразы. Отключить нельзя.
                  </p>
                </div>
              </div>

              {/* 2. Частотность */}
              <label 
                className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 cursor-pointer select-none group ${
                  visibleColumns.frequency 
                    ? 'border-blue-200 bg-blue-50/30 shadow-xs hover:border-blue-300' 
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                }`}
              >
                <div className="pt-0.5">
                  <input
                    type="checkbox"
                    checked={visibleColumns.frequency}
                    onChange={toggleFrequency}
                    className="w-5 h-5 rounded-md text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer transition-all"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-black uppercase tracking-wide transition-colors ${
                      visibleColumns.frequency ? 'text-blue-900' : 'text-slate-700'
                    }`}>
                      Частотность
                    </span>
                    {visibleColumns.frequency ? (
                      <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[9px] font-black uppercase tracking-wider">
                        Активен
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[9px] font-black uppercase tracking-wider">
                        Скрыт
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-normal">
                    Базовая частотность запроса за 30 дней без операторов в Яндекс Wordstat.
                  </p>
                  {!visibleColumns.frequency && (
                    <p className="text-[10px] text-amber-600 font-bold mt-1.5 flex items-center gap-1">
                      <Info size={11} /> Не будет запрашиваться при обновлении (экономит 1 запрос на фразу)
                    </p>
                  )}
                </div>
              </label>

              {/* 3. Точная частотность */}
              <label 
                className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 cursor-pointer select-none group ${
                  visibleColumns.exactFrequency 
                    ? 'border-blue-200 bg-blue-50/30 shadow-xs hover:border-blue-300' 
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                }`}
              >
                <div className="pt-0.5">
                  <input
                    type="checkbox"
                    checked={visibleColumns.exactFrequency}
                    onChange={toggleExactFrequency}
                    className="w-5 h-5 rounded-md text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer transition-all"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-black uppercase tracking-wide transition-colors ${
                      visibleColumns.exactFrequency ? 'text-blue-900' : 'text-slate-700'
                    }`}>
                      Точная частотность
                    </span>
                    {visibleColumns.exactFrequency ? (
                      <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[9px] font-black uppercase tracking-wider">
                        Активен
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[9px] font-black uppercase tracking-wider">
                        Скрыт
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-normal">
                    Точная частотность фразы в кавычках (&quot;фраза&quot;) за 30 дней в Wordstat.
                  </p>
                  {!visibleColumns.exactFrequency && (
                    <p className="text-[10px] text-amber-600 font-bold mt-1.5 flex items-center gap-1">
                      <Info size={11} /> Не будет запрашиваться при обновлении (экономит 1 запрос на фразу)
                    </p>
                  )}
                </div>
              </label>

              {/* 4. Интент Google [?] */}
              <label 
                className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 cursor-pointer select-none group ${
                  visibleColumns.serpIntent 
                    ? 'border-indigo-200 bg-indigo-50/30 shadow-xs hover:border-indigo-300' 
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                }`}
              >
                <div className="pt-0.5">
                  <input
                    type="checkbox"
                    checked={visibleColumns.serpIntent}
                    onChange={toggleSerpIntent}
                    className="w-5 h-5 rounded-md text-indigo-600 border-slate-300 focus:ring-indigo-500 cursor-pointer transition-all"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-black uppercase tracking-wide transition-colors ${
                      visibleColumns.serpIntent ? 'text-indigo-950' : 'text-slate-700'
                    }`}>
                      Интент Google [?]
                    </span>
                    {visibleColumns.serpIntent ? (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[9px] font-black uppercase tracking-wider">
                        Активен
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[9px] font-black uppercase tracking-wider">
                        Скрыт
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-normal">
                    Столбец с иконкой вопросика [?], при наведении на которую открывается всплывающее окно с Google выдачей, AI Overview и вероятностями намерений.
                  </p>
                </div>
              </label>

              {/* 5. В других группах */}
              <label 
                className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 cursor-pointer select-none group ${
                  visibleColumns.duplicateGroups 
                    ? 'border-amber-200 bg-amber-50/30 shadow-xs hover:border-amber-300' 
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                }`}
              >
                <div className="pt-0.5">
                  <input
                    type="checkbox"
                    checked={visibleColumns.duplicateGroups}
                    onChange={toggleDuplicateGroups}
                    className="w-5 h-5 rounded-md text-amber-600 border-slate-300 focus:ring-amber-500 cursor-pointer transition-all"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-black uppercase tracking-wide transition-colors ${
                      visibleColumns.duplicateGroups ? 'text-amber-950' : 'text-slate-700'
                    }`}>
                      В других группах
                    </span>
                    {visibleColumns.duplicateGroups ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-black uppercase tracking-wider">
                        Активен
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[9px] font-black uppercase tracking-wider">
                        Скрыт
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-normal">
                    Показывает названия других групп проекта, в которых содержится точно такая же фраза. Если фраза нигде больше не повторяется, поле остается пустым.
                  </p>
                </div>
              </label>

              {/* 6. В минус-словах */}
              <label 
                className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 cursor-pointer select-none group ${
                  visibleColumns.negativeMatches !== false
                    ? 'border-rose-200 bg-rose-50/30 shadow-xs hover:border-rose-300' 
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                }`}
              >
                <div className="pt-0.5">
                  <input
                    type="checkbox"
                    checked={visibleColumns.negativeMatches !== false}
                    onChange={toggleNegativeMatches}
                    className="w-5 h-5 rounded-md text-rose-600 border-slate-300 focus:ring-rose-500 cursor-pointer transition-all"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-black uppercase tracking-wide transition-colors ${
                      visibleColumns.negativeMatches !== false ? 'text-rose-950' : 'text-slate-700'
                    }`}>
                      В минус-словах
                    </span>
                    {visibleColumns.negativeMatches !== false ? (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[9px] font-black uppercase tracking-wider">
                        Активен
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 text-[9px] font-black uppercase tracking-wider">
                        Скрыт
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-normal">
                    Отображает минус-слова и группы минус-слов, из-за которых фраза подсвечена красным цветом. Если фраза не содержит минус-слов, поле пустое.
                  </p>
                </div>
              </label>
            </div>

            {/* Warning if both frequency columns are turned off */}
            {areBothFrequenciesDisabled && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 animate-in fade-in">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong className="font-bold">Оба столбца частотности отключены:</strong> кнопка <span className="font-bold">«Обновить частотности»</span> в нижней панели деактивирована. Включите хотя бы один столбец, чтобы собирать данные.
                </div>
              </div>
            )}

            {/* Hint regarding quota savings */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-slate-600 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-slate-800 text-[11px]">
                <Sparkles size={13} className="text-blue-500" />
                <span>Умная экономия токенов</span>
              </div>
              <p className="text-[10px] text-slate-500 leading-normal">
                При сборе данных Wordstat делает запросы только к тем типам частотностей, чьи столбцы сейчас активны. Вы можете включить только точную или только общую частотность.
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleSelectAll}
              className="text-[10px] font-black uppercase tracking-wider text-slate-500 hover:text-blue-600 transition-colors cursor-pointer"
            >
              Включить все
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-blue-100 transition-all cursor-pointer active:scale-95"
            >
              Готово
            </button>
          </div>

        </div>
      </div>
    </div>
  );
};
