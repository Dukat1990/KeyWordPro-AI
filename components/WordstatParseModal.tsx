import React, { useEffect, useState } from 'react';
import {
  X,
  Play,
  Key,
  Clock,
  AlertCircle,
  AlertTriangle,
  Settings,
  BarChart3,
} from 'lucide-react';
import {
  WordstatAccount,
  WordstatAccountHourlyUsage,
  getConfiguredWordstatAccounts,
  getAccountHourlyRemaining,
  getAccountHourlyUsed,
  getNextHourResetInfo,
  isAccountApiExhausted,
  normalizeHourlyLimit,
} from '../services/wordstatService';

interface WordstatParseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStart: () => void;
  onOpenApiSettings: () => void;
  accounts: WordstatAccount[];
  onUpdateAccounts: (updated: WordstatAccount[]) => void;
  hourlyUsageMap: Record<string, WordstatAccountHourlyUsage>;
  targetPhrasesCount: number;
  isSelectionMode: boolean;
  isBroadEnabled: boolean;
  isExactEnabled: boolean;
  regionName: string;
}

export const WordstatParseModal: React.FC<WordstatParseModalProps> = ({
  isOpen,
  onClose,
  onStart,
  onOpenApiSettings,
  accounts,
  onUpdateAccounts,
  hourlyUsageMap,
  targetPhrasesCount,
  isSelectionMode,
  isBroadEnabled,
  isExactEnabled,
  regionName,
}) => {
  const [limitInputs, setLimitInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    const initialMap: Record<string, string> = {};
    accounts.forEach((acc) => {
      initialMap[acc.id] = String(normalizeHourlyLimit(acc.hourlyLimit));
    });
    setLimitInputs(initialMap);
  }, [isOpen, accounts]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const configuredAccounts = getConfiguredWordstatAccounts(accounts);
  const activeAccounts = configuredAccounts.filter((acc) => acc.enabled);
  const requestsPerPhrase = (isBroadEnabled ? 1 : 0) + (isExactEnabled ? 1 : 0) || 1;
  const totalRequestsNeeded = targetPhrasesCount * requestsPerPhrase;
  const nextReset = getNextHourResetInfo();

  let hasUnlimitedActive = false;
  let finiteRemainingSum = 0;
  let availableAccountsCount = 0;

  for (const acc of activeAccounts) {
    const remaining = getAccountHourlyRemaining(acc, hourlyUsageMap);
    if (remaining === Infinity) {
      hasUnlimitedActive = true;
      availableAccountsCount++;
    } else if (remaining > 0) {
      finiteRemainingSum += remaining;
      availableAccountsCount++;
    }
  }

  const canStart = activeAccounts.length > 0 && availableAccountsCount > 0 && targetPhrasesCount > 0;
  const hasAnyLimitedConfigured = configuredAccounts.some((acc) => acc.hourlyLimitEnabled);
  const allConfiguredLimited =
    configuredAccounts.length > 0 && configuredAccounts.every((acc) => acc.hourlyLimitEnabled);

  const updateAccount = (accountId: string, patch: Partial<WordstatAccount>) => {
    const updated = accounts.map((acc) =>
      acc.id === accountId ? { ...acc, ...patch } : acc
    );
    onUpdateAccounts(updated);
  };

  const handleToggleAllLimits = (enable: boolean) => {
    const configuredIds = new Set(configuredAccounts.map((a) => a.id));
    const updated = accounts.map((acc) =>
      configuredIds.has(acc.id)
        ? {
            ...acc,
            hourlyLimitEnabled: enable,
            hourlyLimit: normalizeHourlyLimit(acc.hourlyLimit),
          }
        : acc
    );
    onUpdateAccounts(updated);
  };

  const handleLimitInputChange = (accountId: string, rawValue: string) => {
    const digitsOnly = rawValue.replace(/[^\d]/g, '');
    setLimitInputs((prev) => ({ ...prev, [accountId]: digitsOnly }));
    if (digitsOnly.length > 0) {
      const parsed = parseInt(digitsOnly, 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        updateAccount(accountId, { hourlyLimit: parsed });
      }
    }
  };

  const handleLimitInputBlur = (acc: WordstatAccount) => {
    const normalized = normalizeHourlyLimit(limitInputs[acc.id] ?? acc.hourlyLimit);
    setLimitInputs((prev) => ({ ...prev, [acc.id]: String(normalized) }));
    updateAccount(acc.id, { hourlyLimit: normalized });
  };

  const handleConfirmStart = () => {
    // Normalize any in-progress numeric fields before starting
    const normalized = accounts.map((acc) => ({
      ...acc,
      hourlyLimit: normalizeHourlyLimit(limitInputs[acc.id] ?? acc.hourlyLimit),
    }));
    onUpdateAccounts(normalized);
    onStart();
  };

  const modeLabel =
    isBroadEnabled && isExactEnabled
      ? 'Общая + Точная ("...")'
      : isExactEnabled
      ? 'Только Точная ("...")'
      : 'Только Общая';

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[120] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 border border-amber-500/20 flex items-center justify-center shrink-0">
              <BarChart3 size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900 leading-tight">
                Запуск парсинга частотностей
              </h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                <span>
                  {isSelectionMode ? 'Выделено фраз' : 'Фраз в списке'}:{' '}
                  <strong className="text-slate-800">{targetPhrasesCount.toLocaleString()}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>{modeLabel}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Всего запросов:{' '}
                  <strong className="text-slate-800">{totalRequestsNeeded.toLocaleString()}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>Регион: {regionName || 'Все регионы'}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            title="Закрыть (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Summary & Quick Controls Bar */}
        <div className="px-6 py-3 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 tabular-nums">
            <span className="flex items-center gap-1.5">
              <Key size={13} className="text-amber-500 shrink-0" />
              <span>
                Активных аккаунтов:{' '}
                <strong className="text-slate-900">
                  {activeAccounts.length} / {configuredAccounts.length}
                </strong>
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <Clock size={13} className="text-blue-600 shrink-0" />
              <span>
                Сброс счётчиков в <strong className="text-slate-900">{nextReset.resetTimeLabel}</strong>{' '}
                (через {nextReset.minutesLeft} мин.)
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {configuredAccounts.length > 0 && (
              <button
                type="button"
                onClick={() => handleToggleAllLimits(!allConfiguredLimited)}
                className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
              >
                {allConfiguredLimited ? 'Снять все ограничения' : 'Ограничить все аккаунты'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenApiSettings();
              }}
              className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Settings size={12} />
              <span>API-ключи</span>
            </button>
          </div>
        </div>

        {/* Scrollable Account Rows */}
        <div className="p-6 overflow-y-auto flex-1 space-y-3 bg-slate-50/40">
          {configuredAccounts.length === 0 ? (
            <div className="p-6 rounded-xl border border-slate-200 bg-white text-center space-y-2">
              <p className="text-xs font-bold text-slate-700">
                Нет настроенных API-аккаунтов Wordstat
              </p>
              <p className="text-[11px] text-slate-500">
                Добавьте хотя бы один API-ключ и folderId в настройках, чтобы запустить сбор частотностей.
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden divide-y divide-slate-100">
              {/* Table-like Header */}
              <div className="hidden sm:grid sm:grid-cols-[minmax(160px,1.1fr)_minmax(240px,1.5fr)_165px] gap-3 px-4 py-2.5 bg-slate-50/80 text-[11px] font-bold text-slate-500">
                <div>Аккаунт для парсинга</div>
                <div>Ограничение запросов в час</div>
                <div className="text-right">Осталось в этот час</div>
              </div>

              {configuredAccounts.map((acc, idx) => {
                const usedThisHour = getAccountHourlyUsed(acc.id, hourlyUsageMap);
                const apiExhausted = isAccountApiExhausted(acc.id, hourlyUsageMap);
                const effectiveLimit = normalizeHourlyLimit(acc.hourlyLimit);
                const remainingThisHour = apiExhausted
                  ? 0
                  : acc.hourlyLimitEnabled
                  ? Math.max(0, effectiveLimit - usedThisHour)
                  : Infinity;
                const inputVal = limitInputs[acc.id] ?? String(effectiveLimit);

                return (
                  <div
                    key={acc.id}
                    className={`px-4 py-3 grid grid-cols-1 sm:grid-cols-[minmax(160px,1.1fr)_minmax(240px,1.5fr)_165px] gap-3 items-center transition-colors ${
                      acc.enabled ? 'bg-white' : 'bg-slate-50/70 opacity-65'
                    }`}
                  >
                    {/* 1. Account active toggle + Name */}
                    <label className="flex items-center gap-2 min-w-0 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={acc.enabled}
                        onChange={(e) => updateAccount(acc.id, { enabled: e.target.checked })}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                      />
                      <span className="text-[11px] font-mono font-bold text-slate-400 shrink-0 tabular-nums">
                        #{idx + 1}
                      </span>
                      <span
                        className="text-xs font-bold text-slate-800 truncate"
                        title={acc.name}
                      >
                        {acc.name}
                      </span>
                      {acc.lastError && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold shrink-0"
                          title={acc.lastError}
                        >
                          <AlertCircle size={10} className="shrink-0" />
                          <span>Сбой API</span>
                        </span>
                      )}
                    </label>

                    {/* 2. Per-account hourly limit checkbox + number */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(acc.hourlyLimitEnabled)}
                          onChange={(e) =>
                            updateAccount(acc.id, {
                              hourlyLimitEnabled: e.target.checked,
                              hourlyLimit: normalizeHourlyLimit(acc.hourlyLimit),
                            })
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                        />
                        <span className="text-[11px] font-semibold text-slate-700">
                          Ограничивать в час
                        </span>
                      </label>

                      {acc.hourlyLimitEnabled ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={inputVal}
                            onChange={(e) => handleLimitInputChange(acc.id, e.target.value)}
                            onBlur={() => handleLimitInputBlur(acc)}
                            className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 text-right tabular-nums outline-none focus:border-blue-500 focus:bg-white"
                            title="Лимит запросов в час для этого аккаунта"
                          />
                          <span className="text-[11px] text-slate-500">запр./ч</span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">без ограничения</span>
                      )}
                    </div>

                    {/* 3. Remaining quota this hour */}
                    <div className="flex items-center justify-between sm:justify-end gap-2 tabular-nums">
                      <span className="text-[11px] text-slate-400 sm:hidden">Осталось в этот час:</span>
                      {apiExhausted ? (
                        <span className="text-xs font-bold text-amber-700">
                          0 (429 до {nextReset.resetTimeLabel})
                        </span>
                      ) : acc.hourlyLimitEnabled ? (
                        <div className="text-right">
                          <span
                            className={`text-xs font-mono font-bold ${
                              remainingThisHour === 0 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {remainingThisHour.toLocaleString()} / {effectiveLimit.toLocaleString()}
                          </span>
                          {usedThisHour > 0 && (
                            <span className="text-[10px] text-slate-400 ml-1.5">
                              (исп. {usedThisHour})
                            </span>
                          )}
                        </div>
                      ) : (
                        <span
                          className="text-base font-bold text-slate-800 leading-none"
                          title="Без ограничения в час"
                        >
                          ∞
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Contextual Notices */}
          {activeAccounts.length === 0 && configuredAccounts.length > 0 && (
            <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertCircle size={15} className="text-amber-600 shrink-0" />
              <span>Включите галочкой хотя бы один аккаунт для запуска парсинга.</span>
            </div>
          )}

          {activeAccounts.length > 0 && availableAccountsCount === 0 && (
            <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
              <AlertTriangle size={15} className="text-red-600 shrink-0 mt-0.5" />
              <span>
                На всех включённых аккаунтах лимит запросов на этот час исчерпан (сброс в{' '}
                <strong>{nextReset.resetTimeLabel}</strong>). Увеличьте лимит, снимите ограничение или
                включите другой аккаунт.
              </span>
            </div>
          )}

          {activeAccounts.some((acc) => Boolean(acc.lastError)) && (
            <div className="px-4 py-3 rounded-xl bg-red-50/70 border border-red-200 text-xs text-red-900 flex items-start gap-2">
              <AlertCircle size={15} className="text-red-600 shrink-0 mt-0.5" />
              <span>
                На некоторых аккаунтах ранее был зафиксирован сбой API — сначала будут использованы
                исправные ключи, а проблемные при повторном сбое автоматически пропустятся.
              </span>
            </div>
          )}

          {canStart &&
            !hasUnlimitedActive &&
            hasAnyLimitedConfigured &&
            finiteRemainingSum < totalRequestsNeeded && (
              <div className="px-4 py-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 flex items-start gap-2 tabular-nums">
                <AlertCircle size={15} className="text-blue-600 shrink-0 mt-0.5" />
                <span>
                  Доступного остатка ({finiteRemainingSum.toLocaleString()} запр.) хватит примерно на{' '}
                  <strong>
                    {Math.floor(finiteRemainingSum / requestsPerPhrase).toLocaleString()}
                  </strong>{' '}
                  из {targetPhrasesCount.toLocaleString()} фраз — после исчерпания лимита парсинг
                  аккуратно остановится и сохранит собранные данные.
                </span>
              </div>
            )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-600 font-medium tabular-nums">
            Доступно в этот час:{' '}
            <strong className="text-slate-900 text-xs">
              {activeAccounts.length === 0
                ? '0'
                : hasUnlimitedActive
                ? '∞'
                : `${finiteRemainingSum.toLocaleString()} запр.`}
            </strong>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700 transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleConfirmStart}
              disabled={!canStart}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-100 disabled:shadow-none transition-all active:scale-95 cursor-pointer flex items-center gap-2"
            >
              <Play size={14} className="fill-current" />
              <span>Начать парсинг</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
