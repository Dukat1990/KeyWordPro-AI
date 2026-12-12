import React from 'react';
import {
  Loader2,
  Square,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Clock,
  Key,
  Settings,
  X,
} from 'lucide-react';

export interface WordstatHaltedReport {
  reason: 'quota_exhausted' | 'error';
  title: string;
  message: string;
  accountName: string;
  stoppedPhraseIndex: number; // 0-based
  totalPhrases: number;
  stoppedPhraseText: string;
  stoppedStep: string;
  processedCount: number;
  nextResetLabel?: string;
}

interface WordstatProgressModalProps {
  isOpen: boolean;
  totalPhrases: number;
  currentPhraseIndex: number; // 0-based
  currentPhraseText: string;
  currentStepDescription: string; // e.g. "Запрос 1/2: общая частотность"
  regionName: string;
  onStop: () => void;
  error?: string | null;
  percent?: number;
  requestsPerPhrase?: number;
  activeAccountName?: string;
  activeAccountPosition?: string; // e.g. "1 / 4"
  activeAccountQuotaLabel?: string; // e.g. "ост. 59/100" or "∞"
  haltedReport?: WordstatHaltedReport | null;
  onCloseHalted?: () => void;
  onOpenSettings?: () => void;
}

export const WordstatProgressModal: React.FC<WordstatProgressModalProps> = ({
  isOpen,
  totalPhrases,
  currentPhraseIndex,
  currentPhraseText,
  currentStepDescription,
  regionName,
  onStop,
  error,
  percent: propPercent,
  requestsPerPhrase = 2,
  activeAccountName,
  activeAccountPosition,
  activeAccountQuotaLabel,
  haltedReport,
  onCloseHalted,
  onOpenSettings,
}) => {
  if (!isOpen) return null;

  if (haltedReport) {
    const isQuota = haltedReport.reason === 'quota_exhausted';
    const stoppedHumanIndex = Math.min(
      haltedReport.totalPhrases,
      haltedReport.stoppedPhraseIndex + 1
    );

    return (
      <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[150] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col">
          <div
            className={`h-1.5 w-full ${
              isQuota
                ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                : 'bg-gradient-to-r from-red-500 to-rose-600'
            }`}
          />

          <div className="p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
                    isQuota
                      ? 'bg-amber-50 text-amber-600 border-amber-200'
                      : 'bg-red-50 text-red-600 border-red-200'
                  }`}
                >
                  {isQuota ? <AlertTriangle size={24} /> : <AlertCircle size={24} />}
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    {haltedReport.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {haltedReport.message}
                  </p>
                </div>
              </div>
              {onCloseHalted && (
                <button
                  type="button"
                  onClick={onCloseHalted}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Закрыть"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {/* Exact stop location details */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Где остановился сбор:
              </div>

              <div className="grid grid-cols-[120px_1fr] gap-y-2 gap-x-3 items-baseline">
                <span className="text-slate-500 font-medium">Фраза:</span>
                <span className="font-bold text-slate-900 break-words">
                  №{stoppedHumanIndex} из {haltedReport.totalPhrases} — «{haltedReport.stoppedPhraseText}»
                </span>

                <span className="text-slate-500 font-medium">Этап:</span>
                <span className="font-semibold text-slate-800">{haltedReport.stoppedStep}</span>

                <span className="text-slate-500 font-medium">Аккаунт API:</span>
                <span className="font-semibold text-slate-800">{haltedReport.accountName}</span>

                <span className="text-slate-500 font-medium">Уже сохранено:</span>
                <span className="font-bold text-emerald-700">
                  {haltedReport.processedCount} из {haltedReport.totalPhrases} фраз
                </span>
              </div>
            </div>

            {haltedReport.nextResetLabel && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                Лимиты на текущих ключах обнулятся в{' '}
                <strong>{haltedReport.nextResetLabel}</strong>. Вы можете дождаться сброса или добавить/включить дополнительные ключи в настройках API.
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseHalted?.();
                    onOpenSettings();
                  }}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Settings size={14} />
                  <span>Настройки API</span>
                </button>
              )}
              {onCloseHalted && (
                <button
                  type="button"
                  onClick={onCloseHalted}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                >
                  Закрыть
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentCount = totalPhrases > 0 ? Math.min(currentPhraseIndex + 1, totalPhrases) : 0;

  const percent =
    typeof propPercent === 'number'
      ? Math.min(100, Math.max(0, propPercent))
      : totalPhrases > 0
      ? Math.min(100, Math.round(((currentPhraseIndex + 0.5) / totalPhrases) * 100))
      : 0;

  const remainingPhrases = Math.max(0, totalPhrases - (currentPhraseIndex + 1));
  const estSecondsRemaining = remainingPhrases * (requestsPerPhrase * 1.1);
  const estMinutesRemaining = Math.max(1, Math.ceil(estSecondsRemaining / 60));

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[150] flex items-center justify-center p-4 select-none">
      <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col">
        {/* Top visual accent */}
        <div className="h-1.5 bg-gradient-to-r from-amber-500 via-blue-600 to-indigo-600 w-full" />

        <div className="p-6 text-center space-y-5">
          {/* Animated Spinner Icon */}
          <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
            <div className="absolute inset-0 rounded-2xl bg-blue-50 animate-ping opacity-25" />
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shadow-inner">
              <Loader2 className="animate-spin text-blue-600" size={32} />
            </div>
          </div>

          <div className="space-y-1">
            <h3 className="text-base font-black text-slate-900 tracking-tight">
              Идёт сбор частотностей
            </h3>
            <p className="text-xs text-slate-500">
              Данные Яндекс Wordstat за последние 30 дней ({regionName || 'Все регионы'})
            </p>
          </div>

          {/* Progress Bar & Counter */}
          <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-100">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
              <span>Прогресс: {percent}%</span>
              <span className="font-mono text-blue-600">
                {currentCount} из {totalPhrases} фраз
              </span>
            </div>

            <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
              <div
                className="bg-blue-600 h-full rounded-full transition-all duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>

            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400 font-medium">
              <span className="flex items-center gap-1">
                <BarChart3 size={12} className="text-amber-500" />{' '}
                {requestsPerPhrase === 1 ? '1 запрос на фразу' : '2 запроса на фразу'}
              </span>
              {remainingPhrases > 0 && (
                <span className="flex items-center gap-1">
                  <Clock size={12} /> ~{estMinutesRemaining} мин. осталось
                </span>
              )}
            </div>
          </div>

          {/* Current Processing Item */}
          <div className="text-left bg-blue-50/50 border border-blue-100 rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-black uppercase tracking-wider text-blue-600">
                Текущий запрос:
              </div>
              {activeAccountName && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10px] font-bold text-slate-700 tabular-nums">
                  <Key size={10} className="text-amber-500" />
                  <span>
                    {activeAccountName}
                    {activeAccountPosition ? ` (${activeAccountPosition})` : ''}
                    {activeAccountQuotaLabel ? ` · ${activeAccountQuotaLabel}` : ''}
                  </span>
                </span>
              )}
            </div>
            <div className="text-xs font-bold text-slate-900 truncate" title={currentPhraseText}>
              «{currentPhraseText || '...'}»
            </div>
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
              <span>{currentStepDescription || 'Подготовка запроса...'}</span>
            </div>
          </div>

          {/* Error display if any */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium text-left flex items-start gap-2">
              <AlertCircle size={16} className="text-red-500 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Stop Button */}
          <div className="pt-2">
            <button
              type="button"
              onClick={onStop}
              className="w-full py-3 px-4 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 hover:border-red-300 rounded-2xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 shadow-xs"
            >
              <Square size={14} className="fill-red-600" />
              <span>Остановить</span>
            </button>
            <p className="text-[10px] text-slate-400 mt-2 text-center">
              При остановке уже собранные частотности сохранятся
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
