import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  ArrowLeftRight,
  X,
  ListFilter,
  Undo2,
  RotateCcw,
  Check,
  GripVertical,
  Info,
} from 'lucide-react';
import { Keyword, Group, FilterRule } from '../types';
import { ChainedFilterPanel, filterKeywordsWithRules, isRuleActive } from './ChainedFilterPanel';

interface WordOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  keywords: Keyword[]; // Filtered phrases from selected group(s)
  groupMap: Map<string, Group>;
  showGroupBadge: boolean;
  onApplyChanges: (updates: Map<string, string>) => void;
}

interface DraftPhraseItem {
  id: string;
  originalText: string;
  text: string;
  groupId: string;
}

interface DragState {
  sourcePhraseId: string;
  fromIdx: number;
  word: string;
}

interface DropTarget {
  phraseId: string;
  insertBeforeIdx: number; // 0 .. tokens.length in the source phrase
}

const ROW_HEIGHT = 46;
const OVERSCAN = 12;

function tokenizePhrase(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

/**
 * Applies a single token drag from `fromIdx` to `insertBeforeIdx` (in source phrase tokens)
 * across all currently filtered phrases in the modal.
 * Exact word match only (case-insensitive, NO inflections/stemming).
 * Phrases that do not contain the exact word remain untouched.
 */
function applyWordMoveAcrossPhrases(
  sourcePhraseId: string,
  srcTokens: string[],
  fromIdx: number,
  insertBeforeIdx: number,
  targetPhrases: DraftPhraseItem[],
  currentDrafts: Map<string, string>
): { nextDrafts: Map<string, string>; affectedCount: number; description: string } | null {
  if (insertBeforeIdx === fromIdx || insertBeforeIdx === fromIdx + 1) {
    return null;
  }

  const draggedWord = srcTokens[fromIdx];
  if (!draggedWord) return null;

  const movedLower = draggedWord.toLowerCase();
  const srcRemaining = srcTokens.filter((_, idx) => idx !== fromIdx);
  const destIdx = Math.max(
    0,
    Math.min(srcRemaining.length, insertBeforeIdx > fromIdx ? insertBeforeIdx - 1 : insertBeforeIdx)
  );

  const newSrcTokens = [...srcRemaining];
  newSrcTokens.splice(destIdx, 0, draggedWord);

  const isToStart = destIdx === 0;
  const isToEnd = destIdx === newSrcTokens.length - 1;
  const draggedLeft = destIdx < fromIdx;

  const prevAnchorLower = !isToStart ? newSrcTokens[destIdx - 1]?.toLowerCase() : null;
  const nextAnchorLower = !isToEnd ? newSrcTokens[destIdx + 1]?.toLowerCase() : null;

  const nextDrafts = new Map(currentDrafts);
  let affectedCount = 0;

  for (let i = 0; i < targetPhrases.length; i++) {
    const item = targetPhrases[i];
    const curText = item.text;

    if (item.id === sourcePhraseId) {
      const updated = newSrcTokens.join(' ');
      if (updated !== curText) {
        if (updated === item.originalText) nextDrafts.delete(item.id);
        else nextDrafts.set(item.id, updated);
        affectedCount++;
      }
      continue;
    }

    const qTokens = tokenizePhrase(curText);
    const matchIdx = qTokens.findIndex((t) => t.toLowerCase() === movedLower);
    if (matchIdx === -1) {
      // Exact word is absent -> phrase remains untouched
      continue;
    }

    const matchedToken = qTokens[matchIdx];
    const rem = qTokens.filter((_, idx) => idx !== matchIdx);

    let targetPos: number;
    if (isToStart) {
      targetPos = 0;
    } else if (isToEnd) {
      targetPos = rem.length;
    } else if (draggedLeft) {
      const nextIdx = nextAnchorLower
        ? rem.findIndex((t) => t.toLowerCase() === nextAnchorLower)
        : -1;
      if (nextIdx !== -1) {
        targetPos = nextIdx;
      } else {
        const prevIdx = prevAnchorLower
          ? rem.findIndex((t) => t.toLowerCase() === prevAnchorLower)
          : -1;
        targetPos = prevIdx !== -1 ? prevIdx + 1 : Math.min(destIdx, rem.length);
      }
    } else {
      const prevIdx = prevAnchorLower
        ? rem.findIndex((t) => t.toLowerCase() === prevAnchorLower)
        : -1;
      if (prevIdx !== -1) {
        targetPos = prevIdx + 1;
      } else {
        const nextIdx = nextAnchorLower
          ? rem.findIndex((t) => t.toLowerCase() === nextAnchorLower)
          : -1;
        targetPos = nextIdx !== -1 ? nextIdx : Math.min(destIdx, rem.length);
      }
    }

    const updatedTokens = [...rem];
    updatedTokens.splice(targetPos, 0, matchedToken);
    const updatedText = updatedTokens.join(' ');

    if (updatedText !== curText) {
      if (updatedText === item.originalText) nextDrafts.delete(item.id);
      else nextDrafts.set(item.id, updatedText);
      affectedCount++;
    }
  }

  let placementText = '';
  if (isToStart) {
    placementText = 'в начало';
  } else if (isToEnd) {
    placementText = 'в конец';
  } else if (draggedLeft && newSrcTokens[destIdx + 1]) {
    placementText = `перед «${newSrcTokens[destIdx + 1]}»`;
  } else if (newSrcTokens[destIdx - 1]) {
    placementText = `после «${newSrcTokens[destIdx - 1]}»`;
  } else {
    placementText = `на позицию ${destIdx + 1}`;
  }

  return {
    nextDrafts,
    affectedCount,
    description: `Слово «${draggedWord}» перемещено ${placementText} (${affectedCount} фр.)`,
  };
}

export const WordOrderModal: React.FC<WordOrderModalProps> = ({
  isOpen,
  onClose,
  keywords,
  groupMap,
  showGroupBadge,
  onApplyChanges,
}) => {
  const [draftMap, setDraftMap] = useState<Map<string, string>>(() => new Map());
  const [undoStack, setUndoStack] = useState<Map<string, string>[]>([]);
  const [modalFilterRules, setModalFilterRules] = useState<FilterRule[]>([]);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [lastActionInfo, setLastActionInfo] = useState<string>('');
  const [hoveredWordLower, setHoveredWordLower] = useState<string | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [visibleRange, setVisibleRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 40,
  });

  // Reset modal internal state each time it opens
  useEffect(() => {
    if (isOpen) {
      setDraftMap(new Map());
      setUndoStack([]);
      setModalFilterRules([]);
      setIsFilterOpen(false);
      setLastActionInfo('');
      setHoveredWordLower(null);
      setDragState(null);
      setDropTarget(null);
      if (listScrollRef.current) {
        listScrollRef.current.scrollTop = 0;
      }
    }
  }, [isOpen]);

  // Build current draft items list
  const draftItems = useMemo<DraftPhraseItem[]>(() => {
    return keywords.map((k) => ({
      id: k.id,
      originalText: k.text,
      text: draftMap.get(k.id) ?? k.text,
      groupId: k.groupId,
    }));
  }, [keywords, draftMap]);

  // Apply modal-local filter rules
  const filteredItems = useMemo<DraftPhraseItem[]>(() => {
    return filterKeywordsWithRules(draftItems, modalFilterRules);
  }, [draftItems, modalFilterRules]);

  const activeFilterCount = useMemo(
    () => modalFilterRules.filter((r) => r.active !== false && isRuleActive(r)).length,
    [modalFilterRules]
  );

  // Windowed virtualization calculation
  const recomputeVisibleRange = useCallback(() => {
    const len = filteredItems.length;
    if (len === 0) {
      setVisibleRange({ start: 0, end: 0 });
      return;
    }
    const el = listScrollRef.current;
    if (!el) {
      setVisibleRange({ start: 0, end: Math.min(len, 40) });
      return;
    }
    const scrollTop = el.scrollTop;
    const clientHeight = el.clientHeight || 500;
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const end = Math.min(len, Math.ceil((scrollTop + clientHeight) / ROW_HEIGHT) + OVERSCAN);
    setVisibleRange((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end }
    );
  }, [filteredItems.length]);

  useEffect(() => {
    if (!isOpen) return;
    recomputeVisibleRange();
    const el = listScrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => recomputeVisibleRange());
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isOpen, recomputeVisibleRange]);

  const handleListScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      recomputeVisibleRange();
    });
  }, [recomputeVisibleRange]);

  const handleCommitMove = useCallback(
    (sourcePhraseId: string, fromIdx: number, insertBeforeIdx: number) => {
      const sourceItem = filteredItems.find((item) => item.id === sourcePhraseId);
      if (!sourceItem) return;
      const srcTokens = tokenizePhrase(sourceItem.text);
      const result = applyWordMoveAcrossPhrases(
        sourcePhraseId,
        srcTokens,
        fromIdx,
        insertBeforeIdx,
        filteredItems,
        draftMap
      );
      if (!result) return;

      setUndoStack((prev) => [...prev.slice(-24), draftMap]);
      setDraftMap(result.nextDrafts);
      setLastActionInfo(result.description);
    },
    [filteredItems, draftMap]
  );

  const handleUndoStep = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setDraftMap(previous);
    setLastActionInfo('Последнее перемещение отменено');
  };

  const handleResetAll = () => {
    if (draftMap.size === 0) return;
    setUndoStack((prev) => [...prev.slice(-24), draftMap]);
    setDraftMap(new Map());
    setLastActionInfo('Все изменения сброшены к исходным фразам');
  };

  const handleConfirm = () => {
    if (draftMap.size > 0) {
      onApplyChanges(draftMap);
    }
    onClose();
  };

  if (!isOpen) return null;

  const modifiedTotalCount = draftMap.size;
  const activeHighlightWord = dragState ? dragState.word.toLowerCase() : hoveredWordLower;

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[240] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={() => {
        if (!isFilterOpen) onClose();
      }}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-5xl h-[88vh] max-h-[820px] shadow-2xl border border-slate-100 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !isFilterOpen) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {/* Modal Header */}
        <div className="shrink-0 px-5 py-3.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center border border-violet-200/80 shrink-0">
              <ArrowLeftRight size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight truncate">
                Порядок слов во фразах
              </h3>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                Перетащите любое слово или цифру — позиция обновится во всех отфильтрованных фразах с этим точным словом
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer shrink-0"
            title="Закрыть (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Toolbar inside Modal (Filter + Undo + Reset + Stats) */}
        <div className="shrink-0 px-5 py-2.5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={filterBtnRef}
              type="button"
              onClick={() => setIsFilterOpen((prev) => !prev)}
              className={`flex items-center gap-1.5 px-3.5 h-8 rounded-xl font-bold text-xs transition-all cursor-pointer border whitespace-nowrap ${
                activeFilterCount > 0
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-100'
                  : isFilterOpen
                  ? 'bg-slate-100 text-slate-800 border-slate-300'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ListFilter size={14} />
              <span>Фильтры</span>
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-white text-blue-700 text-[10px] font-black">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleUndoStep}
              disabled={undoStack.length === 0}
              className="flex items-center gap-1.5 px-3 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Отменить последнее перемещение"
            >
              <Undo2 size={13} />
              <span>Отменить шаг</span>
            </button>

            <button
              type="button"
              onClick={handleResetAll}
              disabled={modifiedTotalCount === 0}
              className="flex items-center gap-1.5 px-3 h-8 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-600 font-bold text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Вернуть все фразы к исходному виду"
            >
              <RotateCcw size={13} />
              <span>Сбросить всё</span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
            <span>
              Показано: <strong className="text-slate-800">{filteredItems.length.toLocaleString()}</strong>
              {filteredItems.length !== keywords.length && (
                <span className="text-slate-400"> из {keywords.length.toLocaleString()}</span>
              )}
            </span>
            {modifiedTotalCount > 0 && (
              <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg text-[11px] font-bold">
                Изменено: {modifiedTotalCount.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {/* Last Action / Usage Hint Strip */}
        <div className="shrink-0 px-5 py-1.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 text-slate-600 font-medium min-w-0">
            <Info size={13} className="text-violet-500 shrink-0" />
            <span className="truncate">
              {lastActionInfo ||
                'Возьмитесь за любое слово и перетащите в начало, середину или конец фразы. Изменения применятся только к точным совпадениям слова.'}
            </span>
          </div>
        </div>

        {/* Virtualized Draggable Phrases List */}
        <div
          ref={listScrollRef}
          onScroll={handleListScroll}
          className="flex-1 min-h-0 overflow-y-auto custom-scrollbar bg-white"
        >
          {filteredItems.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs font-medium p-8">
              <span>Нет фраз, подходящих под текущий фильтр</span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => setModalFilterRules([])}
                  className="mt-2 text-blue-600 hover:underline font-bold cursor-pointer"
                >
                  Сбросить фильтр окна
                </button>
              )}
            </div>
          ) : (
            <div
              style={{
                height: filteredItems.length * ROW_HEIGHT,
                position: 'relative',
              }}
            >
              <div
                style={{
                  transform: `translateY(${visibleRange.start * ROW_HEIGHT}px)`,
                }}
              >
                {filteredItems
                  .slice(visibleRange.start, visibleRange.end)
                  .map((item, localIdx) => {
                    const globalIdx = visibleRange.start + localIdx;
                    const tokens = tokenizePhrase(item.text);
                    const isChanged = item.text !== item.originalText;
                    const isSourceRow = dragState?.sourcePhraseId === item.id;
                    const rowDropIdx =
                      isSourceRow && dropTarget?.phraseId === item.id
                        ? dropTarget.insertBeforeIdx
                        : null;
                    const grpName = showGroupBadge ? groupMap.get(item.groupId)?.name : undefined;

                    return (
                      <div
                        key={item.id}
                        style={{ height: ROW_HEIGHT }}
                        onDragOver={(e) => {
                          if (!isSourceRow || !dragState) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          // Fallback if hovering empty right area of the row
                          const targetEl = e.target as HTMLElement;
                          if (!targetEl.closest('[data-word-chip="true"]')) {
                            const rowRect = e.currentTarget.getBoundingClientRect();
                            const insertBeforeIdx =
                              e.clientX < rowRect.left + 80 ? 0 : tokens.length;
                            setDropTarget((prev) =>
                              prev?.phraseId === item.id &&
                              prev?.insertBeforeIdx === insertBeforeIdx
                                ? prev
                                : { phraseId: item.id, insertBeforeIdx }
                            );
                          }
                        }}
                        onDrop={(e) => {
                          if (!isSourceRow || !dragState) return;
                          e.preventDefault();
                          const targetIdx =
                            dropTarget?.phraseId === item.id
                              ? dropTarget.insertBeforeIdx
                              : tokens.length;
                          handleCommitMove(item.id, dragState.fromIdx, targetIdx);
                          setDragState(null);
                          setDropTarget(null);
                        }}
                        className={`px-5 flex items-center gap-3 border-b border-slate-100/90 transition-colors ${
                          isSourceRow
                            ? 'bg-violet-50/40 ring-1 ring-inset ring-violet-200'
                            : isChanged
                            ? 'bg-emerald-50/45 hover:bg-emerald-50/75'
                            : 'hover:bg-slate-50/70'
                        }`}
                      >
                        {/* Row Number */}
                        <span className="w-10 shrink-0 text-right text-[11px] font-semibold tabular-nums text-slate-400 select-none">
                          {globalIdx + 1}
                        </span>

                        {/* Draggable Word Tokens */}
                        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                          {tokens.map((tok, tokIdx) => {
                            const isBeingDragged =
                              isSourceRow && dragState?.fromIdx === tokIdx;
                            const isSameHighlighted =
                              activeHighlightWord !== null &&
                              tok.toLowerCase() === activeHighlightWord &&
                              !isBeingDragged;
                            const showDropLeft =
                              rowDropIdx === tokIdx &&
                              dragState?.fromIdx !== tokIdx &&
                              dragState?.fromIdx !== tokIdx - 1;
                            const showDropRight =
                              tokIdx === tokens.length - 1 &&
                              rowDropIdx === tokens.length &&
                              dragState?.fromIdx !== tokens.length - 1;

                            return (
                              <React.Fragment key={`${item.id}_${tokIdx}`}>
                                {showDropLeft && (
                                  <div className="w-1 h-6 rounded-full bg-violet-600 shrink-0 shadow-xs" />
                                )}
                                <span
                                  data-word-chip="true"
                                  draggable={tokens.length > 1}
                                  onMouseEnter={() => setHoveredWordLower(tok.toLowerCase())}
                                  onMouseLeave={() => setHoveredWordLower(null)}
                                  onDragStart={(e) => {
                                    e.dataTransfer.effectAllowed = 'move';
                                    e.dataTransfer.setData('text/plain', tok);
                                    setDragState({
                                      sourcePhraseId: item.id,
                                      fromIdx: tokIdx,
                                      word: tok,
                                    });
                                    setDropTarget(null);
                                  }}
                                  onDragOver={(e) => {
                                    if (!isSourceRow || !dragState) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    e.dataTransfer.dropEffect = 'move';
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const isLeftHalf = e.clientX < rect.left + rect.width / 2;
                                    const insertIdx = isLeftHalf ? tokIdx : tokIdx + 1;
                                    setDropTarget((prev) =>
                                      prev?.phraseId === item.id &&
                                      prev?.insertBeforeIdx === insertIdx
                                        ? prev
                                        : { phraseId: item.id, insertBeforeIdx: insertIdx }
                                    );
                                  }}
                                  onDrop={(e) => {
                                    if (!isSourceRow || !dragState) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const isLeftHalf = e.clientX < rect.left + rect.width / 2;
                                    const insertIdx = isLeftHalf ? tokIdx : tokIdx + 1;
                                    handleCommitMove(item.id, dragState.fromIdx, insertIdx);
                                    setDragState(null);
                                    setDropTarget(null);
                                  }}
                                  onDragEnd={() => {
                                    setDragState(null);
                                    setDropTarget(null);
                                  }}
                                  title={
                                    tokens.length > 1
                                      ? `Перетащите «${tok}» в начало, середину или конец фразы`
                                      : tok
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold select-none shrink-0 transition-all ${
                                    tokens.length > 1
                                      ? 'cursor-grab active:cursor-grabbing'
                                      : 'cursor-default'
                                  } ${
                                    isBeingDragged
                                      ? 'opacity-40 bg-violet-100 border-violet-300 text-violet-700 scale-95'
                                      : isSameHighlighted
                                      ? 'bg-violet-50 border-violet-300 text-violet-800 shadow-2xs'
                                      : isChanged
                                      ? 'bg-white border-emerald-200 text-slate-800 hover:border-violet-300 hover:bg-violet-50/50'
                                      : 'bg-slate-50 border-slate-200/90 text-slate-800 hover:border-violet-300 hover:bg-violet-50/50'
                                  }`}
                                >
                                  {tokens.length > 1 && (
                                    <GripVertical
                                      size={11}
                                      className="text-slate-300 shrink-0 -ml-1"
                                    />
                                  )}
                                  <span>{tok}</span>
                                </span>
                                {showDropRight && (
                                  <div className="w-1 h-6 rounded-full bg-violet-600 shrink-0 shadow-xs" />
                                )}
                              </React.Fragment>
                            );
                          })}
                        </div>

                        {/* Status / Group Context */}
                        <div className="shrink-0 flex items-center gap-2">
                          {isChanged && (
                            <span
                              className="text-[10px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md"
                              title={`Было: ${item.originalText}`}
                            >
                              изм.
                            </span>
                          )}
                          {grpName && (
                            <span
                              className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md max-w-[140px] truncate"
                              title={grpName}
                            >
                              {grpName}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 px-5 py-3.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-3">
          <div className="text-[11px] font-medium text-slate-500">
            {modifiedTotalCount > 0
              ? `Будет обновлено фраз: ${modifiedTotalCount.toLocaleString()} (останутся в своих группах)`
              : 'Перетащите слово в любой фразе, чтобы изменить порядок слов'}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-bold hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={modifiedTotalCount === 0}
              className={`px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
                modifiedTotalCount === 0
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-200 cursor-pointer active:scale-98'
              }`}
            >
              <Check size={14} />
              <span>
                {modifiedTotalCount > 0
                  ? `Преобразовать (${modifiedTotalCount})`
                  : 'Преобразовать'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Independent Chained Filter Panel inside Modal */}
      <ChainedFilterPanel
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        rules={modalFilterRules}
        onRulesChange={setModalFilterRules}
        totalBaseCount={draftItems.length}
        totalMatchedCount={filteredItems.length}
        buttonRef={filterBtnRef}
      />
    </div>
  );
};
