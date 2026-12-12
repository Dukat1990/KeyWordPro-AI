import React, { useState, useRef, memo } from 'react';
import { Upload, X, FileText, UploadCloud, FileSpreadsheet, Loader2 } from 'lucide-react';

interface BulkAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetGroupName: string;
  onConfirmText: (text: string) => Promise<void>;
  onConfirmFile: (file: File) => Promise<void>;
  loading: boolean;
}

export const BulkAddModal = memo<BulkAddModalProps>(({
  isOpen,
  onClose,
  targetGroupName,
  onConfirmText,
  onConfirmFile,
  loading
}) => {
  const [bulkUploadMode, setBulkUploadMode] = useState<'text' | 'file'>('text');
  const [bulkInput, setBulkInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileStats, setFileStats] = useState<{ lineCount: number; sizeFormatted: string; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileSelect = (file: File) => {
    setSelectedFile(file);
    let sizeFormatted = '';
    if (file.size < 1024) sizeFormatted = `${file.size} B`;
    else if (file.size < 1024 * 1024) sizeFormatted = `${(file.size / 1024).toFixed(1)} KB`;
    else sizeFormatted = `${(file.size / (1024 * 1024)).toFixed(1)} MB`;

    const estimatedLines = Math.max(1, Math.round(file.size / 30));
    setFileStats({
      name: file.name,
      sizeFormatted,
      lineCount: estimatedLines
    });
  };

  const handleAction = async () => {
    if (bulkUploadMode === 'text') {
      if (!bulkInput.trim()) return;
      await onConfirmText(bulkInput);
      setBulkInput('');
    } else {
      if (!selectedFile) return;
      await onConfirmFile(selectedFile);
      setSelectedFile(null);
      setFileStats(null);
    }
  };

  const lineCount = bulkInput ? bulkInput.split(/[\r\n]+/).filter(l => l.trim().length > 0).length : 0;

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-[80] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-lg p-7 flex flex-col shadow-2xl animate-in zoom-in-95">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-600 text-white rounded-2xl shadow-xl shadow-blue-100">
              <Upload size={20} />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 uppercase tracking-tight">Загрузка запросов</h2>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                В группу: <span className="text-blue-600 font-black">«{targetGroupName}»</span>
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            className="p-2 hover:bg-slate-100 text-slate-400 rounded-full transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Upload Mode Selector */}
        <div className="flex bg-slate-100 p-1 rounded-2xl mb-4">
          <button
            type="button"
            onClick={() => setBulkUploadMode('text')}
            className={`flex-1 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
              bulkUploadMode === 'text' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileText size={14} />
            Вставить текст
          </button>
          <button
            type="button"
            onClick={() => setBulkUploadMode('file')}
            className={`flex-1 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
              bulkUploadMode === 'file' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <UploadCloud size={14} />
            Загрузить файл (.txt, .csv)
          </button>
        </div>

        {bulkUploadMode === 'text' ? (
          <div className="space-y-2 mb-6">
            <textarea 
              value={bulkInput} 
              onChange={(e) => setBulkInput(e.target.value)} 
              placeholder="Вставьте слова по одному на строку (или через перенос строки)..." 
              className="w-full h-60 p-4 border border-slate-200 rounded-2xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-mono bg-slate-50/50 resize-none" 
            />
            <div className="flex justify-between items-center text-[10px] font-bold text-slate-400 px-1">
              <span>Каждая фраза с новой строки</span>
              <span>Строк: {lineCount.toLocaleString()}</span>
            </div>
          </div>
        ) : (
          <div className="mb-6 space-y-3">
            <input 
              ref={fileInputRef}
              type="file" 
              accept=".txt,.csv" 
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileSelect(e.target.files[0]);
                }
              }}
            />
            
            <div 
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                  handleFileSelect(e.dataTransfer.files[0]);
                }
              }}
              className="border-2 border-dashed border-slate-200 hover:border-blue-400 bg-slate-50/50 hover:bg-blue-50/20 rounded-2xl h-48 flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-all group"
            >
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform shadow-md shadow-blue-100/50">
                <FileSpreadsheet size={24} />
              </div>
              <p className="text-xs font-bold text-slate-700 mb-1">
                Перетащите файл со списком фраз или <span className="text-blue-600 underline">выберите на диске</span>
              </p>
              <p className="text-[10px] text-slate-400 font-medium">
                Форматы .TXT, .CSV • Без ограничений по размеру
              </p>
            </div>

            {fileStats && (
              <div className="p-3 bg-blue-50 border border-blue-100 rounded-2xl flex items-center justify-between">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <div className="p-2 bg-blue-600 text-white rounded-xl shrink-0"><FileText size={14} /></div>
                  <div className="truncate">
                    <p className="text-[11px] font-bold text-slate-800 truncate">{fileStats.name}</p>
                    <p className="text-[9px] text-blue-600 font-bold font-mono">{fileStats.sizeFormatted} • ~{fileStats.lineCount.toLocaleString()} строк</p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedFile(null);
                    setFileStats(null);
                  }}
                  className="p-1.5 hover:bg-blue-200 text-blue-800 rounded-lg transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-3">
          <button 
            type="button"
            disabled={loading || (bulkUploadMode === 'text' ? !bulkInput.trim() : !selectedFile)}
            onClick={handleAction} 
            className="flex-1 py-3.5 bg-blue-600 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all disabled:opacity-40 cursor-pointer"
          >
            {loading ? <Loader2 className="animate-spin inline mr-2" size={16} /> : null}
            Загрузить в проект
          </button>
          <button 
            type="button"
            onClick={onClose} 
            className="px-6 py-3.5 bg-white border border-slate-200 text-slate-500 rounded-2xl font-black uppercase text-[10px] tracking-widest hover:bg-slate-50 transition-all cursor-pointer"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
});

BulkAddModal.displayName = 'BulkAddModal';
