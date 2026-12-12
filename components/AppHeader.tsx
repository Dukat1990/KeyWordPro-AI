import React, { useState, useRef, useEffect, memo } from 'react';
import { Layers, FolderOpen, ChevronDown, Undo2, Redo2, Loader2, Download, Upload } from 'lucide-react';
import { Project } from '../types';

interface AppHeaderProps {
  currentProject: Project | null;
  onOpenProjectManager: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  loading: boolean;
  isWordstatConnected: boolean;
  onOpenWordstatModal: () => void;
  onExportAllToExcel: () => void;
  onImportFromExcel: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export const AppHeader = memo<AppHeaderProps>(({
  currentProject,
  onOpenProjectManager,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  loading,
  isWordstatConnected,
  onOpenWordstatModal,
  onExportAllToExcel,
  onImportFromExcel
}) => {
  const [isExportImportOpen, setIsExportImportOpen] = useState(false);
  const exportImportRef = useRef<HTMLDivElement>(null);
  const excelImportInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportImportRef.current && !exportImportRef.current.contains(e.target as Node)) {
        setIsExportImportOpen(false);
      }
    };
    if (isExportImportOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isExportImportOpen]);

  return (
    <header className="h-16 bg-slate-900 text-white flex items-center justify-between px-6 shadow-md z-30 shrink-0">
      <div className="flex items-center gap-4">
        <Layers className="text-blue-400" size={28} />
        <h1 className="text-xl font-black tracking-tight italic">
          KeywordPro <span className="text-blue-400 not-italic">AI</span>
        </h1>
        <div className="h-6 w-px bg-slate-700 mx-2" />
        
        {/* Project Selector */}
        <button 
          onClick={onOpenProjectManager}
          className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl transition-all text-xs font-bold shadow-inner border border-slate-700/50 cursor-pointer"
          title="Выбрать или создать проект"
        >
          <FolderOpen size={15} className="text-blue-400" />
          <span className="max-w-[180px] truncate">{currentProject ? currentProject.name : 'Выбрать проект'}</span>
          <ChevronDown size={13} className="text-slate-400" />
        </button>

        {/* Undo / Redo */}
        <div className="flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-xl border border-slate-700/50 shadow-inner">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700/80 disabled:opacity-20 disabled:cursor-not-allowed transition-all cursor-pointer"
            title="Отменить (Ctrl+Z)"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700/80 disabled:opacity-20 disabled:cursor-not-allowed transition-all cursor-pointer"
            title="Повторить (Ctrl+Y)"
          >
            <Redo2 size={15} />
          </button>
        </div>
      </div>
      
      <div className="flex items-center gap-3">
        {loading && (
          <div className="flex items-center gap-2 text-[10px] text-blue-300 animate-pulse font-black uppercase tracking-widest">
            <Loader2 className="animate-spin" size={14} /> Обработка
          </div>
        )}

        {/* Download all / Upload Excel */}
        <div className="relative" ref={exportImportRef}>
          <button 
            type="button"
            onClick={() => setIsExportImportOpen(prev => !prev)}
            disabled={!currentProject}
            className="p-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl text-white transition-all shadow-xl shadow-emerald-900/20 cursor-pointer active:scale-95 flex items-center justify-center"
            title="Скачать всё или Загрузить"
          >
            <Download size={16} /> 
          </button>

          {isExportImportOpen && (
            <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-2xl border border-slate-200 py-1.5 z-50 text-slate-800 animate-in fade-in zoom-in-95 duration-100">
              <button
                type="button"
                onClick={() => {
                  setIsExportImportOpen(false);
                  onExportAllToExcel();
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2.5 text-xs font-bold transition-colors cursor-pointer"
              >
                <Download size={14} className="text-emerald-600" />
                <span>Скачать всё (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsExportImportOpen(false);
                  excelImportInputRef.current?.click();
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50 hover:text-blue-800 flex items-center gap-2.5 text-xs font-bold transition-colors cursor-pointer border-t border-slate-100"
              >
                <Upload size={14} className="text-blue-600" />
                <span>Загрузить (.xlsx)</span>
              </button>
            </div>
          )}

          <input 
            ref={excelImportInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={onImportFromExcel}
            className="hidden"
          />
        </div>

        {/* Wordstat API connection */}
        <button 
          type="button"
          onClick={onOpenWordstatModal}
          className={`px-3 py-2 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-2 cursor-pointer active:scale-95 border ${
            isWordstatConnected 
              ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-400/40 shadow-amber-900/20' 
              : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
          }`}
          title="Подключение к API Яндекс Wordstat"
        >
          <div className="w-5 h-5 rounded-lg bg-amber-500 text-white flex items-center justify-center font-black text-xs shadow-xs">
            Я
          </div>
          <span className="text-[11px] font-black uppercase tracking-wider hidden sm:inline">Wordstat</span>
          {isWordstatConnected ? (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" title="Wordstat API подключен" />
          ) : (
            <span className="text-[10px] text-slate-400 font-bold">API</span>
          )}
        </button>
      </div>
    </header>
  );
});

AppHeader.displayName = 'AppHeader';
