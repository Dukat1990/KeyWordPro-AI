import React, { useMemo } from 'react';
import { 
  X, 
  Copy, 
  FolderTree, 
  FileText, 
  Layers, 
  ArrowRight,
  Folder
} from 'lucide-react';
import { Group, Keyword } from '../types';

interface CopyGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: Group | null;
  allGroups: Group[];
  allKeywords: Keyword[];
  onConfirm: (withKeywords: boolean) => void;
}

export const CopyGroupModal: React.FC<CopyGroupModalProps> = ({
  isOpen,
  onClose,
  group,
  allGroups,
  allKeywords,
  onConfirm,
}) => {
  // Collect all descendant subgroups
  const subgroups = useMemo(() => {
    if (!group) return [];
    const result: Group[] = [];
    const findChildren = (pid: string) => {
      for (const g of allGroups) {
        if (g.parentId === pid) {
          result.push(g);
          findChildren(g.id);
        }
      }
    };
    findChildren(group.id);
    return result;
  }, [group, allGroups]);

  // Count keywords in root group and subgroups
  const { rootKeywordsCount, subgroupsKeywordsCount, totalKeywordsCount } = useMemo(() => {
    if (!group) return { rootKeywordsCount: 0, subgroupsKeywordsCount: 0, totalKeywordsCount: 0 };
    const subIds = new Set(subgroups.map(s => s.id));
    let rootCount = 0;
    let subCount = 0;
    for (const kw of allKeywords) {
      if (kw.groupId === group.id) rootCount++;
      else if (subIds.has(kw.groupId)) subCount++;
    }
    return {
      rootKeywordsCount: rootCount,
      subgroupsKeywordsCount: subCount,
      totalKeywordsCount: rootCount + subCount
    };
  }, [group, subgroups, allKeywords]);

  if (!isOpen || !group) return null;

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl w-full max-w-lg p-6 sm:p-7 flex flex-col shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl border border-blue-200/60 shadow-xs shrink-0">
              <Copy size={22} className="stroke-[2.5]" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Копирование группы
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Группа <strong className="text-slate-800 font-bold">«{group.name}»</strong>
                {subgroups.length > 0 && (
                  <span className="text-blue-600 font-bold ml-1">
                    (включая {subgroups.length} {subgroups.length === 1 ? 'подгруппу' : subgroups.length < 5 ? 'подгруппы' : 'подгрупп'})
                  </span>
                )}
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            title="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        {/* Group hierarchy summary if subgroups exist */}
        {subgroups.length > 0 && (
          <div className="mb-5 bg-slate-50 rounded-2xl p-3 border border-slate-200/70">
            <div className="flex items-center gap-2 mb-2 text-xs font-bold text-slate-700">
              <FolderTree size={14} className="text-blue-500" />
              <span>Структура копируемой ветки ({1 + subgroups.length} групп):</span>
            </div>
            <div className="max-h-28 overflow-y-auto custom-scrollbar space-y-1 text-xs pl-2">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <Folder size={12} className="text-amber-500 shrink-0" />
                <span className="truncate">{group.name}</span>
                <span className="text-[10px] text-slate-400 font-normal">({rootKeywordsCount} фраз)</span>
              </div>
              {subgroups.map(sub => (
                <div key={sub.id} className="text-slate-600 pl-4 flex items-center gap-1.5 border-l border-slate-200">
                  <Folder size={11} className="text-blue-400 shrink-0" />
                  <span className="truncate">{sub.name}</span>
                  <span className="text-[10px] text-slate-400 font-normal">
                    ({allKeywords.filter(k => k.groupId === sub.id).length} фраз)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Choice Prompt */}
        <p className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">
          Как вы хотите скопировать группу?
        </p>

        <div className="space-y-3 mb-6">
          {/* Option 1: With Keywords */}
          <button
            type="button"
            onClick={() => onConfirm(true)}
            className="w-full text-left p-4 rounded-2xl border-2 border-blue-500/30 bg-blue-50/40 hover:bg-blue-50 hover:border-blue-500 transition-all cursor-pointer group flex items-start gap-3 shadow-xs hover:shadow-md"
          >
            <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-xs shrink-0 group-hover:scale-105 transition-transform mt-0.5">
              <FileText size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-900 group-hover:text-blue-700 transition-colors">
                  С ключевыми словами
                </h3>
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-600 text-white shrink-0">
                  {totalKeywordsCount.toLocaleString()} фраз
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Полностью копируется группа{subgroups.length > 0 ? ', все её подгруппы' : ''} и все находящиеся в них поисковые фразы с частотностями.
              </p>
            </div>
          </button>

          {/* Option 2: Without Keywords (structure only) */}
          <button
            type="button"
            onClick={() => onConfirm(false)}
            className="w-full text-left p-4 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 transition-all cursor-pointer group flex items-start gap-3 shadow-2xs hover:shadow-sm"
          >
            <div className="p-2.5 bg-slate-100 text-slate-600 group-hover:text-slate-800 rounded-xl shadow-2xs shrink-0 group-hover:scale-105 transition-transform mt-0.5">
              <FolderTree size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-800 group-hover:text-slate-900 transition-colors">
                  Без ключевых слов
                </h3>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                  Только структура
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Копируется только каркас: группа{subgroups.length > 0 ? ' и все её подгруппы' : ''} с пустым списком ключевых фраз (0 фраз).
              </p>
            </div>
          </button>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
};
