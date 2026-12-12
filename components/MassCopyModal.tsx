import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  CopyPlus,
  Search,
  Check,
  Folder,
  CornerDownRight,
} from 'lucide-react';
import { Group, Keyword } from '../types';
import { normalizePhraseForMatch } from '../utils/phraseUtils';

interface MassCopyModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: Group[];
  allKeywords: Keyword[];
  trashGroupId?: string;
  selectedKeywords: Keyword[];
  selectedGroupIds: string[];
  onConfirm: (targetGroupIds: string[]) => void;
}

const normalizePhrase = normalizePhraseForMatch;

export const MassCopyModal: React.FC<MassCopyModalProps> = ({
  isOpen,
  onClose,
  groups,
  allKeywords,
  trashGroupId,
  selectedKeywords,
  selectedGroupIds,
  onConfirm,
}) => {
  const [checkedGroupIds, setCheckedGroupIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setCheckedGroupIds(new Set());
      setSearchQuery('');
      setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  // Active group hierarchy (identical rules to KeywordTable copy dropdown: enabled groups only, no trash/virtual)
  const activeGroupsTree = useMemo(() => {
    const groupMap = new Map<string, Group>();
    groups.forEach((g) => groupMap.set(g.id, g));

    const isInvalidOrTrashGroup = (g: Group): boolean => {
      if (!g) return true;
      if (g.name === 'Корзина' || (trashGroupId && g.id === trashGroupId)) return true;
      if (g.name === 'Все фразы') return true;
      let curr = g;
      const visited = new Set<string>([g.id]);
      while (curr.parentId) {
        if (visited.has(curr.parentId)) return true;
        visited.add(curr.parentId);
        const parent = groupMap.get(curr.parentId);
        if (!parent) return true;
        if (parent.name === 'Корзина' || (trashGroupId && parent.id === trashGroupId)) return true;
        curr = parent;
      }
      return false;
    };

    const isGroupSelfEnabled = (g: Group): boolean => {
      if (!g || isInvalidOrTrashGroup(g)) return false;
      if (
        g.enabled === false ||
        (g as any).enabled === 'false' ||
        (g as any).active === false ||
        (g as any).enabled === 0
      ) {
        return false;
      }
      return true;
    };

    const parentToChildren = new Map<string | undefined, Group[]>();
    for (const g of groups) {
      if (isInvalidOrTrashGroup(g)) continue;
      const pid = g.parentId;
      let arr = parentToChildren.get(pid);
      if (!arr) {
        arr = [];
        parentToChildren.set(pid, arr);
      }
      arr.push(g);
    }

    const list: { group: Group; depth: number; path: string; isRoot: boolean }[] = [];
    const traverse = (parentId: string | undefined, visibleDepth: number, currentPath: string) => {
      const children = parentToChildren.get(parentId) || [];
      for (const group of children) {
        const groupPath = currentPath ? `${currentPath} > ${group.name}` : group.name;
        const isEnabled = isGroupSelfEnabled(group);
        if (isEnabled) {
          list.push({
            group,
            depth: visibleDepth,
            path: groupPath,
            isRoot: visibleDepth === 0,
          });
        }
        traverse(group.id, isEnabled ? visibleDepth + 1 : visibleDepth, groupPath);
      }
    };

    traverse(undefined, 0, '');
    return list;
  }, [groups, trashGroupId]);

  // Count keywords and duplicates per active group
  const { keywordCountByGroup, duplicateCountByGroup } = useMemo(() => {
    const counts = new Map<string, number>();
    const dupCounts = new Map<string, number>();
    if (!isOpen) return { keywordCountByGroup: counts, duplicateCountByGroup: dupCounts };

    const selectedNorms = new Set(selectedKeywords.map((k) => normalizePhrase(k.text)));
    const matchedPerGroup = new Map<string, Set<string>>();

    for (const k of allKeywords) {
      if (k.isNegative || !k.groupId) continue;
      counts.set(k.groupId, (counts.get(k.groupId) || 0) + 1);
      const norm = normalizePhrase(k.text);
      if (selectedNorms.has(norm)) {
        let set = matchedPerGroup.get(k.groupId);
        if (!set) {
          set = new Set<string>();
          matchedPerGroup.set(k.groupId, set);
        }
        set.add(norm);
      }
    }

    matchedPerGroup.forEach((set, gid) => {
      dupCounts.set(gid, set.size);
    });

    return { keywordCountByGroup: counts, duplicateCountByGroup: dupCounts };
  }, [isOpen, allKeywords, selectedKeywords]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeGroupsTree;
    return activeGroupsTree.filter(
      (item) =>
        item.group.name.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q)
    );
  }, [activeGroupsTree, searchQuery]);

  const selectedDuplicatesTotal = useMemo(() => {
    let total = 0;
    checkedGroupIds.forEach((gid) => {
      total += duplicateCountByGroup.get(gid) || 0;
    });
    return total;
  }, [checkedGroupIds, duplicateCountByGroup]);

  if (!isOpen) return null;

  const toggleGroup = (groupId: string) => {
    setCheckedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setCheckedGroupIds((prev) => {
      const next = new Set(prev);
      filteredGroups.forEach((item) => next.add(item.group.id));
      return next;
    });
  };

  const handleDeselectAllFiltered = () => {
    if (!searchQuery.trim()) {
      setCheckedGroupIds(new Set());
      return;
    }
    setCheckedGroupIds((prev) => {
      const next = new Set(prev);
      filteredGroups.forEach((item) => next.delete(item.group.id));
      return next;
    });
  };

  const handleConfirmClick = () => {
    if (checkedGroupIds.size === 0 || selectedKeywords.length === 0) return;
    onClose();
    onConfirm(Array.from(checkedGroupIds));
  };

  const totalGroupsSelected = checkedGroupIds.size;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-xl flex flex-col shadow-2xl border border-slate-200 max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {/* Compact Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-200/60 shrink-0">
              <CopyPlus size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                Массовое копирование фраз
              </h2>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                Копируется фраз:{' '}
                <strong className="text-slate-800">{selectedKeywords.length.toLocaleString()}</strong>
                {' · '}
                Отмечено групп:{' '}
                <strong className="text-indigo-600">{totalGroupsSelected}</strong>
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

        {/* Toolbar: Search & Select All / Deselect All */}
        <div className="shrink-0 px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              disabled={filteredGroups.length === 0}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
            >
              Выбрать все ({filteredGroups.length})
            </button>
            <button
              type="button"
              onClick={handleDeselectAllFiltered}
              disabled={totalGroupsSelected === 0}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
            >
              Снять все
            </button>
          </div>

          <div className="relative flex-1 min-w-[160px] max-w-[230px]">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск активной группы..."
              className="w-full pl-7 pr-2.5 py-1 text-xs border border-slate-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
            />
          </div>
        </div>

        {/* Active Groups Checkbox List */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/50 p-2.5 space-y-1 custom-scrollbar">
          {filteredGroups.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {activeGroupsTree.length === 0
                ? 'Нет активных групп для копирования'
                : 'Группы не найдены'}
            </div>
          ) : (
            filteredGroups.map((item) => {
              const isChecked = checkedGroupIds.has(item.group.id);
              const kwCount = keywordCountByGroup.get(item.group.id) || 0;
              const dupCount = duplicateCountByGroup.get(item.group.id) || 0;
              const isCurrentOpen = selectedGroupIds.includes(item.group.id);

              return (
                <label
                  key={item.group.id}
                  style={{ paddingLeft: `${item.depth * 16 + 10}px` }}
                  className={`pr-3 py-2 border rounded-xl transition-colors flex items-center justify-between gap-2 cursor-pointer select-none ${
                    isChecked
                      ? 'bg-indigo-50/80 border-indigo-300 shadow-2xs'
                      : 'bg-white border-slate-200/80 hover:border-indigo-200 hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleGroup(item.group.id)}
                      className="h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />
                    {item.isRoot ? (
                      <Folder size={14} className="text-amber-500 shrink-0" />
                    ) : (
                      <CornerDownRight size={12} className="text-slate-400 shrink-0" />
                    )}
                    <span
                      className={`text-xs truncate ${
                        isChecked ? 'font-bold text-indigo-950' : 'font-semibold text-slate-800'
                      }`}
                      title={item.path}
                    >
                      {item.group.name}
                    </span>
                    {isCurrentOpen && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200 text-[9px] font-bold">
                        текущая
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {dupCount > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold"
                        title={`Уже есть совпадений в этой группе: ${dupCount}`}
                      >
                        совп: {dupCount}
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-slate-400 min-w-[36px] text-right">
                      {kwCount.toLocaleString()}
                    </span>
                  </div>
                </label>
              );
            })
          )}
        </div>

        {/* Info strip when checked groups have duplicate matches */}
        {selectedDuplicatesTotal > 0 && (
          <div className="shrink-0 px-4 py-2 bg-amber-50/80 border-t border-amber-100 text-[11px] font-semibold text-amber-800">
            Найдено совпадений в выбранных группах: <strong>{selectedDuplicatesTotal.toLocaleString()}</strong> — на следующем шаге можно объединить или заменить слова.
          </div>
        )}

        {/* Pinned Footer */}
        <div className="shrink-0 flex items-center gap-2.5 px-4 py-3 bg-white border-t border-slate-100">
          <button
            type="button"
            disabled={totalGroupsSelected === 0 || selectedKeywords.length === 0}
            onClick={handleConfirmClick}
            className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl font-bold text-xs tracking-wide shadow-md shadow-indigo-100 hover:shadow-lg transition-all cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2 active:scale-[0.99]"
          >
            <Check size={15} />
            <span>
              {totalGroupsSelected > 0
                ? `Скопировать в выбранные группы (${totalGroupsSelected})`
                : 'Выберите хотя бы одну группу'}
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
  );
};
