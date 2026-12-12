import React, { useState, useRef, useMemo, useEffect, useCallback, memo } from 'react';
import { 
  Plus, MinusSquare, Search, Folder, Trash2, Power, Globe, 
  Copy, CopyX, ListFilter, Columns3, BarChart2, Loader2, 
  X, HelpCircle, ChevronsLeft, 
  ChevronLeft, ChevronRight, ChevronsRight, CornerDownRight, 
  Replace, ChevronDown, MinusCircle, CopyPlus, ArrowLeftRight,
  ArrowUp, ArrowDown, ArrowUpDown, Type
} from 'lucide-react';
import { Keyword, Group, Project, VisibleColumns, FilterRule, TableColumnWidths, DEFAULT_COLUMN_WIDTHS } from '../types';
import { KeywordTableRow } from './KeywordTableRow';
import { WORDSTAT_REGIONS } from '../services/wordstatService';
import { isRuleActive } from './ChainedFilterPanel';
import { normalizePhraseForMatch } from '../utils/phraseUtils';

const ROW_HEIGHT = 42;
const VIRTUAL_OVERSCAN = 15;
const EMPTY_GROUPS: Group[] = [];
const EMPTY_NEG_MATCHES: { originalText: string; groupName: string }[] = [];

interface KeywordTableProps {
  currentProject: Project;
  selectedGroupIds: string[];
  trashGroup: Group | undefined;
  keywords: Keyword[]; // already filtered and alphabetically sorted
  unfilteredCount: number;
  selection: Set<string>;
  onSelectionChange: (selection: Set<string>) => void;
  filterRules: FilterRule[];
  isFilterPanelOpen: boolean;
  onToggleFilterPanel: () => void;
  visibleColumns: VisibleColumns;
  onOpenColumnSettings: () => void;
  isWordstatConnected: boolean;
  isCollectingFrequencies: boolean;
  onCollectFrequencies: () => void;
  selectedWordstatRegion: string;
  onWordstatRegionChange: (regionId: string) => void;
  onOpenBulkAdd: () => void;
  onOpenNegatives: () => void;
  onOpenAnalysis: () => void;
  onOpenDeduplicateModal: (groupIds: string[]) => void;
  onCopyGroupKeywords: () => void;
  onDeleteSelectedKeywords: () => void;
  onPermanentlyDeleteSelectedKeywords: () => void;
  onStartEditKeyword: (keyword: Keyword) => void;
  editingKeywordId: string | null;
  editingKeywordText: string;
  onEditingKeywordTextChange: (text: string) => void;
  onSaveKeywordEdit: () => void;
  onCancelKeywordEdit: () => void;
  editInputRef: React.RefObject<HTMLInputElement>;
  onSerpMouseEnter: (e: React.MouseEvent, queryText: string) => void;
  onSerpMouseLeave: () => void;
  onSelectGroup: (groupId: string) => void;
  otherGroupsByPhrase: Map<string, Group[]>;
  groupMap: Map<string, Group>;
  keywordNegativeMap: Map<string, boolean>;
  keywordNegativeMatchesMap?: Map<string, { originalText: string; groupName: string }[]>;
  activeNegativeGroupId?: string | null;
  onSelectNegativeGroup?: (id: string) => void;
  onMoveToGroup: (targetGroupId: string) => void;
  onCopyToGroup: (targetGroupId: string) => void;
  onOpenMassCopyModal: () => void;
  onOpenReplaceModal: () => void;
  onOpenAppendModal: () => void;
  onOpenWordOrderModal: () => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export const KeywordTable = memo<KeywordTableProps>(({
  currentProject,
  selectedGroupIds,
  trashGroup,
  keywords: allParsedKeywords,
  unfilteredCount,
  selection,
  onSelectionChange,
  filterRules,
  isFilterPanelOpen,
  onToggleFilterPanel,
  visibleColumns,
  onOpenColumnSettings,
  isWordstatConnected,
  isCollectingFrequencies,
  onCollectFrequencies,
  selectedWordstatRegion,
  onWordstatRegionChange,
  onOpenBulkAdd,
  onOpenNegatives,
  onOpenAnalysis,
  onOpenDeduplicateModal,
  onCopyGroupKeywords,
  onDeleteSelectedKeywords,
  onPermanentlyDeleteSelectedKeywords,
  onStartEditKeyword,
  editingKeywordId,
  editingKeywordText,
  onEditingKeywordTextChange,
  onSaveKeywordEdit,
  onCancelKeywordEdit,
  editInputRef,
  onSerpMouseEnter,
  onSerpMouseLeave,
  onSelectGroup,
  otherGroupsByPhrase,
  groupMap,
  keywordNegativeMap,
  keywordNegativeMatchesMap,
  activeNegativeGroupId,
  onSelectNegativeGroup,
  onMoveToGroup,
  onCopyToGroup,
  onOpenMassCopyModal,
  onOpenReplaceModal,
  onOpenAppendModal,
  onOpenWordOrderModal,
  showToast
}) => {
  // Pagination state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(100);
  const [pageInput, setPageInput] = useState<string>('1');

  // Column sorting state
  type SortField = 'phrase' | 'duplicateGroups' | 'negativeMatches' | 'frequency' | 'exactFrequency';
  type SortDirection = 'asc' | 'desc';
  const [sortField, setSortField] = useState<SortField>('phrase');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  useEffect(() => {
    if (sortField !== 'phrase' && !visibleColumns[sortField]) {
      setSortField('phrase');
      setSortDir('asc');
    }
  }, [sortField, visibleColumns]);

  // Column widths state (persisted in localStorage)
  const [columnWidths, setColumnWidths] = useState<TableColumnWidths>(() => {
    try {
      const saved = localStorage.getItem('keyword_pro_table_column_widths');
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_COLUMN_WIDTHS, ...parsed };
      }
    } catch {}
    return DEFAULT_COLUMN_WIDTHS;
  });

  const justResizedRef = useRef(false);

  const handleResizeStart = (e: React.MouseEvent, columnKey: keyof TableColumnWidths, minW: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = columnWidths[columnKey];
    let didMove = false;

    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      if (Math.abs(deltaX) > 2) didMove = true;
      const newWidth = Math.max(minW, startWidth + deltaX);
      setColumnWidths(prev => ({ ...prev, [columnKey]: newWidth }));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      if (didMove) {
        justResizedRef.current = true;
        setTimeout(() => {
          justResizedRef.current = false;
        }, 120);
      }
      setColumnWidths(current => {
        try {
          localStorage.setItem('keyword_pro_table_column_widths', JSON.stringify(current));
        } catch {}
        return current;
      });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleResetColumnWidth = (columnKey: keyof TableColumnWidths) => {
    setColumnWidths(prev => {
      const updated = { ...prev, [columnKey]: DEFAULT_COLUMN_WIDTHS[columnKey] };
      try {
        localStorage.setItem('keyword_pro_table_column_widths', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast('Ширина столбца сброшена', 'info');
  };

  // Horizontal scroll tracking state
  const tableScrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollbarTrackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const [scrollInfo, setScrollInfo] = useState({
    scrollLeft: 0,
    maxScrollLeft: 0,
    scrollWidth: 0,
    clientWidth: 0,
    isOverflowing: false
  });

  const updateScrollInfo = useCallback(() => {
    const el = tableScrollContainerRef.current;
    if (!el) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    setScrollInfo({
      scrollLeft: el.scrollLeft,
      maxScrollLeft: max,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      isOverflowing: max > 5
    });
  }, []);

  useEffect(() => {
    updateScrollInfo();
    const el = tableScrollContainerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      updateScrollInfo();
    });
    observer.observe(el);
    window.addEventListener('resize', updateScrollInfo);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateScrollInfo);
    };
  }, [updateScrollInfo, columnWidths, visibleColumns]);

  useEffect(() => {
    const el = scrollbarTrackRef.current;
    if (!el) return;
    const updateW = () => setTrackWidth(el.clientWidth);
    updateW();
    const ro = new ResizeObserver(updateW);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollInfo.isOverflowing]);

  const thumbWidth = useMemo(() => {
    if (!trackWidth || !scrollInfo.scrollWidth || scrollInfo.clientWidth >= scrollInfo.scrollWidth) return 50;
    const computed = (scrollInfo.clientWidth / scrollInfo.scrollWidth) * trackWidth;
    return Math.max(30, Math.min(trackWidth - 8, computed));
  }, [trackWidth, scrollInfo.scrollWidth, scrollInfo.clientWidth]);

  const thumbLeft = useMemo(() => {
    if (!trackWidth || scrollInfo.maxScrollLeft <= 0) return 0;
    const availableTrack = trackWidth - thumbWidth;
    const ratio = Math.min(1, Math.max(0, scrollInfo.scrollLeft / scrollInfo.maxScrollLeft));
    return ratio * availableTrack;
  }, [trackWidth, thumbWidth, scrollInfo.scrollLeft, scrollInfo.maxScrollLeft]);

  const handleThumbMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startScrollLeft = tableScrollContainerRef.current?.scrollLeft || 0;
    const availableTrack = trackWidth - thumbWidth;
    if (availableTrack <= 0) return;

    const maxScroll = scrollInfo.maxScrollLeft;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaScroll = (deltaX / availableTrack) * maxScroll;
      const newScroll = Math.max(0, Math.min(maxScroll, startScrollLeft + deltaScroll));
      if (tableScrollContainerRef.current) {
        tableScrollContainerRef.current.scrollLeft = newScroll;
      }
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleTrackClick = (e: React.MouseEvent) => {
    if (!scrollbarTrackRef.current) return;
    const rect = scrollbarTrackRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const availableTrack = trackWidth - thumbWidth;
    if (availableTrack <= 0) return;

    const targetThumbLeft = clickX - thumbWidth / 2;
    const ratio = Math.max(0, Math.min(1, targetThumbLeft / availableTrack));
    const newScroll = ratio * scrollInfo.maxScrollLeft;
    if (tableScrollContainerRef.current) {
      tableScrollContainerRef.current.scrollLeft = newScroll;
    }
  };

  const handleArrowLeft = (e: React.MouseEvent) => {
    e.stopPropagation();
    tableScrollContainerRef.current?.scrollBy({ left: -80, behavior: 'smooth' });
  };

  const handleArrowRight = (e: React.MouseEvent) => {
    e.stopPropagation();
    tableScrollContainerRef.current?.scrollBy({ left: 80, behavior: 'smooth' });
  };

  // Floating bulk action bar state
  const [isMoveDropdownOpen, setIsMoveDropdownOpen] = useState(false);
  const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
  const [isOtherDropdownOpen, setIsOtherDropdownOpen] = useState(false);
  const [moveGroupSearch, setMoveGroupSearch] = useState('');
  const [copyGroupSearch, setCopyGroupSearch] = useState('');
  const moveDropdownRef = useRef<HTMLDivElement>(null);
  const copyDropdownRef = useRef<HTMLDivElement>(null);
  const otherDropdownRef = useRef<HTMLDivElement>(null);
  const moveSearchInputRef = useRef<HTMLInputElement>(null);
  const copySearchInputRef = useRef<HTMLInputElement>(null);
  const lastSelectedKeywordIdRef = useRef<string | null>(null);

  // Click outside to close floating bulk action dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moveDropdownRef.current && !moveDropdownRef.current.contains(target)) {
        setIsMoveDropdownOpen(false);
      }
      if (copyDropdownRef.current && !copyDropdownRef.current.contains(target)) {
        setIsCopyDropdownOpen(false);
      }
      if (otherDropdownRef.current && !otherDropdownRef.current.contains(target)) {
        setIsOtherDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isMoveDropdownOpen) {
      setTimeout(() => moveSearchInputRef.current?.focus(), 50);
    }
  }, [isMoveDropdownOpen]);

  useEffect(() => {
    if (isCopyDropdownOpen) {
      setTimeout(() => copySearchInputRef.current?.focus(), 50);
    }
  }, [isCopyDropdownOpen]);

  const sortedKeywords = useMemo(() => {
    const len = allParsedKeywords.length;
    if (len <= 1) return allParsedKeywords;

    if (sortField === 'phrase') {
      if (sortDir === 'asc') {
        return allParsedKeywords; // Already sorted А-Я
      }
      return allParsedKeywords.slice().reverse();
    }

    if (sortField === 'frequency' || sortField === 'exactFrequency') {
      const isExact = sortField === 'exactFrequency';
      const dir = sortDir === 'desc' ? -1 : 1;
      const keyed = new Array<{ kw: Keyword; hasVal: number; val: number; idx: number }>(len);
      for (let i = 0; i < len; i++) {
        const kw = allParsedKeywords[i];
        const raw = isExact ? kw.exactFrequency : kw.frequency;
        const hasVal = typeof raw === 'number' && !Number.isNaN(raw) ? 1 : 0;
        keyed[i] = { kw, hasVal, val: hasVal ? (raw as number) : 0, idx: i };
      }
      keyed.sort((a, b) => {
        if (a.hasVal !== b.hasVal) return b.hasVal - a.hasVal; // Numbers always above missing '—'
        if (a.val !== b.val) return dir * (a.val - b.val);
        return a.idx - b.idx; // Preserve А-Я order on ties
      });
      const out = new Array<Keyword>(len);
      for (let i = 0; i < len; i++) out[i] = keyed[i].kw;
      return out;
    }

    if (sortField === 'duplicateGroups') {
      const dir = sortDir === 'desc' ? -1 : 1;
      const keyed = new Array<{ kw: Keyword; count: number; idx: number }>(len);
      for (let i = 0; i < len; i++) {
        const kw = allParsedKeywords[i];
        let count = 0;
        const norm = normalizePhraseForMatch(kw.text);
        if (norm) {
          const rawGroups = otherGroupsByPhrase.get(norm);
          if (rawGroups && rawGroups.length > 0) {
            for (let j = 0; j < rawGroups.length; j++) {
              if (rawGroups[j].id !== kw.groupId) count++;
            }
          }
        }
        keyed[i] = { kw, count, idx: i };
      }
      keyed.sort((a, b) => {
        if (a.count !== b.count) return dir * (a.count - b.count);
        return a.idx - b.idx; // Preserve А-Я order on ties
      });
      const out = new Array<Keyword>(len);
      for (let i = 0; i < len; i++) out[i] = keyed[i].kw;
      return out;
    }

    if (sortField === 'negativeMatches') {
      const dir = sortDir === 'desc' ? -1 : 1;
      const keyed = new Array<{ kw: Keyword; count: number; idx: number }>(len);
      for (let i = 0; i < len; i++) {
        const kw = allParsedKeywords[i];
        const matchesLen = keywordNegativeMatchesMap?.get(kw.id)?.length || 0;
        const count = matchesLen > 0 ? matchesLen : (keywordNegativeMap.get(kw.id) ? 1 : 0);
        keyed[i] = { kw, count, idx: i };
      }
      keyed.sort((a, b) => {
        if (a.count !== b.count) return dir * (a.count - b.count);
        return a.idx - b.idx; // Preserve А-Я order on ties
      });
      const out = new Array<Keyword>(len);
      for (let i = 0; i < len; i++) out[i] = keyed[i].kw;
      return out;
    }

    return allParsedKeywords;
  }, [allParsedKeywords, sortField, sortDir, otherGroupsByPhrase, keywordNegativeMatchesMap, keywordNegativeMap]);

  const totalCount = sortedKeywords.length;
  const isTrashSelectedOnly = selectedGroupIds.length === 1 && selectedGroupIds[0] === trashGroup?.id;
  const activeRulesCount = filterRules.filter(r => r.active !== false && isRuleActive(r)).length;

  const isShowAll = pageSize <= 0;
  const totalPages = isShowAll ? 1 : Math.max(1, Math.ceil(totalCount / pageSize));
  const validPage = Math.min(Math.max(1, currentPage), totalPages);
  
  const displayedKeywords = useMemo(() => {
    if (isShowAll) return sortedKeywords;
    const start = (validPage - 1) * pageSize;
    return sortedKeywords.slice(start, start + pageSize);
  }, [sortedKeywords, validPage, pageSize, isShowAll]);

  // O(1) lookup map for Shift+Click range selection on huge pages (up to 10,000 rows)
  const displayedIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < displayedKeywords.length; i++) {
      map.set(displayedKeywords[i].id, i);
    }
    return map;
  }, [displayedKeywords]);

  // Windowed virtualization state for main vertical scroll container
  const mainVerticalScrollRef = useRef<HTMLDivElement>(null);
  const tableBodyRef = useRef<HTMLDivElement>(null);
  const virtualRafRef = useRef<number | null>(null);
  const [visibleRange, setVisibleRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 60
  });

  const handleSortColumn = useCallback((field: 'phrase' | 'duplicateGroups' | 'negativeMatches' | 'frequency' | 'exactFrequency') => {
    if (justResizedRef.current) return;
    if (field === 'phrase') {
      if (sortField === 'phrase') {
        setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortField('phrase');
        setSortDir('asc');
      }
    } else {
      if (sortField === field) {
        if (sortDir === 'desc') {
          setSortDir('asc');
        } else {
          setSortField('phrase');
          setSortDir('asc');
        }
      } else {
        setSortField(field);
        setSortDir('desc');
      }
    }
    setCurrentPage(1);
    setPageInput('1');
    if (mainVerticalScrollRef.current) {
      mainVerticalScrollRef.current.scrollTop = 0;
    }
  }, [sortField, sortDir]);

  const recomputeVisibleRange = useCallback(() => {
    const len = displayedKeywords.length;
    if (len === 0) {
      setVisibleRange(prev => (prev.start === 0 && prev.end === 0 ? prev : { start: 0, end: 0 }));
      return;
    }
    const scrollEl = mainVerticalScrollRef.current;
    const bodyEl = tableBodyRef.current;
    if (!scrollEl || !bodyEl) {
      const fallbackEnd = Math.min(len, 60);
      setVisibleRange(prev => (prev.start === 0 && prev.end === fallbackEnd ? prev : { start: 0, end: fallbackEnd }));
      return;
    }
    const bodyTopInScroll =
      bodyEl.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
    const viewTopInBody = Math.max(0, scrollEl.scrollTop - bodyTopInScroll);
    const viewportH = scrollEl.clientHeight || 800;

    const start = Math.max(0, Math.floor(viewTopInBody / ROW_HEIGHT) - VIRTUAL_OVERSCAN);
    const end = Math.min(len, Math.ceil((viewTopInBody + viewportH) / ROW_HEIGHT) + VIRTUAL_OVERSCAN);

    setVisibleRange(prev => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [displayedKeywords.length]);

  const handleVerticalScroll = useCallback(() => {
    if (virtualRafRef.current !== null) return;
    virtualRafRef.current = requestAnimationFrame(() => {
      virtualRafRef.current = null;
      recomputeVisibleRange();
    });
  }, [recomputeVisibleRange]);

  useEffect(() => {
    recomputeVisibleRange();
    const scrollEl = mainVerticalScrollRef.current;
    if (!scrollEl) return;
    const ro = new ResizeObserver(() => recomputeVisibleRange());
    ro.observe(scrollEl);
    return () => {
      ro.disconnect();
      if (virtualRafRef.current !== null) {
        cancelAnimationFrame(virtualRafRef.current);
        virtualRafRef.current = null;
      }
    };
  }, [recomputeVisibleRange, isFilterPanelOpen]);

  useEffect(() => {
    if (mainVerticalScrollRef.current) {
      mainVerticalScrollRef.current.scrollTop = 0;
    }
    recomputeVisibleRange();
  }, [validPage, pageSize, selectedGroupIds, recomputeVisibleRange]);

  const isAllCurrentPageSelected = useMemo(() => {
    const len = displayedKeywords.length;
    if (len === 0 || selection.size < len) return false;
    for (let i = 0; i < len; i++) {
      if (!selection.has(displayedKeywords[i].id)) return false;
    }
    return true;
  }, [displayedKeywords, selection]);

  // Refs keep selection callbacks stable across selection changes so KeywordTableRow memo never invalidates
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const displayedKeywordsRef = useRef(displayedKeywords);
  displayedKeywordsRef.current = displayedKeywords;
  const displayedIndexMapRef = useRef(displayedIndexMap);
  displayedIndexMapRef.current = displayedIndexMap;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const toggleSelectCurrentPage = useCallback(() => {
    const curSelection = selectionRef.current;
    const curDisplayed = displayedKeywordsRef.current;
    const next = new Set(curSelection);
    if (isAllCurrentPageSelected) {
      for (let i = 0; i < curDisplayed.length; i++) {
        next.delete(curDisplayed[i].id);
      }
    } else {
      for (let i = 0; i < curDisplayed.length; i++) {
        next.add(curDisplayed[i].id);
      }
    }
    onSelectionChangeRef.current(next);
  }, [isAllCurrentPageSelected]);

  const selectAllInCurrentGroup = useCallback(() => {
    const next = new Set(selectionRef.current);
    for (let i = 0; i < allParsedKeywords.length; i++) {
      next.add(allParsedKeywords[i].id);
    }
    onSelectionChangeRef.current(next);
    showToast(`Выбрано ${allParsedKeywords.length.toLocaleString()} фраз`, 'info');
  }, [allParsedKeywords, showToast]);

  const deselectAll = useCallback(() => {
    onSelectionChangeRef.current(new Set());
  }, []);

  const handleKeywordSelect = useCallback((clickedId: string, isShift: boolean, _isCtrl: boolean) => {
    const curSelection = selectionRef.current;
    const curDisplayed = displayedKeywordsRef.current;
    const idxMap = displayedIndexMapRef.current;

    if (isShift) {
      const lastId = lastSelectedKeywordIdRef.current;
      const lastIndex = lastId ? idxMap.get(lastId) : undefined;
      const currentIndex = idxMap.get(clickedId);

      if (lastIndex !== undefined && currentIndex !== undefined) {
        const start = Math.min(lastIndex, currentIndex);
        const end = Math.max(lastIndex, currentIndex);
        const next = new Set(curSelection);
        for (let i = start; i <= end; i++) {
          next.add(curDisplayed[i].id);
        }
        onSelectionChangeRef.current(next);
      } else {
        const next = new Set(curSelection);
        if (next.has(clickedId)) next.delete(clickedId);
        else next.add(clickedId);
        onSelectionChangeRef.current(next);
      }
      lastSelectedKeywordIdRef.current = clickedId;
    } else {
      const next = new Set(curSelection);
      if (next.has(clickedId)) next.delete(clickedId);
      else next.add(clickedId);
      onSelectionChangeRef.current(next);
      lastSelectedKeywordIdRef.current = clickedId;
    }
  }, []);

  // Build hierarchy list for Move/Copy dropdowns (strictly excluding disabled groups & trash, but keeping enabled subgroups even if parent is disabled)
  const { filteredGroupsForMove, filteredGroupsForCopy } = useMemo(() => {
    const groupMap = new Map<string, Group>();
    currentProject.groups.forEach(g => groupMap.set(g.id, g));

    // Check if group itself or any ancestor is invalid (e.g. parent deleted) or in trash
    const isInvalidOrTrashGroup = (g: Group): boolean => {
      if (!g) return true;
      if (g.name === 'Корзина' || (trashGroup && g.id === trashGroup.id)) return true;
      if (g.name === 'Все фразы') return true;
      let curr = g;
      const visited = new Set<string>([g.id]);
      while (curr.parentId) {
        if (visited.has(curr.parentId)) return true; // cyclic loop
        visited.add(curr.parentId);
        const parent = groupMap.get(curr.parentId);
        if (!parent) return true; // Parent was deleted or doesn't exist -> strictly invalid!
        if (parent.name === 'Корзина' || (trashGroup && parent.id === trashGroup.id)) return true;
        curr = parent;
      }
      return false;
    };

    // A group is eligible to receive keywords if it itself is enabled and not in trash or virtual
    const isGroupSelfEnabled = (g: Group): boolean => {
      if (!g || isInvalidOrTrashGroup(g)) return false;
      if (g.name === 'Корзина' || (trashGroup && g.id === trashGroup.id)) return false;
      if (g.name === 'Все фразы') return false;
      if (g.enabled === false || (g as any).enabled === 'false' || (g as any).active === false || (g as any).enabled === 0) return false;
      return true;
    };

    const buildList = (query: string) => {
      const list: { group: Group; depth: number; path: string; isRoot: boolean }[] = [];
      const parentToChildren = new Map<string | undefined, Group[]>();
      
      // Index all non-trash and valid groups by parentId
      for (const g of currentProject.groups) {
        if (isInvalidOrTrashGroup(g)) continue;
        const pid = g.parentId;
        let arr = parentToChildren.get(pid);
        if (!arr) {
          arr = [];
          parentToChildren.set(pid, arr);
        }
        arr.push(g);
      }

      const q = query.trim().toLowerCase();

      // Traversal visits all valid branches from root down.
      // If a parent is disabled, it is skipped from display, but its children are still traversed
      // so that enabled subgroups of a disabled parent remain visible and selectable.
      const traverse = (parentId: string | undefined, visibleDepth: number, currentPath: string) => {
        const children = parentToChildren.get(parentId) || [];
        for (const group of children) {
          const groupPath = currentPath ? `${currentPath} > ${group.name}` : group.name;
          const isEnabled = isGroupSelfEnabled(group);

          if (isEnabled) {
            const matches = !q || groupPath.toLowerCase().includes(q) || group.name.toLowerCase().includes(q);
            if (matches) {
              list.push({ 
                group, 
                depth: visibleDepth, 
                path: groupPath, 
                isRoot: visibleDepth === 0 
              });
            }
          }

          // If current group is enabled, children are indented +1.
          // If current group is disabled (hidden), its children appear at current visibleDepth level.
          const nextDepth = isEnabled ? visibleDepth + 1 : visibleDepth;
          traverse(group.id, nextDepth, groupPath);
        }
      };

      traverse(undefined, 0, '');

      return list;
    };

    return {
      filteredGroupsForMove: buildList(moveGroupSearch),
      filteredGroupsForCopy: buildList(copyGroupSearch)
    };
  }, [currentProject.groups, trashGroup?.id, moveGroupSearch, copyGroupSearch]);

  const duplicateInGroupIds = useMemo(() => {
    const firstIdByComposite = new Map<string, string>();
    const dupIds = new Set<string>();
    for (let i = 0; i < allParsedKeywords.length; i++) {
      const k = allParsedKeywords[i];
      if (k.isNegative || !k.groupId) continue;
      const norm = normalizePhraseForMatch(k.text);
      if (!norm) continue;
      const compositeKey = `${k.groupId}\0${norm}`;
      const firstId = firstIdByComposite.get(compositeKey);
      if (firstId !== undefined) {
        dupIds.add(firstId);
        dupIds.add(k.id);
      } else {
        firstIdByComposite.set(compositeKey, k.id);
      }
    }
    return dupIds;
  }, [allParsedKeywords]);

  const selectedGroupId = selectedGroupIds[0];

  return (
    <div className="flex-1 flex flex-col bg-slate-50/30 min-w-0 overflow-hidden">
      {/* Top Action Bar */}
      <div className="p-4 bg-white border-b border-slate-200 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <button 
            type="button"
            onClick={onOpenBulkAdd} 
            className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-100 hover:bg-blue-500 transition-all flex items-center gap-2 cursor-pointer active:scale-95"
          >
            <Plus size={14} /> Добавить список
          </button>

          <div className="flex items-stretch rounded-xl bg-red-600 shadow-lg shadow-red-100 overflow-hidden border border-red-500">
            <button 
              type="button"
              onClick={onOpenNegatives}
              className="px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white text-xs font-black flex items-center gap-2 transition-all uppercase tracking-wider cursor-pointer active:scale-95"
              title="Открыть окно управления минус-словами"
            >
              <MinusSquare size={16} />
              <span>Минус-слова</span>
            </button>
            <div className="w-[1px] bg-red-700/80 my-1.5" />
            <select
              value={activeNegativeGroupId || ''}
              onChange={(e) => onSelectNegativeGroup && onSelectNegativeGroup(e.target.value)}
              className="px-2.5 py-2 bg-red-700 hover:bg-red-800 text-white font-bold text-xs border-none outline-none cursor-pointer transition-colors max-w-[190px] truncate"
              title="Активная группа минус-слов: фразы в таблице подсвечиваются красным только по минус-словам из этой группы"
            >
              {(currentProject.negativeGroups || []).map(ng => (
                <option key={ng.id} value={ng.id} className="text-slate-800 bg-white font-medium">
                  {ng.name}
                </option>
              ))}
              <option value="all" className="text-slate-800 bg-white font-medium">
                Все категории
              </option>
            </select>
          </div>

          <button 
            type="button"
            onClick={onOpenAnalysis}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black flex items-center gap-2 transition-all shadow-lg shadow-indigo-100 uppercase tracking-wider cursor-pointer active:scale-95"
          >
            <Search size={16} /> Анализ слов
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div
        ref={mainVerticalScrollRef}
        onScroll={handleVerticalScroll}
        className="flex-1 overflow-y-auto p-6 custom-scrollbar"
      >
        <div className="space-y-6 w-full mx-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Table Header Banner */}
            <div className={`px-5 py-3 ${isTrashSelectedOnly ? 'bg-red-50/50' : 'bg-slate-50/60'} border-b border-slate-100 flex flex-wrap justify-between items-center gap-3`}>
              {selectedGroupIds.length > 1 ? (
                <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
                  <Folder size={14} className="text-blue-500 shrink-0" />
                  <span className="text-xs font-bold text-slate-800">Выбрано групп: {selectedGroupIds.length}</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {selectedGroupIds.slice(0, 4).map(id => {
                      const grp = groupMap.get(id);
                      if (!grp) return null;
                      return (
                        <span 
                          key={id} 
                          title={grp.name}
                          className={`text-[11px] px-2 py-0.5 rounded-md font-semibold max-w-[220px] truncate ${
                            grp.enabled === false ? 'bg-slate-200/80 text-slate-500' : 'bg-blue-100/80 text-blue-700'
                          }`}
                        >
                          {grp.name}
                        </span>
                      );
                    })}
                    {selectedGroupIds.length > 4 && (
                      <span className="text-[11px] text-slate-400 font-semibold">
                        +{selectedGroupIds.length - 4} ещё
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {selectedGroupId === trashGroup?.id ? (
                    <Trash2 size={14} className="text-red-500 shrink-0" />
                  ) : groupMap.get(selectedGroupId)?.enabled === false ? (
                    <Power size={14} className="text-slate-400 shrink-0" />
                  ) : (
                    <Power size={14} className="text-emerald-500 shrink-0" />
                  )}
                  <span
                    className="text-[12px] font-semibold text-slate-700 leading-snug tracking-normal normal-case break-words"
                    title={groupMap.get(selectedGroupId)?.name || 'Все слова'}
                  >
                    {groupMap.get(selectedGroupId)?.name || 'Все слова'}
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2 shrink-0">
                {/* Wordstat Region Selector */}
                <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 h-8 text-[11px] font-bold text-slate-700 hover:border-slate-300 transition-colors shadow-2xs shrink-0">
                  <Globe size={13} className="text-amber-500 shrink-0" />
                  <span className="text-slate-400 text-[10px] font-semibold hidden sm:inline">Регион:</span>
                  <select
                    value={selectedWordstatRegion}
                    onChange={(e) => onWordstatRegionChange(e.target.value)}
                    className="bg-transparent text-[11px] font-bold text-slate-700 outline-none cursor-pointer max-w-[145px] truncate"
                    title="Регион сбора частотностей Яндекс Wordstat"
                  >
                    {WORDSTAT_REGIONS.map(reg => (
                      <option key={reg.id} value={reg.id}>
                        {reg.name}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={onCopyGroupKeywords}
                  className="flex items-center gap-1.5 px-3 h-8 bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-300 hover:shadow-sm rounded-xl text-[11px] font-bold transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                  title="Скопировать все фразы из этой группы в буфер обмена (по алфавиту)"
                >
                  <Copy size={13} className="text-slate-400 shrink-0" />
                  <span>Копировать</span>
                </button>

                {/* Deduplicate Button */}
                <button
                  type="button"
                  onClick={() => onOpenDeduplicateModal(selectedGroupIds)}
                  className="flex items-center gap-1.5 px-3 h-8 bg-white border border-amber-200 text-amber-800 hover:bg-amber-50 hover:border-amber-300 hover:shadow-sm rounded-xl text-[11px] font-bold transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                  title="Найти и удалить полные идентичные дубликаты фраз"
                >
                  <CopyX size={13} className="text-amber-600 shrink-0" />
                  <span>Удалить дубли</span>
                </button>
              </div>
            </div>

            {/* Table Actions Toolbar */}
            <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs bg-white">
              <div className="flex flex-wrap items-center gap-2">
                {/* Chained Filters Button */}
                <button
                  type="button"
                  data-filter-button="true"
                  onClick={onToggleFilterPanel}
                  className={`flex items-center gap-1.5 px-3.5 h-8 rounded-xl font-bold text-xs transition-all cursor-pointer border whitespace-nowrap ${
                    activeRulesCount > 0 
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-100'
                      : isFilterPanelOpen 
                      ? 'bg-slate-100 text-slate-800 border-slate-300' 
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <ListFilter size={14} />
                  <span>Фильтры</span>
                  {activeRulesCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-white text-blue-700 text-[10px] font-black">
                      {activeRulesCount}
                    </span>
                  )}
                </button>

                {/* Find & Replace Button */}
                <button
                  type="button"
                  onClick={onOpenReplaceModal}
                  disabled={totalCount === 0}
                  className="flex items-center gap-1.5 px-3.5 h-8 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/80 text-emerald-700 font-bold text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  title={
                    selection.size > 0
                      ? `Найти и заменить (выделено: ${selection.size}, всего в списке: ${totalCount})`
                      : `Найти и заменить во фразах текущего списка (${totalCount})`
                  }
                >
                  <Replace size={14} className="text-emerald-600" />
                  <span>Найти и заменить</span>
                </button>

                {/* Word Order Editor Button */}
                <button
                  type="button"
                  onClick={onOpenWordOrderModal}
                  disabled={totalCount === 0}
                  className="flex items-center gap-1.5 px-3.5 h-8 rounded-xl border border-violet-200 bg-violet-50/70 hover:bg-violet-100/80 text-violet-700 font-bold text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  title={`Изменить порядок слов перетаскиванием (${totalCount.toLocaleString()} фраз)`}
                >
                  <ArrowLeftRight size={14} className="text-violet-600" />
                  <span>Порядок слов</span>
                </button>

                {selection.size > 0 && (
                  <>
                    <button 
                      type="button"
                      onClick={selectAllInCurrentGroup}
                      className="px-3 h-8 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Выбрать все ({totalCount.toLocaleString()})
                    </button>
                    <button 
                      type="button"
                      onClick={deselectAll}
                      className="px-2.5 h-8 text-slate-400 hover:text-slate-600 font-bold text-xs cursor-pointer whitespace-nowrap"
                    >
                      Снять выбор
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Column Settings Button */}
                <button
                  type="button"
                  onClick={onOpenColumnSettings}
                  className="flex items-center gap-1.5 px-3.5 h-8 rounded-xl border border-slate-200 hover:bg-slate-50 font-bold text-xs text-slate-600 transition-colors cursor-pointer whitespace-nowrap"
                  title="Настроить видимость столбцов"
                >
                  <Columns3 size={14} className="text-slate-500" />
                  <span>Столбцы</span>
                </button>
              </div>
            </div>

            {/* Select All on Page / In Group Banner */}
            {isAllCurrentPageSelected && totalCount > displayedKeywords.length && (
              <div className="px-6 py-2.5 bg-blue-50/90 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-blue-950 font-bold text-[11px]">
                  Выбраны все <strong>{displayedKeywords.length}</strong> фраз на текущей странице.
                </span>
                <div className="flex items-center gap-3">
                  <button 
                    type="button"
                    onClick={selectAllInCurrentGroup}
                    className="text-blue-600 hover:text-blue-800 font-black uppercase text-[10px] tracking-wider hover:underline cursor-pointer"
                  >
                    {selectedGroupIds.length > 1
                      ? `Выбрать все ${totalCount.toLocaleString()} фраз в выбранных папках`
                      : `Выбрать все ${totalCount.toLocaleString()} фраз в этой папке`}
                  </button>
                  <button 
                    type="button"
                    onClick={deselectAll}
                    className="text-slate-400 hover:text-slate-600 font-bold text-[10px] cursor-pointer"
                  >
                    Отменить
                  </button>
                </div>
              </div>
            )}

            {/* Filter Active Alert Banner */}
            {activeRulesCount > 0 && totalCount < unfilteredCount && (
              <div className="px-6 py-2 bg-amber-50/60 border-b border-amber-100 flex items-center justify-between text-[11px] font-medium text-amber-900">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  <span>
                    Активен фильтр: показано <strong>{totalCount.toLocaleString()}</strong> из <strong>{unfilteredCount.toLocaleString()}</strong> фраз
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onToggleFilterPanel}
                  className="font-bold text-amber-700 hover:text-amber-900 underline text-[10px] cursor-pointer"
                >
                  Настроить фильтр
                </button>
              </div>
            )}

            {/* Table Scrollable Container */}
            <div 
              ref={tableScrollContainerRef}
              onScroll={updateScrollInfo}
              className="overflow-x-auto min-w-full [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              <div className="min-w-fit w-full">
                {/* Table Header Row */}
                <div className="flex items-center px-6 py-3 bg-slate-50/80 border-b border-slate-200/80 text-[10px] font-black uppercase tracking-wider text-slate-400 select-none">
                  <div 
                    style={{ width: 40, minWidth: 40 }}
                    className="flex items-center shrink-0 cursor-pointer"
                    onClick={toggleSelectCurrentPage}
                  >
                    <input 
                      type="checkbox" 
                      checked={isAllCurrentPageSelected} 
                      ref={el => {
                        if (el) {
                          el.indeterminate = selection.size > 0 && !isAllCurrentPageSelected;
                        }
                      }}
                      onChange={toggleSelectCurrentPage} 
                      className="h-4 w-4 rounded-md text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer" 
                    />
                  </div>

                  {/* Phrase Column */}
                  <div 
                    style={{ width: `${columnWidths.phrase}px`, minWidth: `${columnWidths.phrase}px` }}
                    onClick={() => handleSortColumn('phrase')}
                    className="relative shrink-0 min-w-0 pr-4 flex items-center gap-1.5 group/headerCol cursor-pointer hover:text-slate-700 transition-colors"
                    title={
                      sortField === 'phrase'
                        ? sortDir === 'asc'
                          ? 'Отсортировано А–Я (нажмите для сортировки Я–А)'
                          : 'Отсортировано Я–А (нажмите для сортировки А–Я)'
                        : 'Нажмите, чтобы отсортировать фразы от А до Я'
                    }
                  >
                    <span className={`truncate normal-case font-bold text-[11px] tracking-normal ${sortField === 'phrase' ? 'text-slate-700' : 'text-slate-500 group-hover/headerCol:text-slate-700'}`}>
                      Фраза ({totalCount.toLocaleString()} шт.)
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 text-[8px] font-bold px-1 py-0.2 rounded border shrink-0 transition-colors ${
                        sortField === 'phrase'
                          ? 'text-blue-600 bg-blue-50 border-blue-200'
                          : 'text-slate-400 bg-slate-100 border-slate-200 opacity-70 group-hover/headerCol:opacity-100'
                      }`}
                    >
                      {sortField === 'phrase' ? (
                        <>
                          {sortDir === 'asc' ? 'А-Я' : 'Я-А'}
                          {sortDir === 'asc' ? <ArrowDown size={8} /> : <ArrowUp size={8} />}
                        </>
                      ) : (
                        <>
                          А-Я
                          <ArrowUpDown size={8} />
                        </>
                      )}
                    </span>
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => handleResizeStart(e, 'phrase', 160)}
                      onDoubleClick={(e) => { e.stopPropagation(); handleResetColumnWidth('phrase'); }}
                      className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center select-none z-20 group/resizer hover:bg-blue-500/10 active:bg-blue-500/25"
                      title="Потяните, чтобы изменить ширину столбца. Двойной клик — сбросить"
                    >
                      <div className="w-[1.5px] h-3.5 bg-slate-300 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full transition-all rounded-full" />
                    </div>
                  </div>

                  {/* [?] Serp Intent Column */}
                  {visibleColumns.serpIntent && (
                    <div 
                      style={{ width: `${columnWidths.serpIntent}px`, minWidth: `${columnWidths.serpIntent}px` }}
                      className="relative shrink-0 text-center flex items-center justify-center gap-0.5 cursor-pointer text-indigo-700 group/headerCol" 
                      title="Наведите на вопросик [?] напротив фразы для просмотра выдачи Google, AI Overview и интентов"
                    >
                      <HelpCircle size={11} className="text-indigo-600 shrink-0" />
                      <span>[?]</span>
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => handleResizeStart(e, 'serpIntent', 44)}
                        onDoubleClick={(e) => { e.stopPropagation(); handleResetColumnWidth('serpIntent'); }}
                        className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center select-none z-20 group/resizer hover:bg-blue-500/10 active:bg-blue-500/25"
                        title="Потяните, чтобы изменить ширину столбца. Двойной клик — сбросить"
                      >
                        <div className="w-[1.5px] h-3.5 bg-slate-300 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full transition-all rounded-full" />
                      </div>
                    </div>
                  )}

                  {/* Duplicates in Other Groups Column */}
                  {visibleColumns.duplicateGroups && (
                    <div 
                      style={{ width: `${columnWidths.duplicateGroups}px`, minWidth: `${columnWidths.duplicateGroups}px` }}
                      onClick={() => handleSortColumn('duplicateGroups')}
                      className={`relative shrink-0 text-left flex items-center gap-1 px-2 group/headerCol cursor-pointer transition-colors ${
                        sortField === 'duplicateGroups' ? 'text-amber-900 font-black' : 'text-amber-800 hover:text-amber-950'
                      }`}
                      title="Группы, в которых есть точно такая же фраза (нажмите для сортировки)"
                    >
                      <Folder size={11} className="text-amber-600 shrink-0" />
                      <span className="truncate">В других группах</span>
                      {sortField === 'duplicateGroups' ? (
                        sortDir === 'desc' ? (
                          <ArrowDown size={11} className="text-amber-700 shrink-0" />
                        ) : (
                          <ArrowUp size={11} className="text-amber-700 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown size={10} className="text-amber-500/50 opacity-0 group-hover/headerCol:opacity-100 shrink-0 transition-opacity" />
                      )}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => handleResizeStart(e, 'duplicateGroups', 100)}
                        onDoubleClick={(e) => { e.stopPropagation(); handleResetColumnWidth('duplicateGroups'); }}
                        className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center select-none z-20 group/resizer hover:bg-blue-500/10 active:bg-blue-500/25"
                        title="Потяните, чтобы изменить ширину столбца. Двойной клик — сбросить"
                      >
                        <div className="w-[1.5px] h-3.5 bg-slate-300 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full transition-all rounded-full" />
                      </div>
                    </div>
                  )}

                  {/* Negative Matches Column */}
                  {visibleColumns.negativeMatches && (
                    <div 
                      style={{ width: `${columnWidths.negativeMatches}px`, minWidth: `${columnWidths.negativeMatches}px` }}
                      onClick={() => handleSortColumn('negativeMatches')}
                      className={`relative shrink-0 text-left flex items-center gap-1 px-2 select-none group/headerCol cursor-pointer transition-colors ${
                        sortField === 'negativeMatches' ? 'text-rose-950 font-black' : 'text-rose-800 hover:text-rose-950'
                      }`}
                      title="Минус-слова и группы минус-слов, из-за которых фраза подсвечена красным (нажмите для сортировки)"
                    >
                      <MinusCircle size={11} className="text-rose-600 shrink-0" />
                      <span className="truncate">В минус-словах</span>
                      {sortField === 'negativeMatches' ? (
                        sortDir === 'desc' ? (
                          <ArrowDown size={11} className="text-rose-700 shrink-0" />
                        ) : (
                          <ArrowUp size={11} className="text-rose-700 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown size={10} className="text-rose-500/50 opacity-0 group-hover/headerCol:opacity-100 shrink-0 transition-opacity" />
                      )}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => handleResizeStart(e, 'negativeMatches', 110)}
                        onDoubleClick={(e) => { e.stopPropagation(); handleResetColumnWidth('negativeMatches'); }}
                        className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center select-none z-20 group/resizer hover:bg-blue-500/10 active:bg-blue-500/25"
                        title="Потяните, чтобы изменить ширину столбца. Двойной клик — сбросить"
                      >
                        <div className="w-[1.5px] h-3.5 bg-slate-300 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full transition-all rounded-full" />
                      </div>
                    </div>
                  )}

                  {/* Frequency Column */}
                  {visibleColumns.frequency && (
                    <div 
                      style={{ width: `${columnWidths.frequency}px`, minWidth: `${columnWidths.frequency}px` }}
                      onClick={() => handleSortColumn('frequency')}
                      className={`relative shrink-0 text-right flex items-center justify-end gap-1 ${visibleColumns.exactFrequency ? 'pr-4' : 'pr-1'} group/headerCol cursor-pointer transition-colors ${
                        sortField === 'frequency' ? 'text-blue-700' : 'hover:text-slate-700'
                      }`} 
                      title="Общая частотность (нажмите для сортировки от большего к меньшему)"
                    >
                      {sortField === 'frequency' ? (
                        sortDir === 'desc' ? (
                          <ArrowDown size={11} className="text-blue-600 shrink-0" />
                        ) : (
                          <ArrowUp size={11} className="text-blue-600 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown size={10} className="text-slate-400 opacity-0 group-hover/headerCol:opacity-100 shrink-0 transition-opacity" />
                      )}
                      <span className="truncate">Частотность</span>
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => handleResizeStart(e, 'frequency', 75)}
                        onDoubleClick={(e) => { e.stopPropagation(); handleResetColumnWidth('frequency'); }}
                        className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center select-none z-20 group/resizer hover:bg-blue-500/10 active:bg-blue-500/25"
                        title="Потяните, чтобы изменить ширину столбца. Двойной клик — сбросить"
                      >
                        <div className="w-[1.5px] h-3.5 bg-slate-300 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full transition-all rounded-full" />
                      </div>
                    </div>
                  )}

                  {/* Exact Frequency Column */}
                  {visibleColumns.exactFrequency && (
                    <div 
                      style={{ width: `${columnWidths.exactFrequency}px`, minWidth: `${columnWidths.exactFrequency}px` }}
                      onClick={() => handleSortColumn('exactFrequency')}
                      className={`relative shrink-0 text-right flex items-center justify-end gap-1 pr-6 group/headerCol cursor-pointer transition-colors ${
                        sortField === 'exactFrequency' ? 'text-blue-700' : 'hover:text-slate-700'
                      }`} 
                      title="Точная частотность по кавычкам (нажмите для сортировки от большего к меньшему)"
                    >
                      {sortField === 'exactFrequency' ? (
                        sortDir === 'desc' ? (
                          <ArrowDown size={11} className="text-blue-600 shrink-0" />
                        ) : (
                          <ArrowUp size={11} className="text-blue-600 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown size={10} className="text-slate-400 opacity-0 group-hover/headerCol:opacity-100 shrink-0 transition-opacity" />
                      )}
                      <span className="truncate">Точная частотность</span>
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => handleResizeStart(e, 'exactFrequency', 85)}
                        onDoubleClick={(e) => { e.stopPropagation(); handleResetColumnWidth('exactFrequency'); }}
                        className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center select-none z-20 group/resizer hover:bg-blue-500/10 active:bg-blue-500/25"
                        title="Потяните, чтобы изменить ширину столбца. Двойной клик — сбросить"
                      >
                        <div className="w-[1.5px] h-3.5 bg-slate-300 group-hover/resizer:bg-blue-500 group-hover/resizer:h-full transition-all rounded-full" />
                      </div>
                    </div>
                  )}

                  {/* Trailing spacer to fill extra width */}
                  <div className="flex-1 min-w-0" />
                </div>

                {/* Table Body (Windowed Virtualization) */}
                <div ref={tableBodyRef} className="flex flex-col">
                  {totalCount === 0 ? (
                    <div className="py-12 text-center text-slate-300 italic text-xs font-medium">Ничего не найдено</div>
                  ) : (
                    <>
                      {visibleRange.start > 0 && (
                        <div style={{ height: visibleRange.start * ROW_HEIGHT }} aria-hidden="true" />
                      )}
                      {displayedKeywords
                        .slice(visibleRange.start, Math.min(displayedKeywords.length, visibleRange.end))
                        .map(k => {
                          let matchingOtherGroups = EMPTY_GROUPS;
                          if (visibleColumns.duplicateGroups) {
                            const norm = normalizePhraseForMatch(k.text);
                            if (norm) {
                              const rawGroups = otherGroupsByPhrase.get(norm);
                              if (rawGroups && rawGroups.length > 0) {
                                if (rawGroups.length === 1) {
                                  if (rawGroups[0].id !== k.groupId) {
                                    matchingOtherGroups = rawGroups;
                                  }
                                } else {
                                  matchingOtherGroups = rawGroups;
                                }
                              }
                            }
                          }

                          return (
                            <KeywordTableRow
                              key={k.id}
                              keyword={k}
                              isSelected={selection.has(k.id)}
                              isEditing={editingKeywordId === k.id}
                              editingText={editingKeywordId === k.id ? editingKeywordText : ''}
                              onEditingTextChange={onEditingKeywordTextChange}
                              onSaveEdit={onSaveKeywordEdit}
                              onCancelEdit={onCancelKeywordEdit}
                              onStartEdit={onStartEditKeyword}
                              onSelect={handleKeywordSelect}
                              hasNegativeWord={keywordNegativeMap.get(k.id) || false}
                              isDuplicateInGroup={duplicateInGroupIds.has(k.id)}
                              showGroupBadge={selectedGroupIds.length > 1}
                              groupName={groupMap.get(k.groupId)?.name}
                              otherGroups={matchingOtherGroups}
                              onSelectOtherGroup={onSelectGroup}
                              negativeMatches={keywordNegativeMatchesMap?.get(k.id) || EMPTY_NEG_MATCHES}
                              visibleColumns={visibleColumns}
                              columnWidths={columnWidths}
                              isWordstatConnected={isWordstatConnected}
                              onSerpMouseEnter={onSerpMouseEnter}
                              onSerpMouseLeave={onSerpMouseLeave}
                              editInputRef={editInputRef}
                            />
                          );
                        })}
                      {visibleRange.end < displayedKeywords.length && (
                        <div
                          style={{ height: (displayedKeywords.length - visibleRange.end) * ROW_HEIGHT }}
                          aria-hidden="true"
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Pagination Footer */}
            {totalCount > 0 && (
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs font-medium text-slate-600">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-bold text-slate-500">
                    Показано{' '}
                    <strong className="text-slate-900">
                      {(isShowAll ? 1 : (validPage - 1) * pageSize + 1).toLocaleString()}
                    </strong>{' '}
                    –{' '}
                    <strong className="text-slate-900">
                      {(isShowAll ? totalCount : Math.min(validPage * pageSize, totalCount)).toLocaleString()}
                    </strong>{' '}
                    из <strong className="text-slate-900">{totalCount.toLocaleString()}</strong> фраз
                  </span>
                  
                  <div className="flex items-center gap-1.5 ml-4">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Строк на стр.:</span>
                    <select 
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                        setPageInput('1');
                      }}
                      className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700 outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={250}>250</option>
                      <option value={500}>500</option>
                      <option value={1000}>1000</option>
                      <option value={5000}>5000</option>
                      <option value={0}>Все</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 mr-2">
                    <span className="text-[11px] text-slate-400">Стр.</span>
                    <input 
                      type="text" 
                      value={pageInput}
                      onChange={(e) => setPageInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const p = parseInt(pageInput, 10);
                          if (!isNaN(p) && p >= 1 && p <= totalPages) {
                            setCurrentPage(p);
                          } else {
                            setPageInput(String(validPage));
                          }
                        }
                      }}
                      onBlur={() => {
                        const p = parseInt(pageInput, 10);
                        if (!isNaN(p) && p >= 1 && p <= totalPages) {
                          setCurrentPage(p);
                        } else {
                          setPageInput(String(validPage));
                        }
                      }}
                      className="w-10 text-center bg-white border border-slate-200 rounded-lg py-1 text-[11px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    <span className="text-[11px] text-slate-400">из {totalPages}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button 
                      type="button"
                      disabled={validPage <= 1}
                      onClick={() => { setCurrentPage(1); setPageInput('1'); }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Первая страница"
                    >
                      <ChevronsLeft size={14} />
                    </button>
                    <button 
                      type="button"
                      disabled={validPage <= 1}
                      onClick={() => { const p = Math.max(1, validPage - 1); setCurrentPage(p); setPageInput(String(p)); }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Предыдущая страница"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <button 
                      type="button"
                      disabled={validPage >= totalPages}
                      onClick={() => { const p = Math.min(totalPages, validPage + 1); setCurrentPage(p); setPageInput(String(p)); }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Следующая страница"
                    >
                      <ChevronRight size={14} />
                    </button>
                    <button 
                      type="button"
                      disabled={validPage >= totalPages}
                      onClick={() => { setCurrentPage(totalPages); setPageInput(String(totalPages)); }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Последняя страница"
                    >
                      <ChevronsRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Standard Horizontal Scrollbar pinned at bottom of visible screen (no text, like in screenshot) */}
      {scrollInfo.isOverflowing && (
        <div className="w-full h-4 bg-[#f1f5f9] border-t border-slate-300 shrink-0 z-30 flex items-center select-none overflow-hidden shadow-sm">
          {/* Left Arrow Button */}
          <button
            type="button"
            onClick={handleArrowLeft}
            disabled={scrollInfo.scrollLeft <= 0}
            className="w-4 h-full flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-200 active:bg-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0 border-r border-slate-300"
            title="Прокрутить влево"
          >
            <svg viewBox="0 0 6 8" className="w-2 h-2.5 fill-current">
              <polygon points="5,1 1,4 5,7" />
            </svg>
          </button>

          {/* Track */}
          <div
            ref={scrollbarTrackRef}
            onClick={handleTrackClick}
            className="relative flex-1 h-full cursor-pointer bg-[#f1f5f9]"
          >
            <div
              onMouseDown={handleThumbMouseDown}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: `${thumbWidth}px`,
                transform: `translateX(${thumbLeft}px)`
              }}
              className="absolute top-[2px] bottom-[2px] rounded-full bg-[#94a3b8] hover:bg-[#64748b] active:bg-[#475569] cursor-grab active:cursor-grabbing transition-colors shadow-2xs"
            />
          </div>

          {/* Right Arrow Button */}
          <button
            type="button"
            onClick={handleArrowRight}
            disabled={scrollInfo.scrollLeft >= scrollInfo.maxScrollLeft - 1}
            className="w-4 h-full flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-200 active:bg-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0 border-l border-slate-300"
            title="Прокрутить вправо"
          >
            <svg viewBox="0 0 6 8" className="w-2 h-2.5 fill-current">
              <polygon points="1,1 5,4 1,7" />
            </svg>
          </button>
        </div>
      )}

      {/* Floating Bottom Bulk Action Bar */}
      {selection.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-900/95 backdrop-blur-md text-white px-6 py-3.5 rounded-2xl shadow-2xl flex items-center gap-6 z-40 border border-slate-800 animate-in slide-in-from-bottom-5">
          <div className="flex items-center gap-3 pr-4 border-r border-slate-800">
            <span className="text-[10px] uppercase tracking-wider font-black text-slate-400">Выбрано</span>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white font-black text-xs">
              {selection.size}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Delete / Permanent Delete button */}
            {isTrashSelectedOnly ? (
              <button 
                type="button"
                onClick={onPermanentlyDeleteSelectedKeywords} 
                className="px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-2 border border-red-400/50 shadow-lg shadow-red-950/30 cursor-pointer active:scale-95"
                title="Удалить выбранные фразы из корзины навсегда"
              >
                <Trash2 size={13} />
                <span>Полное удаление</span>
              </button>
            ) : (
              <button 
                type="button"
                onClick={onDeleteSelectedKeywords} 
                className="px-4 py-2.5 bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-2 border border-red-500/30 cursor-pointer"
                title="Удалить выбранные фразы в корзину (Delete)"
              >
                <Trash2 size={13} />
                <span>В корзину</span>
              </button>
            )}

            {/* Move dropdown */}
            <div className="relative" ref={moveDropdownRef}>
              <button 
                type="button"
                onClick={() => {
                  setIsMoveDropdownOpen(prev => !prev);
                  setIsCopyDropdownOpen(false);
                  setIsOtherDropdownOpen(false);
                }}
                className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider hover:bg-blue-500 transition-all flex items-center gap-2 shadow-lg shadow-blue-900/20 cursor-pointer"
              >
                <Folder size={13} />
                <span>Переместить</span>
                <ChevronDown size={14} className={`transition-transform duration-200 ${isMoveDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              
              {isMoveDropdownOpen && (
                <div className="absolute bottom-full mb-2.5 right-0 w-80 bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl p-2.5 max-h-[380px] flex flex-col z-50 animate-in zoom-in-95 origin-bottom-right text-slate-200">
                  <div className="flex items-center justify-between px-2 py-1 mb-2 border-b border-slate-800 pb-2 shrink-0">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
                      Переместить в группу ({selection.size})
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsMoveDropdownOpen(false)}
                      className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="relative mb-2 px-0.5 shrink-0">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      ref={moveSearchInputRef}
                      type="text"
                      value={moveGroupSearch}
                      onChange={(e) => setMoveGroupSearch(e.target.value)}
                      placeholder="Поиск группы..."
                      className="w-full pl-8 pr-7 py-1.5 bg-slate-800/90 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all"
                    />
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-0.5 custom-scrollbar pr-1 max-h-[250px]">
                    {filteredGroupsForMove.length === 0 ? (
                      <div className="text-center py-6 text-xs text-slate-500 font-medium">
                        Нет доступных групп
                      </div>
                    ) : (
                      filteredGroupsForMove.map((item) => {
                        const isSingleCurrentGroup = selectedGroupIds.length === 1 && selectedGroupIds[0] === item.group.id;
                        const isSelectedInMulti = selectedGroupIds.length > 1 && selectedGroupIds.includes(item.group.id);

                        return (
                          <button
                            key={item.group.id}
                            type="button"
                            onClick={() => {
                              onMoveToGroup(item.group.id);
                              setIsMoveDropdownOpen(false);
                            }}
                            disabled={isSingleCurrentGroup}
                            className={`w-full text-left py-2 pr-2.5 rounded-xl text-xs transition-all flex items-center justify-between cursor-pointer ${
                              isSingleCurrentGroup
                                ? 'bg-slate-800/40 text-slate-500 cursor-not-allowed'
                                : 'text-slate-300 hover:bg-slate-800/80 active:scale-[0.99]'
                            }`}
                            style={{ paddingLeft: `${item.depth * 14 + 10}px` }}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {item.isRoot ? <Folder size={14} className="text-amber-400 shrink-0" /> : <CornerDownRight size={12} className="text-slate-500 shrink-0" />}
                              <span className="truncate block" title={item.path}>{item.group.name}</span>
                            </div>
                            {isSelectedInMulti && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-900/60 text-blue-300 font-bold ml-1.5 shrink-0">
                                выбрана
                              </span>
                            )}
                            {isSingleCurrentGroup && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-500 font-bold ml-1.5 shrink-0">
                                текущая
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Other actions dropdown ("Другое") */}
            <div className="relative" ref={otherDropdownRef}>
              <button 
                type="button"
                onClick={() => {
                  setIsOtherDropdownOpen(prev => !prev);
                  setIsMoveDropdownOpen(false);
                  setIsCopyDropdownOpen(false);
                }}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-2 border border-slate-700 cursor-pointer shadow-lg shadow-slate-950/20 active:scale-95"
                title="Другие действия: копировать, сбор частотностей, замена"
              >
                <span>Другое</span>
                <ChevronDown size={14} className={`transition-transform duration-200 ${isOtherDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Menu items for "Другое" */}
              {isOtherDropdownOpen && (
                <div className="absolute bottom-full mb-2.5 right-0 w-60 bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl p-1.5 flex flex-col z-50 animate-in zoom-in-95 origin-bottom-right text-slate-200 space-y-0.5">
                  {/* 1. Копировать */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsOtherDropdownOpen(false);
                      setIsCopyDropdownOpen(true);
                      setIsMoveDropdownOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2.5 hover:bg-slate-800 text-slate-200 hover:text-white cursor-pointer"
                  >
                    <Copy size={14} className="text-indigo-400 shrink-0" />
                    <span>Копировать</span>
                  </button>

                  {/* 1.5 Массовое копирование */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsOtherDropdownOpen(false);
                      setIsCopyDropdownOpen(false);
                      setIsMoveDropdownOpen(false);
                      onOpenMassCopyModal();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2.5 hover:bg-slate-800 text-sky-300 hover:text-sky-200 cursor-pointer"
                    title="Выбрать несколько активных групп галочками и скопировать фразы сразу во все"
                  >
                    <CopyPlus size={14} className="text-sky-400 shrink-0" />
                    <span>Массовое копирование</span>
                  </button>

                  {/* 2. Сбор частотностей */}
                  <button
                    type="button"
                    disabled={isCollectingFrequencies}
                    onClick={() => {
                      setIsOtherDropdownOpen(false);
                      onCollectFrequencies();
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2.5 cursor-pointer ${
                      isCollectingFrequencies
                        ? 'opacity-60 cursor-wait bg-slate-800/40 text-amber-300'
                        : !isWordstatConnected
                        ? 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                        : 'hover:bg-slate-800 text-amber-300 hover:text-amber-200'
                    }`}
                    title={
                      !isWordstatConnected 
                        ? "Подключите Wordstat API в шапке программы для сбора частотностей" 
                        : `Собрать частотности для выделенных (${selection.size} фраз)`
                    }
                  >
                    {isCollectingFrequencies ? (
                      <Loader2 size={14} className="animate-spin text-amber-400 shrink-0" />
                    ) : (
                      <BarChart2 size={14} className="text-amber-400 shrink-0" />
                    )}
                    <span>
                      {isCollectingFrequencies 
                        ? 'Сбор частотностей...' 
                        : `Сбор частотностей (${selection.size})`}
                    </span>
                  </button>

                  {/* 3. Замена */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsOtherDropdownOpen(false);
                      onOpenReplaceModal();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2.5 hover:bg-slate-800 text-emerald-300 hover:text-emerald-200 cursor-pointer"
                  >
                    <Replace size={14} className="text-emerald-400 shrink-0" />
                    <span>Замена</span>
                  </button>

                  {/* 4. Дописать */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsOtherDropdownOpen(false);
                      setIsCopyDropdownOpen(false);
                      setIsMoveDropdownOpen(false);
                      onOpenAppendModal();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2.5 hover:bg-slate-800 text-violet-300 hover:text-violet-200 cursor-pointer"
                    title="Дописать слово или часть слова в начало или конец выделенных фраз"
                  >
                    <Type size={14} className="text-violet-400 shrink-0" />
                    <span>Дописать</span>
                  </button>
                </div>
              )}

              {/* Copy dropdown panel (opens when user selects "Копировать" in "Другое") */}
              {isCopyDropdownOpen && (
                <div 
                  ref={copyDropdownRef}
                  className="absolute bottom-full mb-2.5 right-0 w-80 bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl p-2.5 max-h-[380px] flex flex-col z-50 animate-in zoom-in-95 origin-bottom-right text-slate-200"
                >
                  <div className="flex items-center justify-between px-2 py-1 mb-2 border-b border-slate-800 pb-2 shrink-0">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
                      Скопировать в группу ({selection.size})
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCopyDropdownOpen(false)}
                      className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="relative mb-2 px-0.5 shrink-0">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      ref={copySearchInputRef}
                      type="text"
                      value={copyGroupSearch}
                      onChange={(e) => setCopyGroupSearch(e.target.value)}
                      placeholder="Поиск группы..."
                      className="w-full pl-8 pr-7 py-1.5 bg-slate-800/90 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-all"
                    />
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-0.5 custom-scrollbar pr-1 max-h-[250px]">
                    {filteredGroupsForCopy.length === 0 ? (
                      <div className="text-center py-6 text-xs text-slate-500 font-medium">
                        Нет доступных групп
                      </div>
                    ) : (
                      filteredGroupsForCopy.map((item) => {
                        const isCurrentGroup = selectedGroupIds.includes(item.group.id);

                        return (
                          <button
                            key={item.group.id}
                            type="button"
                            onClick={() => {
                              onCopyToGroup(item.group.id);
                              setIsCopyDropdownOpen(false);
                            }}
                            className="w-full text-left py-2 pr-2.5 rounded-xl text-xs transition-all flex items-center justify-between cursor-pointer text-slate-300 hover:bg-slate-800/80 active:scale-[0.99]"
                            style={{ paddingLeft: `${item.depth * 14 + 10}px` }}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {item.isRoot ? <Folder size={14} className="text-amber-400 shrink-0" /> : <CornerDownRight size={12} className="text-slate-500 shrink-0" />}
                              <span className="truncate block" title={item.path}>{item.group.name}</span>
                            </div>
                            {isCurrentGroup && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-bold ml-1.5 shrink-0">
                                {selectedGroupIds.length > 1 ? 'выбрана' : 'текущая'}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <button 
            type="button"
            onClick={deselectAll} 
            className="p-2 text-slate-500 hover:text-white transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>
      )}
    </div>
  );
});

KeywordTable.displayName = 'KeywordTable';
