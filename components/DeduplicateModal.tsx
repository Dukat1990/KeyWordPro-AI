import React, { useState, useMemo, useEffect, useDeferredValue } from 'react';
import { CopyX, CheckCircle2, Trash2, X, Info, ListFilter } from 'lucide-react';
import { Keyword, Group } from '../types';
import { normalizePhraseForMatch } from '../utils/phraseUtils';

const russianCollator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
const INITIAL_VISIBLE_LIMIT = 200;

interface DeduplicateModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedGroups: Group[];
  keywords: Keyword[];
  isFilteredActive?: boolean;
  onConfirmRemove: (duplicateIds: string[], stats: { totalDuplicates: number; uniquePhrasesAffected: number }) => void;
}

interface DuplicateGroupItem {
  normalizedText: string;
  displayText: string;
  totalOccurrences: number;
  duplicateCountToRemove: number;
  keptKeyword: Keyword;
  duplicateKeywords: Keyword[];
  groupNames: string[];
  groupNamesJoined: string;
  searchKey: string;
}

function splitBestAndDuplicates(kwList: Keyword[]): { kept: Keyword; duplicates: Keyword[] } {
  if (kwList.length === 2) {
    const a = kwList[0];
    const b = kwList[1];
    const freqA = (a.exactFrequency || 0) * 1000000 + (a.frequency || 0);
    const freqB = (b.exactFrequency || 0) * 1000000 + (b.frequency || 0);
    return freqB > freqA ? { kept: b, duplicates: [a] } : { kept: a, duplicates: [b] };
  }
  const sorted = [...kwList].sort((a, b) => {
    const freqA = (a.exactFrequency || 0) * 1000000 + (a.frequency || 0);
    const freqB = (b.exactFrequency || 0) * 1000000 + (b.frequency || 0);
    return freqB - freqA;
  });
  return { kept: sorted[0], duplicates: sorted.slice(1) };
}

function sortDuplicateItems(items: DuplicateGroupItem[]): void {
  if (items.length <= 1) return;
  if (items.length <= 1000) {
    items.sort((a, b) => russianCollator.compare(a.displayText, b.displayText));
    return;
  }
  const keyed = items.map((item) => {
    let key = item.displayText.toLowerCase();
    if (key.indexOf('ё') !== -1) key = key.replace(/ё/g, 'е');
    if (/\d/.test(key)) key = key.replace(/\d+/g, (m) => m.padStart(6, '0'));
    return { item, key };
  });
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (let i = 0; i < keyed.length; i++) {
    items[i] = keyed[i].item;
  }
}

export const DeduplicateModal: React.FC<DeduplicateModalProps> = ({
  isOpen,
  onClose,
  selectedGroups,
  keywords,
  isFilteredActive = false,
  onConfirmRemove,
}) => {
  const [scopeMode, setScopeMode] = useState<'across' | 'within'>('across');
  const [searchFilter, setSearchFilter] = useState('');
  const deferredSearchFilter = useDeferredValue(searchFilter);
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_LIMIT);

  useEffect(() => {
    if (isOpen) {
      setVisibleLimit(INITIAL_VISIBLE_LIMIT);
    }
  }, [isOpen, scopeMode, deferredSearchFilter]);

  const selectedGroupIdSet = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < selectedGroups.length; i++) {
      set.add(selectedGroups[i].id);
    }
    return set;
  }, [selectedGroups]);

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (let i = 0; i < selectedGroups.length; i++) {
      map.set(selectedGroups[i].id, selectedGroups[i].name);
    }
    return map;
  }, [selectedGroups]);

  // Find all active parsed keywords in the selected groups (already filtered if filters are active)
  const relevantKeywords = useMemo(() => {
    if (!isOpen || selectedGroupIdSet.size === 0) return [];
    const result: Keyword[] = [];
    for (let i = 0; i < keywords.length; i++) {
      const k = keywords[i];
      if (!k.isNegative && k.status === 'parsed' && k.groupId && selectedGroupIdSet.has(k.groupId)) {
        result.push(k);
      }
    }
    return result;
  }, [isOpen, keywords, selectedGroupIdSet]);

  // Compute duplicates based on strict identical phrase match in O(N)
  const { duplicateItems, duplicateIdsToRemove } = useMemo(() => {
    if (!isOpen || relevantKeywords.length === 0) {
      return { duplicateItems: [], duplicateIdsToRemove: [] };
    }

    const items: DuplicateGroupItem[] = [];
    const idsToRemove: string[] = [];

    if (scopeMode === 'across' || selectedGroups.length <= 1) {
      const map = new Map<string, Keyword[]>();

      for (let i = 0; i < relevantKeywords.length; i++) {
        const k = relevantKeywords[i];
        const norm = normalizePhraseForMatch(k.text);
        let arr = map.get(norm);
        if (arr) {
          arr.push(k);
        } else {
          map.set(norm, [k]);
        }
      }

      map.forEach((kwList, norm) => {
        if (kwList.length > 1) {
          const { kept, duplicates } = splitBestAndDuplicates(kwList);
          for (let i = 0; i < duplicates.length; i++) {
            idsToRemove.push(duplicates[i].id);
          }

          const gNamesSet = new Set<string>();
          for (let i = 0; i < kwList.length; i++) {
            gNamesSet.add(groupNameMap.get(kwList[i].groupId || '') || 'Неизвестно');
          }
          const groupNames = Array.from(gNamesSet);
          const groupNamesJoined = groupNames.join(', ');

          items.push({
            normalizedText: norm,
            displayText: kept.text,
            totalOccurrences: kwList.length,
            duplicateCountToRemove: duplicates.length,
            keptKeyword: kept,
            duplicateKeywords: duplicates,
            groupNames,
            groupNamesJoined,
            searchKey: `${kept.text}\0${groupNamesJoined}`.toLowerCase(),
          });
        }
      });
    } else {
      // Single-pass O(N) bucket by groupId, then detect duplicates per group
      const keywordsByGroup = new Map<string, Keyword[]>();
      for (let i = 0; i < relevantKeywords.length; i++) {
        const k = relevantKeywords[i];
        if (!k.groupId) continue;
        let arr = keywordsByGroup.get(k.groupId);
        if (arr) {
          arr.push(k);
        } else {
          keywordsByGroup.set(k.groupId, [k]);
        }
      }

      for (let gIdx = 0; gIdx < selectedGroups.length; gIdx++) {
        const grp = selectedGroups[gIdx];
        const groupKeywords = keywordsByGroup.get(grp.id);
        if (!groupKeywords || groupKeywords.length < 2) continue;

        const map = new Map<string, Keyword[]>();
        for (let i = 0; i < groupKeywords.length; i++) {
          const k = groupKeywords[i];
          const norm = normalizePhraseForMatch(k.text);
          let arr = map.get(norm);
          if (arr) {
            arr.push(k);
          } else {
            map.set(norm, [k]);
          }
        }

        const grpNameLower = grp.name.toLowerCase();
        map.forEach((kwList, norm) => {
          if (kwList.length > 1) {
            const { kept, duplicates } = splitBestAndDuplicates(kwList);
            for (let i = 0; i < duplicates.length; i++) {
              idsToRemove.push(duplicates[i].id);
            }

            items.push({
              normalizedText: norm,
              displayText: kept.text,
              totalOccurrences: kwList.length,
              duplicateCountToRemove: duplicates.length,
              keptKeyword: kept,
              duplicateKeywords: duplicates,
              groupNames: [grp.name],
              groupNamesJoined: grp.name,
              searchKey: `${kept.text.toLowerCase()}\0${grpNameLower}`,
            });
          }
        });
      }
    }

    sortDuplicateItems(items);

    return { duplicateItems: items, duplicateIdsToRemove: idsToRemove };
  }, [isOpen, relevantKeywords, scopeMode, selectedGroups, groupNameMap]);

  const filteredItems = useMemo(() => {
    const query = deferredSearchFilter.trim().toLowerCase();
    if (!query) return duplicateItems;
    return duplicateItems.filter((item) => item.searchKey.includes(query));
  }, [duplicateItems, deferredSearchFilter]);

  if (!isOpen) return null;

  const visibleItems = filteredItems.length > visibleLimit
    ? filteredItems.slice(0, visibleLimit)
    : filteredItems;
  const remainingCount = filteredItems.length - visibleItems.length;

  const handleApply = () => {
    if (duplicateIdsToRemove.length === 0) {
      onClose();
      return;
    }
    onConfirmRemove(duplicateIdsToRemove, {
      totalDuplicates: duplicateIdsToRemove.length,
      uniquePhrasesAffected: duplicateItems.length,
    });
    onClose();
  };

  const groupDisplayTitle = selectedGroups.length === 1
    ? `группе «${selectedGroups[0].name}»`
    : `${selectedGroups.length} выбранных группах`;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[120] flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 to-indigo-950 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
              <CopyX size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-black tracking-tight">
                  Удаление дубликатов фраз
                </h2>
                {isFilteredActive && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/25 border border-blue-400/40 text-[10px] font-bold text-blue-200">
                    <ListFilter size={11} />
                    По отфильтрованным
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300">
                Поиск и удаление полных дублей в {groupDisplayTitle}
                {isFilteredActive ? ' (с учётом активных фильтров)' : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-white/10 rounded-lg text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Закрыть (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scope Options if multiple groups selected */}
        {selectedGroups.length > 1 && (
          <div className="px-6 py-3 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-4 text-xs shrink-0">
            <span className="font-bold text-slate-600 text-[11px]">Область проверки дублей:</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScopeMode('across')}
                className={`px-3 py-1.5 rounded-xl font-bold text-[11px] transition-all cursor-pointer border ${
                  scopeMode === 'across'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
                title="Оставить только 1 экземпляр фразы среди всех выбранных групп"
              >
                По всем выбранным ({selectedGroups.length})
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('within')}
                className={`px-3 py-1.5 rounded-xl font-bold text-[11px] transition-all cursor-pointer border ${
                  scopeMode === 'within'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
                title="Удалять повторы только внутри одной и той же группы"
              >
                Внутри каждой группы отдельно
              </button>
            </div>
          </div>
        )}

        {/* Info rule banner */}
        <div className="px-6 py-2.5 bg-indigo-50/60 border-b border-indigo-100 flex items-center gap-2 text-[11px] text-indigo-900 shrink-0">
          <Info size={14} className="text-indigo-600 shrink-0" />
          <span>
            Дубликатами считаются фразы с <strong>полным совпадением слов, их порядка и окончаний</strong>. При разном порядке или окончаниях фразы не считаются дублями.
          </span>
        </div>

        {/* Content body */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
          {duplicateItems.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mb-3 shadow-xs">
                <CheckCircle2 size={30} />
              </div>
              <h3 className="text-base font-black text-slate-800 mb-1">
                Дубликатов не найдено!
              </h3>
              <p className="text-xs text-slate-500 max-w-md">
                Все <strong>{relevantKeywords.length.toLocaleString()}</strong>{' '}
                {isFilteredActive ? 'отфильтрованных фраз' : 'фраз'} в {groupDisplayTitle} полностью уникальны.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Stats Card */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-black tracking-wider text-slate-400 block mb-0.5">
                    {isFilteredActive ? 'Фраз (по фильтру)' : 'Всего фраз'}
                  </span>
                  <span className="text-lg font-black text-slate-800">
                    {relevantKeywords.length.toLocaleString()}
                  </span>
                </div>
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                  <span className="text-[10px] uppercase font-black tracking-wider text-amber-600 block mb-0.5">
                    Фраз с повторами
                  </span>
                  <span className="text-lg font-black text-amber-800">
                    {duplicateItems.length.toLocaleString()}
                  </span>
                </div>
                <div className="p-3 bg-red-50 rounded-xl border border-red-200">
                  <span className="text-[10px] uppercase font-black tracking-wider text-red-600 block mb-0.5">
                    Дублей на удаление
                  </span>
                  <span className="text-lg font-black text-red-700">
                    {duplicateIdsToRemove.length.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Search filter if many items */}
              {duplicateItems.length > 5 && (
                <div className="relative">
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Поиск по найденным дублям..."
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  {searchFilter && (
                    <button
                      type="button"
                      onClick={() => setSearchFilter('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              )}

              {/* Duplicate List (windowed incremental slice for instant modal render) */}
              <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 max-h-[300px] overflow-y-auto custom-scrollbar">
                {visibleItems.map((item) => (
                  <div
                    key={`${item.keptKeyword.id}::${scopeMode}`}
                    className="p-3 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 truncate">
                          {item.displayText}
                        </span>
                        {item.keptKeyword.frequency !== undefined && item.keptKeyword.frequency > 0 && (
                          <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                            {item.keptKeyword.frequency.toLocaleString()}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 flex-wrap">
                        <span className="font-medium">
                          Группы: {item.groupNamesJoined}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                        -{item.duplicateCountToRemove} дубл.
                      </span>
                      <span className="text-[10px] text-slate-400">
                        (всего {item.totalOccurrences})
                      </span>
                    </div>
                  </div>
                ))}

                {remainingCount > 0 && (
                  <div className="p-3 bg-slate-50/90 flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-slate-500 font-medium">
                      Показано {visibleItems.length.toLocaleString()} из {filteredItems.length.toLocaleString()}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((prev) => prev + 200)}
                        className="px-3 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        Показать ещё {Math.min(200, remainingCount)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleLimit(filteredItems.length)}
                        className="px-3 py-1 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        Все ({filteredItems.length.toLocaleString()})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <div className="text-[11px] text-slate-500">
            {duplicateIdsToRemove.length > 0 && (
              <span>
                Останется по 1 оригинальному экземпляру каждой фразы (с сохранением частотности).
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {duplicateIdsToRemove.length > 0 ? 'Отмена' : 'Закрыть'}
            </button>
            {duplicateIdsToRemove.length > 0 && (
              <button
                type="button"
                onClick={handleApply}
                className="px-5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-red-200 transition-all cursor-pointer active:scale-95"
              >
                <Trash2 size={14} />
                <span>Удалить {duplicateIdsToRemove.length} дубликатов</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
