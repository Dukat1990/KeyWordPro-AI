import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Replace, X, ArrowRight, AlertCircle, CheckCircle2, Folder } from 'lucide-react';
import { Group } from '../types';

interface GroupBatchReplaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedGroups: Group[];
  onConfirmReplace: (find: string, replaceWith: string, matchCase: boolean) => void;
}

export function applyGroupBatchReplace(
  name: string,
  find: string,
  replaceWith: string,
  matchCase: boolean
): string {
  if (!find) return name;
  let next: string;
  if (matchCase) {
    next = name.split(find).join(replaceWith);
  } else {
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    next = name.replace(new RegExp(escaped, 'gi'), replaceWith);
  }

  // Preserve ' / ' spacing if group ends with slash
  if (next.endsWith(' / ') || next.endsWith(' /')) {
    next = next.trimEnd() + ' ';
  } else {
    next = next.trim();
  }
  return next;
}

export const GroupBatchReplaceModal: React.FC<GroupBatchReplaceModalProps> = ({
  isOpen,
  onClose,
  selectedGroups,
  onConfirmReplace,
}) => {
  const [findText, setFindText] = useState('');
  const [replaceWithText, setReplaceWithText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const findInputRef = useRef<HTMLInputElement>(null);

  // Eligible groups (excluding system groups)
  const eligibleGroups = useMemo(() => {
    return selectedGroups.filter(g => g.name !== 'Все фразы' && g.name !== 'Корзина');
  }, [selectedGroups]);

  // Focus find input on open
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }, 50);
    }
  }, [isOpen]);

  // Preview affected group names
  const { affectedList, affectedCount } = useMemo(() => {
    if (!findText) {
      return { affectedList: [], affectedCount: 0 };
    }

    const list: { id: string; original: string; preview: string }[] = [];
    let count = 0;

    for (const group of eligibleGroups) {
      const nextName = applyGroupBatchReplace(group.name, findText, replaceWithText, matchCase);
      if (nextName && nextName !== group.name) {
        count++;
        list.push({
          id: group.id,
          original: group.name,
          preview: nextName,
        });
      }
    }

    return { affectedList: list, affectedCount: count };
  }, [eligibleGroups, findText, replaceWithText, matchCase]);

  if (!isOpen) return null;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!findText || affectedCount === 0) return;
    onConfirmReplace(findText, replaceWithText, matchCase);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[250] flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div 
        className="bg-white rounded-3xl w-full max-w-xl shadow-2xl border border-slate-100 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
              <Replace size={17} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight">
                Найти и заменить в названиях групп
              </h3>
              <p className="text-[11px] text-slate-400 font-medium">
                Выбрано групп для обработки: <strong className="text-slate-700">{eligibleGroups.length}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            title="Закрыть (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Find input */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500">
              Что найти в названии:
            </label>
            <input
              ref={findInputRef}
              type="text"
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              placeholder="Слово или часть названия (например: Шар или /)"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-400 focus:bg-white transition-all shadow-inner"
            />
          </div>

          {/* Replace with input */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500">
              Заменить на:
            </label>
            <input
              type="text"
              value={replaceWithText}
              onChange={(e) => setReplaceWithText(e.target.value)}
              placeholder="Новое значение (или оставьте пустым для удаления)"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-400 focus:bg-white transition-all shadow-inner"
            />
          </div>

          {/* Options & Status */}
          <div className="flex items-center justify-between pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={matchCase}
                onChange={(e) => setMatchCase(e.target.checked)}
                className="h-4 w-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
              />
              <span className="text-xs font-bold text-slate-600">
                Учитывать регистр (Aa ≠ aa)
              </span>
            </label>

            {findText && (
              <div className="text-[11px] font-bold">
                {affectedCount > 0 ? (
                  <span className="text-blue-600 flex items-center gap-1">
                    <CheckCircle2 size={13} />
                    Будет изменено: {affectedCount} из {eligibleGroups.length}
                  </span>
                ) : (
                  <span className="text-amber-500 flex items-center gap-1">
                    <AlertCircle size={13} />
                    Совпадений в названиях не найдено
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Preview Section */}
          {findText && affectedList.length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Предпросмотр переименования ({affectedList.length} групп):
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                {affectedList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 bg-slate-50 rounded-xl border border-slate-100 text-xs"
                  >
                    <div className="flex items-center gap-1.5 truncate max-w-[44%] font-medium text-slate-500">
                      <Folder size={12} className="text-slate-400 shrink-0" />
                      <span className="line-through truncate">{item.original}</span>
                    </div>
                    <ArrowRight size={13} className="text-blue-500 shrink-0" />
                    <div className="flex items-center gap-1.5 truncate max-w-[44%] font-bold text-blue-700">
                      <Folder size={12} className="text-blue-500 shrink-0" />
                      <span className="truncate">{item.preview}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={!findText || affectedCount === 0}
              className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                !findText || affectedCount === 0
                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  : 'bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-200 active:scale-95'
              }`}
            >
              <Replace size={14} />
              <span>Заменить ({affectedCount})</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
