import React, { useState, useEffect } from 'react';
import {
  X,
  Key,
  Folder,
  HelpCircle,
  Check,
  AlertCircle,
  Loader2,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  WordstatAccount,
  WordstatDeletedAccount,
  WordstatAccountHourlyUsage,
  MAX_WORDSTAT_ACCOUNTS,
  WORDSTAT_HOURLY_LIMIT_PER_ACCOUNT,
  createEmptyWordstatAccount,
  getActiveWordstatAccounts,
  getConfiguredWordstatAccounts,
  getNextHourResetInfo,
  getAccountHourlyRemaining,
  getAccountHourlyUsed,
  isAccountApiExhausted,
  normalizeHourlyLimit,
  testWordstatConnection,
} from '../services/wordstatService';
import { WordstatKeyGuideModal } from './WordstatKeyGuideModal';

interface WordstatSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: WordstatAccount[];
  deletedAccounts: WordstatDeletedAccount[];
  onSave: (accounts: WordstatAccount[], deletedAccounts: WordstatDeletedAccount[]) => void;
  exhaustedAccountIds?: Set<string>;
  hourlyUsageMap?: Record<string, WordstatAccountHourlyUsage>;
  showToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

export const WordstatSettingsModal: React.FC<WordstatSettingsModalProps> = ({
  isOpen,
  onClose,
  accounts,
  deletedAccounts,
  onSave,
  exhaustedAccountIds,
  hourlyUsageMap = {},
  showToast,
}) => {
  const [draftAccounts, setDraftAccounts] = useState<WordstatAccount[]>([]);
  const [draftDeletedAccounts, setDraftDeletedAccounts] = useState<WordstatDeletedAccount[]>([]);
  const [activeTab, setActiveTab] = useState<'keys' | 'trash'>('keys');
  const [visibleKeys, setVisibleKeys] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { success: boolean; message: string }>>({});
  const [isKeyGuideOpen, setIsKeyGuideOpen] = useState(false);
  const [limitInputs, setLimitInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) {
      const initialRows =
        accounts.length > 0
          ? accounts.map((a) => ({
              ...a,
              hourlyLimitEnabled: Boolean(a.hourlyLimitEnabled),
              hourlyLimit: normalizeHourlyLimit(a.hourlyLimit),
            }))
          : [createEmptyWordstatAccount(1)];
      setDraftAccounts(initialRows);
      const initialLimitMap: Record<string, string> = {};
      initialRows.forEach((acc) => {
        initialLimitMap[acc.id] = String(normalizeHourlyLimit(acc.hourlyLimit));
      });
      setLimitInputs(initialLimitMap);
      setDraftDeletedAccounts(deletedAccounts.map((a) => ({ ...a })));
      setActiveTab('keys');
      setVisibleKeys({});
      setTestingId(null);
      setTestResults({});
      setIsKeyGuideOpen(false);
    }
  }, [isOpen, accounts, deletedAccounts]);

  if (!isOpen) return null;

  const configuredCount = getConfiguredWordstatAccounts(draftAccounts).length;
  const activeCount = getActiveWordstatAccounts(draftAccounts).length;
  const savedConfiguredCount = getConfiguredWordstatAccounts(accounts).length;
  const savedActiveAccounts = getActiveWordstatAccounts(accounts);
  const savedActiveCount = savedActiveAccounts.length;
  const nextReset = getNextHourResetInfo();

  const summarizeRemainingCapacity = (list: WordstatAccount[]) => {
    let hasUnlimited = false;
    let finiteSum = 0;
    for (const acc of list) {
      const rem = getAccountHourlyRemaining(acc, hourlyUsageMap);
      if (rem === Infinity) {
        hasUnlimited = true;
      } else {
        finiteSum += rem;
      }
    }
    return { hasUnlimited, finiteSum };
  };

  const savedCapacity = summarizeRemainingCapacity(savedActiveAccounts);
  const draftActiveAccounts = getActiveWordstatAccounts(draftAccounts);
  const draftCapacity = summarizeRemainingCapacity(draftActiveAccounts);

  const allChecked = draftAccounts.length > 0 && draftAccounts.every((a) => a.enabled);

  const handleToggleAll = () => {
    const nextEnabled = !allChecked;
    setDraftAccounts((prev) => prev.map((a) => ({ ...a, enabled: nextEnabled })));
  };

  const handleUpdateRow = (id: string, patch: Partial<WordstatAccount>) => {
    const credentialsChanged = patch.apiKey !== undefined || patch.folderId !== undefined;
    setDraftAccounts((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              ...patch,
              ...(credentialsChanged ? { lastError: undefined, lastErrorAt: undefined } : {}),
            }
          : a
      )
    );
    if (credentialsChanged) {
      setTestResults((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleLimitInputChange = (id: string, rawValue: string) => {
    const digitsOnly = rawValue.replace(/[^\d]/g, '');
    setLimitInputs((prev) => ({ ...prev, [id]: digitsOnly }));
    if (digitsOnly.length > 0) {
      const parsed = parseInt(digitsOnly, 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        handleUpdateRow(id, { hourlyLimit: parsed });
      }
    }
  };

  const handleLimitInputBlur = (acc: WordstatAccount) => {
    const normalized = normalizeHourlyLimit(limitInputs[acc.id] ?? acc.hourlyLimit);
    setLimitInputs((prev) => ({ ...prev, [acc.id]: String(normalized) }));
    handleUpdateRow(acc.id, { hourlyLimit: normalized });
  };

  const handleAddRow = () => {
    if (draftAccounts.length >= MAX_WORDSTAT_ACCOUNTS) {
      showToast(`Достигнут лимит: максимум ${MAX_WORDSTAT_ACCOUNTS} аккаунтов`, 'info');
      return;
    }
    const nextIdx = draftAccounts.length + 1;
    const newRow = createEmptyWordstatAccount(nextIdx);
    setDraftAccounts((prev) => [...prev, newRow]);
    setLimitInputs((prev) => ({
      ...prev,
      [newRow.id]: String(normalizeHourlyLimit(newRow.hourlyLimit)),
    }));
  };

  const handleMoveToTrash = (account: WordstatAccount) => {
    const hasCredentials = Boolean(account.apiKey.trim() || account.folderId.trim());

    if (hasCredentials) {
      const deletedEntry: WordstatDeletedAccount = {
        ...account,
        name: account.name.trim() || 'Аккаунт',
        apiKey: account.apiKey.trim(),
        folderId: account.folderId.trim(),
        hourlyLimitEnabled: Boolean(account.hourlyLimitEnabled),
        hourlyLimit: normalizeHourlyLimit(account.hourlyLimit),
        ...(account.lastError ? { lastError: account.lastError } : {}),
        ...(account.lastErrorAt ? { lastErrorAt: account.lastErrorAt } : {}),
        deletedAt: Date.now(),
      };
      setDraftDeletedAccounts((prev) => [deletedEntry, ...prev]);
      showToast(`Ключ «${deletedEntry.name}» перемещён в корзину`, 'info');
    }

    setDraftAccounts((prev) => {
      const filtered = prev.filter((a) => a.id !== account.id);
      if (filtered.length === 0) {
        const emptyRow = createEmptyWordstatAccount(1);
        setLimitInputs((prevMap) => ({
          ...prevMap,
          [emptyRow.id]: String(normalizeHourlyLimit(emptyRow.hourlyLimit)),
        }));
        return [emptyRow];
      }
      return filtered;
    });

    setTestResults((prev) => {
      const next = { ...prev };
      delete next[account.id];
      return next;
    });
  };

  const handleRestoreFromTrash = (deletedAcc: WordstatDeletedAccount) => {
    const nonEmptyCount = draftAccounts.filter(
      (a) => a.apiKey.trim().length > 0 || a.folderId.trim().length > 0
    ).length;

    if (nonEmptyCount >= MAX_WORDSTAT_ACCOUNTS) {
      showToast(`Нельзя восстановить: достигнут лимит ${MAX_WORDSTAT_ACCOUNTS} аккаунтов`, 'error');
      return;
    }

    const restoredAccount: WordstatAccount = {
      id: deletedAcc.id,
      name: deletedAcc.name,
      apiKey: deletedAcc.apiKey,
      folderId: deletedAcc.folderId,
      enabled: deletedAcc.enabled,
      hourlyLimitEnabled: Boolean(deletedAcc.hourlyLimitEnabled),
      hourlyLimit: normalizeHourlyLimit(deletedAcc.hourlyLimit),
      ...(deletedAcc.lastError ? { lastError: deletedAcc.lastError } : {}),
      ...(deletedAcc.lastErrorAt ? { lastErrorAt: deletedAcc.lastErrorAt } : {}),
    };

    setDraftAccounts((prev) => {
      const hasOnlySingleEmptyRow =
        prev.length === 1 && !prev[0].apiKey.trim() && !prev[0].folderId.trim();
      if (hasOnlySingleEmptyRow) {
        return [restoredAccount];
      }
      return [...prev, restoredAccount];
    });
    setLimitInputs((prev) => ({
      ...prev,
      [restoredAccount.id]: String(normalizeHourlyLimit(restoredAccount.hourlyLimit)),
    }));
    setDraftDeletedAccounts((prev) => prev.filter((a) => a.id !== deletedAcc.id));
    showToast(`Ключ «${deletedAcc.name}» восстановлен`, 'success');
  };

  const handlePermanentDelete = (id: string) => {
    setDraftDeletedAccounts((prev) => prev.filter((a) => a.id !== id));
    showToast('Ключ удалён из корзины навсегда', 'info');
  };

  const handleTestRow = async (account: WordstatAccount) => {
    const cleanApiKey = account.apiKey.trim();
    const cleanFolderId = account.folderId.trim();

    if (!cleanApiKey || !cleanFolderId) {
      showToast('Заполните API-ключ и folderId для проверки этого аккаунта', 'error');
      return;
    }

    setTestingId(account.id);
    try {
      const res = await testWordstatConnection({ apiKey: cleanApiKey, folderId: cleanFolderId });
      setTestResults((prev) => ({ ...prev, [account.id]: res }));
      if (res.success) {
        handleUpdateRow(account.id, { lastError: undefined, lastErrorAt: undefined });
        showToast(`${account.name || 'Аккаунт'}: соединение успешно!`, 'success');
      } else {
        showToast(`${account.name || 'Аккаунт'}: ${res.message}`, 'error');
      }
    } finally {
      setTestingId(null);
    }
  };

  const handleSave = () => {
    const nonEmptyRows: WordstatAccount[] = [];

    for (let i = 0; i < draftAccounts.length; i++) {
      const row = draftAccounts[i];
      const cleanKey = row.apiKey.trim();
      const cleanFolder = row.folderId.trim();
      const cleanName = row.name.trim() || `Аккаунт ${i + 1}`;

      if (!cleanKey && !cleanFolder) {
        continue;
      }
      if (!cleanKey) {
        showToast(`Укажите API-ключ в строке «${cleanName}»`, 'error');
        setActiveTab('keys');
        return;
      }
      if (!cleanFolder) {
        showToast(`Укажите folderId в строке «${cleanName}»`, 'error');
        setActiveTab('keys');
        return;
      }

      nonEmptyRows.push({
        id: row.id,
        name: cleanName,
        apiKey: cleanKey,
        folderId: cleanFolder,
        enabled: row.enabled,
        hourlyLimitEnabled: Boolean(row.hourlyLimitEnabled),
        hourlyLimit: normalizeHourlyLimit(limitInputs[row.id] ?? row.hourlyLimit),
        ...(row.lastError ? { lastError: row.lastError } : {}),
        ...(row.lastErrorAt ? { lastErrorAt: row.lastErrorAt } : {}),
      });
    }

    onSave(nonEmptyRows, draftDeletedAccounts);
    const enabledSaved = getActiveWordstatAccounts(nonEmptyRows);
    const savedCap = summarizeRemainingCapacity(enabledSaved);
    if (nonEmptyRows.length === 0) {
      showToast('Настройки Wordstat API сохранены (активных ключей нет)', 'info');
    } else if (enabledSaved.length > 0) {
      showToast(
        savedCap.hasUnlimited
          ? `Сохранено аккаунтов: ${nonEmptyRows.length} (активных: ${enabledSaved.length}, доступно: ∞)`
          : `Сохранено аккаунтов: ${nonEmptyRows.length} (активных: ${enabledSaved.length}, осталось в этом часу: ${savedCap.finiteSum.toLocaleString()} запр.)`,
        'success'
      );
    } else {
      showToast(
        `Сохранено аккаунтов: ${nonEmptyRows.length}, но все отключены галочками — для парсинга включите хотя бы один`,
        'info'
      );
    }
    onClose();
  };

  const formatDeletedDate = (ts: number) => {
    try {
      return new Date(ts).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[100] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-black text-sm border border-amber-500/20">
              Я
            </div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-black text-slate-900 leading-tight">
                Подключение к Яндекс Wordstat API
              </h3>
              <button
                type="button"
                onClick={() => setIsKeyGuideOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-700 hover:bg-blue-100 hover:border-blue-300 transition-colors cursor-pointer"
                title="Открыть пошаговую инструкцию со скриншотами"
              >
                <HelpCircle size={13} className="text-blue-600" />
                <span>Как получить ключи</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs: Keys / Trash */}
        <div className="px-6 pt-3 pb-0 border-b border-slate-100 flex items-center gap-2 bg-slate-50/30 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('keys')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'keys'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Key size={13} />
            <span>API-ключи ({configuredCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('trash')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'trash'
                ? 'border-red-500 text-red-600'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Trash2 size={13} />
            <span>Корзина</span>
            {draftDeletedAccounts.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-slate-200/80 text-slate-700 text-[10px] font-black">
                {draftDeletedAccounts.length}
              </span>
            )}
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {activeTab === 'keys' ? (
            <>
              {/* Status Banner */}
              {savedActiveCount > 0 ? (
                <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-emerald-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                    <span className="text-xs font-bold tabular-nums">
                      Активно ключей: {savedActiveCount} из {savedConfiguredCount} · Доступно сейчас:{' '}
                      {savedCapacity.hasUnlimited
                        ? '∞ (безлимитные)'
                        : `${savedCapacity.finiteSum.toLocaleString()} запр.`}
                    </span>
                    {accounts.some((a) => Boolean(a.lastError)) && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold">
                        <AlertCircle size={11} className="shrink-0" />
                        <span>
                          Сбой API: {accounts.filter((a) => Boolean(a.lastError)).length}
                        </span>
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-emerald-700 font-medium tabular-nums">
                    Сброс счётчиков в {nextReset.resetTimeLabel}
                  </span>
                </div>
              ) : savedConfiguredCount > 0 ? (
                <div className="px-4 py-3 rounded-xl bg-amber-50/90 border border-amber-200 flex items-center gap-2 text-amber-900">
                  <AlertCircle size={16} className="text-amber-600 shrink-0" />
                  <span className="text-xs font-bold">
                    Ключи добавлены ({savedConfiguredCount}), но все отключены галочками — парсинг неактивен
                  </span>
                </div>
              ) : (
                <div className="px-4 py-3 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Столбцы частотностей неактивны</p>
                    <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                      Добавьте хотя бы один API-ключ и folderId Yandex Cloud и оставьте галочку включённой.
                    </p>
                  </div>
                </div>
              )}

              {/* Accounts List Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-black text-slate-800">
                    Список API-аккаунтов ({draftAccounts.length} / {MAX_WORDSTAT_ACCOUNTS})
                  </span>
                  {draftAccounts.length > 1 && (
                    <button
                      type="button"
                      onClick={handleToggleAll}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                    >
                      {allChecked ? 'Снять все галочки' : 'Включить все галочки'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleAddRow}
                  disabled={draftAccounts.length >= MAX_WORDSTAT_ACCOUNTS}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 disabled:opacity-40 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Добавить API</span>
                </button>
              </div>

              {/* Accounts List */}
              <div className="space-y-2.5">
                {draftAccounts.map((acc, index) => {
                  const isVisible = Boolean(visibleKeys[acc.id]);
                  const isTestingThis = testingId === acc.id;
                  const testRes = testResults[acc.id];
                  const isExhaustedThisHour = Boolean(exhaustedAccountIds?.has(acc.id));

                  return (
                    <div
                      key={acc.id}
                      className={`p-3.5 rounded-xl border transition-all ${
                        !acc.enabled
                          ? 'bg-slate-50/70 border-slate-200/70 opacity-65'
                          : acc.lastError
                          ? 'bg-red-50/15 border-red-300 shadow-2xs'
                          : 'bg-white border-slate-200 shadow-2xs'
                      }`}
                    >
                      {/* Top row: Checkbox + Index + Name + Badges + Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[200px]">
                          <label
                            className="inline-flex items-center gap-2 cursor-pointer select-none"
                            title={acc.enabled ? 'Включён для парсинга' : 'Отключён (не участвует в парсинге)'}
                          >
                            <input
                              type="checkbox"
                              checked={acc.enabled}
                              onChange={(e) => handleUpdateRow(acc.id, { enabled: e.target.checked })}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                            <span className="text-[11px] font-black text-slate-400 font-mono w-6">
                              #{index + 1}
                            </span>
                          </label>

                          <input
                            type="text"
                            value={acc.name}
                            onChange={(e) => handleUpdateRow(acc.id, { name: e.target.value })}
                            placeholder={`Аккаунт ${index + 1}`}
                            className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none focus:border-blue-500 focus:bg-white w-44"
                          />

                          {!acc.enabled && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-600 text-[10px] font-bold">
                              Отключён
                            </span>
                          )}

                          {acc.enabled && isExhaustedThisHour && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">
                              Квота до {nextReset.resetTimeLabel}
                            </span>
                          )}

                          {acc.lastError && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold"
                              title={acc.lastError}
                            >
                              <AlertCircle size={11} className="shrink-0" />
                              <span>Сбой API</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTestRow(acc)}
                            disabled={isTestingThis || !acc.apiKey.trim() || !acc.folderId.trim()}
                            className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                            title="Проверить этот API-ключ"
                          >
                            {isTestingThis ? (
                              <Loader2 size={12} className="animate-spin text-blue-600" />
                            ) : (
                              <RefreshCw size={12} className="text-slate-500" />
                            )}
                            <span>Проверить</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveToTrash(acc)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Переместить в корзину"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {/* Inputs grid: API Key + folderId */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="relative flex items-center">
                          <Key size={14} className="absolute left-3 text-slate-400 pointer-events-none" />
                          <input
                            type={isVisible ? 'text' : 'password'}
                            value={acc.apiKey}
                            onChange={(e) => handleUpdateRow(acc.id, { apiKey: e.target.value })}
                            placeholder="API-ключ (AQVN...)"
                            className="w-full pl-8 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-blue-500 focus:bg-white transition-all"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setVisibleKeys((prev) => ({ ...prev, [acc.id]: !prev[acc.id] }))
                            }
                            className="absolute right-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                            title={isVisible ? 'Скрыть ключ' : 'Показать ключ'}
                          >
                            {isVisible ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>

                        <div className="relative flex items-center">
                          <Folder size={14} className="absolute left-3 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            value={acc.folderId}
                            onChange={(e) => handleUpdateRow(acc.id, { folderId: e.target.value })}
                            placeholder="folderId (b1g...)"
                            className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 outline-none focus:border-blue-500 focus:bg-white transition-all"
                          />
                        </div>
                      </div>

                      {/* Per-account hourly limit settings & live remaining quota */}
                      {(() => {
                        const usedThisHour = getAccountHourlyUsed(acc.id, hourlyUsageMap);
                        const apiExhausted = isAccountApiExhausted(acc.id, hourlyUsageMap) || isExhaustedThisHour;
                        const effectiveLimit = normalizeHourlyLimit(acc.hourlyLimit);
                        const remainingThisHour = apiExhausted
                          ? 0
                          : acc.hourlyLimitEnabled
                          ? Math.max(0, effectiveLimit - usedThisHour)
                          : Infinity;
                        const inputVal = limitInputs[acc.id] ?? String(effectiveLimit);

                        return (
                          <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={Boolean(acc.hourlyLimitEnabled)}
                                  onChange={(e) =>
                                    handleUpdateRow(acc.id, {
                                      hourlyLimitEnabled: e.target.checked,
                                      hourlyLimit: normalizeHourlyLimit(acc.hourlyLimit),
                                    })
                                  }
                                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                />
                                <span className="text-[11px] font-semibold text-slate-700">
                                  Ограничивать количество запросов в час
                                </span>
                              </label>

                              {acc.hourlyLimitEnabled && (
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={inputVal}
                                    onChange={(e) => handleLimitInputChange(acc.id, e.target.value)}
                                    onBlur={() => handleLimitInputBlur(acc)}
                                    className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 text-right tabular-nums outline-none focus:border-blue-500 focus:bg-white"
                                    title="Максимум запросов в час для этого аккаунта"
                                  />
                                  <span className="text-[11px] text-slate-500">запр./час</span>
                                </div>
                              )}
                            </div>

                            <div className="text-[11px] tabular-nums flex items-center gap-2">
                              <span className="text-slate-500">Осталось в этом часу:</span>
                              {apiExhausted ? (
                                <span className="font-bold text-amber-700">
                                  0 (квота API 429 до {nextReset.resetTimeLabel})
                                </span>
                              ) : acc.hourlyLimitEnabled ? (
                                <span
                                  className={`font-bold font-mono ${
                                    remainingThisHour === 0 ? 'text-red-600' : 'text-emerald-700'
                                  }`}
                                >
                                  {remainingThisHour.toLocaleString()} / {effectiveLimit.toLocaleString()}
                                  {usedThisHour > 0 ? ` (исп. ${usedThisHour})` : ''}
                                </span>
                              ) : (
                                <span className="font-bold text-slate-800 text-sm leading-none" title="Без ограничения">
                                  ∞
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Persisted API failure alert */}
                      {acc.lastError && !testRes && (
                        <div className="mt-2 px-3 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 bg-red-50 text-red-800 border border-red-200">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <AlertCircle size={13} className="text-red-600 shrink-0" />
                            <span className="font-medium truncate" title={acc.lastError}>
                              Сбой при парсинге
                              {acc.lastErrorAt ? ` (${formatDeletedDate(acc.lastErrorAt)})` : ''}:{' '}
                              {acc.lastError}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateRow(acc.id, { lastError: undefined, lastErrorAt: undefined })
                            }
                            className="text-[10px] font-bold text-red-700 hover:text-red-900 underline shrink-0 cursor-pointer"
                            title="Снять пометку о сбое"
                          >
                            Сбросить
                          </button>
                        </div>
                      )}

                      {/* Per-row test feedback */}
                      {testRes && (
                        <div
                          className={`mt-2 px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 ${
                            testRes.success
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-red-50 text-red-800 border border-red-200'
                          }`}
                        >
                          {testRes.success ? (
                            <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                          ) : (
                            <AlertCircle size={13} className="text-red-600 shrink-0" />
                          )}
                          <span className="font-medium">{testRes.message}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {draftAccounts.length < MAX_WORDSTAT_ACCOUNTS && (
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="w-full py-2.5 border-2 border-dashed border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded-xl text-xs font-bold text-slate-500 hover:text-blue-700 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus size={15} />
                  <span>
                    Добавить ещё API ({draftAccounts.length} / {MAX_WORDSTAT_ACCOUNTS})
                  </span>
                </button>
              )}
            </>
          ) : (
            /* Trash Tab */
            <div className="space-y-3">
              {draftDeletedAccounts.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Trash2 size={22} />
                  </div>
                  <p className="text-xs font-bold text-slate-600">Корзина пуста</p>
                  <p className="text-[11px] text-slate-400">
                    Удалённые API-ключи попадают сюда и могут быть восстановлены в любой момент.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {draftDeletedAccounts.map((acc) => {
                    const isVisible = Boolean(visibleKeys[`trash_${acc.id}`]);
                    return (
                      <div
                        key={acc.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-black text-slate-800 truncate">
                              {acc.name}
                            </span>
                            {acc.deletedAt ? (
                              <span className="text-[10px] text-slate-400 font-medium">
                                удалён {formatDeletedDate(acc.deletedAt)}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRestoreFromTrash(acc)}
                              className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw size={12} />
                              <span>Восстановить</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePermanentDelete(acc.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Удалить навсегда"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="relative flex items-center">
                            <Key size={13} className="absolute left-3 text-slate-400 pointer-events-none" />
                            <input
                              type={isVisible ? 'text' : 'password'}
                              readOnly
                              value={acc.apiKey}
                              className="w-full pl-8 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-mono text-slate-600 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setVisibleKeys((prev) => ({
                                  ...prev,
                                  [`trash_${acc.id}`]: !prev[`trash_${acc.id}`],
                                }))
                              }
                              className="absolute right-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                              title={isVisible ? 'Скрыть ключ' : 'Показать ключ'}
                            >
                              {isVisible ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>

                          <div className="relative flex items-center">
                            <Folder size={13} className="absolute left-3 text-slate-400 pointer-events-none" />
                            <input
                              type="text"
                              readOnly
                              value={acc.folderId}
                              className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-mono text-slate-600 outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-500 font-medium tabular-nums">
            Активных: <strong className="text-slate-900">{activeCount}</strong> из{' '}
            <strong className="text-slate-900">{configuredCount}</strong> заполненных · Доступно сейчас:{' '}
            <strong className="text-slate-900">
              {activeCount === 0
                ? '0'
                : draftCapacity.hasUnlimited
                ? '∞'
                : `${draftCapacity.finiteSum.toLocaleString()} запр.`}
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
              onClick={handleSave}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-100 transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
            >
              <Check size={14} />
              <span>Сохранить</span>
            </button>
          </div>
        </div>
      </div>

      <WordstatKeyGuideModal
        isOpen={isKeyGuideOpen}
        onClose={() => setIsKeyGuideOpen(false)}
      />
    </div>
  );
};
