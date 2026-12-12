import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  CheckCircle2,
  Info,
  Type,
  X,
} from 'lucide-react';

export type AppendPosition = 'start' | 'end';

interface AppendWordsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedKeywords: { id: string; text: string }[];
  onConfirmAppend: (position: AppendPosition, textToAdd: string) => void;
}

export function applyAppendToPhrase(
  phrase: string,
  position: AppendPosition,
  textToAdd: string
): string {
  if (!textToAdd || textToAdd.trim().length === 0) return phrase;
  if (position === 'start') {
    return (textToAdd + phrase.trimStart()).trimStart();
  }
  return (phrase.trimEnd() + textToAdd).trimEnd();
}

export const AppendWordsModal: React.FC<AppendWordsModalProps> = ({
  isOpen,
  onClose,
  selectedKeywords,
  onConfirmAppend,
}) => {
  const [step, setStep] = useState<'choose' | 'input'>('choose');
  const [position, setPosition] = useState<AppendPosition>('end');
  const [textToAdd, setTextToAdd] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setStep('choose');
      setTextToAdd('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && step === 'input') {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [isOpen, step]);

  const previewItems = useMemo(() => {
    if (step !== 'input' || textToAdd.trim().length === 0) return [];
    const list: { id: string; original: string; preview: string }[] = [];
    const limit = Math.min(selectedKeywords.length, 10);
    for (let i = 0; i < limit; i++) {
      const kw = selectedKeywords[i];
      list.push({
        id: kw.id,
        original: kw.text,
        preview: applyAppendToPhrase(kw.text, position, textToAdd),
      });
    }
    return list;
  }, [step, selectedKeywords, position, textToAdd]);

  if (!isOpen) return null;

  const hasText = textToAdd.trim().length > 0;
  const hasBoundarySpace =
    position === 'start'
      ? textToAdd.length > 0 && /\s$/.test(textToAdd)
      : textToAdd.length > 0 && /^\s/.test(textToAdd);

  const handleChoosePosition = (chosen: AppendPosition) => {
    setPosition(chosen);
    setStep('input');
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!hasText || selectedKeywords.length === 0) return;
    onConfirmAppend(position, textToAdd);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[250] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-3xl w-full ${
          step === 'choose' ? 'max-w-md' : 'max-w-xl'
        } max-h-[90vh] shadow-2xl border border-slate-100 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        {step === 'choose' ? (
          <div className="p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-violet-50 text-violet-600 rounded-2xl border border-violet-200/80 shrink-0">
                  <Type size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    Дописать к фразам
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Выбрано фраз:{' '}
                    <strong className="text-slate-800">
                      {selectedKeywords.length.toLocaleString()}
                    </strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded-xl transition-colors cursor-pointer"
                title="Закрыть (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs font-bold text-slate-600 mb-3">
              Выберите, куда дописать слово или часть слова:
            </p>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => handleChoosePosition('start')}
                className="w-full py-3.5 px-4 bg-violet-600 hover:bg-violet-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-violet-900/15 cursor-pointer flex items-center justify-center gap-2.5 active:scale-[0.99]"
              >
                <ArrowLeftToLine size={16} className="shrink-0" />
                <span>В начало</span>
              </button>

              <button
                type="button"
                onClick={() => handleChoosePosition('end')}
                className="w-full py-3.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-indigo-900/15 cursor-pointer flex items-center justify-center gap-2.5 active:scale-[0.99]"
              >
                <ArrowRightToLine size={16} className="shrink-0" />
                <span>В конец</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl text-xs font-bold transition-all cursor-pointer text-center mt-1"
              >
                Отмена
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="shrink-0 px-5 py-3.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setStep('choose')}
                  className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                  title="Назад к выбору позиции"
                >
                  <ArrowLeft size={16} />
                </button>
                <div className="w-8 h-8 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center border border-violet-100 shrink-0">
                  {position === 'start' ? (
                    <ArrowLeftToLine size={17} />
                  ) : (
                    <ArrowRightToLine size={17} />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight truncate">
                    {position === 'start' ? 'Дописать в начало' : 'Дописать в конец'}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium truncate">
                    Выбрано фраз:{' '}
                    <strong className="text-slate-700">
                      {selectedKeywords.length.toLocaleString()}
                    </strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer shrink-0"
                title="Закрыть (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form */}
            <form
              onSubmit={handleSubmit}
              className="flex-1 min-h-0 flex flex-col p-5 space-y-3.5 overflow-y-auto custom-scrollbar"
            >
              <div className="space-y-1.5">
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500">
                  {position === 'start'
                    ? 'Введите слово или часть слова (в начало):'
                    : 'Введите слово или часть слова (в конец):'}
                </label>
                <input
                  ref={inputRef}
                  type="text"
                  value={textToAdd}
                  onChange={(e) => setTextToAdd(e.target.value)}
                  placeholder={
                    position === 'start'
                      ? 'Например: «купить » (с пробелом в конце) или «мини» (слитно)'
                      : 'Например: « москва» (с пробелом в начале) или «ский» (слитно)'
                  }
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-violet-400 focus:bg-white transition-all"
                />

                {/* Spacing guidance & live indicator */}
                {!hasText ? (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-500 font-medium leading-snug">
                    <Info size={14} className="text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      {position === 'start'
                        ? 'Если поставить пробел в конце (например, «купить »), слово добавится отдельно. Если без пробела — приклеится слитно к первому слову.'
                        : 'Если поставить пробел в начале (например, « москва»), слово добавится отдельно. Если без пробела — приклеится слитно к последнему слову.'}
                    </span>
                  </div>
                ) : hasBoundarySpace ? (
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-600">
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span>Пробел на границе есть — слово добавится раздельно</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-600">
                    <Info size={14} className="shrink-0" />
                    <span>
                      {position === 'start'
                        ? 'Без пробела в конце — добавится слитно с первым словом (для раздельного поставьте пробел в конце)'
                        : 'Без пробела в начале — добавится слитно с последним словом (для раздельного поставьте пробел в начале)'}
                    </span>
                  </div>
                )}
              </div>

              {/* Preview */}
              {previewItems.length > 0 && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2 flex-1 min-h-0 flex flex-col">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0">
                    Предпросмотр ({previewItems.length} из {selectedKeywords.length}):
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                    {previewItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-50 rounded-xl border border-slate-100 text-xs"
                      >
                        <span className="text-slate-500 truncate max-w-[44%] font-medium">
                          {item.original}
                        </span>
                        <ArrowRight size={13} className="text-violet-500 shrink-0" />
                        <span className="text-violet-700 font-bold truncate max-w-[44%]">
                          {item.preview}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setStep('choose')}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-colors cursor-pointer mr-auto"
                >
                  Назад
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-colors cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={!hasText || selectedKeywords.length === 0}
                  className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-violet-200 transition-all cursor-pointer active:scale-95"
                >
                  Применить ({selectedKeywords.length})
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
