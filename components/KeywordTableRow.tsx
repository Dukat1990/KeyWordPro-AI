import React, { memo, useMemo } from 'react';
import { Check, X, HelpCircle, Folder } from 'lucide-react';
import { Keyword, Group, VisibleColumns, TableColumnWidths } from '../types';

const EMPTY_GROUPS: Group[] = [];

interface KeywordTableRowProps {
  keyword: Keyword;
  isSelected: boolean;
  isEditing: boolean;
  editingText: string;
  onEditingTextChange: (text: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onStartEdit: (k: Keyword) => void;
  onSelect: (id: string, isShift: boolean, isCtrl: boolean) => void;
  hasNegativeWord: boolean;
  isDuplicateInGroup?: boolean;
  showGroupBadge: boolean;
  groupName?: string;
  otherGroups?: Group[];
  onSelectOtherGroup?: (groupId: string) => void;
  negativeMatches?: { originalText: string; groupName: string }[];
  visibleColumns: VisibleColumns;
  columnWidths: TableColumnWidths;
  isWordstatConnected: boolean;
  onSerpMouseEnter: (e: React.MouseEvent, queryText: string) => void;
  onSerpMouseLeave: () => void;
  editInputRef?: React.RefObject<HTMLInputElement>;
}

export const KeywordTableRow = memo<KeywordTableRowProps>(({
  keyword: k,
  isSelected,
  isEditing,
  editingText,
  onEditingTextChange,
  onSaveEdit,
  onCancelEdit,
  onStartEdit,
  onSelect,
  hasNegativeWord,
  isDuplicateInGroup = false,
  showGroupBadge,
  groupName,
  otherGroups: rawOtherGroups = EMPTY_GROUPS,
  onSelectOtherGroup,
  negativeMatches = [],
  visibleColumns,
  columnWidths,
  isWordstatConnected,
  onSerpMouseEnter,
  onSerpMouseLeave,
  editInputRef
}) => {
  const otherGroups = useMemo(() => {
    if (!rawOtherGroups || rawOtherGroups.length === 0) return EMPTY_GROUPS;
    if (rawOtherGroups.length === 1) {
      return rawOtherGroups[0].id !== k.groupId ? rawOtherGroups : EMPTY_GROUPS;
    }
    return rawOtherGroups.filter(g => g.id !== k.groupId);
  }, [rawOtherGroups, k.groupId]);

  const rowStateClass = isDuplicateInGroup
    ? isSelected
      ? 'bg-rose-100/90 border-rose-200/80 ring-1 ring-inset ring-blue-400/70'
      : 'bg-rose-50/90 hover:bg-rose-100/75 border-rose-100/80'
    : isSelected
    ? 'bg-blue-50/50 border-slate-50'
    : 'hover:bg-slate-50/50 border-slate-50';

  return (
    <div 
      className={`flex items-center px-6 h-[42px] box-border overflow-hidden border-b last:border-0 transition-colors group ${rowStateClass}`}
      onClick={(e) => {
        if (e.shiftKey) {
          e.preventDefault();
          onSelect(k.id, true, false);
        } else if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          onSelect(k.id, false, true);
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit(k);
      }}
    >
      {/* Selection Checkbox */}
      <div 
        style={{ width: 40, minWidth: 40 }}
        className="flex items-center shrink-0 cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          onSelect(k.id, e.shiftKey, e.ctrlKey || e.metaKey);
        }}
      >
        <input 
          type="checkbox" 
          checked={isSelected} 
          onChange={() => {}} 
          onClick={(e) => {
            e.stopPropagation();
            onSelect(k.id, e.shiftKey, e.ctrlKey || e.metaKey);
          }}
          className="h-4 w-4 rounded-md text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer" 
        />
      </div>

      {/* Keyword Text or In-Place Rename */}
      <div 
        style={{ width: `${columnWidths.phrase}px`, minWidth: `${columnWidths.phrase}px` }}
        className="shrink-0 min-w-0 pr-4"
      >
        {isEditing ? (
          <div 
            className="flex items-center gap-2" 
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <input 
              ref={editInputRef}
              className="flex-1 bg-white border border-blue-500 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800 outline-none shadow-sm focus:ring-2 focus:ring-blue-200"
              value={editingText}
              onChange={(e) => onEditingTextChange(e.target.value)}
              onBlur={onSaveEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSaveEdit();
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelEdit();
                }
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); onSaveEdit(); }}
              className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
              title="Сохранить (Enter)"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); onCancelEdit(); }}
              className="p-1 text-slate-400 hover:text-red-500 hover:bg-slate-100 rounded cursor-pointer"
              title="Отмена (Esc)"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <div 
            className="truncate cursor-text flex items-center gap-2 group/phrase"
            title="Двойной клик: редактировать. Shift / Ctrl + клик: выделить"
            onClick={(e) => {
              if (e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                onSelect(k.id, true, false);
              } else if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                e.stopPropagation();
                onSelect(k.id, false, true);
              }
            }}
          >
            <span className={`text-[11px] font-bold ${
                hasNegativeWord ? 'text-red-500' :
                k.aiSuggestedNegative ? 'text-orange-400 line-through opacity-60' : 
                'text-slate-700 group-hover:text-slate-900'
              }`}>
              {k.text}
            </span>
            {showGroupBadge && (
              <span 
                className="text-[9px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-semibold border border-slate-200/60 shrink-0 select-none"
                title={`Группа: ${groupName || 'Неизвестно'}`}
              >
                {groupName || 'Группа'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* 1. Google Intent [?] Column */}
      {visibleColumns.serpIntent && (
        <div 
          style={{ width: `${columnWidths.serpIntent}px`, minWidth: `${columnWidths.serpIntent}px` }}
          className="flex items-center justify-center shrink-0"
        >
          <button
            type="button"
            onMouseEnter={(e) => onSerpMouseEnter(e, k.text)}
            onMouseLeave={onSerpMouseLeave}
            className="w-6 h-6 rounded-lg bg-indigo-50/90 hover:bg-indigo-600 text-indigo-600 hover:text-white border border-indigo-200/90 hover:border-indigo-600 flex items-center justify-center transition-all duration-150 cursor-pointer shadow-2xs group/q hover:scale-110 active:scale-95"
            title="Показать поисковую выдачу Google, AI Overview и вероятности интентов"
          >
            <HelpCircle size={13} className="stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* 2. Duplicates in Other Groups Column */}
      {visibleColumns.duplicateGroups && (
        <div 
          style={{ width: `${columnWidths.duplicateGroups}px`, minWidth: `${columnWidths.duplicateGroups}px` }}
          className="text-left shrink-0 text-[10px] px-2 overflow-hidden"
        >
          {otherGroups.length > 0 ? (
            <div 
              className="flex items-center gap-1 flex-nowrap overflow-hidden min-w-0" 
              title={`Точно такая же фраза найдена в других группах: ${otherGroups.map(g => g.enabled === false ? `${g.name} (выкл.)` : g.name).join(', ')}`}
            >
              {otherGroups.slice(0, 2).map(grp => {
                const isDisabled = grp.enabled === false;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onSelectOtherGroup) onSelectOtherGroup(grp.id);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-bold cursor-pointer transition-all min-w-[44px] max-w-[140px] truncate shadow-2xs active:scale-95 shrink ${
                      isDisabled
                        ? 'bg-slate-100 hover:bg-slate-200/80 text-slate-600 border-slate-300 border-dashed'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200/90'
                    }`}
                    title={`Нажмите, чтобы открыть группу «${grp.name}»${isDisabled ? ' (выключена)' : ''}`}
                  >
                    <Folder size={10} className={`shrink-0 ${isDisabled ? 'text-slate-400' : 'text-amber-600'}`} />
                    <span className="truncate">{grp.name}</span>
                  </button>
                );
              })}
              {otherGroups.length > 2 && (
                <span 
                  className="text-[9px] font-bold text-amber-700 bg-amber-100/80 px-1 py-0.5 rounded border border-amber-200 shrink-0"
                  title={otherGroups.slice(2).map(g => g.enabled === false ? `${g.name} (выкл.)` : g.name).join(', ')}
                >
                  +{otherGroups.length - 2}
                </span>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* 2.5 Negative Keywords Column */}
      {visibleColumns.negativeMatches && (
        <div 
          style={{ width: `${columnWidths.negativeMatches}px`, minWidth: `${columnWidths.negativeMatches}px` }}
          className="text-left shrink-0 text-[10px] px-2 overflow-hidden"
        >
          {negativeMatches && negativeMatches.length > 0 ? (
            <div 
              className="flex items-center gap-1.5 flex-nowrap overflow-hidden" 
              title={negativeMatches.map(m => `${m.originalText} (${m.groupName})`).join(', ')}
            >
              {negativeMatches.map((m, idx) => (
                <span 
                  key={idx}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200/90 text-[9px] font-bold shadow-2xs max-w-[200px] truncate shrink-0"
                >
                  <span className="truncate font-black">{m.originalText}</span>
                  <span className="text-[8px] text-rose-500 font-medium shrink-0">({m.groupName})</span>
                </span>
              ))}
            </div>
          ) : (
            <span className="text-slate-300 opacity-40 select-none">—</span>
          )}
        </div>
      )}

      {/* 3. General Frequency Column */}
      {visibleColumns.frequency && (
        <div 
          style={{ width: `${columnWidths.frequency}px`, minWidth: `${columnWidths.frequency}px` }}
          className={`text-right ${visibleColumns.exactFrequency ? 'pr-4' : ''} text-[10px] font-mono shrink-0`}
        >
          {typeof k.frequency === 'number' && Number.isFinite(k.frequency) ? (
            <span className={`font-bold ${isWordstatConnected ? 'text-slate-700' : 'text-slate-500'}`}>
              {k.frequency.toLocaleString()}
            </span>
          ) : (
            <span
              className="text-slate-400 select-none font-normal"
              title={isWordstatConnected ? 'Частотность ещё не спарсена' : 'Частотность не спарсена (подключите Wordstat API)'}
            >
              —
            </span>
          )}
        </div>
      )}

      {/* 4. Exact Frequency Column */}
      {visibleColumns.exactFrequency && (
        <div 
          style={{ width: `${columnWidths.exactFrequency}px`, minWidth: `${columnWidths.exactFrequency}px` }}
          className="text-right pr-6 text-[10px] font-mono shrink-0"
        >
          {typeof k.exactFrequency === 'number' && Number.isFinite(k.exactFrequency) ? (
            <span className={`font-bold ${isWordstatConnected ? 'text-slate-700' : 'text-slate-500'}`}>
              {k.exactFrequency.toLocaleString()}
            </span>
          ) : (
            <span
              className="text-slate-400 select-none font-normal"
              title={isWordstatConnected ? 'Точная частотность ещё не спарсена' : 'Точная частотность не спарсена (подключите Wordstat API)'}
            >
              —
            </span>
          )}
        </div>
      )}

      {/* Trailing spacer to fill extra width */}
      <div className="flex-1 min-w-0" />
    </div>
  );
});

KeywordTableRow.displayName = 'KeywordTableRow';
