import React, { useState, useMemo } from 'react';
import { 
  X, 
  Copy, 
  Search, 
  Check, 
  AlertTriangle,
  Plus
} from 'lucide-react';

export type DuplicateItem = string | { text: string; frequency?: number };

interface DuplicateAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  targetGroupName: string;
  duplicates: DuplicateItem[];
  uniquesCount: number;
}

export const DuplicateAddModal: React.FC<DuplicateAddModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  targetGroupName,
  duplicates = [],
  uniquesCount,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [displayLimit, setDisplayLimit] = useState(150);

  const normalizedDuplicates = useMemo(() => {
    return (duplicates || []).map(d => typeof d === 'string' ? d : d.text);
  }, [duplicates]);

  const filteredDuplicates = useMemo(() => {
    if (!searchQuery.trim()) return normalizedDuplicates;
    const q = searchQuery.toLowerCase().trim();
    return normalizedDuplicates.filter(d => d.toLowerCase().includes(q));
  }, [normalizedDuplicates, searchQuery]);

  if (!isOpen) return null;

  const totalInputCount = duplicates.length + uniquesCount;
  const displayedItems = filteredDuplicates.slice(0, displayLimit);
  const hiddenCount = filteredDuplicates.length - displayedItems.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-xl flex flex-col shadow-2xl border border-slate-200 max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-amber-50 text-amber-600 rounded-xl border border-amber-200/60 shrink-0">
              <Copy size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                Обнаружены дубликаты
              </h2>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                В группе <span className="font-bold text-slate-800">«{targetGroupName}»</span> уже есть такие запросы
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Stat badges */}
        <div className="shrink-0 px-4 py-2 bg-slate-50/90 border-b border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 font-bold">
            Всего в списке: <strong className="text-slate-900">{totalInputCount.toLocaleString()}</strong>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-bold">
            Дубликатов: <strong>{duplicates.length.toLocaleString()}</strong>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
            Будет добавлено: <strong>{uniquesCount.toLocaleString()}</strong>
          </span>
        </div>

        {/* Notice note */}
        <div className="shrink-0 bg-amber-50/40 border-b border-slate-100 px-4 py-2 flex items-center gap-2 text-[11px] text-slate-600">
          <AlertTriangle size={14} className="text-amber-500 shrink-0" />
          <span>
            Найденные совпадения будут <strong>исключены</strong>.
            {uniquesCount > 0 ? (
              <span> Добавятся только <strong>{uniquesCount.toLocaleString()}</strong> уникальных фраз.</span>
            ) : (
              <span> Все фразы из списка уже есть в группе.</span>
            )}
          </span>
        </div>

        {/* Duplicate list header & search */}
        <div className="shrink-0 px-4 py-2 border-b border-slate-100 flex items-center justify-between gap-2 bg-white">
          <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <span>Дублирующиеся запросы</span>
            <span className="text-[11px] font-mono font-normal text-slate-400">
              ({filteredDuplicates.length}{filteredDuplicates.length !== duplicates.length ? ` из ${duplicates.length}` : ''})
            </span>
          </div>
          {duplicates.length > 6 && (
            <div className="relative w-44">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Поиск дубля..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDisplayLimit(150);
                }}
                className="w-full pl-7 pr-2.5 py-1 text-xs border border-slate-200 rounded-lg outline-none focus:border-amber-500 bg-white"
              />
            </div>
          )}
        </div>

        {/* Scrollable list */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/60 p-2.5 space-y-1.5 custom-scrollbar">
          {displayedItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Ничего не найдено
            </div>
          ) : (
            displayedItems.map((phrase, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between px-3 py-2 bg-white border border-slate-100 rounded-xl hover:border-amber-200 transition-colors shadow-2xs"
              >
                <div className="text-xs font-semibold text-slate-800 truncate mr-3 font-mono">
                  {phrase}
                </div>
                <span className="shrink-0 px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200/80 rounded-md text-[10px] font-bold">
                  В группе
                </span>
              </div>
            ))
          )}

          {hiddenCount > 0 && (
            <div className="pt-1 pb-2 flex justify-center">
              <button
                type="button"
                onClick={() => setDisplayLimit(prev => prev + 200)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-amber-300 text-xs font-bold text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer shadow-2xs"
              >
                Показать ещё ({Math.min(200, hiddenCount)} из {hiddenCount.toLocaleString()})
              </button>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="shrink-0 flex items-center gap-2.5 px-4 py-3 bg-white border-t border-slate-100">
          {uniquesCount > 0 ? (
            <>
              <button
                type="button"
                onClick={onConfirm}
                className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs tracking-wide shadow-md shadow-blue-100 hover:shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Check size={15} />
                Добавить без дубликатов ({uniquesCount.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={onClose}
                className="py-2.5 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all cursor-pointer active:scale-[0.99]"
              >
                Отмена
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs transition-all cursor-pointer"
            >
              Понятно, закрыть
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
