import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Replace, X, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-react';

interface BatchReplaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedKeywords: { id: string; text: string }[];
  allKeywords?: { id: string; text: string }[];
  onConfirmReplace: (find: string, replaceWith: string, matchCase: boolean, targetIds?: Set<string>) => void;
}

export function applyBatchReplace(
  text: string,
  find: string,
  replaceWith: string,
  matchCase: boolean
): string {
  if (!find) return text;
  if (matchCase) {
    return text.split(find).join(replaceWith);
  } else {
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text.replace(new RegExp(escaped, 'gi'), replaceWith);
  }
}

export const BatchReplaceModal: React.FC<BatchReplaceModalProps> = ({
  isOpen,
  onClose,
  selectedKeywords,
  allKeywords = [],
  onConfirmReplace,
}) => {
  const [findText, setFindText] = useState('');
  const [replaceWithText, setReplaceWithText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [scope, setScope] = useState<'selected' | 'all'>(selectedKeywords.length > 0 ? 'selected' : 'all');
  const findInputRef = useRef<HTMLInputElement>(null);

  // Sync scope & focus find input on open
  useEffect(() => {
    if (isOpen) {
      setScope(selectedKeywords.length > 0 ? 'selected' : 'all');
      setTimeout(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }, 50);
    }
  }, [isOpen, selectedKeywords.length]);

  const targetKeywords = useMemo(() => {
    if (scope === 'selected' && selectedKeywords.length > 0) {
      return selectedKeywords;
    }
    return allKeywords.length > 0 ? allKeywords : selectedKeywords;
  }, [scope, selectedKeywords, allKeywords]);

  // Preview affected keywords
  const { affectedList, affectedCount } = useMemo(() => {
    if (!findText) {
      return { affectedList: [], affectedCount: 0 };
    }

    const list: { id: string; original: string; preview: string }[] = [];
    let count = 0;

    for (const kw of targetKeywords) {
      const nextText = applyBatchReplace(kw.text, findText, replaceWithText, matchCase)
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (nextText !== kw.text) {
        count++;
        if (list.length < 12) {
          list.push({
            id: kw.id,
            original: kw.text,
            preview: nextText,
          });
        }
      }
    }

    return { affectedList: list, affectedCount: count };
  }, [targetKeywords, findText, replaceWithText, matchCase]);

  if (!isOpen) return null;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!findText || affectedCount === 0) return;
    const targetIds = new Set(targetKeywords.map(k => k.id));
    onConfirmReplace(findText, replaceWithText, matchCase, targetIds);
    onClose();
  };

  const canSwitchScope = selectedKeywords.length > 0 && allKeywords.length > 0;

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[250] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-2xl w-full max-w-xl max-h-[90vh] shadow-2xl border border-slate-100 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-3.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shrink-0">
              <Replace size={17} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight truncate">
                Найти и заменить во фразах
              </h3>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                {scope === 'selected' && selectedKeywords.length > 0 ? (
                  <>Выделено фраз: <strong className="text-slate-700">{selectedKeywords.length.toLocaleString()}</strong></>
                ) : (
                  <>Фраз в текущем списке: <strong className="text-slate-700">{targetKeywords.length.toLocaleString()}</strong></>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canSwitchScope && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setScope('selected')}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                    scope === 'selected'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Выделенные ({selectedKeywords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                    scope === 'all'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Весь список ({allKeywords.length})
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              title="Закрыть (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col p-5 space-y-3.5 overflow-y-auto custom-scrollbar">
          {/* Find input */}
          <div className="space-y-1">
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500">
              Найти:
            </label>
            <input
              ref={findInputRef}
              type="text"
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              placeholder="Слово или часть слова (например, гелевые или гелев)"
              className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-emerald-400 focus:bg-white transition-all"
            />
          </div>

          {/* Replace with input */}
          <div className="space-y-1">
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500">
              Заменить на:
            </label>
            <input
              type="text"
              value={replaceWithText}
              onChange={(e) => setReplaceWithText(e.target.value)}
              placeholder="Новое значение (или оставьте пустым для удаления)"
              className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-emerald-400 focus:bg-white transition-all"
            />
          </div>

          {/* Options */}
          <div className="flex items-center justify-between pt-0.5">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={matchCase}
                onChange={(e) => setMatchCase(e.target.checked)}
                className="h-4 w-4 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="text-xs font-bold text-slate-600">
                Учитывать регистр (Aa ≠ aa)
              </span>
            </label>

            {findText && (
              <div className="text-[11px] font-bold">
                {affectedCount > 0 ? (
                  <span className="text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 size={13} />
                    Будет изменено: {affectedCount} из {targetKeywords.length}
                  </span>
                ) : (
                  <span className="text-amber-500 flex items-center gap-1">
                    <AlertCircle size={13} />
                    Совпадений не найдено
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Preview Section */}
          {findText && affectedList.length > 0 && (
            <div className="pt-2.5 border-t border-slate-100 space-y-2 flex-1 min-h-0 flex flex-col">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0">
                Предпросмотр изменений ({Math.min(affectedList.length, 12)} из {affectedCount}):
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                {affectedList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-50 rounded-xl border border-slate-100 text-xs"
                  >
                    <span className="text-slate-500 line-through truncate max-w-[44%] font-medium">
                      {item.original}
                    </span>
                    <ArrowRight size={13} className="text-emerald-500 shrink-0" />
                    <span className="text-emerald-700 font-bold truncate max-w-[44%]">
                      {item.preview || <span className="italic text-rose-500">(пусто)</span>}
                    </span>
                  </div>
                ))}
              </div>
              {affectedCount > 12 && (
                <p className="text-[10px] text-slate-400 text-center font-bold shrink-0">
                  ...и ещё {affectedCount - 12} фраз
                </p>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={!findText || affectedCount === 0}
              className={`px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
                !findText || affectedCount === 0
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-200 cursor-pointer active:scale-98'
              }`}
            >
              <Replace size={14} />
              <span>
                {affectedCount > 0 ? `Заменить (${affectedCount})` : 'Заменить'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
