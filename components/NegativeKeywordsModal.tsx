import React, { useState, useMemo, useRef, useEffect, useDeferredValue, useCallback, memo } from 'react';
import { 
  X, FolderPlus, Search, FolderLock, Plus, 
  SortAsc, SortDesc, Copy, Trash2, FolderInput, ChevronsLeft, 
  ChevronLeft, ChevronRight, ChevronsRight, FileSearch,
  GripVertical, LayoutGrid, List, ChevronUp, ChevronDown,
  Upload, FileText, UploadCloud, FileSpreadsheet
} from 'lucide-react';
import { Project, Keyword, NegativeGroup } from '../types';

const NEG_ROW_HEIGHT = 38;
const NEG_OVERSCAN_ROWS = 6;
const RUSSIAN_COLLATOR = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

interface NegativeWordCardProps {
  keyword: Keyword;
  isSelected: boolean;
  viewMode: 'grid' | 'list';
  onToggleSelect: (id: string, isShift: boolean) => void;
  onSearchPhrases: (text: string) => void;
  onRequestDelete: (keyword: Keyword) => void;
}

const NegativeWordCard = memo<NegativeWordCardProps>(({
  keyword: k,
  isSelected,
  viewMode,
  onToggleSelect,
  onSearchPhrases,
  onRequestDelete,
}) => {
  const isGrid = viewMode === 'grid';
  return (
    <div
      className={`flex items-center justify-between rounded-lg border transition-colors group h-[32px] box-border ${
        isGrid ? 'px-2' : 'px-3'
      } ${
        isSelected
          ? 'bg-red-50/80 border-red-300 shadow-xs'
          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
      }`}
    >
      <label
        className={`flex items-center flex-1 min-w-0 cursor-pointer select-none ${isGrid ? 'mr-1.5' : 'mr-2'}`}
        onClick={(e) => {
          if (e.shiftKey) {
            e.preventDefault();
            onToggleSelect(k.id, true);
          }
        }}
      >
        <input
          type="checkbox"
          checked={isSelected}
          onChange={(e) => {
            const nativeEvt = e.nativeEvent as MouseEvent;
            onToggleSelect(k.id, Boolean(nativeEvt?.shiftKey));
          }}
          className={`${isGrid ? 'mr-2' : 'mr-3'} h-3.5 w-3.5 text-red-600 rounded border-slate-300 focus:ring-red-500 cursor-pointer shrink-0`}
        />
        <span className="text-xs font-semibold text-slate-800 truncate" title={k.text}>
          {k.text}
        </span>
      </label>

      <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onSearchPhrases(k.text)}
          className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
          title="Найти фразы с этим словом"
        >
          <Search size={isGrid ? 12 : 13} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRequestDelete(k);
          }}
          className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
          title="Удалить"
        >
          <Trash2 size={isGrid ? 12 : 13} />
        </button>
      </div>
    </div>
  );
});

NegativeWordCard.displayName = 'NegativeWordCard';

interface NegativeKeywordsModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | null;
  activeNegativeGroupId: string | null;
  onSelectNegativeGroup: (id: string) => void;
  onCreateNegativeGroup: () => void;
  onRenameNegativeGroup: (id: string, name: string) => void;
  onReorderNegativeGroups?: (groups: NegativeGroup[]) => void;
  onAddDirectNegativeWord: (word: string, targetGroupId: string) => void;
  onBulkAddNegativeWords?: (words: string[], targetGroupId: string) => void;
  onDeleteKeywords: (keywordIds: string[]) => void;
  onMoveKeywordsToNegativeGroup: (keywordIds: string[], targetGroupId: string) => void;
  onSearchPhrasesByNegativeWords: (words: string[]) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  askConfirm: (title: string, message: string, onConfirm: () => void) => void;
}

export const NegativeKeywordsModal = memo<NegativeKeywordsModalProps>(({
  isOpen,
  onClose,
  project,
  activeNegativeGroupId,
  onSelectNegativeGroup,
  onCreateNegativeGroup,
  onRenameNegativeGroup,
  onReorderNegativeGroups,
  onAddDirectNegativeWord,
  onBulkAddNegativeWords,
  onDeleteKeywords,
  onMoveKeywordsToNegativeGroup,
  onSearchPhrasesByNegativeWords,
  showToast,
  askConfirm
}) => {
  const [negGroupSearch, setNegGroupSearch] = useState('');
  const [editingNegGroupId, setEditingNegGroupId] = useState<string | null>(null);
  const [editingNegGroupName, setEditingNegGroupName] = useState('');
  const [negativeSearch, setNegativeSearch] = useState('');
  const deferredNegativeSearch = useDeferredValue(negativeSearch);
  const [directNegWordInput, setDirectNegWordInput] = useState('');
  const [negativeSort, setNegativeSort] = useState<'none' | 'az' | 'za'>('az');
  const [showSingleWordNegatives, setShowSingleWordNegatives] = useState(true);
  const [showMultiWordNegatives, setShowMultiWordNegatives] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [negativeSelection, setNegativeSelection] = useState<Set<string>>(new Set());
  const [negativePage, setNegativePage] = useState<number>(1);
  const [negativePageSize, setNegativePageSize] = useState<number>(100);
  const [isNegMoveDropdownOpen, setIsNegMoveDropdownOpen] = useState(false);
  const negMoveDropdownRef = useRef<HTMLDivElement>(null);
  const lastSelectedNegIdRef = useRef<string | null>(null);

  // Virtualization scroll & container dimensions state
  const negScrollContainerRef = useRef<HTMLDivElement>(null);
  const negScrollRafRef = useRef<number | null>(null);
  const [negScrollTop, setNegScrollTop] = useState(0);
  const [negContainerSize, setNegContainerSize] = useState<{ width: number; height: number }>({
    width: 900,
    height: 520,
  });

  // Bulk import negative words modal state
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [bulkUploadMode, setBulkUploadMode] = useState<'text' | 'file'>('text');
  const [bulkNegInput, setBulkNegInput] = useState('');
  const [selectedBulkFile, setSelectedBulkFile] = useState<File | null>(null);
  const [bulkFileStats, setBulkFileStats] = useState<{ lineCount: number; sizeFormatted: string; name: string } | null>(null);
  const bulkFileInputRef = useRef<HTMLInputElement>(null);

  // Drag and Drop state for negative groups reordering
  const [draggedGroupIdx, setDraggedGroupIdx] = useState<number | null>(null);
  const [dragOverGroupIdx, setDragOverGroupIdx] = useState<number | null>(null);
  const [dropPosition, setDropPosition] = useState<'above' | 'below' | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (negMoveDropdownRef.current && !negMoveDropdownRef.current.contains(e.target as Node)) {
        setIsNegMoveDropdownOpen(false);
      }
    };
    if (isNegMoveDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isNegMoveDropdownOpen]);

  // Clear selection when switching categories
  useEffect(() => {
    setNegativeSelection(new Set());
    lastSelectedNegIdRef.current = null;
  }, [activeNegativeGroupId]);

  // Reset page when filters change
  useEffect(() => {
    setNegativePage(1);
  }, [activeNegativeGroupId, deferredNegativeSearch, negativeSort, negativePageSize, showSingleWordNegatives, showMultiWordNegatives]);

  // Observe scroll container dimensions for responsive virtualized Grid/List
  useEffect(() => {
    if (!isOpen) return;
    const el = negScrollContainerRef.current;
    if (!el) return;

    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setNegContainerSize(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            setNegContainerSize(prev => (prev.width === width && prev.height === height ? prev : { width, height }));
          }
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (negScrollRafRef.current !== null) {
        cancelAnimationFrame(negScrollRafRef.current);
      }
    };
  }, []);

  // Reset scroll to top when view / filter / page changes
  useEffect(() => {
    if (negScrollContainerRef.current) {
      negScrollContainerRef.current.scrollTop = 0;
    }
    setNegScrollTop(0);
  }, [activeNegativeGroupId, deferredNegativeSearch, negativeSort, negativePageSize, negativePage, viewMode, showSingleWordNegatives, showMultiWordNegatives]);

  const handleNegScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    if (negScrollRafRef.current !== null) {
      cancelAnimationFrame(negScrollRafRef.current);
    }
    negScrollRafRef.current = requestAnimationFrame(() => {
      negScrollRafRef.current = null;
      setNegScrollTop(nextTop);
    });
  }, []);

  // Precomputed counts of keywords per negative group in a single O(N) pass
  const negativeCountsMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!project) return map;
    const kws = project.keywords;
    for (let i = 0; i < kws.length; i++) {
      const k = kws[i];
      if (k.isNegative && k.negativeGroupId) {
        map.set(k.negativeGroupId, (map.get(k.negativeGroupId) || 0) + 1);
      }
    }
    return map;
  }, [project?.keywords]);

  // Precompute active category negative words with lowercase & single-word metadata once per category/keywords update
  const categoryNegativesIndexed = useMemo(() => {
    if (!project || !activeNegativeGroupId) return [];
    const kws = project.keywords;
    const items: { kw: Keyword; textLower: string; isSingleWord: boolean }[] = [];
    for (let i = 0; i < kws.length; i++) {
      const k = kws[i];
      if (k.isNegative && k.negativeGroupId === activeNegativeGroupId) {
        const trimmed = k.text.trim();
        const isSingleWord = trimmed.indexOf(' ') === -1 && !/\s/.test(trimmed);
        items.push({
          kw: k,
          textLower: k.text.toLowerCase(),
          isSingleWord,
        });
      }
    }
    return items;
  }, [project?.keywords, activeNegativeGroupId]);

  // Filtered & sorted negative words list (fast sort keys for > 2500 items)
  const negativeFilteredList = useMemo(() => {
    if (categoryNegativesIndexed.length === 0) return [];

    const q = deferredNegativeSearch.trim().toLowerCase();
    const filterByWordCount = !showSingleWordNegatives || !showMultiWordNegatives;

    let filtered: Keyword[];
    if (!q && !filterByWordCount) {
      filtered = new Array<Keyword>(categoryNegativesIndexed.length);
      for (let i = 0; i < categoryNegativesIndexed.length; i++) {
        filtered[i] = categoryNegativesIndexed[i].kw;
      }
    } else {
      filtered = [];
      for (let i = 0; i < categoryNegativesIndexed.length; i++) {
        const item = categoryNegativesIndexed[i];
        if (q && item.textLower.indexOf(q) === -1) continue;
        if (filterByWordCount) {
          if (item.isSingleWord && !showSingleWordNegatives) continue;
          if (!item.isSingleWord && !showMultiWordNegatives) continue;
        }
        filtered.push(item.kw);
      }
    }

    if (negativeSort === 'none' || filtered.length <= 1) {
      return filtered;
    }

    const dir = negativeSort === 'az' ? 1 : -1;
    if (filtered.length <= 2500) {
      return [...filtered].sort((a, b) => dir * RUSSIAN_COLLATOR.compare(a.text, b.text));
    }

    // Fast precomputed sort keys for huge negative lists (30x faster than Intl.Collator)
    const keyed = new Array<{ kw: Keyword; key: string }>(filtered.length);
    for (let i = 0; i < filtered.length; i++) {
      const kw = filtered[i];
      let key = kw.text.toLowerCase();
      if (key.indexOf('ё') !== -1) key = key.replace(/ё/g, 'е');
      if (/\d/.test(key)) key = key.replace(/\d+/g, m => m.padStart(6, '0'));
      keyed[i] = { kw, key };
    }
    keyed.sort((a, b) => (a.key < b.key ? -dir : a.key > b.key ? dir : 0));
    const sorted = new Array<Keyword>(keyed.length);
    for (let i = 0; i < keyed.length; i++) {
      sorted[i] = keyed[i].kw;
    }
    return sorted;
  }, [categoryNegativesIndexed, deferredNegativeSearch, showSingleWordNegatives, showMultiWordNegatives, negativeSort]);

  const totalNeg = negativeFilteredList.length;
  const effectiveNegPageSize = negativePageSize === -1 ? (totalNeg || 1) : negativePageSize;
  const totalNegPages = Math.max(1, Math.ceil(totalNeg / effectiveNegPageSize));
  const validNegPage = Math.min(Math.max(1, negativePage), totalNegPages);

  const displayedNegKeywords = useMemo(() => {
    if (negativePageSize === -1) return negativeFilteredList;
    const start = (validNegPage - 1) * effectiveNegPageSize;
    return negativeFilteredList.slice(start, start + effectiveNegPageSize);
  }, [negativeFilteredList, validNegPage, effectiveNegPageSize, negativePageSize]);

  // O(1) index map for Shift+click range selection
  const displayedIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < displayedNegKeywords.length; i++) {
      map.set(displayedNegKeywords[i].id, i);
    }
    return map;
  }, [displayedNegKeywords]);

  // Single-pass check whether all filtered negative words are selected
  const allFilteredSelected = useMemo(() => {
    if (totalNeg === 0 || negativeSelection.size < totalNeg) return false;
    for (let i = 0; i < negativeFilteredList.length; i++) {
      if (!negativeSelection.has(negativeFilteredList[i].id)) return false;
    }
    return true;
  }, [totalNeg, negativeFilteredList, negativeSelection]);

  const handleToggleNegItem = useCallback((id: string, isShift: boolean) => {
    if (isShift && lastSelectedNegIdRef.current) {
      const idx1 = displayedIndexMap.get(lastSelectedNegIdRef.current);
      const idx2 = displayedIndexMap.get(id);
      if (idx1 !== undefined && idx2 !== undefined) {
        const start = Math.min(idx1, idx2);
        const end = Math.max(idx1, idx2);
        setNegativeSelection(prev => {
          const next = new Set(prev);
          for (let i = start; i <= end; i++) {
            next.add(displayedNegKeywords[i].id);
          }
          return next;
        });
        lastSelectedNegIdRef.current = id;
        return;
      }
    }

    setNegativeSelection(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    lastSelectedNegIdRef.current = id;
  }, [displayedIndexMap, displayedNegKeywords]);

  const handleSearchSinglePhrase = useCallback((text: string) => {
    onSearchPhrasesByNegativeWords([text]);
  }, [onSearchPhrasesByNegativeWords]);

  const handleRequestDeleteSingle = useCallback((k: Keyword) => {
    askConfirm(
      'Удаление минус-слова',
      `Удалить «${k.text}» из списка минус-слов?`,
      () => {
        onDeleteKeywords([k.id]);
        setNegativeSelection(prev => {
          if (!prev.has(k.id)) return prev;
          const next = new Set(prev);
          next.delete(k.id);
          return next;
        });
        showToast(`Удалено «${k.text}»`, 'info');
      }
    );
  }, [askConfirm, onDeleteKeywords, showToast]);

  // Virtualized Grid / List window math
  const gridCols = useMemo(() => {
    if (viewMode === 'list') return 1;
    const w = negContainerSize.width;
    if (w >= 1120) return 6;
    if (w >= 920) return 5;
    if (w >= 660) return 4;
    if (w >= 460) return 3;
    return 2;
  }, [viewMode, negContainerSize.width]);

  const totalVirtualRows = Math.ceil(displayedNegKeywords.length / gridCols);
  const totalVirtualHeight = totalVirtualRows * NEG_ROW_HEIGHT;
  const effectiveVirtualScrollTop = Math.max(
    0,
    Math.min(negScrollTop, Math.max(0, totalVirtualHeight - negContainerSize.height))
  );
  const startVirtualRow = Math.max(
    0,
    Math.floor(effectiveVirtualScrollTop / NEG_ROW_HEIGHT) - NEG_OVERSCAN_ROWS
  );
  const endVirtualRow = Math.min(
    totalVirtualRows,
    Math.ceil((effectiveVirtualScrollTop + (negContainerSize.height || 520)) / NEG_ROW_HEIGHT) + NEG_OVERSCAN_ROWS
  );

  if (!isOpen) return null;

  const targetBulkGroupId =
    (activeNegativeGroupId && activeNegativeGroupId !== 'all'
      ? activeNegativeGroupId
      : project?.negativeGroups?.[0]?.id) || '';

  const handleAddDirect = () => {
    if (!directNegWordInput.trim() || !targetBulkGroupId) return;
    onAddDirectNegativeWord(directNegWordInput.trim(), targetBulkGroupId);
    setDirectNegWordInput('');
  };

  const handleBulkFileSelect = (file: File) => {
    setSelectedBulkFile(file);
    let sizeFormatted = '';
    if (file.size < 1024) sizeFormatted = `${file.size} B`;
    else if (file.size < 1024 * 1024) sizeFormatted = `${(file.size / 1024).toFixed(1)} KB`;
    else sizeFormatted = `${(file.size / (1024 * 1024)).toFixed(1)} MB`;

    const estimatedLines = Math.max(1, Math.round(file.size / 20));
    setBulkFileStats({
      name: file.name,
      sizeFormatted,
      lineCount: estimatedLines
    });
  };

  const handleConfirmBulkImport = async () => {
    if (!targetBulkGroupId) return;
    let rawText = '';
    if (bulkUploadMode === 'text') {
      rawText = bulkNegInput;
    } else if (selectedBulkFile) {
      rawText = await selectedBulkFile.text();
    }
    const lines = rawText
      .split(/[\r\n]+/)
      .map(l => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    if (onBulkAddNegativeWords) {
      onBulkAddNegativeWords(lines, targetBulkGroupId);
    } else {
      lines.forEach(w => onAddDirectNegativeWord(w, targetBulkGroupId));
    }

    setBulkNegInput('');
    setSelectedBulkFile(null);
    setBulkFileStats(null);
    setIsBulkImportOpen(false);
  };

  const bulkLineCount = bulkNegInput
    ? bulkNegInput.split(/[\r\n]+/).filter(l => l.trim().length > 0).length
    : 0;

  const handleSaveRename = () => {
    if (editingNegGroupId && editingNegGroupName.trim()) {
      onRenameNegativeGroup(editingNegGroupId, editingNegGroupName.trim());
    }
    setEditingNegGroupId(null);
  };

  const handleCopyCurrentKeywords = () => {
    if (negativeFilteredList.length === 0) {
      showToast('Нет слов для копирования', 'info');
      return;
    }
    const text = negativeFilteredList.map(k => k.text).join('\n');
    navigator.clipboard.writeText(text);
    showToast(`Скопировано ${negativeFilteredList.length} минус-слов в буфер обмена`, 'success');
  };

  // Group reordering logic
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedGroupIdx(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedGroupIdx === null || draggedGroupIdx === index) {
      setDragOverGroupIdx(null);
      setDropPosition(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const pos = e.clientY < midY ? 'above' : 'below';
    setDragOverGroupIdx(index);
    setDropPosition(pos);
  };

  const handleDragLeave = () => {
    setDragOverGroupIdx(null);
    setDropPosition(null);
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedGroupIdx === null || !project?.negativeGroups || !onReorderNegativeGroups) {
      setDraggedGroupIdx(null);
      setDragOverGroupIdx(null);
      setDropPosition(null);
      return;
    }

    if (draggedGroupIdx === targetIndex) {
      setDraggedGroupIdx(null);
      setDragOverGroupIdx(null);
      setDropPosition(null);
      return;
    }

    const groups = [...project.negativeGroups];
    const [moved] = groups.splice(draggedGroupIdx, 1);

    let newIndex = targetIndex;
    if (dropPosition === 'below' && draggedGroupIdx < targetIndex) {
      newIndex = targetIndex;
    } else if (dropPosition === 'below' && draggedGroupIdx > targetIndex) {
      newIndex = targetIndex + 1;
    } else if (dropPosition === 'above' && draggedGroupIdx < targetIndex) {
      newIndex = targetIndex - 1;
    } else if (dropPosition === 'above' && draggedGroupIdx > targetIndex) {
      newIndex = targetIndex;
    }

    groups.splice(Math.max(0, Math.min(newIndex, groups.length)), 0, moved);
    onReorderNegativeGroups(groups);
    setDraggedGroupIdx(null);
    setDragOverGroupIdx(null);
    setDropPosition(null);
    showToast('Порядок групп изменен', 'info');
  };

  const handleDragEnd = () => {
    setDraggedGroupIdx(null);
    setDragOverGroupIdx(null);
    setDropPosition(null);
  };

  const handleMoveGroupStep = (e: React.MouseEvent, index: number, direction: 'up' | 'down') => {
    e.stopPropagation();
    if (!project?.negativeGroups || !onReorderNegativeGroups) return;
    const newIdx = direction === 'up' ? index - 1 : index + 1;
    if (newIdx < 0 || newIdx >= project.negativeGroups.length) return;
    const groups = [...project.negativeGroups];
    const [moved] = groups.splice(index, 1);
    groups.splice(newIdx, 0, moved);
    onReorderNegativeGroups(groups);
  };

  const currentNegGroup = project?.negativeGroups.find(ng => ng.id === activeNegativeGroupId);
  const isSearchingGroups = Boolean(negGroupSearch.trim());

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl w-[98vw] max-w-7xl h-[92vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 border border-slate-200">
        
        {/* Compact Header */}
        <div className="px-4 py-2 border-b border-slate-200 flex justify-between items-center bg-slate-50/80 shrink-0 select-none">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xs font-black text-slate-800 uppercase tracking-wider">Минус-слова</h2>
            <span className="text-[10px] font-bold text-slate-500 bg-slate-200/80 px-2 py-0.5 rounded">
              Категорий: {project?.negativeGroups.length || 0}
            </span>
            {currentNegGroup && (
              <span className="text-[10px] font-bold text-red-600 bg-red-50 border border-red-200/70 px-2 py-0.5 rounded truncate max-w-xs">
                Текущая: {currentNegGroup.name} ({negativeCountsMap.get(currentNegGroup.id) || 0})
              </span>
            )}
          </div>
          <button 
            type="button"
            onClick={() => { onClose(); setNegativeSelection(new Set()); }} 
            className="p-1 hover:bg-slate-200 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
            title="Закрыть"
          >
            <X size={18} />
          </button>
        </div>
        
        {/* Body */}
        <div className="flex-1 flex overflow-hidden min-h-0">
          
          {/* Narrow & Functional Categories Sidebar with Drag & Drop */}
          <div className="w-56 bg-slate-50 border-r border-slate-200 flex flex-col p-2.5 space-y-2 shrink-0">
            <div className="flex justify-between items-center px-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Категории ({project?.negativeGroups.length || 0})
              </span>
              <button 
                type="button"
                onClick={onCreateNegativeGroup} 
                className="p-1 hover:bg-red-100 rounded text-red-600 transition-all cursor-pointer flex items-center gap-1 text-[10px] font-bold"
                title="Создать новую категорию минус-слов"
              >
                <FolderPlus size={13} />
                <span>+ Категория</span>
              </button>
            </div>

            <div className="relative">
              <Search size={11} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={negGroupSearch}
                onChange={(e) => setNegGroupSearch(e.target.value)}
                placeholder="Поиск категории..."
                className="w-full pl-6 pr-6 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:border-red-400"
              />
              {negGroupSearch && (
                <button
                  type="button"
                  onClick={() => setNegGroupSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 custom-scrollbar pr-0.5">
              {(project?.negativeGroups || [])
                .map((ng, origIdx) => ({ ng, origIdx }))
                .filter(({ ng }) => !negGroupSearch.trim() || ng.name.toLowerCase().includes(negGroupSearch.trim().toLowerCase()))
                .map(({ ng, origIdx }) => {
                  const isSelected = activeNegativeGroupId === ng.id;
                  const isEditing = editingNegGroupId === ng.id;
                  const count = negativeCountsMap.get(ng.id) || 0;
                  const isDropTarget = dragOverGroupIdx === origIdx;
                  
                  return (
                    <div 
                      key={ng.id}
                      draggable={!isEditing && !isSearchingGroups}
                      onDragStart={(e) => handleDragStart(e, origIdx)}
                      onDragOver={(e) => handleDragOver(e, origIdx)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleDrop(e, origIdx)}
                      onDragEnd={handleDragEnd}
                      onClick={() => {
                        if (isSelected && !isEditing) {
                          setEditingNegGroupId(ng.id);
                          setEditingNegGroupName(ng.name);
                        } else {
                          onSelectNegativeGroup(ng.id);
                        }
                      }}
                      className={`group relative flex items-center gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer transition-all select-none border ${
                        isSelected 
                          ? 'bg-red-600 text-white shadow-xs border-red-600' 
                          : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200/80 hover:border-slate-300'
                      } ${
                        isDropTarget && dropPosition === 'above' ? 'border-t-2 border-t-red-500' : ''
                      } ${
                        isDropTarget && dropPosition === 'below' ? 'border-b-2 border-b-red-500' : ''
                      }`}
                      title={isSelected ? "Кликните еще раз для переименования" : "Нажмите, чтобы переключить группу (перетаскивайте за ручку для смены порядка)"}
                    >
                      {/* Drag Handle */}
                      {!isSearchingGroups && (
                        <span 
                          className={`cursor-grab active:cursor-grabbing p-0.5 -ml-1 text-slate-400 group-hover:text-slate-600 ${isSelected ? 'text-red-200 group-hover:text-white' : ''}`}
                          title="Потяните для смены порядка категорий"
                        >
                          <GripVertical size={13} />
                        </span>
                      )}

                      <FolderLock size={13} className={isSelected ? 'text-red-100 shrink-0' : 'text-slate-400 shrink-0'} />

                      {isEditing ? (
                        <input 
                          autoFocus
                          className="flex-1 bg-white text-slate-900 px-1 py-0.5 rounded text-xs font-bold outline-none border border-slate-300"
                          value={editingNegGroupName}
                          onChange={e => setEditingNegGroupName(e.target.value)}
                          onBlur={handleSaveRename}
                          onKeyDown={e => e.key === 'Enter' && handleSaveRename()}
                          onClick={e => e.stopPropagation()}
                        />
                      ) : (
                        <span className="text-xs font-bold flex-1 truncate">{ng.name}</span>
                      )}

                      {/* Quick Move Step Arrows on hover */}
                      {!isSearchingGroups && onReorderNegativeGroups && (
                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={origIdx === 0}
                            onClick={(e) => handleMoveGroupStep(e, origIdx, 'up')}
                            className={`p-0.5 rounded hover:bg-black/10 disabled:opacity-20 cursor-pointer ${isSelected ? 'text-white' : 'text-slate-500'}`}
                            title="Переместить выше"
                          >
                            <ChevronUp size={11} />
                          </button>
                          <button
                            type="button"
                            disabled={origIdx === (project?.negativeGroups.length || 0) - 1}
                            onClick={(e) => handleMoveGroupStep(e, origIdx, 'down')}
                            className={`p-0.5 rounded hover:bg-black/10 disabled:opacity-20 cursor-pointer ${isSelected ? 'text-white' : 'text-slate-500'}`}
                            title="Переместить ниже"
                          >
                            <ChevronDown size={11} />
                          </button>
                        </div>
                      )}

                      <span className={`text-[9px] font-black px-1.5 py-0.5 rounded shrink-0 ${
                        isSelected ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {count}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Negative Words Main Area - Expanded & Maximized */}
          <div className="flex-1 flex flex-col bg-white min-w-0">
            
            {/* Compact Top Action Bar */}
            <div className="px-3 py-1.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 shrink-0 gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                
                {/* Search / Filter in Words */}
                <div className="flex items-center bg-white border border-slate-200 rounded-lg px-2 h-7 gap-1.5 shadow-xs focus-within:ring-1 focus-within:ring-red-400">
                  <Search size={12} className="text-slate-400" />
                  <input 
                    type="text"
                    placeholder="Фильтр по слову..."
                    className="bg-transparent border-none outline-none text-xs font-medium text-slate-700 w-32 md:w-44 placeholder:text-slate-400"
                    value={negativeSearch}
                    onChange={(e) => setNegativeSearch(e.target.value)}
                  />
                  {negativeSearch && (
                    <button onClick={() => setNegativeSearch('')} className="text-slate-400 hover:text-red-500 cursor-pointer">
                      <X size={11} />
                    </button>
                  )}
                </div>

                {/* Direct Add Negative Word (Enter) + Bulk List Upload */}
                <div className="flex items-center bg-white border border-slate-200 rounded-lg pl-2 pr-1 h-7 gap-1 shadow-xs focus-within:ring-1 focus-within:ring-red-400">
                  <Plus size={12} className="text-red-500 shrink-0" />
                  <input 
                    type="text"
                    placeholder="Добавить (Enter)..."
                    className="bg-transparent border-none outline-none text-xs font-medium text-slate-700 w-28 md:w-36 placeholder:text-slate-400"
                    value={directNegWordInput}
                    onChange={(e) => setDirectNegWordInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddDirect();
                    }}
                  />
                  <button 
                    type="button"
                    onClick={() => setIsBulkImportOpen(true)}
                    className="px-1.5 py-0.5 bg-red-600 hover:bg-red-500 text-white rounded text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer shrink-0"
                    title="Загрузить список минус-слов (каждое с новой строки или из файла)"
                  >
                    <Upload size={11} />
                    <span>Список</span>
                  </button>
                </div>

                {/* Sort A-Z / Z-A */}
                <div className="flex items-center bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs h-7">
                  <button 
                    type="button"
                    onClick={() => setNegativeSort(prev => prev === 'az' ? 'none' : 'az')}
                    className={`px-2 h-full flex items-center justify-center transition-colors cursor-pointer ${negativeSort === 'az' ? 'bg-red-50 text-red-600 font-bold' : 'text-slate-400 hover:bg-slate-50'}`}
                    title="Сортировать А-Я"
                  >
                    <SortAsc size={13} />
                  </button>
                  <div className="w-px h-3.5 bg-slate-200" />
                  <button 
                    type="button"
                    onClick={() => setNegativeSort(prev => prev === 'za' ? 'none' : 'za')}
                    className={`px-2 h-full flex items-center justify-center transition-colors cursor-pointer ${negativeSort === 'za' ? 'bg-red-50 text-red-600 font-bold' : 'text-slate-400 hover:bg-slate-50'}`}
                    title="Сортировать Я-А"
                  >
                    <SortDesc size={13} />
                  </button>
                </div>

                {/* Word Count Filters (1 word / 2+ words) */}
                <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-xs gap-0.5 h-7">
                  <button 
                    type="button"
                    onClick={() => setShowSingleWordNegatives(prev => !prev)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase transition-all flex items-center gap-1 cursor-pointer select-none ${
                      showSingleWordNegatives 
                        ? 'bg-emerald-600 text-white shadow-xs' 
                        : 'bg-slate-100 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${showSingleWordNegatives ? 'bg-white' : 'bg-slate-300'}`} />
                    <span>1 слово</span>
                  </button>
                  <button 
                    type="button"
                    onClick={() => setShowMultiWordNegatives(prev => !prev)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase transition-all flex items-center gap-1 cursor-pointer select-none ${
                      showMultiWordNegatives 
                        ? 'bg-emerald-600 text-white shadow-xs' 
                        : 'bg-slate-100 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${showMultiWordNegatives ? 'bg-white' : 'bg-slate-300'}`} />
                    <span>2+ слова</span>
                  </button>
                </div>

                {/* View Mode Switcher (Grid / List) */}
                <div className="flex items-center bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs h-7">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`px-2 h-full flex items-center justify-center transition-colors cursor-pointer ${viewMode === 'grid' ? 'bg-slate-200 text-slate-800 font-bold' : 'text-slate-400 hover:bg-slate-50'}`}
                    title="Компактная сетка (видно намного больше слов)"
                  >
                    <LayoutGrid size={13} />
                  </button>
                  <div className="w-px h-3.5 bg-slate-200" />
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`px-2 h-full flex items-center justify-center transition-colors cursor-pointer ${viewMode === 'list' ? 'bg-slate-200 text-slate-800 font-bold' : 'text-slate-400 hover:bg-slate-50'}`}
                    title="Список строками"
                  >
                    <List size={13} />
                  </button>
                </div>
              </div>

              {/* Right Side: Copy & Count */}
              <div className="flex items-center gap-2">
                <button 
                  type="button"
                  onClick={handleCopyCurrentKeywords}
                  className="flex items-center gap-1 px-2.5 h-7 bg-white border border-slate-200 text-slate-700 hover:text-red-600 hover:border-red-300 rounded-lg text-[10px] font-bold uppercase transition-all active:scale-95 cursor-pointer shadow-xs"
                  title="Скопировать все минус-слова категории"
                >
                  <Copy size={11} className="text-slate-400" />
                  <span>Копировать</span>
                </button>
                <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded-md">
                  {totalNeg} слов
                </span>
              </div>
            </div>

            {/* Selection Controls Sub-Bar */}
            <div className="px-3 py-1 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0 select-none text-xs">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-700">
                  <input 
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={() => {
                      if (allFilteredSelected) {
                        setNegativeSelection(new Set());
                      } else {
                        const next = new Set<string>();
                        for (let i = 0; i < negativeFilteredList.length; i++) {
                          next.add(negativeFilteredList[i].id);
                        }
                        setNegativeSelection(next);
                      }
                    }}
                    className="h-3.5 w-3.5 text-red-600 rounded border-slate-300 focus:ring-red-500 cursor-pointer"
                  />
                  <span>Все ({totalNeg.toLocaleString()})</span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setNegativeSelection(prev => {
                      const next = new Set(prev);
                      for (let i = 0; i < displayedNegKeywords.length; i++) {
                        next.add(displayedNegKeywords[i].id);
                      }
                      return next;
                    });
                  }}
                  className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 hover:text-red-600 text-[10px] font-bold transition-all cursor-pointer shadow-xs"
                >
                  На этой стр. ({displayedNegKeywords.length.toLocaleString()})
                </button>

                {negativeSelection.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setNegativeSelection(new Set())}
                    className="text-[10px] font-bold text-slate-400 hover:text-slate-700 transition-colors cursor-pointer underline"
                  >
                    Снять выбор
                  </button>
                )}
              </div>

              {negativeSelection.size > 0 && (
                <div className="px-2 py-0.5 bg-red-50 border border-red-200 text-red-700 rounded text-[10px] font-black">
                  Выбрано: {negativeSelection.size.toLocaleString()} из {totalNeg.toLocaleString()}
                </div>
              )}
            </div>

            {/* Scrollable Negative Words Area (Windowed Virtualization for both Grid & List) */}
            <div
              ref={negScrollContainerRef}
              onScroll={handleNegScroll}
              className="flex-1 overflow-y-auto p-3 custom-scrollbar min-h-0 flex flex-col"
            >
              {totalNeg === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-300 space-y-2 py-16">
                  <FileSearch size={40} strokeWidth={1} />
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">В этой категории нет минус-слов</p>
                </div>
              ) : (
                <div style={{ height: `${totalVirtualHeight}px`, position: 'relative', flexShrink: 0 }}>
                  {Array.from({ length: Math.max(0, endVirtualRow - startVirtualRow) }, (_, offset) => {
                    const rowIdx = startVirtualRow + offset;
                    const rowStart = rowIdx * gridCols;
                    const rowEnd = Math.min(displayedNegKeywords.length, rowStart + gridCols);
                    const rowItems = displayedNegKeywords.slice(rowStart, rowEnd);

                    return (
                      <div
                        key={rowIdx}
                        style={{
                          position: 'absolute',
                          top: `${rowIdx * NEG_ROW_HEIGHT}px`,
                          left: 0,
                          right: 0,
                          height: '32px',
                          ...(viewMode === 'grid'
                            ? {
                                display: 'grid',
                                gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                                gap: '6px',
                              }
                            : {}),
                        }}
                      >
                        {rowItems.map(k => (
                          <NegativeWordCard
                            key={k.id}
                            keyword={k}
                            isSelected={negativeSelection.has(k.id)}
                            viewMode={viewMode}
                            onToggleSelect={handleToggleNegItem}
                            onSearchPhrases={handleSearchSinglePhrase}
                            onRequestDelete={handleRequestDeleteSingle}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Compact Pagination Bar */}
            <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-3 py-1.5 flex items-center justify-between text-xs font-medium text-slate-600 select-none">
              <div className="flex items-center gap-2">
                <span>
                  {totalNeg === 0 ? '0 слов' : `${(validNegPage - 1) * effectiveNegPageSize + 1}–${Math.min(validNegPage * effectiveNegPageSize, totalNeg)} из ${totalNeg.toLocaleString()}`}
                </span>

                <div className="flex items-center gap-1 text-[11px] text-slate-500 pl-2.5 border-l border-slate-200">
                  <span>Строк:</span>
                  {[50, 100, 250, 500, 1000].map(sz => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setNegativePageSize(sz)}
                      className={`px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold ${
                        negativePageSize === sz ? 'bg-red-600 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setNegativePageSize(-1)}
                    className={`px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold ${
                      negativePageSize === -1 ? 'bg-red-600 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Все
                  </button>
                </div>
              </div>

              {totalNegPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    disabled={validNegPage === 1}
                    onClick={() => setNegativePage(1)}
                    className="p-1 rounded bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer shadow-xs"
                    title="Первая"
                  >
                    <ChevronsLeft size={12} />
                  </button>
                  <button
                    disabled={validNegPage === 1}
                    onClick={() => setNegativePage(p => Math.max(1, p - 1))}
                    className="p-1 rounded bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer shadow-xs"
                    title="Назад"
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span className="px-1.5 font-bold text-slate-700 text-xs">
                    {validNegPage} / {totalNegPages}
                  </span>
                  <button
                    disabled={validNegPage === totalNegPages}
                    onClick={() => setNegativePage(p => Math.min(totalNegPages, p + 1))}
                    className="p-1 rounded bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer shadow-xs"
                    title="Вперед"
                  >
                    <ChevronRight size={12} />
                  </button>
                  <button
                    disabled={validNegPage === totalNegPages}
                    onClick={() => setNegativePage(totalNegPages)}
                    className="p-1 rounded bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer shadow-xs"
                    title="Последняя"
                  >
                    <ChevronsRight size={12} />
                  </button>
                </div>
              )}
            </div>

            {/* Compact Bottom Action Bar */}
            <div className="px-4 py-2 bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 font-medium">Выбрано:</span>
                <span className="text-sm font-black text-red-600">{negativeSelection.size.toLocaleString()}</span>
                <span className="text-xs text-slate-400">из {totalNeg.toLocaleString()}</span>
              </div>
              
              <div className="flex items-center gap-2">
                {/* Move to another Negative Group */}
                <div className="relative" ref={negMoveDropdownRef}>
                  <button 
                    disabled={negativeSelection.size === 0}
                    onClick={() => setIsNegMoveDropdownOpen(prev => !prev)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold hover:bg-slate-200 transition-all disabled:opacity-30 cursor-pointer shadow-xs"
                  >
                    <FolderInput size={13} />
                    <span>Переместить</span>
                  </button>
                  {isNegMoveDropdownOpen && (
                    <div className="absolute bottom-full mb-1 right-0 w-56 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-50 animate-in fade-in zoom-in-95">
                      <div className="text-[10px] font-bold text-slate-400 px-2.5 py-1 border-b border-slate-100">
                        В категорию ({negativeSelection.size} слов):
                      </div>
                      <div className="max-h-48 overflow-y-auto custom-scrollbar py-1">
                        {project?.negativeGroups.map(g => (
                          <button
                            key={g.id}
                            disabled={g.id === activeNegativeGroupId}
                            onClick={() => {
                              onMoveKeywordsToNegativeGroup(Array.from(negativeSelection), g.id);
                              setNegativeSelection(new Set());
                              setIsNegMoveDropdownOpen(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center justify-between cursor-pointer ${
                              g.id === activeNegativeGroupId
                                ? 'text-slate-300 bg-slate-50 cursor-not-allowed'
                                : 'text-slate-700 hover:bg-red-50 hover:text-red-700'
                            }`}
                          >
                            <span className="truncate">{g.name}</span>
                            {g.id === activeNegativeGroupId && (
                              <span className="text-[9px] text-slate-400 font-bold">текущая</span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Delete selected */}
                <button 
                  disabled={negativeSelection.size === 0}
                  onClick={() => {
                    askConfirm(
                      'Удаление из минус-слов',
                      `Удалить выбранные ${negativeSelection.size} слов из списка минус-слов? Сами фразы в проекте затронуты не будут.`,
                      () => {
                        const count = negativeSelection.size;
                        onDeleteKeywords(Array.from(negativeSelection));
                        setNegativeSelection(new Set());
                        showToast(`Удалено ${count} слов из списка минус-слов`, 'info');
                      }
                    );
                  }} 
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700 transition-all disabled:opacity-30 cursor-pointer shadow-xs"
                >
                  <Trash2 size={13} />
                  <span>Удалить ({negativeSelection.size})</span>
                </button>

                {/* Filter phrases containing these words */}
                <button 
                  onClick={() => {
                    const wordsToSearch = negativeSelection.size > 0
                      ? negativeFilteredList.filter(k => negativeSelection.has(k.id)).map(k => k.text)
                      : negativeFilteredList.map(k => k.text);
                    onSearchPhrasesByNegativeWords(wordsToSearch);
                  }}
                  disabled={totalNeg === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-blue-600 transition-all disabled:opacity-30 cursor-pointer shadow-xs"
                  title="Найти фразы с этими минус-словами среди ваших активных фильтров в таблице"
                >
                  <Search size={13} />
                  <span>Найти фразы {negativeSelection.size > 0 ? `(${negativeSelection.size})` : `(все ${totalNeg})`}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* Bulk Add Negative Words Modal */}
      {isBulkImportOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[130] flex items-center justify-center p-4"
          onClick={() => setIsBulkImportOpen(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-lg p-7 flex flex-col shadow-2xl animate-in zoom-in-95 border border-slate-100"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setIsBulkImportOpen(false);
              }
            }}
          >
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-red-600 text-white rounded-2xl shadow-xl shadow-red-100">
                  <Upload size={20} />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900 uppercase tracking-tight">
                    Загрузка минус-слов
                  </h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                    В категорию:{' '}
                    <span className="text-red-600 font-black">
                      «{currentNegGroup?.name || project?.negativeGroups?.[0]?.name || 'Общие минус-слова'}»
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkImportOpen(false)}
                className="p-2 hover:bg-slate-100 text-slate-400 rounded-full transition-colors cursor-pointer"
                title="Закрыть"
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
                  bulkUploadMode === 'text' ? 'bg-white text-red-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText size={14} />
                Вставить текст
              </button>
              <button
                type="button"
                onClick={() => setBulkUploadMode('file')}
                className={`flex-1 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  bulkUploadMode === 'file' ? 'bg-white text-red-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <UploadCloud size={14} />
                Загрузить файл (.txt, .csv)
              </button>
            </div>

            {bulkUploadMode === 'text' ? (
              <div className="space-y-2 mb-6">
                <textarea
                  autoFocus
                  value={bulkNegInput}
                  onChange={(e) => setBulkNegInput(e.target.value)}
                  placeholder="Вставьте минус-слова по одному на строку (каждое с новой строки)..."
                  className="w-full h-60 p-4 border border-slate-200 rounded-2xl text-xs font-medium outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all font-mono bg-slate-50/50 resize-none"
                />
                <div className="flex justify-between items-center text-[10px] font-bold text-slate-400 px-1">
                  <span>Каждое минус-слово с новой строки</span>
                  <span>Строк: {bulkLineCount.toLocaleString()}</span>
                </div>
              </div>
            ) : (
              <div className="mb-6 space-y-3">
                <input
                  ref={bulkFileInputRef}
                  type="file"
                  accept=".txt,.csv"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleBulkFileSelect(e.target.files[0]);
                    }
                  }}
                />

                <div
                  onClick={() => bulkFileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                      handleBulkFileSelect(e.dataTransfer.files[0]);
                    }
                  }}
                  className="border-2 border-dashed border-slate-200 hover:border-red-400 bg-slate-50/50 hover:bg-red-50/20 rounded-2xl h-48 flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-all group"
                >
                  <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform shadow-md shadow-red-100/50">
                    <FileSpreadsheet size={24} />
                  </div>
                  <p className="text-xs font-bold text-slate-700 mb-1">
                    Перетащите файл со списком минус-слов или <span className="text-red-600 underline">выберите на диске</span>
                  </p>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Форматы .TXT, .CSV • Каждое слово с новой строки
                  </p>
                </div>

                {bulkFileStats && (
                  <div className="p-3 bg-red-50 border border-red-100 rounded-2xl flex items-center justify-between">
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      <div className="p-2 bg-red-600 text-white rounded-xl shrink-0"><FileText size={14} /></div>
                      <div className="truncate">
                        <p className="text-[11px] font-bold text-slate-800 truncate">{bulkFileStats.name}</p>
                        <p className="text-[9px] text-red-600 font-bold font-mono">{bulkFileStats.sizeFormatted} • ~{bulkFileStats.lineCount.toLocaleString()} строк</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedBulkFile(null);
                        setBulkFileStats(null);
                      }}
                      className="p-1.5 hover:bg-red-200 text-red-800 rounded-lg transition-colors cursor-pointer"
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
                disabled={bulkUploadMode === 'text' ? bulkLineCount === 0 : !selectedBulkFile}
                onClick={handleConfirmBulkImport}
                className="flex-1 py-3.5 bg-red-600 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-xl shadow-red-100 hover:bg-red-700 transition-all disabled:opacity-40 cursor-pointer"
              >
                Добавить в минус-слова
              </button>
              <button
                type="button"
                onClick={() => setIsBulkImportOpen(false)}
                className="px-6 py-3.5 bg-white border border-slate-200 text-slate-500 rounded-2xl font-black uppercase text-[10px] tracking-widest hover:bg-slate-50 transition-all cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

NegativeKeywordsModal.displayName = 'NegativeKeywordsModal';
