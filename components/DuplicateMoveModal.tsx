import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  GitMerge,
  Search,
  Check,
  ArrowRight,
  Replace,
  RotateCcw,
  Sparkles,
  CopyPlus,
  Ban,
  ListFilter,
  Type,
} from 'lucide-react';
import { Keyword, FilterRule } from '../types';
import { applyBatchReplace } from './BatchReplaceModal';
import { AppendWordsModal, applyAppendToPhrase, AppendPosition } from './AppendWordsModal';
import { ChainedFilterPanel, compileChainedRules, isRuleActive } from './ChainedFilterPanel';
import { normalizePhraseForMatch } from '../utils/phraseUtils';

export interface DuplicateMovePair {
  entryId?: string;
  movingKeyword: Keyword;
  existingKeyword: Keyword;
  targetGroupId?: string;
  targetGroupName?: string;
}

export interface DuplicateUniqueItem {
  entryId?: string;
  keyword: Keyword;
  targetGroupId?: string;
  targetGroupName?: string;
}

export interface DuplicateMoveConfirmPayload {
  mergedPairs: { existingKeyword: Keyword; movingKeyword: Keyword; targetGroupId?: string }[];
  keywordsToInsert: { sourceKeyword: Keyword; finalText: string; targetGroupId?: string }[];
  uniqueUpdates: { keyword: Keyword; finalText: string; targetGroupId?: string }[];
}

interface DuplicateMoveModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (payload: DuplicateMoveConfirmPayload) => void;
  targetGroupName: string;
  duplicatesToMerge: DuplicateMovePair[];
  uniqueToMove: Keyword[];
  uniqueEntries?: DuplicateUniqueItem[];
  existingTargetKeywords: Keyword[];
  mode?: 'move' | 'copy';
  defaultUncheckedDuplicates?: boolean;
  showTargetGroupBadges?: boolean;
}

const normalizePhrase = normalizePhraseForMatch;

export const DuplicateMoveModal: React.FC<DuplicateMoveModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  targetGroupName,
  duplicatesToMerge,
  uniqueToMove,
  uniqueEntries,
  existingTargetKeywords,
  mode = 'move',
  defaultUncheckedDuplicates = false,
  showTargetGroupBadges = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRules, setFilterRules] = useState<FilterRule[]>([]);
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const [isAppendModalOpen, setIsAppendModalOpen] = useState(false);
  const [mergeSelectedIds, setMergeSelectedIds] = useState<Set<string>>(new Set());
  const [uncheckedAction, setUncheckedAction] = useState<'insert-copy' | 'skip'>('insert-copy');
  const [findText, setFindText] = useState('');
  const [replaceWithText, setReplaceWithText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [replaceScope, setReplaceScope] = useState<'all' | 'duplicates' | 'filtered'>('all');
  const [editedTexts, setEditedTexts] = useState<Record<string, string>>({});
  const [displayLimit, setDisplayLimit] = useState(150);

  const normalizedUniques = useMemo<DuplicateUniqueItem[]>(() => {
    if (uniqueEntries) return uniqueEntries;
    return uniqueToMove.map((k) => ({ entryId: k.id, keyword: k }));
  }, [uniqueEntries, uniqueToMove]);

  const activeFilterRules = useMemo(() => filterRules.filter(isRuleActive), [filterRules]);
  const activeFilterRulesCount = activeFilterRules.length;
  const compiledFilterFn = useMemo(
    () => (activeFilterRules.length > 0 ? compileChainedRules(activeFilterRules) : null),
    [activeFilterRules]
  );
  const hasListFilter = activeFilterRulesCount > 0 || Boolean(searchQuery.trim());
  const prevHasListFilterRef = useRef(false);

  // Reset modal state whenever opened or payload changes
  useEffect(() => {
    if (isOpen) {
      if (defaultUncheckedDuplicates) {
        setMergeSelectedIds(new Set());
      } else {
        setMergeSelectedIds(new Set(duplicatesToMerge.map((d) => d.entryId || d.movingKeyword.id)));
      }
      setUncheckedAction(mode === 'copy' ? 'insert-copy' : 'skip');
      setEditedTexts({});
      setFindText('');
      setReplaceWithText('');
      setMatchCase(false);
      setSearchQuery('');
      setFilterRules([]);
      setIsFilterPanelOpen(false);
      setIsAppendModalOpen(false);
      setDisplayLimit(150);
      prevHasListFilterRef.current = false;
      setReplaceScope(normalizedUniques.length > 0 ? 'all' : 'duplicates');
    }
  }, [isOpen, mode, duplicatesToMerge, normalizedUniques.length, defaultUncheckedDuplicates]);

  // Automatically switch edit scope to 'filtered' when user activates filter/search, and back when cleared
  useEffect(() => {
    if (hasListFilter && !prevHasListFilterRef.current) {
      setReplaceScope('filtered');
    } else if (!hasListFilter && prevHasListFilterRef.current) {
      setReplaceScope(normalizedUniques.length > 0 ? 'all' : 'duplicates');
    }
    prevHasListFilterRef.current = hasListFilter;
  }, [hasListFilter, normalizedUniques.length]);

  // Lookup existing phrases in target group(s) for live collision checking after Find & Replace
  const { existingTargetMap, existingByGroupMap } = useMemo(() => {
    const map = new Map<string, Keyword>();
    const byGroup = new Map<string, Map<string, Keyword>>();
    for (const k of existingTargetKeywords) {
      if (k.isNegative) continue;
      const norm = normalizePhrase(k.text);
      if (!map.has(norm)) map.set(norm, k);
      if (k.groupId) {
        let gMap = byGroup.get(k.groupId);
        if (!gMap) {
          gMap = new Map<string, Keyword>();
          byGroup.set(k.groupId, gMap);
        }
        if (!gMap.has(norm)) gMap.set(norm, k);
      }
    }
    return { existingTargetMap: map, existingByGroupMap: byGroup };
  }, [existingTargetKeywords]);

  // Resolved status for each item in duplicatesToMerge
  const resolvedItems = useMemo(() => {
    return duplicatesToMerge.map((pair) => {
      const id = pair.entryId || pair.movingKeyword.id;
      const originalText = pair.movingKeyword.text;
      const currentText = editedTexts[id] ?? originalText;
      const isModified = currentText !== originalText;
      const trimmed = currentText.trim();
      const norm = normalizePhrase(currentText);
      const targetLookupMap = pair.targetGroupId
        ? existingByGroupMap.get(pair.targetGroupId)
        : existingTargetMap;
      const matchedTarget = trimmed ? targetLookupMap?.get(norm) : undefined;

      // If edited text no longer matches anything in target group -> inserts as new phrase
      const isNewModified = isModified && Boolean(trimmed) && !matchedTarget;
      const isEmptyAfterEdit = !trimmed;
      const isCheckedForMerge = mergeSelectedIds.has(id);

      let resolution: 'merge' | 'new-modified' | 'insert-copy' | 'skip';
      if (isEmptyAfterEdit) {
        resolution = 'skip';
      } else if (isNewModified) {
        resolution = 'new-modified';
      } else if (isCheckedForMerge) {
        resolution = 'merge';
      } else {
        resolution = uncheckedAction === 'insert-copy' ? 'insert-copy' : 'skip';
      }

      const previewText = findText
        ? applyBatchReplace(currentText, findText, replaceWithText, matchCase)
            .replace(/\s{2,}/g, ' ')
            .trim()
        : currentText;
      const willChangeOnReplace = Boolean(findText) && previewText !== currentText;

      return {
        pair,
        id,
        originalText,
        currentText,
        isModified,
        matchedTarget: matchedTarget || pair.existingKeyword,
        isNewModified,
        isCheckedForMerge,
        resolution,
        previewText,
        willChangeOnReplace,
      };
    });
  }, [
    duplicatesToMerge,
    editedTexts,
    existingTargetMap,
    existingByGroupMap,
    mergeSelectedIds,
    uncheckedAction,
    findText,
    replaceWithText,
    matchCase,
  ]);

  // Unique items preview & modifications count
  const uniqueEditedCount = useMemo(() => {
    let count = 0;
    for (const u of normalizedUniques) {
      const uid = u.entryId || u.keyword.id;
      if ((editedTexts[uid] ?? u.keyword.text) !== u.keyword.text) count++;
    }
    return count;
  }, [normalizedUniques, editedTexts]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!compiledFilterFn && !q) return resolvedItems;
    return resolvedItems.filter((item) => {
      if (compiledFilterFn && !compiledFilterFn(item.currentText)) return false;
      if (q && !item.currentText.toLowerCase().includes(q) && !item.originalText.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [resolvedItems, compiledFilterFn, searchQuery]);

  const filteredUniques = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!compiledFilterFn && !q) return normalizedUniques;
    return normalizedUniques.filter((u) => {
      const uid = u.entryId || u.keyword.id;
      const cur = editedTexts[uid] ?? u.keyword.text;
      if (compiledFilterFn && !compiledFilterFn(cur)) return false;
      if (q && !cur.toLowerCase().includes(q) && !u.keyword.text.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [normalizedUniques, editedTexts, compiledFilterFn, searchQuery]);

  const filterOnlyMatchedCount = useMemo(() => {
    if (!compiledFilterFn) return resolvedItems.length + normalizedUniques.length;
    let count = 0;
    for (const item of resolvedItems) {
      if (compiledFilterFn(item.currentText)) count++;
    }
    for (const u of normalizedUniques) {
      const uid = u.entryId || u.keyword.id;
      const cur = editedTexts[uid] ?? u.keyword.text;
      if (compiledFilterFn(cur)) count++;
    }
    return count;
  }, [resolvedItems, normalizedUniques, editedTexts, compiledFilterFn]);

  // Target IDs & keywords for Find/Replace and Append ("Дописать")
  const effectiveEditScope = replaceScope === 'filtered' && !hasListFilter
    ? (normalizedUniques.length > 0 ? 'all' : 'duplicates')
    : replaceScope;

  const targetKeywordsForAppend = useMemo(() => {
    if (effectiveEditScope === 'filtered') {
      const list: { id: string; text: string }[] = [];
      for (const item of filteredItems) {
        list.push({ id: item.id, text: item.currentText });
      }
      for (const u of filteredUniques) {
        const uid = u.entryId || u.keyword.id;
        list.push({ id: uid, text: editedTexts[uid] ?? u.keyword.text });
      }
      return list;
    }
    const list: { id: string; text: string }[] = [];
    for (const item of resolvedItems) {
      list.push({ id: item.id, text: item.currentText });
    }
    if (effectiveEditScope === 'all') {
      for (const u of normalizedUniques) {
        const uid = u.entryId || u.keyword.id;
        list.push({ id: uid, text: editedTexts[uid] ?? u.keyword.text });
      }
    }
    return list;
  }, [effectiveEditScope, filteredItems, filteredUniques, resolvedItems, normalizedUniques, editedTexts]);

  // Live match counter for Find & Replace
  const liveReplaceMatches = useMemo(() => {
    if (!findText) return { dupMatches: 0, uniqueMatches: 0, total: 0 };
    const dupSource = effectiveEditScope === 'filtered' ? filteredItems : resolvedItems;
    let dupMatches = 0;
    for (const item of dupSource) {
      if (item.willChangeOnReplace) dupMatches++;
    }
    let uniqueMatches = 0;
    if (effectiveEditScope === 'all' || effectiveEditScope === 'filtered') {
      const uniqSource = effectiveEditScope === 'filtered' ? filteredUniques : normalizedUniques;
      for (const u of uniqSource) {
        const uid = u.entryId || u.keyword.id;
        const cur = editedTexts[uid] ?? u.keyword.text;
        const next = applyBatchReplace(cur, findText, replaceWithText, matchCase)
          .replace(/\s{2,}/g, ' ')
          .trim();
        if (next !== cur) uniqueMatches++;
      }
    }
    return {
      dupMatches,
      uniqueMatches,
      total: dupMatches + uniqueMatches,
    };
  }, [findText, replaceWithText, matchCase, effectiveEditScope, resolvedItems, filteredItems, normalizedUniques, filteredUniques, editedTexts]);

  // Summary counters
  const summary = useMemo(() => {
    let mergeCount = 0;
    let newModifiedCount = 0;
    let copyDuplicateCount = 0;
    let skipCount = 0;
    let selectableCount = 0;
    let selectedCheckedCount = 0;

    for (const item of resolvedItems) {
      if (item.resolution === 'merge') mergeCount++;
      else if (item.resolution === 'new-modified') newModifiedCount++;
      else if (item.resolution === 'insert-copy') copyDuplicateCount++;
      else skipCount++;

      if (!item.isNewModified && item.currentText.trim()) {
        selectableCount++;
        if (item.isCheckedForMerge) selectedCheckedCount++;
      }
    }

    const totalEditedCount =
      resolvedItems.filter((i) => i.isModified).length + uniqueEditedCount;

    const totalToProcess =
      mergeCount + newModifiedCount + copyDuplicateCount + normalizedUniques.length;

    return {
      mergeCount,
      newModifiedCount,
      copyDuplicateCount,
      skipCount,
      selectableCount,
      selectedCheckedCount,
      totalEditedCount,
      totalToProcess,
    };
  }, [resolvedItems, uniqueEditedCount, normalizedUniques.length]);

  if (!isOpen) return null;

  const totalMovingCount = duplicatesToMerge.length + normalizedUniques.length;
  const displayedItems = filteredItems.slice(0, displayLimit);
  const hiddenCount = filteredItems.length - displayedItems.length;

  const handleToggleItem = (id: string) => {
    setMergeSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setMergeSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredItems) {
        if (!item.isNewModified && item.currentText.trim()) {
          next.add(item.id);
        }
      }
      return next;
    });
  };

  const handleDeselectAllFiltered = () => {
    setMergeSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredItems) {
        next.delete(item.id);
      }
      return next;
    });
  };

  const handleApplyReplace = () => {
    if (!findText || liveReplaceMatches.total === 0) return;
    const filteredDupIds = effectiveEditScope === 'filtered' ? new Set(filteredItems.map((i) => i.id)) : null;
    const filteredUniqueIds = effectiveEditScope === 'filtered'
      ? new Set(filteredUniques.map((u) => u.entryId || u.keyword.id))
      : null;

    setEditedTexts((prev) => {
      const next = { ...prev };
      for (const pair of duplicatesToMerge) {
        const id = pair.entryId || pair.movingKeyword.id;
        if (filteredDupIds && !filteredDupIds.has(id)) continue;
        const cur = next[id] ?? pair.movingKeyword.text;
        const updated = applyBatchReplace(cur, findText, replaceWithText, matchCase)
          .replace(/\s{2,}/g, ' ')
          .trim();
        if (updated !== cur) {
          next[id] = updated;
        }
      }
      if (effectiveEditScope === 'all' || effectiveEditScope === 'filtered') {
        for (const u of normalizedUniques) {
          const id = u.entryId || u.keyword.id;
          if (filteredUniqueIds && !filteredUniqueIds.has(id)) continue;
          const cur = next[id] ?? u.keyword.text;
          const updated = applyBatchReplace(cur, findText, replaceWithText, matchCase)
            .replace(/\s{2,}/g, ' ')
            .trim();
          if (updated !== cur) {
            next[id] = updated;
          }
        }
      }
      return next;
    });
    setFindText('');
    setReplaceWithText('');
  };

  const handleApplyAppend = (position: AppendPosition, textToAdd: string) => {
    if (!textToAdd || textToAdd.trim().length === 0) return;
    const filteredDupIds = effectiveEditScope === 'filtered' ? new Set(filteredItems.map((i) => i.id)) : null;
    const filteredUniqueIds = effectiveEditScope === 'filtered'
      ? new Set(filteredUniques.map((u) => u.entryId || u.keyword.id))
      : null;

    setEditedTexts((prev) => {
      const next = { ...prev };
      for (const pair of duplicatesToMerge) {
        const id = pair.entryId || pair.movingKeyword.id;
        if (filteredDupIds && !filteredDupIds.has(id)) continue;
        const cur = next[id] ?? pair.movingKeyword.text;
        const updated = applyAppendToPhrase(cur, position, textToAdd);
        if (updated && updated !== cur) {
          next[id] = updated;
        }
      }
      if (effectiveEditScope === 'all' || effectiveEditScope === 'filtered') {
        for (const u of normalizedUniques) {
          const id = u.entryId || u.keyword.id;
          if (filteredUniqueIds && !filteredUniqueIds.has(id)) continue;
          const cur = next[id] ?? u.keyword.text;
          const updated = applyAppendToPhrase(cur, position, textToAdd);
          if (updated && updated !== cur) {
            next[id] = updated;
          }
        }
      }
      return next;
    });
  };

  const handleResetEdits = () => {
    setEditedTexts({});
    setFindText('');
    setReplaceWithText('');
  };

  const handleConfirmClick = () => {
    const mergedPairs: { existingKeyword: Keyword; movingKeyword: Keyword; targetGroupId?: string }[] = [];
    const keywordsToInsert: { sourceKeyword: Keyword; finalText: string; targetGroupId?: string }[] = [];
    const uniqueUpdates: { keyword: Keyword; finalText: string; targetGroupId?: string }[] = [];

    for (const item of resolvedItems) {
      if (item.resolution === 'merge') {
        mergedPairs.push({
          existingKeyword: item.matchedTarget,
          movingKeyword: item.pair.movingKeyword,
          targetGroupId: item.pair.targetGroupId,
        });
      } else if (item.resolution === 'new-modified' || item.resolution === 'insert-copy') {
        keywordsToInsert.push({
          sourceKeyword: item.pair.movingKeyword,
          finalText: item.currentText.trim(),
          targetGroupId: item.pair.targetGroupId,
        });
      }
    }

    for (const u of normalizedUniques) {
      const uid = u.entryId || u.keyword.id;
      const finalText = (editedTexts[uid] ?? u.keyword.text).trim();
      if (finalText) {
        uniqueUpdates.push({
          keyword: u.keyword,
          finalText,
          targetGroupId: u.targetGroupId,
        });
      }
    }

    onConfirm({
      mergedPairs,
      keywordsToInsert,
      uniqueUpdates,
    });
  };

  const confirmDisabled = summary.totalToProcess === 0;

  return (
    <>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => {
        if (isFilterPanelOpen) {
          setIsFilterPanelOpen(false);
          return;
        }
        onClose();
      }}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-3xl flex flex-col shadow-2xl border border-slate-200 max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Compact Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-200/60 shrink-0">
              <GitMerge size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                {mode === 'copy'
                  ? 'Копирование с совпадениями'
                  : 'Перенос с совпадениями'}
              </h2>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                Целевая группа:{' '}
                <span className="font-bold text-slate-800">«{targetGroupName}»</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        {/* Compact Summary Strip */}
        <div className="shrink-0 px-4 py-2 bg-slate-50/90 border-b border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 font-bold">
            Всего: <strong className="text-slate-900">{totalMovingCount.toLocaleString()}</strong>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-bold">
            Совпадений: <strong>{duplicatesToMerge.length.toLocaleString()}</strong>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
            Новых сразу: <strong>{normalizedUniques.length.toLocaleString()}</strong>
          </span>

          <div className="h-3.5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

          <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold">
            Объединить: <strong>{summary.mergeCount.toLocaleString()}</strong>
          </span>
          {summary.newModifiedCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-emerald-100/80 border border-emerald-300 text-emerald-800 font-bold">
              Новых изменённых: <strong>{summary.newModifiedCount.toLocaleString()}</strong>
            </span>
          )}
          {summary.copyDuplicateCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-bold">
              Копией (дубль): <strong>{summary.copyDuplicateCount.toLocaleString()}</strong>
            </span>
          )}
          {summary.skipCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-slate-200/70 border border-slate-300 text-slate-600 font-bold">
              Пропуск: <strong>{summary.skipCount.toLocaleString()}</strong>
            </span>
          )}
        </div>

        {/* Built-in Find & Replace + Append Bar */}
        <div className="shrink-0 px-4 py-2.5 bg-indigo-50/40 border-b border-indigo-100/80 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-900">
              <Replace size={13} className="text-indigo-600 shrink-0" />
              <span>Найти и заменить или дописать слова (чтобы вставить новые фразы)</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(normalizedUniques.length > 0 || hasListFilter) && (
                <div className="inline-flex rounded-md border border-indigo-200/80 bg-white p-0.5 text-[10px] font-bold">
                  {hasListFilter && (
                    <button
                      type="button"
                      onClick={() => setReplaceScope('filtered')}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        effectiveEditScope === 'filtered'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      По фильтру ({filteredItems.length + filteredUniques.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setReplaceScope('all')}
                    className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                      effectiveEditScope === 'all'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Во всех ({totalMovingCount})
                  </button>
                  {normalizedUniques.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setReplaceScope('duplicates')}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        effectiveEditScope === 'duplicates'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Только дубли ({duplicatesToMerge.length})
                    </button>
                  )}
                </div>
              )}
              {summary.totalEditedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetEdits}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Отменить все изменения текста в этом окне"
                >
                  <RotateCcw size={11} />
                  Сброс ({summary.totalEditedCount})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
            <div className="relative flex-1 min-w-[120px]">
              <input
                type="text"
                placeholder="Найти (например: москва)"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyReplace();
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-indigo-500 font-medium text-slate-800 placeholder:text-slate-400"
              />
            </div>

            <ArrowRight size={13} className="text-slate-400 shrink-0 hidden sm:block" />

            <div className="relative flex-1 min-w-[120px]">
              <input
                type="text"
                placeholder="Заменить на (или пусто)"
                value={replaceWithText}
                onChange={(e) => setReplaceWithText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyReplace();
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-indigo-500 font-medium text-slate-800 placeholder:text-slate-400"
              />
            </div>

            <button
              type="button"
              onClick={() => setMatchCase((v) => !v)}
              title="Учитывать регистр"
              className={`px-2 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer shrink-0 ${
                matchCase
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Aa
            </button>

            <button
              type="button"
              onClick={handleApplyReplace}
              disabled={!findText || liveReplaceMatches.total === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0 flex items-center gap-1.5"
            >
              <span>Заменить</span>
              {findText && (
                <span className="px-1.5 py-0.2 rounded bg-white/20 text-[10px] font-mono">
                  {liveReplaceMatches.total}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsAppendModalOpen(true)}
              disabled={targetKeywordsForAppend.length === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-700 disabled:bg-slate-200 disabled:text-slate-400 text-white transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0 flex items-center gap-1.5 shadow-2xs"
              title="Дописать слово или часть слова в начало или конец фраз"
            >
              <Type size={13} className="shrink-0" />
              <span>Дописать</span>
            </button>
          </div>
        </div>

        {/* List Toolbar: Checkboxes & Unchecked Action & Filter & Search */}
        <div className="shrink-0 px-4 py-2 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                disabled={summary.selectableCount === 0}
                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
              >
                Отметить все
              </button>
              <button
                type="button"
                onClick={handleDeselectAllFiltered}
                disabled={summary.selectableCount === 0}
                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
              >
                Снять все
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <span className="font-semibold">Если снята галочка:</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setUncheckedAction('insert-copy')}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                    uncheckedAction === 'insert-copy'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Не объединять с существующей — вставить отдельной копией в группу"
                >
                  {mode === 'copy' ? 'Вставить копией' : 'Перенести копией'}
                </button>
                <button
                  type="button"
                  onClick={() => setUncheckedAction('skip')}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                    uncheckedAction === 'skip'
                      ? 'bg-slate-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title={
                    mode === 'copy'
                      ? 'Не копировать и не объединять снятые фразы'
                      : 'Оставить снятые фразы в исходной группе'
                  }
                >
                  {mode === 'copy' ? 'Не добавлять' : 'Оставить в исходной'}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <button
              ref={filterBtnRef}
              type="button"
              data-filter-button="true"
              onClick={() => setIsFilterPanelOpen((prev) => !prev)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer border whitespace-nowrap shrink-0 ${
                activeFilterRulesCount > 0
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : isFilterPanelOpen
                  ? 'bg-slate-100 text-slate-800 border-slate-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
              title="Фильтр фраз (Есть / Нет / Повтор / Кол-во слов)"
            >
              <ListFilter size={13} />
              <span>Фильтры</span>
              {activeFilterRulesCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-white text-blue-700 text-[9px] font-black">
                  {activeFilterRulesCount}
                </span>
              )}
            </button>

            <div className="relative flex-1 sm:w-40">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                placeholder={`Поиск (${duplicatesToMerge.length})...`}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDisplayLimit(150);
                }}
                className="w-full pl-7 pr-6 py-1 text-xs border border-slate-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Очистить поиск"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Active Filter Banner */}
        {activeFilterRulesCount > 0 && (
          <div className="shrink-0 px-4 py-1.5 bg-amber-50/70 border-b border-amber-100 flex items-center justify-between gap-2 text-[11px] font-medium text-amber-900">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <span className="truncate">
                Активен фильтр: в списке <strong>{filteredItems.length.toLocaleString()}</strong> из{' '}
                <strong>{resolvedItems.length.toLocaleString()}</strong>
                {normalizedUniques.length > 0 && (
                  <>
                    {' '}
                    (новых: <strong>{filteredUniques.length.toLocaleString()}</strong> из{' '}
                    <strong>{normalizedUniques.length.toLocaleString()}</strong>)
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                data-filter-button="true"
                onClick={() => setIsFilterPanelOpen(true)}
                className="font-bold text-amber-700 hover:text-amber-900 underline text-[10px] cursor-pointer"
              >
                Настроить
              </button>
              <button
                type="button"
                onClick={() => setFilterRules([])}
                className="font-bold text-rose-600 hover:text-rose-800 underline text-[10px] cursor-pointer"
              >
                Сбросить
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Middle List */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/60 p-2.5 space-y-1.5 custom-scrollbar">
          {displayedItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Ничего не найдено
            </div>
          ) : (
            displayedItems.map((item) => {
              const movingFreq = item.pair.movingKeyword.frequency;
              const movingExact = item.pair.movingKeyword.exactFrequency;
              const existingFreq = item.matchedTarget.frequency;
              const existingExact = item.matchedTarget.exactFrequency;
              const hasFreqInfo =
                (movingFreq !== undefined && movingFreq > 0) ||
                (existingFreq !== undefined && existingFreq > 0);

              const rowBorderClass =
                item.resolution === 'insert-copy'
                  ? 'bg-rose-50/80 border-rose-200/90 hover:border-rose-300'
                  : item.resolution === 'new-modified'
                  ? 'bg-emerald-50/70 border-emerald-200/90 hover:border-emerald-300'
                  : item.resolution === 'skip'
                  ? 'bg-slate-100/70 border-slate-200/80 opacity-75'
                  : 'bg-white border-slate-200/80 hover:border-indigo-300';

              return (
                <label
                  key={item.id}
                  className={`px-3 py-2 border rounded-xl transition-colors flex items-start gap-2.5 cursor-pointer select-none ${rowBorderClass}`}
                >
                  <input
                    type="checkbox"
                    checked={item.isNewModified ? true : item.isCheckedForMerge}
                    disabled={item.isNewModified || !item.currentText.trim()}
                    onChange={() => handleToggleItem(item.id)}
                    className="mt-0.5 h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 cursor-pointer disabled:opacity-50 shrink-0"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-800 font-mono truncate">
                          {item.currentText || (
                            <span className="italic text-slate-400">(пустая строка)</span>
                          )}
                        </div>

                        {item.isModified && (
                          <div className="text-[10px] text-slate-400 font-mono line-through truncate">
                            {item.originalText}
                          </div>
                        )}

                        {item.willChangeOnReplace && (
                          <div className="text-[10px] text-indigo-600 font-mono truncate flex items-center gap-1 mt-0.5">
                            <ArrowRight size={10} className="shrink-0" />
                            <span>
                              будет:{' '}
                              {item.previewText || (
                                <span className="italic text-rose-500">(пусто)</span>
                              )}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {showTargetGroupBadges && item.pair.targetGroupName && (
                          <span
                            className="px-1.5 py-0.5 bg-slate-100 text-slate-600 border border-slate-200 rounded text-[10px] font-medium max-w-[130px] truncate"
                            title={item.pair.targetGroupName}
                          >
                            {item.pair.targetGroupName}
                          </span>
                        )}
                        {item.resolution === 'merge' && (
                          <span className="shrink-0 px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200/70 rounded-md text-[10px] font-bold">
                            Объединить
                          </span>
                        )}
                        {item.resolution === 'new-modified' && (
                          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-md text-[10px] font-bold">
                            <Sparkles size={10} />
                            Новая (изменена)
                          </span>
                        )}
                        {item.resolution === 'insert-copy' && (
                          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 bg-rose-100 text-rose-800 border border-rose-300 rounded-md text-[10px] font-bold">
                            <CopyPlus size={10} />
                            {mode === 'copy' ? 'Копией (дубль)' : 'Перенести копией'}
                          </span>
                        )}
                        {item.resolution === 'skip' && (
                          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 bg-slate-200 text-slate-600 border border-slate-300 rounded-md text-[10px] font-bold">
                            <Ban size={10} />
                            Пропуск
                          </span>
                        )}
                      </div>
                    </div>

                    {hasFreqInfo && item.resolution === 'merge' && (
                      <div className="text-[10px] text-slate-400 flex items-center gap-1.5 font-mono mt-0.5">
                        <span>
                          В целевой:{' '}
                          {existingFreq
                            ? `${existingFreq.toLocaleString()} / ${existingExact ?? 0}`
                            : '—'}
                        </span>
                        <ArrowRight size={10} className="text-slate-300 shrink-0" />
                        <span>
                          {mode === 'copy' ? 'Копируемая:' : 'Переносимая:'}{' '}
                          {movingFreq
                            ? `${movingFreq.toLocaleString()} / ${movingExact ?? 0}`
                            : '—'}
                        </span>
                      </div>
                    )}
                  </div>
                </label>
              );
            })
          )}

          {hiddenCount > 0 && (
            <div className="pt-1 pb-2 flex justify-center">
              <button
                type="button"
                onClick={() => setDisplayLimit((prev) => prev + 200)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer shadow-2xs"
              >
                Показать ещё ({Math.min(200, hiddenCount)} из {hiddenCount.toLocaleString()})
              </button>
            </div>
          )}
        </div>

        {/* Pinned Footer Actions */}
        <div className="shrink-0 flex items-center gap-2.5 px-4 py-3 bg-white border-t border-slate-100">
          <button
            type="button"
            disabled={confirmDisabled}
            onClick={handleConfirmClick}
            className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl font-bold text-xs tracking-wide shadow-md shadow-indigo-100 hover:shadow-lg transition-all cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2 active:scale-[0.99]"
          >
            <Check size={15} />
            <span>
              {mode === 'copy'
                ? `Выполнить копирование (${summary.totalToProcess.toLocaleString()})`
                : `Выполнить перенос (${summary.totalToProcess.toLocaleString()})`}
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all cursor-pointer active:scale-[0.99]"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>

    {/* Chained Filter Panel (same behavior as main phrases table) */}
    <ChainedFilterPanel
      isOpen={isFilterPanelOpen}
      onClose={() => setIsFilterPanelOpen(false)}
      rules={filterRules}
      onRulesChange={(next) => {
        setFilterRules(next);
        setDisplayLimit(150);
      }}
      totalPhrasesCount={totalMovingCount}
      filteredPhrasesCount={filterOnlyMatchedCount}
      buttonRef={filterBtnRef}
    />

    {/* Append Words Modal ("Дописать в начало / в конец") */}
    <AppendWordsModal
      isOpen={isAppendModalOpen}
      onClose={() => setIsAppendModalOpen(false)}
      selectedKeywords={targetKeywordsForAppend}
      onConfirmAppend={handleApplyAppend}
    />
    </>
  );
};
