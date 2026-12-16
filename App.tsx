import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  AlertCircle, CheckCircle, Info, Loader2, Download, CopyPlus, Copy, X
} from 'lucide-react';
import { 
  Keyword, Project, Group, KeywordStatus, NegativeGroup, FilterRule, VisibleColumns 
} from './types';
import { loadProjectsFromStorage, saveProjectsToStorage } from './storage';
import { AppHeader } from './components/AppHeader';
import { GroupTreePanel } from './components/GroupTreePanel';
import { KeywordTable } from './components/KeywordTable';
import { NegativeKeywordsModal } from './components/NegativeKeywordsModal';
import { BulkAddModal } from './components/BulkAddModal';
import { ProjectSelectModal } from './components/ProjectSelectModal';
import { WordAnalysisModal } from './components/WordAnalysisModal';
import { ChainedFilterPanel, filterKeywordsWithRules, isRuleActive } from './components/ChainedFilterPanel';
import { WordstatSettingsModal } from './components/WordstatSettingsModal';
import { WordstatParseModal } from './components/WordstatParseModal';
import { WordstatProgressModal, WordstatHaltedReport } from './components/WordstatProgressModal';
import { ColumnSettingsDrawer } from './components/ColumnSettingsDrawer';
import { DuplicateAddModal } from './components/DuplicateAddModal';
import { DuplicateMoveModal, DuplicateMovePair, DuplicateUniqueItem, DuplicateMoveConfirmPayload } from './components/DuplicateMoveModal';
import { BatchReplaceModal, applyBatchReplace } from './components/BatchReplaceModal';
import { AppendWordsModal, applyAppendToPhrase, AppendPosition } from './components/AppendWordsModal';
import { DeduplicateModal } from './components/DeduplicateModal';
import { CopyGroupModal } from './components/CopyGroupModal';
import { GroupBatchReplaceModal, applyGroupBatchReplace } from './components/GroupBatchReplaceModal';
import { MassCopyModal } from './components/MassCopyModal';
import { WordOrderModal } from './components/WordOrderModal';
import { SerpPreviewTooltip } from './components/SerpPreviewTooltip';
import { normalizePhraseForMatch } from './utils/phraseUtils';
import { 
  WordstatAccount,
  WordstatDeletedAccount,
  WordstatAccountHourlyUsage,
  WORDSTAT_REGIONS,
  getSavedWordstatAccounts,
  saveWordstatAccounts,
  getSavedDeletedWordstatAccounts,
  saveDeletedWordstatAccounts,
  getActiveWordstatAccounts,
  getConfiguredWordstatAccounts,
  getLocalHourKey,
  getNextHourResetInfo,
  getSavedWordstatHourlyUsage,
  incrementWordstatAccountUsage,
  markWordstatAccountExhausted,
  getAccountHourlyRemaining,
  isAccountApiExhausted,
  normalizeHourlyLimit,
  getSavedWordstatRegion, 
  saveWordstatRegion, 
  fetchWordstatTopRequests, 
  WordstatAuthError, 
  WordstatQuotaError 
} from './services/wordstatService';
import * as XLSX from 'xlsx';
import {
  runExcelExportTask,
  triggerBlobDownload,
  CompiledExcelArtifact,
  ExcelExportProgress
} from './utils/excelExport';

const DEFAULT_GROUP_NAME = 'Все фразы';
const TRASH_GROUP_NAME = 'Корзина';
const DEFAULT_NEGATIVE_GROUP_NAME = 'Общие минус-слова';
const ACTIVE_PROJECT_KEY = 'keyword_pro_active_project_id';
const SELECTED_GROUPS_KEY = 'keyword_pro_selected_groups_v1';
const GROUP_SIDEBAR_WIDTH_KEY = 'keyword_pro_group_sidebar_width';
const VISIBLE_COLUMNS_KEY = 'keyword_pro_visible_columns';
const FILTER_RULES_KEY = 'keyword_pro_filter_rules';
const FILTER_PANEL_OPEN_KEY = 'keyword_pro_filter_panel_open';
const FREQ_RESET_MIGRATION_KEY = 'keyword_pro_reset_all_frequencies_v1';

const loadSavedSelectedGroupIds = (projectId: string): string[] => {
  try {
    const raw = localStorage.getItem(SELECTED_GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return [];
    const list = parsed[projectId];
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const saveSelectedGroupIdsForProject = (projectId: string, ids: string[]): void => {
  try {
    const raw = localStorage.getItem(SELECTED_GROUPS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store = parsed && typeof parsed === 'object' ? parsed : {};
    store[projectId] = ids;
    localStorage.setItem(SELECTED_GROUPS_KEY, JSON.stringify(store));
  } catch {}
};
// Utility to detect and prune any orphaned groups whose parentId does not exist in groups
export const pruneOrphanedGroups = (groups: Group[], keywords: Keyword[], trashGroupId?: string) => {
  let currentGroups = [...groups];
  let changed = true;
  const removedGroupIds = new Set<string>();

  while (changed) {
    changed = false;
    const existingIds = new Set(currentGroups.map(g => g.id));
    const nextGroups: Group[] = [];
    for (const g of currentGroups) {
      if (g.parentId && !existingIds.has(g.parentId)) {
        // Orphaned group whose parent was deleted!
        removedGroupIds.add(g.id);
        changed = true;
      } else {
        nextGroups.push(g);
      }
    }
    currentGroups = nextGroups;
  }

  let updatedKeywords = keywords;
  if (removedGroupIds.size > 0) {
    updatedKeywords = keywords.map(k => {
      if (removedGroupIds.has(k.groupId)) {
        return trashGroupId
          ? { ...k, groupId: trashGroupId, status: 'trash' }
          : k;
      }
      return k;
    });
  }

  return { cleanGroups: currentGroups, cleanKeywords: updatedKeywords, removedCount: removedGroupIds.size };
};

// Utility to collect all descendant IDs of a group (recursively)
export const getAllDescendantIds = (rootId: string, groups: Group[]): Set<string> => {
  const descendants = new Set<string>();
  let added = true;
  while (added) {
    added = false;
    for (const g of groups) {
      if (g.parentId && (g.parentId === rootId || descendants.has(g.parentId)) && !descendants.has(g.id)) {
        descendants.add(g.id);
        added = true;
      }
    }
  }
  return descendants;
};

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [revealGroupRequest, setRevealGroupRequest] = useState<{ groupId: string; token: number } | null>(null);
  const [activeNegativeGroupId, setActiveNegativeGroupId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('keyword_pro_active_neg_group_id') || null;
    } catch {
      return null;
    }
  });

  const handleSelectNegativeGroup = useCallback((id: string) => {
    setActiveNegativeGroupId(id);
    try {
      localStorage.setItem('keyword_pro_active_neg_group_id', id);
    } catch {}
  }, []);
  const [loading, setLoading] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [filterRules, setFilterRules] = useState<FilterRule[]>(() => {
    try {
      const saved = localStorage.getItem(FILTER_RULES_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (r: any) =>
          r &&
          typeof r === 'object' &&
          typeof r.id === 'string' &&
          (r.type === 'presence' || r.type === 'wordCount')
      );
    } catch {
      return [];
    }
  });
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FILTER_PANEL_OPEN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [groupSidebarWidth, setGroupSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(GROUP_SIDEBAR_WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= 200 && saved <= 600) {
        return saved;
      }
    } catch {}
    return 270;
  });

  // Undo / Redo history stacks (compact memory: up to 10 states)
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);

  // Modals state
  const [showNegatives, setShowNegatives] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [showProjectManager, setShowProjectManager] = useState(false);
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [isReplaceModalOpen, setIsReplaceModalOpen] = useState(false);
  const [isAppendModalOpen, setIsAppendModalOpen] = useState(false);
  const [isWordOrderModalOpen, setIsWordOrderModalOpen] = useState(false);
  const [isMassCopyChoiceOpen, setIsMassCopyChoiceOpen] = useState(false);
  const [isMassCopyModalOpen, setIsMassCopyModalOpen] = useState(false);
  const [isDeduplicateModalOpen, setIsDeduplicateModalOpen] = useState(false);
  const [deduplicateTargetGroupIds, setDeduplicateTargetGroupIds] = useState<string[]>([]);
  const [copyingGroup, setCopyingGroup] = useState<Group | null>(null);
  const [isGroupReplaceModalOpen, setIsGroupReplaceModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportCacheTick, setExportCacheTick] = useState(0);
  const [exportProgress, setExportProgress] = useState<{
    isOpen: boolean;
    percent: number;
    message: string;
    stage?: string;
    details?: string;
  }>({
    isOpen: false,
    percent: 0,
    message: '',
    stage: '',
    details: ''
  });

  // Excel background pre-build cache & active worker job refs
  const exportCacheRef = useRef<{
    snapshot: {
      projectId: string;
      projectName: string;
      groups: Group[];
      keywords: Keyword[];
      includeBroadFreq: boolean;
      includeExactFreq: boolean;
    };
    artifacts: Partial<Record<'all' | 'enabled', CompiledExcelArtifact>>;
    attemptedModes: Set<'all' | 'enabled'>;
  } | null>(null);

  const activeExportJobRef = useRef<{
    snapshot: {
      projectId: string;
      projectName: string;
      groups: Group[];
      keywords: Keyword[];
      includeBroadFreq: boolean;
      includeExactFreq: boolean;
    };
    mode: 'all' | 'enabled';
    promise: Promise<CompiledExcelArtifact>;
    cancel: () => void;
    isCancelled?: boolean;
    listeners: Set<(p: ExcelExportProgress) => void>;
    lastProgress?: ExcelExportProgress;
  } | null>(null);

  const prebuildTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userExportCancelRef = useRef<(() => void) | null>(null);

  // Duplicate add & move modals
  const [duplicateAddModal, setDuplicateAddModal] = useState<{
    isOpen: boolean;
    targetGroupName: string;
    targetGroupId: string;
    duplicates: { text: string; frequency?: number }[];
    uniques: string[];
  }>({
    isOpen: false,
    targetGroupName: '',
    targetGroupId: '',
    duplicates: [],
    uniques: []
  });

  const [duplicateMoveModal, setDuplicateMoveModal] = useState<{
    isOpen: boolean;
    mode: 'move' | 'copy';
    targetGroupName: string;
    targetGroupId: string;
    targetGroupIds?: string[];
    duplicatesToMerge: DuplicateMovePair[];
    uniqueToMove: Keyword[];
    uniqueEntries?: DuplicateUniqueItem[];
    defaultUncheckedDuplicates?: boolean;
    showTargetGroupBadges?: boolean;
  }>({
    isOpen: false,
    mode: 'move',
    targetGroupName: '',
    targetGroupId: '',
    duplicatesToMerge: [],
    uniqueToMove: []
  });

  // Custom confirmation modal
  const [confirmModal, setConfirmModal] = useState<{
    show: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    show: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  // Toast notifications
  const [notification, setNotification] = useState<{
    show: boolean;
    message: string;
    type: 'success' | 'error' | 'info';
  }>({
    show: false,
    message: '',
    type: 'info'
  });

  // Table columns visibility
  const [visibleColumns, setVisibleColumns] = useState<VisibleColumns>(() => {
    try {
      const saved = localStorage.getItem(VISIBLE_COLUMNS_KEY);
      if (saved) {
        return {
          phrase: true,
          serpIntent: true,
          duplicateGroups: true,
          negativeMatches: true,
          frequency: true,
          exactFrequency: false,
          ...JSON.parse(saved)
        };
      }
    } catch (e) {}
    return {
      phrase: true,
      serpIntent: true,
      duplicateGroups: true,
      negativeMatches: true,
      frequency: true,
      exactFrequency: false,
    };
  });
  const [isColumnSettingsOpen, setIsColumnSettingsOpen] = useState(false);

  // In-place keyword editing state
  const [editingKeywordId, setEditingKeywordId] = useState<string | null>(null);
  const [editingKeywordText, setEditingKeywordText] = useState('');
  const keywordRenameInputRef = useRef<HTMLInputElement>(null);

  // Hover Google SERP Preview state
  const [hoveredKeywordPreview, setHoveredKeywordPreview] = useState<{
    query: string;
    anchorRect: DOMRect;
  } | null>(null);
  const hoverPreviewTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const closePreviewTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Wordstat API state
  const [wordstatAccounts, setWordstatAccounts] = useState<WordstatAccount[]>(getSavedWordstatAccounts);
  const [deletedWordstatAccounts, setDeletedWordstatAccounts] = useState<WordstatDeletedAccount[]>(getSavedDeletedWordstatAccounts);
  const [isWordstatModalOpen, setIsWordstatModalOpen] = useState(false);
  const [isWordstatParseModalOpen, setIsWordstatParseModalOpen] = useState(false);
  const [selectedWordstatRegion, setSelectedWordstatRegion] = useState<string>(getSavedWordstatRegion);
  const [isCollectingFrequencies, setIsCollectingFrequencies] = useState(false);
  const [wordstatHourlyUsage, setWordstatHourlyUsage] = useState<Record<string, WordstatAccountHourlyUsage>>(
    () => getSavedWordstatHourlyUsage()
  );
  const [frequencyProgress, setFrequencyProgress] = useState<{
    total: number;
    index: number;
    text: string;
    step: string;
    percent: number;
    error: string | null;
    activeAccountName?: string;
    activeAccountPosition?: string;
    activeAccountQuotaLabel?: string;
    haltedReport: WordstatHaltedReport | null;
  }>({
    total: 0,
    index: 0,
    text: '',
    step: '',
    percent: 0,
    error: null,
    activeAccountName: undefined,
    activeAccountPosition: undefined,
    activeAccountQuotaLabel: undefined,
    haltedReport: null,
  });
  const stopCollectingRef = useRef(false);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const configuredWordstatAccounts = useMemo(
    () => getConfiguredWordstatAccounts(wordstatAccounts),
    [wordstatAccounts]
  );
  const activeWordstatAccounts = useMemo(
    () => getActiveWordstatAccounts(wordstatAccounts),
    [wordstatAccounts]
  );
  const isWordstatConnected = activeWordstatAccounts.length > 0;
  const currentProject = useMemo(() => projects.find(p => p.id === currentProjectId) || null, [projects, currentProjectId]);

  const exhaustedWordstatIds = useMemo(() => {
    const now = new Date();
    const set = new Set<string>();
    for (const acc of wordstatAccounts) {
      if (
        isAccountApiExhausted(acc.id, wordstatHourlyUsage, now) ||
        (acc.hourlyLimitEnabled && getAccountHourlyRemaining(acc, wordstatHourlyUsage, now) === 0)
      ) {
        set.add(acc.id);
      }
    }
    return set;
  }, [wordstatAccounts, wordstatHourlyUsage]);

  useEffect(() => {
    if (!isWordstatModalOpen && !isWordstatParseModalOpen) return;
    setWordstatHourlyUsage(getSavedWordstatHourlyUsage());
    let lastHourKey = getLocalHourKey();
    const timer = setInterval(() => {
      const currentHourKey = getLocalHourKey();
      if (currentHourKey !== lastHourKey) {
        lastHourKey = currentHourKey;
        setWordstatHourlyUsage(getSavedWordstatHourlyUsage());
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [isWordstatModalOpen, isWordstatParseModalOpen]);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setNotification({ show: true, message, type });
    setTimeout(() => {
      setNotification(prev => ({ ...prev, show: false }));
    }, 3500);
  }, []);

  const askConfirm = useCallback((title: string, message: string, onConfirm: () => void) => {
    setConfirmModal({
      show: true,
      title,
      message,
      onConfirm
    });
  }, []);

  // Initialize projects on startup from IndexedDB
  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      const stored = await loadProjectsFromStorage();
      if (!isMounted) return;

      if (stored.length > 0) {
        // Automatically prune any orphaned groups from previous deletions across all projects
        let cleanedProjects = stored.map(p => {
          const trashGrp = p.groups.find(g => g.name === TRASH_GROUP_NAME);
          const { cleanGroups, cleanKeywords } = pruneOrphanedGroups(p.groups, p.keywords, trashGrp?.id);
          return { ...p, groups: cleanGroups, keywords: cleanKeywords };
        });

        let shouldResetFrequencies = false;
        try {
          shouldResetFrequencies = localStorage.getItem(FREQ_RESET_MIGRATION_KEY) !== 'done';
        } catch {
          shouldResetFrequencies = false;
        }

        if (shouldResetFrequencies) {
          let hadAnyFreq = false;
          cleanedProjects = cleanedProjects.map(p => {
            let projectChanged = false;
            const nextKeywords = p.keywords.map(k => {
              if (k.frequency !== undefined || k.exactFrequency !== undefined || 'frequency' in k || 'exactFrequency' in k) {
                projectChanged = true;
                hadAnyFreq = true;
                const copy = { ...k };
                delete copy.frequency;
                delete copy.exactFrequency;
                return copy;
              }
              return k;
            });
            return projectChanged ? { ...p, keywords: nextKeywords } : p;
          });

          if (hadAnyFreq) {
            await saveProjectsToStorage(cleanedProjects);
          }
          try {
            localStorage.setItem(FREQ_RESET_MIGRATION_KEY, 'done');
          } catch {}
          if (!isMounted) return;
        }

        setProjects(cleanedProjects);
        const savedActiveId = localStorage.getItem(ACTIVE_PROJECT_KEY);
        const initial = cleanedProjects.find(p => p.id === savedActiveId) || cleanedProjects[0];
        setCurrentProjectId(initial.id);
        const savedSelected = loadSavedSelectedGroupIds(initial.id);
        const initialGroupIdsSet = new Set(initial.groups.map(g => g.id));
        const validSavedSelected = savedSelected.filter(id => initialGroupIdsSet.has(id));
        if (validSavedSelected.length > 0) {
          setSelectedGroupIds(validSavedSelected);
        } else {
          const mainGrp = initial.groups.find(g => g.name === DEFAULT_GROUP_NAME) || initial.groups[0];
          if (mainGrp) setSelectedGroupIds([mainGrp.id]);
        }
        if (initial.negativeGroups?.[0]) setActiveNegativeGroupId(initial.negativeGroups[0].id);
      } else {
        try {
          localStorage.setItem(FREQ_RESET_MIGRATION_KEY, 'done');
        } catch {}
        const pId = Math.random().toString(36).substr(2, 9);
        const gId = Math.random().toString(36).substr(2, 9);
        const tId = Math.random().toString(36).substr(2, 9);
        const negId = Math.random().toString(36).substr(2, 9);
        const initial: Project = {
          id: pId,
          name: "Мой первый проект",
          theme: "",
          keywords: [],
          groups: [
            { id: gId, name: DEFAULT_GROUP_NAME },
            { id: tId, name: TRASH_GROUP_NAME }
          ],
          negativeGroups: [
            { id: negId, name: DEFAULT_NEGATIVE_GROUP_NAME }
          ],
          createdAt: Date.now()
        };
        setProjects([initial]);
        setCurrentProjectId(initial.id);
        setSelectedGroupIds([gId]);
        setActiveNegativeGroupId(negId);
        saveProjectsToStorage([initial]);
      }
    };
    init();
    return () => { isMounted = false; };
  }, []);

  // Save active project selection
  useEffect(() => {
    if (currentProjectId) {
      localStorage.setItem(ACTIVE_PROJECT_KEY, currentProjectId);
    }
  }, [currentProjectId]);

  // Persist selected group IDs per project when all IDs belong to current project
  useEffect(() => {
    if (!currentProjectId || selectedGroupIds.length === 0) return;
    const proj = projects.find(p => p.id === currentProjectId);
    if (!proj) return;
    const validSet = new Set(proj.groups.map(g => g.id));
    if (selectedGroupIds.every(id => validSet.has(id))) {
      saveSelectedGroupIdsForProject(currentProjectId, selectedGroupIds);
    }
  }, [currentProjectId, selectedGroupIds, projects]);

  // Persist sidebar width across reloads
  useEffect(() => {
    try {
      localStorage.setItem(GROUP_SIDEBAR_WIDTH_KEY, String(groupSidebarWidth));
    } catch {}
  }, [groupSidebarWidth]);

  // Persist chained filters & filter drawer state across page reloads
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_RULES_KEY, JSON.stringify(filterRules));
    } catch {}
  }, [filterRules]);

  useEffect(() => {
    try {
      localStorage.setItem(FILTER_PANEL_OPEN_KEY, String(isFilterPanelOpen));
    } catch {}
  }, [isFilterPanelOpen]);

  // Debounced auto-save to IndexedDB (1200ms)
  useEffect(() => {
    if (projects.length > 0) {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        saveProjectsToStorage(projects);
      }, 1200);
    }
  }, [projects]);

  // High-performance project updater with compact undo history
  const updateProject = useCallback((updater: (p: Project) => Project) => {
    if (!currentProjectId) return;
    setProjects(prev => {
      const curr = prev.find(p => p.id === currentProjectId);
      if (!curr) return prev;
      const updatedRaw = updater(curr);
      if (updatedRaw === curr) return prev;

      const trashGrp = updatedRaw.groups.find(g => g.name === TRASH_GROUP_NAME);
      const { cleanGroups, cleanKeywords } = pruneOrphanedGroups(updatedRaw.groups, updatedRaw.keywords, trashGrp?.id);
      const updated = { ...updatedRaw, groups: cleanGroups, keywords: cleanKeywords };

      const maxUndo = curr.keywords.length > 15000 ? 4 : 10;
      setPast(h => [...h.slice(-(maxUndo - 1)), curr]);
      setFuture([]);
      return prev.map(p => p.id === currentProjectId ? updated : p);
    });
  }, [currentProjectId]);

  const handleUndo = useCallback(() => {
    if (past.length === 0 || !currentProjectId) return;
    const previous = past[past.length - 1];
    const newPast = past.slice(0, past.length - 1);

    setProjects(prev => {
      const curr = prev.find(p => p.id === currentProjectId);
      if (!curr) return prev;
      setFuture(f => [curr, ...f]);
      setPast(newPast);
      return prev.map(p => p.id === currentProjectId ? previous : p);
    });
  }, [past, currentProjectId]);

  const handleRedo = useCallback(() => {
    if (future.length === 0 || !currentProjectId) return;
    const next = future[0];
    const newFuture = future.slice(1);

    setProjects(prev => {
      const curr = prev.find(p => p.id === currentProjectId);
      if (!curr) return prev;
      setPast(p => [...p, curr]);
      setFuture(newFuture);
      return prev.map(p => p.id === currentProjectId ? next : p);
    });
  }, [future, currentProjectId]);

  // Cached group references
  const trashGroup = useMemo(() => currentProject?.groups.find(g => g.name === TRASH_GROUP_NAME), [currentProject?.groups]);
  const mainGroup = useMemo(() => currentProject?.groups.find(g => g.name === DEFAULT_GROUP_NAME), [currentProject?.groups]);

  // Group maps and parent-child hierarchy
  const groupMap = useMemo(() => {
    const map = new Map<string, Group>();
    if (!currentProject) return map;
    for (const g of currentProject.groups) {
      map.set(g.id, g);
    }
    return map;
  }, [currentProject?.groups]);

  // Ultra-fast single O(N) pass for all group counts
  const { groupCounts, negativeGroupCounts, trashGroupCount } = useMemo(() => {
    const gc = new Map<string, number>();
    const ngc = new Map<string, number>();
    let trashCount = 0;

    if (!currentProject) {
      return { groupCounts: gc, negativeGroupCounts: ngc, trashGroupCount: 0 };
    }

    const trashId = trashGroup?.id;
    for (const k of currentProject.keywords) {
      if (k.isNegative) {
        if (k.negativeGroupId) {
          ngc.set(k.negativeGroupId, (ngc.get(k.negativeGroupId) || 0) + 1);
        }
      } else if (k.groupId) {
        if (trashId && k.groupId === trashId) {
          trashCount++;
        }
        gc.set(k.groupId, (gc.get(k.groupId) || 0) + 1);
      }
    }

    return { groupCounts: gc, negativeGroupCounts: ngc, trashGroupCount: trashCount };
  }, [currentProject?.keywords, trashGroup?.id]);

  // High-speed reusable collator for Russian alphabetical sort
  const russianCollator = useMemo(() => new Intl.Collator('ru', { sensitivity: 'base', numeric: true }), []);

  // Memoized filtered keywords for parsed status + unfiltered count in ONE pass
  const { parsedFilteredKeywords, unfilteredCount } = useMemo(() => {
    if (!currentProject) return { parsedFilteredKeywords: [], unfilteredCount: 0 };
    const isTrash = selectedGroupIds.length === 1 && selectedGroupIds[0] === trashGroup?.id;
    const selectedSet = new Set(selectedGroupIds);

    const base = isTrash 
      ? currentProject.keywords.filter(k => !k.isNegative && k.groupId === trashGroup?.id)
      : currentProject.keywords.filter(k => !k.isNegative && k.status === 'parsed' && selectedSet.has(k.groupId));

    const totalUnfiltered = base.length;
    const filtered = filterRules.length === 0 ? base : filterKeywordsWithRules(base, filterRules);

    // For <= 2500 rows use full Intl.Collator; for huge lists (5k-50k+) use precomputed fast sort keys (30x faster)
    if (filtered.length <= 2500) {
      const sorted = [...filtered].sort((a, b) => russianCollator.compare(a.text, b.text));
      return { parsedFilteredKeywords: sorted, unfilteredCount: totalUnfiltered };
    }

    const keyed = new Array<{ kw: Keyword; key: string }>(filtered.length);
    for (let i = 0; i < filtered.length; i++) {
      const kw = filtered[i];
      let key = kw.text.toLowerCase();
      if (key.indexOf('ё') !== -1) key = key.replace(/ё/g, 'е');
      if (/\d/.test(key)) key = key.replace(/\d+/g, m => m.padStart(6, '0'));
      keyed[i] = { kw, key };
    }
    keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const sorted = new Array<Keyword>(keyed.length);
    for (let i = 0; i < keyed.length; i++) {
      sorted[i] = keyed[i].kw;
    }
    return { parsedFilteredKeywords: sorted, unfilteredCount: totalUnfiltered };
  }, [currentProject?.keywords, selectedGroupIds, trashGroup?.id, filterRules, russianCollator]);

  // Map of duplicate phrases across groups (only computed when column is enabled)
  const otherGroupsByPhrase = useMemo(() => {
    if (!currentProject || !visibleColumns.duplicateGroups) return new Map<string, Group[]>();

    const trashId = trashGroup?.id;
    const phraseToGroupIds = new Map<string, Set<string>>();
    const keywords = currentProject.keywords;
    for (let i = 0; i < keywords.length; i++) {
      const k = keywords[i];
      if (k.isNegative || k.status === 'trash' || k.status === 'negative' || !k.groupId) continue;
      if (trashId && k.groupId === trashId) continue;
      const g = groupMap.get(k.groupId);
      if (!g || g.name === TRASH_GROUP_NAME) continue;

      const norm = normalizePhraseForMatch(k.text);
      if (!norm) continue;

      let set = phraseToGroupIds.get(norm);
      if (!set) {
        set = new Set<string>();
        phraseToGroupIds.set(norm, set);
      }
      set.add(k.groupId);
    }

    const result = new Map<string, Group[]>();
    phraseToGroupIds.forEach((groupIdsSet, norm) => {
      if (groupIdsSet.size === 0) return;
      const groupsList: Group[] = [];
      groupIdsSet.forEach(gid => {
        const g = groupMap.get(gid);
        if (g && g.name !== TRASH_GROUP_NAME && (!trashId || g.id !== trashId)) {
          groupsList.push(g);
        }
      });
      if (groupsList.length > 0) {
        result.set(norm, groupsList);
      }
    });

    return result;
  }, [currentProject?.keywords, groupMap, trashGroup?.id, visibleColumns.duplicateGroups]);

  // Currently active negative group ID for matching negative words and highlighting red
  const effectiveNegativeGroupId = useMemo(() => {
    if (!currentProject) return null;
    const groups = currentProject.negativeGroups || [];
    if (activeNegativeGroupId === 'all') return 'all';
    if (activeNegativeGroupId && groups.some(g => g.id === activeNegativeGroupId)) {
      return activeNegativeGroupId;
    }
    return groups[0]?.id || null;
  }, [currentProject, activeNegativeGroupId]);

  // Active negative words patterns strictly filtered by the currently active negative group
  const negativeWordsData = useMemo(() => {
    type MultiWordEntry = { originalText: string; words: string[]; regex: RegExp; groupName: string };
    if (!currentProject) {
      return { 
        singleWordsMap: new Map<string, { originalText: string; groupName: string }[]>(), 
        multiWordsByFirstWord: new Map<string, MultiWordEntry[]>()
      };
    }

    const negGroupMap = new Map<string, string>();
    (currentProject.negativeGroups || []).forEach(ng => negGroupMap.set(ng.id, ng.name));
    const defaultGroup = currentProject.negativeGroups?.[0];
    const defaultGroupName = defaultGroup?.name || 'Общие минус-слова';
    const defaultGroupId = defaultGroup?.id;

    const singleWordsMap = new Map<string, { originalText: string; groupName: string }[]>();
    const multiWordsByFirstWord = new Map<string, MultiWordEntry[]>();

    const allKws = currentProject.keywords || [];
    for (let i = 0; i < allKws.length; i++) {
      const k = allKws[i];
      if (!k.isNegative) continue;

      const kGroupId = k.negativeGroupId || defaultGroupId;
      // Filter strictly by the currently active negative group (unless 'all' is selected)
      if (effectiveNegativeGroupId && effectiveNegativeGroupId !== 'all') {
        if (kGroupId !== effectiveNegativeGroupId) continue;
      }

      const original = k.text.trim();
      if (!original) continue;
      const clean = original.toLowerCase().replace(/^[-!+]+/, '').trim();
      if (!clean) continue;

      const groupName = (k.negativeGroupId && negGroupMap.get(k.negativeGroupId)) || defaultGroupName;
      const words = clean.split(/\s+/).filter(Boolean);

      if (words.length <= 1) {
        let list = singleWordsMap.get(clean);
        if (!list) {
          list = [];
          singleWordsMap.set(clean, list);
        }
        list.push({ originalText: original, groupName });
      } else {
        const pattern = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
        const entry: MultiWordEntry = {
          originalText: original,
          words,
          regex: new RegExp(`(?:^|\\s)${pattern}(?:$|\\s)`, 'i'),
          groupName
        };
        const firstW = words[0];
        let mwList = multiWordsByFirstWord.get(firstW);
        if (!mwList) {
          mwList = [];
          multiWordsByFirstWord.set(firstW, mwList);
        }
        mwList.push(entry);
      }
    }

    return { singleWordsMap, multiWordsByFirstWord };
  }, [currentProject?.keywords, currentProject?.negativeGroups, effectiveNegativeGroupId]);

  // Fast precalculated negative match map using inverted first-word index for multi-word negatives
  const keywordNegativeMatchesMap = useMemo(() => {
    const map = new Map<string, { originalText: string; groupName: string }[]>();
    const hasSingles = negativeWordsData.singleWordsMap.size > 0;
    const hasMulti = negativeWordsData.multiWordsByFirstWord.size > 0;
    if (!hasSingles && !hasMulti) return map;

    const singleWordsMap = negativeWordsData.singleWordsMap;
    const multiWordsByFirstWord = negativeWordsData.multiWordsByFirstWord;
    const wordSplitter = /[^a-zа-яё0-9]+/;

    for (let i = 0; i < parsedFilteredKeywords.length; i++) {
      const k = parsedFilteredKeywords[i];
      const phraseLower = k.text.toLowerCase();
      const phraseWords = phraseLower.split(wordSplitter);
      let matches: { originalText: string; groupName: string }[] | null = null;
      let seen: Set<string> | null = null;
      let phraseWordsSet: Set<string> | null = null;

      for (let j = 0; j < phraseWords.length; j++) {
        const w = phraseWords[j];
        if (!w) continue;

        if (hasSingles) {
          const found = singleWordsMap.get(w);
          if (found) {
            if (!matches) {
              matches = [];
              seen = new Set<string>();
            }
            for (let f = 0; f < found.length; f++) {
              const item = found[f];
              const key = `${item.originalText}::${item.groupName}`;
              if (!seen!.has(key)) {
                seen!.add(key);
                matches.push(item);
              }
            }
          }
        }

        if (hasMulti) {
          const multiCandidates = multiWordsByFirstWord.get(w);
          if (multiCandidates) {
            if (!phraseWordsSet) {
              phraseWordsSet = new Set<string>();
              for (let p = 0; p < phraseWords.length; p++) {
                if (phraseWords[p]) phraseWordsSet.add(phraseWords[p]);
              }
            }
            for (let m = 0; m < multiCandidates.length; m++) {
              const mw = multiCandidates[m];
              let allWordsPresent = true;
              for (let wi = 1; wi < mw.words.length; wi++) {
                if (!phraseWordsSet.has(mw.words[wi])) {
                  allWordsPresent = false;
                  break;
                }
              }
              if (allWordsPresent && mw.regex.test(phraseLower)) {
                if (!matches) {
                  matches = [];
                  seen = new Set<string>();
                }
                const key = `${mw.originalText}::${mw.groupName}`;
                if (!seen!.has(key)) {
                  seen!.add(key);
                  matches.push({ originalText: mw.originalText, groupName: mw.groupName });
                }
              }
            }
          }
        }
      }

      if (matches && matches.length > 0) {
        map.set(k.id, matches);
      }
    }
    return map;
  }, [parsedFilteredKeywords, negativeWordsData]);

  // Fast boolean check for red highlighting
  const keywordNegativeMap = useMemo(() => {
    const map = new Map<string, boolean>();
    keywordNegativeMatchesMap.forEach((matches, id) => {
      if (matches.length > 0) map.set(id, true);
    });
    return map;
  }, [keywordNegativeMatchesMap]);

  // Hover handlers for Google Intent Preview [?] button
  const handleKeywordMouseEnter = useCallback((e: React.MouseEvent, queryText: string) => {
    if (!visibleColumns.serpIntent || editingKeywordId) return;
    if (closePreviewTimeoutRef.current) {
      clearTimeout(closePreviewTimeoutRef.current);
      closePreviewTimeoutRef.current = null;
    }
    const rect = e.currentTarget.getBoundingClientRect();

    if (hoveredKeywordPreview && hoveredKeywordPreview.query !== queryText) {
      setHoveredKeywordPreview({ query: queryText, anchorRect: rect });
      return;
    }

    hoverPreviewTimeoutRef.current = setTimeout(() => {
      setHoveredKeywordPreview({ query: queryText, anchorRect: rect });
    }, 120);
  }, [visibleColumns.serpIntent, editingKeywordId, hoveredKeywordPreview]);

  const handleKeywordMouseLeave = useCallback(() => {
    if (hoverPreviewTimeoutRef.current) {
      clearTimeout(hoverPreviewTimeoutRef.current);
      hoverPreviewTimeoutRef.current = null;
    }
    if (closePreviewTimeoutRef.current) clearTimeout(closePreviewTimeoutRef.current);
    closePreviewTimeoutRef.current = setTimeout(() => {
      setHoveredKeywordPreview(null);
    }, 120);
  }, []);

  const handlePopupMouseEnter = useCallback(() => {
    if (closePreviewTimeoutRef.current) {
      clearTimeout(closePreviewTimeoutRef.current);
      closePreviewTimeoutRef.current = null;
    }
  }, []);

  const handlePopupMouseLeave = useCallback(() => {
    if (closePreviewTimeoutRef.current) clearTimeout(closePreviewTimeoutRef.current);
    closePreviewTimeoutRef.current = setTimeout(() => {
      setHoveredKeywordPreview(null);
    }, 160);
  }, []);

  const selectionAnchorGroupIdRef = useRef<string | null>(null);

  const handleJumpToOtherGroup = useCallback((gid: string) => {
    setSelectedGroupIds([gid]);
    selectionAnchorGroupIdRef.current = gid;
    setSelection(new Set());
    setRevealGroupRequest({ groupId: gid, token: Date.now() + Math.random() });
  }, []);

  // Group selection (supports single click, Ctrl-click toggle, and Shift-click range selection)
  const handleSelectGroup = useCallback((groupId: string, isShift: boolean, isCtrl: boolean, filteredVisibleIds?: string[]) => {
    if (!currentProject) return;

    // Special case: clicking trash group selects only trash
    if (trashGroup && groupId === trashGroup.id) {
      setSelectedGroupIds([trashGroup.id]);
      selectionAnchorGroupIdRef.current = trashGroup.id;
      setSelection(new Set());
      return;
    }

    if (isShift) {
      // When group filter is active, select ONLY groups visible in the filtered tree between anchor and target
      if (filteredVisibleIds && filteredVisibleIds.length > 0) {
        const visibleSet = new Set(filteredVisibleIds);
        let anchorId = selectionAnchorGroupIdRef.current;
        if (!anchorId || !visibleSet.has(anchorId) || (trashGroup && anchorId === trashGroup.id)) {
          anchorId = selectedGroupIds.find(id => visibleSet.has(id)) || groupId;
          selectionAnchorGroupIdRef.current = anchorId;
        }

        const anchorIdx = filteredVisibleIds.indexOf(anchorId);
        const targetIdx = filteredVisibleIds.indexOf(groupId);

        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          const finalSelectedIds = filteredVisibleIds.slice(start, end + 1);
          setSelectedGroupIds(finalSelectedIds.length > 0 ? finalSelectedIds : [groupId]);
        } else {
          setSelectedGroupIds([groupId]);
          selectionAnchorGroupIdRef.current = groupId;
        }
        setSelection(new Set());
        return;
      }

      // Build preorder depth-first traversal of all project groups (excluding trash)
      const parentToChildren = new Map<string | undefined, Group[]>();
      for (const g of currentProject.groups) {
        if (g.name === 'Корзина') continue;
        const pid = g.parentId;
        let list = parentToChildren.get(pid);
        if (!list) {
          list = [];
          parentToChildren.set(pid, list);
        }
        list.push(g);
      }

      const orderedGroups: Group[] = [];
      const traverse = (pid?: string) => {
        const children = parentToChildren.get(pid) || [];
        for (const child of children) {
          orderedGroups.push(child);
          traverse(child.id);
        }
      };
      traverse(undefined);

      // Handle any groups whose parentId does not exist in parentToChildren (orphaned groups)
      const visitedIds = new Set(orderedGroups.map(g => g.id));
      for (const g of currentProject.groups) {
        if (g.name !== 'Корзина' && !visitedIds.has(g.id)) {
          orderedGroups.push(g);
          traverse(g.id);
        }
      }

      const orderedIds = orderedGroups.map(g => g.id);

      // Determine anchor group (the starting point of Shift selection)
      let anchorId = selectionAnchorGroupIdRef.current;
      if (!anchorId || !orderedIds.includes(anchorId) || (trashGroup && anchorId === trashGroup.id)) {
        anchorId = selectedGroupIds[0] || groupId;
      }

      const anchorIdx = orderedIds.indexOf(anchorId);
      const targetIdx = orderedIds.indexOf(groupId);

      if (anchorIdx !== -1 && targetIdx !== -1) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);

        // Range slice of groups between start and end
        const rangeSlice = orderedGroups.slice(start, end + 1);
        const rangeIdSet = new Set<string>(rangeSlice.map(g => g.id));

        // Helper to collect all descendant IDs of a group (ensuring all nested subgroups are included)
        const addAllDescendants = (rootId: string) => {
          const children = parentToChildren.get(rootId) || [];
          for (const c of children) {
            rangeIdSet.add(c.id);
            addAllDescendants(c.id);
          }
        };

        // Ensure all subgroups of both boundary groups are included
        const endGroup = orderedGroups[end];
        if (endGroup) addAllDescendants(endGroup.id);
        const startGroup = orderedGroups[start];
        if (startGroup) addAllDescendants(startGroup.id);

        // Keep groups in hierarchical tree order
        const finalSelectedIds = orderedIds.filter(id => rangeIdSet.has(id));
        setSelectedGroupIds(finalSelectedIds.length > 0 ? finalSelectedIds : [groupId]);
      } else {
        setSelectedGroupIds([groupId]);
        selectionAnchorGroupIdRef.current = groupId;
      }
    } else if (isCtrl) {
      setSelectedGroupIds(prev => {
        const clean = trashGroup ? prev.filter(id => id !== trashGroup.id) : prev;
        if (clean.includes(groupId)) {
          const next = clean.filter(id => id !== groupId);
          return next.length > 0 ? next : [groupId];
        } else {
          return [...clean, groupId];
        }
      });
      selectionAnchorGroupIdRef.current = groupId;
    } else {
      setSelectedGroupIds([groupId]);
      selectionAnchorGroupIdRef.current = groupId;
    }

    setSelection(new Set());
  }, [currentProject, trashGroup, selectedGroupIds]);

  const handleOpenBatchReplaceGroupsModal = useCallback(() => {
    setIsGroupReplaceModalOpen(true);
  }, []);

  const handleOpenDeduplicateModalCallback = useCallback((ids: string[]) => {
    setDeduplicateTargetGroupIds(ids);
    setIsDeduplicateModalOpen(true);
  }, []);

  // Helper to sanitize group name and preserve ' / '
  const sanitizeGroupName = (name: string): string => {
    if (name.endsWith(' / ') || name.endsWith(' /')) {
      return name.trimEnd() + ' ';
    }
    return name.trim();
  };

  // Create Group
  const handleCreateGroup = useCallback((parentId?: string): string => {
    let defaultName = 'Новая группа';
    if (parentId && currentProject) {
      const parent = currentProject.groups.find(g => g.id === parentId);
      if (parent) {
        defaultName = `${parent.name} / `;
      } else {
        defaultName = 'Новая подгруппа';
      }
    }
    const newGroup: Group = {
      id: Math.random().toString(36).substr(2, 9),
      name: defaultName,
      parentId,
      enabled: true
    };
    updateProject(p => {
      const nextGroups = [...p.groups];
      if (parentId) {
        const parentIdx = nextGroups.findIndex(g => g.id === parentId);
        if (parentIdx !== -1) {
          let insertIdx = parentIdx + 1;
          while (insertIdx < nextGroups.length) {
            const g = nextGroups[insertIdx];
            let isDesc = false;
            let cur: Group | undefined = g;
            while (cur?.parentId) {
              if (cur.parentId === parentId) {
                isDesc = true;
                break;
              }
              cur = nextGroups.find(x => x.id === cur!.parentId);
            }
            if (isDesc) insertIdx++;
            else break;
          }
          nextGroups.splice(insertIdx, 0, newGroup);
          return { ...p, groups: nextGroups };
        }
      }
      const trashIdx = nextGroups.findIndex(g => g.name === 'Корзина');
      if (trashIdx !== -1) {
        nextGroups.splice(trashIdx, 0, newGroup);
      } else {
        nextGroups.push(newGroup);
      }
      return { ...p, groups: nextGroups };
    });
    setSelectedGroupIds([newGroup.id]);
    setSelection(new Set());
    showToast(`Создана ${parentId ? 'подгруппа' : 'группа'} «${newGroup.name}»`, 'success');
    return newGroup.id;
  }, [currentProject, updateProject, showToast]);

  // Rename Group
  const handleRenameGroup = useCallback((group: Group, newName: string) => {
    const finalName = sanitizeGroupName(newName);
    if (!finalName || finalName === group.name) return;
    updateProject(p => ({
      ...p,
      groups: p.groups.map(g => g.id === group.id ? { ...g, name: finalName } : g)
    }));
    showToast(`Группа переименована в «${finalName}»`, 'success');
  }, [updateProject, showToast]);

  // Delete Group (and all its subgroups, moving all their keywords to trash)
  const handleDeleteGroup = useCallback((groupId: string) => {
    if (!currentProject || !trashGroup) return;
    const target = currentProject.groups.find(g => g.id === groupId);
    if (!target) return;

    askConfirm(
      "Удаление группы",
      `Переместить группу «${target.name}» (включая все подгруппы) и фразы в корзину?`,
      () => {
        const descendantIds = getAllDescendantIds(groupId, currentProject.groups);
        const allToDeleteIds = new Set<string>([groupId, ...descendantIds]);
        updateProject(p => ({
          ...p,
          groups: p.groups.filter(g => !allToDeleteIds.has(g.id)),
          keywords: p.keywords.map(k => allToDeleteIds.has(k.groupId) ? { ...k, groupId: trashGroup.id, status: 'trash' } : k)
        }));
        setSelectedGroupIds([mainGroup?.id || currentProject.groups[0]?.id]);
        showToast(`Группа «${target.name}» удалена`, 'info');
      }
    );
  }, [currentProject, trashGroup, mainGroup, askConfirm, updateProject, showToast]);

  // Bulk delete all selected groups (and all their descendant subgroups), moving keywords to trash with confirmation
  const handleBulkDeleteGroups = useCallback(() => {
    if (!currentProject || !trashGroup || selectedGroupIds.length === 0) return;

    const deletableGroups = selectedGroupIds
      .map(id => groupMap.get(id))
      .filter((g): g is Group => Boolean(g && g.name !== DEFAULT_GROUP_NAME && g.name !== TRASH_GROUP_NAME));

    if (deletableGroups.length === 0) return;

    // Fast O(G) BFS collection of selected groups + all their descendant subgroups
    const childrenMap = new Map<string, string[]>();
    for (const g of currentProject.groups) {
      if (!g.parentId) continue;
      let list = childrenMap.get(g.parentId);
      if (!list) {
        list = [];
        childrenMap.set(g.parentId, list);
      }
      list.push(g.id);
    }

    const allToDeleteIds = new Set<string>();
    const queue: string[] = [];
    for (const g of deletableGroups) {
      if (!allToDeleteIds.has(g.id)) {
        allToDeleteIds.add(g.id);
        queue.push(g.id);
      }
    }
    let qIdx = 0;
    while (qIdx < queue.length) {
      const currId = queue[qIdx++];
      const kids = childrenMap.get(currId);
      if (kids) {
        for (const kidId of kids) {
          if (!allToDeleteIds.has(kidId)) {
            allToDeleteIds.add(kidId);
            queue.push(kidId);
          }
        }
      }
    }

    let affectedKeywordsCount = 0;
    for (let i = 0; i < currentProject.keywords.length; i++) {
      const k = currentProject.keywords[i];
      if (!k.isNegative && k.groupId && allToDeleteIds.has(k.groupId)) {
        affectedKeywordsCount++;
      }
    }

    const extraSubgroupsCount = Math.max(0, allToDeleteIds.size - deletableGroups.length);
    const title = deletableGroups.length === 1 ? 'Удаление группы' : 'Удаление выделенных групп';
    const message =
      deletableGroups.length === 1
        ? `Переместить группу «${deletableGroups[0].name}»${extraSubgroupsCount > 0 ? ` (включая подгруппы: ${extraSubgroupsCount})` : ''} и её фразы (${affectedKeywordsCount.toLocaleString()} шт.) в корзину?`
        : `Удалить выбранные группы (${deletableGroups.length.toLocaleString()} шт.${extraSubgroupsCount > 0 ? ` и ещё подгрупп: ${extraSubgroupsCount.toLocaleString()}` : ''}) и переместить их фразы (${affectedKeywordsCount.toLocaleString()} шт.) в корзину?`;

    askConfirm(title, message, () => {
      updateProject(p => ({
        ...p,
        groups: p.groups.filter(g => !allToDeleteIds.has(g.id)),
        keywords: p.keywords.map(k =>
          k.groupId && allToDeleteIds.has(k.groupId)
            ? { ...k, groupId: trashGroup.id, status: 'trash' }
            : k
        )
      }));

      const fallbackGroup =
        (mainGroup && !allToDeleteIds.has(mainGroup.id) ? mainGroup : undefined) ||
        currentProject.groups.find(g => !allToDeleteIds.has(g.id) && g.id !== trashGroup.id) ||
        trashGroup;
      setSelectedGroupIds(fallbackGroup ? [fallbackGroup.id] : []);
      setSelection(new Set());

      showToast(
        allToDeleteIds.size === 1
          ? `Группа «${deletableGroups[0].name}» удалена`
          : `Удалено групп: ${allToDeleteIds.size.toLocaleString()}`,
        'info'
      );
    });
  }, [currentProject, trashGroup, mainGroup, selectedGroupIds, groupMap, askConfirm, updateProject, showToast]);

  // Copy Group (with or without keywords, including all subgroups)
  const handleConfirmCopyGroup = useCallback((withKeywords: boolean) => {
    if (!copyingGroup || !currentProject) return;
    const targetGroup = copyingGroup;

    // Helper: collect all descendant subgroups
    const getAllDescendantGroups = (parentId: string, groups: Group[]): Group[] => {
      const result: Group[] = [];
      const findChildren = (pid: string) => {
        for (const g of groups) {
          if (g.parentId === pid) {
            result.push(g);
            findChildren(g.id);
          }
        }
      };
      findChildren(parentId);
      return result;
    };

    const subgroups = getAllDescendantGroups(targetGroup.id, currentProject.groups);

    // Keep identical name for the new root group (do not add "(копия)")
    const newRootName = targetGroup.name;

    // Map old group IDs to new unique IDs
    const idMap = new Map<string, string>();
    const newRootId = Math.random().toString(36).substr(2, 9);
    idMap.set(targetGroup.id, newRootId);
    for (const sub of subgroups) {
      idMap.set(sub.id, Math.random().toString(36).substr(2, 9));
    }

    // Create cloned groups with identical names
    const newRootGroup: Group = {
      id: newRootId,
      name: newRootName,
      parentId: targetGroup.parentId,
      enabled: true
    };

    const newSubgroups: Group[] = subgroups.map(sub => {
      const newParentId = sub.parentId ? idMap.get(sub.parentId) || sub.parentId : newRootId;
      return {
        id: idMap.get(sub.id)!,
        name: sub.name,
        parentId: newParentId,
        enabled: true
      };
    });

    const allNewGroups = [newRootGroup, ...newSubgroups];

    // Clone keywords if withKeywords is true
    const newKeywords: Keyword[] = [];
    if (withKeywords) {
      for (const kw of currentProject.keywords) {
        const newGid = idMap.get(kw.groupId);
        if (newGid) {
          newKeywords.push({
            ...kw,
            id: Math.random().toString(36).substr(2, 9),
            groupId: newGid
          });
        }
      }
    }

    // Insert new groups directly after original subtree in project.groups
    updateProject(p => {
      const originalSubtreeIds = new Set([targetGroup.id, ...subgroups.map(s => s.id)]);
      let lastIdx = -1;
      for (let i = 0; i < p.groups.length; i++) {
        if (originalSubtreeIds.has(p.groups[i].id)) {
          lastIdx = i;
        }
      }
      const insertIdx = lastIdx !== -1 ? lastIdx + 1 : p.groups.length;
      const nextGroups = [...p.groups];
      nextGroups.splice(insertIdx, 0, ...allNewGroups);

      return {
        ...p,
        groups: nextGroups,
        keywords: withKeywords ? [...p.keywords, ...newKeywords] : p.keywords
      };
    });

    setSelectedGroupIds([newRootGroup.id]);
    setSelection(new Set());
    setCopyingGroup(null);

    const descMsg = subgroups.length > 0 ? ` и ${subgroups.length} ${subgroups.length === 1 ? 'подгруппы' : 'подгрупп'}` : '';
    if (withKeywords) {
      showToast(`Скопирована группа «${newRootName}»${descMsg} вместе с фразами (${newKeywords.length.toLocaleString()} шт.)`, 'success');
    } else {
      showToast(`Скопирована структура группы «${newRootName}»${descMsg} (без фраз)`, 'success');
    }
  }, [copyingGroup, currentProject, updateProject, showToast]);

  // Batch replace in group names
  const handleConfirmBatchReplaceGroups = useCallback((find: string, replaceWith: string, matchCase: boolean) => {
    if (!currentProject || !find) return;
    const targetIds = new Set(selectedGroupIds);
    let updatedCount = 0;

    updateProject(p => {
      const nextGroups = p.groups.map(g => {
        if (!targetIds.has(g.id)) return g;
        if (g.name === 'Все фразы' || g.name === 'Корзина') return g;

        const nextName = applyGroupBatchReplace(g.name, find, replaceWith, matchCase);
        if (nextName && nextName !== g.name) {
          updatedCount++;
          return { ...g, name: nextName };
        }
        return g;
      });

      return {
        ...p,
        groups: nextGroups
      };
    });

    if (updatedCount > 0) {
      showToast(`Заменено в названиях ${updatedCount} ${updatedCount === 1 ? 'группы' : updatedCount < 5 ? 'групп' : 'групп'}`, 'success');
    } else {
      showToast('Совпадений в названиях групп не найдено', 'info');
    }
  }, [currentProject, selectedGroupIds, updateProject, showToast]);

  // Toggle Group Enabled (cascades to all descendant subgroups)
  const handleToggleGroupEnabled = useCallback((groupId: string) => {
    updateProject(p => {
      const target = p.groups.find(g => g.id === groupId);
      if (!target) return p;
      const nextState = target.enabled === false ? true : false;
      const descendantIds = getAllDescendantIds(groupId, p.groups);
      const affectedIds = new Set<string>([groupId, ...descendantIds]);

      return {
        ...p,
        groups: p.groups.map(g => affectedIds.has(g.id) ? { ...g, enabled: nextState } : g)
      };
    });
  }, [updateProject]);

  // Bulk toggle enabled / disabled state for selected groups (cascades to all descendant subgroups)
  const handleBulkToggleGroupsEnabled = useCallback(() => {
    if (!currentProject || selectedGroupIds.length === 0) return;
    const targetIds = new Set(selectedGroupIds);
    for (const gid of selectedGroupIds) {
      const descendants = getAllDescendantIds(gid, currentProject.groups);
      descendants.forEach(id => targetIds.add(id));
    }

    const selectedList = currentProject.groups.filter(g => targetIds.has(g.id));
    if (selectedList.length === 0) return;

    // If ANY selected group (or its subgroups) is disabled (or mixed), turn ALL of them ON.
    // If ALL selected groups and subgroups are already enabled, turn ALL of them OFF.
    const hasAnyDisabled = selectedList.some(g => g.enabled === false);
    const nextState = hasAnyDisabled;

    updateProject(p => ({
      ...p,
      groups: p.groups.map(g => {
        if (targetIds.has(g.id)) {
          return { ...g, enabled: nextState };
        }
        return g;
      })
    }));

    if (nextState) {
      showToast(`Включено групп: ${selectedList.length}`, 'success');
    } else {
      showToast(`Выключено групп: ${selectedList.length}`, 'info');
    }
  }, [currentProject, selectedGroupIds, updateProject, getAllDescendantIds, showToast]);

  // Move / Reorder Group (supports single ID or array of IDs)
  const handleMoveGroup = useCallback((draggedIdsInput: string | string[], targetId: string | null, position: 'before' | 'inside' | 'after' | 'root-end') => {
    const rawIds = Array.isArray(draggedIdsInput) ? draggedIdsInput : [draggedIdsInput];
    if (rawIds.length === 0) return;

    let movedRootsCount = 0;

    updateProject(p => {
      const groupById = new Map<string, Group>();
      p.groups.forEach(g => groupById.set(g.id, g));

      const candidateIds = new Set<string>();
      for (const id of rawIds) {
        const g = groupById.get(id);
        if (g && g.name !== 'Корзина' && g.name !== 'Все фразы') {
          candidateIds.add(id);
        }
      }
      if (candidateIds.size === 0) return p;

      // Filter out any selected group whose ancestor is also selected,
      // so moving parent+child together preserves parent-child nesting
      const movingRootIds = new Set<string>();
      for (const id of candidateIds) {
        let hasSelectedAncestor = false;
        let currParentId = groupById.get(id)?.parentId;
        const visited = new Set<string>([id]);
        while (currParentId) {
          if (visited.has(currParentId)) break;
          visited.add(currParentId);
          if (candidateIds.has(currParentId)) {
            hasSelectedAncestor = true;
            break;
          }
          currParentId = groupById.get(currParentId)?.parentId;
        }
        if (!hasSelectedAncestor) {
          movingRootIds.add(id);
        }
      }

      if (movingRootIds.size === 0) return p;

      // Collect all moving roots and all of their descendants
      const movingIds = new Set<string>();
      movingRootIds.forEach(rid => {
        movingIds.add(rid);
        const desc = getAllDescendantIds(rid, p.groups);
        desc.forEach(dId => movingIds.add(dId));
      });

      // Disallow moving inside/onto any of the moving groups or their descendants
      if (targetId && movingIds.has(targetId)) {
        return p;
      }

      let newParentId: string | undefined = undefined;
      if (position === 'inside' && targetId) {
        newParentId = targetId;
      } else if (targetId && (position === 'before' || position === 'after')) {
        const targetGroup = groupById.get(targetId);
        newParentId = targetGroup?.parentId;
      } else if (position === 'root-end') {
        newParentId = undefined;
      }

      movedRootsCount = movingRootIds.size;

      const movingSubtree = p.groups
        .filter(g => movingIds.has(g.id))
        .map(g => movingRootIds.has(g.id) ? { ...g, parentId: newParentId } : g);
      const remaining = p.groups.filter(g => !movingIds.has(g.id));

      if (position === 'before' && targetId) {
        const targetIdx = remaining.findIndex(g => g.id === targetId);
        const insertIdx = targetIdx !== -1 ? targetIdx : remaining.length;
        remaining.splice(insertIdx, 0, ...movingSubtree);
      } else if ((position === 'after' || position === 'inside') && targetId) {
        const targetDescendants = getAllDescendantIds(targetId, remaining);
        const targetBranchIds = new Set<string>([targetId, ...targetDescendants]);
        let lastIdx = -1;
        for (let i = 0; i < remaining.length; i++) {
          if (targetBranchIds.has(remaining[i].id)) {
            lastIdx = i;
          }
        }
        const insertIdx = lastIdx !== -1 ? lastIdx + 1 : remaining.length;
        remaining.splice(insertIdx, 0, ...movingSubtree);
      } else {
        // root-end or fallback: place before 'Корзина' if present, otherwise at end
        const trashIdx = remaining.findIndex(g => g.name === 'Корзина');
        if (trashIdx !== -1) {
          remaining.splice(trashIdx, 0, ...movingSubtree);
        } else {
          remaining.push(...movingSubtree);
        }
      }

      return { ...p, groups: remaining };
    });

    if (movedRootsCount > 1) {
      showToast(`Перемещено групп: ${movedRootsCount}`, 'success');
    } else if (movedRootsCount === 1) {
      showToast('Положение группы изменено', 'info');
    }
  }, [updateProject, showToast]);

  // Copy keywords from active group(s)
  const handleCopyCurrentGroupKeywords = useCallback(() => {
    if (parsedFilteredKeywords.length === 0) {
      showToast('Нет фраз для копирования', 'info');
      return;
    }
    const text = parsedFilteredKeywords.map(k => k.text).join('\n');
    navigator.clipboard.writeText(text);
    showToast(`Скопировано ${parsedFilteredKeywords.length.toLocaleString()} фраз в буфер обмена`, 'success');
  }, [parsedFilteredKeywords, showToast]);

  // Delete selected keywords to trash
  const handleDeleteSelectedKeywords = useCallback(() => {
    const curSelection = selectionRef.current;
    if (curSelection.size === 0 || !trashGroup) return;
    const count = curSelection.size;
    const snapshot = new Set(curSelection);
    updateProject(p => ({
      ...p,
      keywords: p.keywords.map(k => snapshot.has(k.id) ? { ...k, groupId: trashGroup.id, status: 'trash' } : k)
    }));
    setSelection(new Set());
    showToast(`Перемещено ${count} фраз в корзину`, 'success');
  }, [trashGroup, updateProject, showToast]);

  // Permanently delete selected keywords from trash
  const handlePermanentlyDeleteSelectedKeywords = useCallback(() => {
    const curSelection = selectionRef.current;
    if (!currentProject || curSelection.size === 0 || !trashGroup) return;
    const trashId = trashGroup.id;
    let targetCount = 0;
    const kws = currentProject.keywords;
    for (let i = 0; i < kws.length; i++) {
      const k = kws[i];
      if (!k.isNegative && k.groupId === trashId && curSelection.has(k.id)) {
        targetCount++;
      }
    }
    if (targetCount === 0) return;

    const selectedSnapshot = new Set(curSelection);
    askConfirm(
      'Полное удаление фраз',
      `Удалить выбранные фразы (${targetCount.toLocaleString()}) из корзины навсегда?`,
      () => {
        updateProject(p => ({
          ...p,
          keywords: p.keywords.filter(k => !(selectedSnapshot.has(k.id) && k.groupId === trashId && !k.isNegative))
        }));
        setSelection(new Set());
        showToast(`Полностью удалено ${targetCount.toLocaleString()} фраз`, 'success');
      }
    );
  }, [currentProject, trashGroup, askConfirm, updateProject, showToast]);

  // Move keywords to group
  const handleMoveKeywordsToGroup = useCallback((destGroupId: string) => {
    const curSelection = selectionRef.current;
    if (!currentProject || curSelection.size === 0) return;
    const destGroup = groupMap.get(destGroupId);
    if (!destGroup) return;
    if (destGroup.enabled === false || (destGroup as any).enabled === 'false') {
      showToast('Нельзя переместить в отключенную группу', 'error');
      return;
    }

    if (destGroupId === trashGroup?.id) {
      handleDeleteSelectedKeywords();
      return;
    }

    const movingKws: Keyword[] = [];
    let alreadyInDestCount = 0;
    const existingDestMap = new Map<string, Keyword>();
    const allKeywords = currentProject.keywords;

    for (let i = 0; i < allKeywords.length; i++) {
      const k = allKeywords[i];
      if (k.isNegative) continue;
      if (k.groupId === destGroupId) {
        const norm = normalizePhraseForMatch(k.text);
        if (!existingDestMap.has(norm)) existingDestMap.set(norm, k);
        if (curSelection.has(k.id)) alreadyInDestCount++;
      } else if (curSelection.has(k.id)) {
        movingKws.push(k);
      }
    }

    // If all selected phrases are already in the target group, notify user
    if (movingKws.length === 0) {
      if (alreadyInDestCount > 0) {
        showToast(`Все выбранные фразы (${alreadyInDestCount}) уже находятся в группе «${destGroup.name}»`, 'info');
        setSelection(new Set());
      }
      return;
    }

    const duplicatesToMerge: DuplicateMovePair[] = [];
    const uniqueToMove: Keyword[] = [];
    const movingIdsSet = new Set<string>();

    for (let i = 0; i < movingKws.length; i++) {
      const k = movingKws[i];
      const norm = normalizePhraseForMatch(k.text);
      const match = existingDestMap.get(norm);
      if (match) {
        duplicatesToMerge.push({ movingKeyword: k, existingKeyword: match });
      } else {
        uniqueToMove.push(k);
        movingIdsSet.add(k.id);
        existingDestMap.set(norm, k); // prevent intra-batch duplicate creation
      }
    }

    if (duplicatesToMerge.length === 0) {
      updateProject(p => ({
        ...p,
        keywords: p.keywords.map(k => movingIdsSet.has(k.id) ? { ...k, groupId: destGroupId, status: 'parsed' } : k)
      }));
      showToast(`Перемещено ${movingKws.length} фраз в группу «${destGroup.name}»`, 'success');
      setSelection(new Set());
      return;
    }

    setDuplicateMoveModal({
      isOpen: true,
      mode: 'move',
      targetGroupName: destGroup.name,
      targetGroupId: destGroupId,
      duplicatesToMerge,
      uniqueToMove
    });
  }, [currentProject, groupMap, trashGroup, handleDeleteSelectedKeywords, updateProject, showToast]);

  // Copy keywords to group
  const handleCopyKeywordsToGroup = useCallback((destGroupId: string) => {
    const curSelection = selectionRef.current;
    if (!currentProject || curSelection.size === 0) return;
    const destGroup = groupMap.get(destGroupId);
    if (!destGroup) return;
    if (destGroup.enabled === false || (destGroup as any).enabled === 'false') {
      showToast('Нельзя скопировать в отключенную группу', 'error');
      return;
    }

    const selectedKws = currentProject.keywords.filter(k => curSelection.has(k.id) && !k.isNegative);
    if (selectedKws.length === 0) return;

    const existingInDest = currentProject.keywords.filter(k => k.groupId === destGroupId && !k.isNegative);
    const existingDestMap = new Map<string, Keyword>();
    existingInDest.forEach(k => existingDestMap.set(normalizePhraseForMatch(k.text), k));

    const duplicatesToMerge: DuplicateMovePair[] = [];
    const uniqueToCopy: Keyword[] = [];

    selectedKws.forEach(k => {
      const norm = normalizePhraseForMatch(k.text);
      const match = existingDestMap.get(norm);
      if (match) {
        duplicatesToMerge.push({ movingKeyword: k, existingKeyword: match });
      } else {
        uniqueToCopy.push(k);
        existingDestMap.set(norm, k); // prevent intra-batch duplicate creation
      }
    });

    if (duplicatesToMerge.length === 0) {
      const newCloned: Keyword[] = uniqueToCopy.map(k => ({
        ...k,
        id: Math.random().toString(36).substr(2, 9),
        groupId: destGroupId,
        status: 'parsed'
      }));
      updateProject(p => ({ ...p, keywords: [...p.keywords, ...newCloned] }));
      showToast(`Скопировано ${uniqueToCopy.length} фраз в группу «${destGroup.name}»`, 'success');
      setSelection(new Set());
      return;
    }

    setDuplicateMoveModal({
      isOpen: true,
      mode: 'copy',
      targetGroupName: destGroup.name,
      targetGroupId: destGroupId,
      duplicatesToMerge,
      uniqueToMove: uniqueToCopy
    });
  }, [currentProject, groupMap, updateProject, showToast]);

  // Confirm Duplicate Move/Merge/Copy modal
  const handleConfirmMoveAndMerge = useCallback((payload: DuplicateMoveConfirmPayload) => {
    if (!duplicateMoveModal.isOpen) return;
    const { mode, targetGroupId, targetGroupName } = duplicateMoveModal;
    const { mergedPairs, keywordsToInsert, uniqueUpdates } = payload;

    const updatesMap = new Map<string, { frequency?: number; exactFrequency?: number }>();
    mergedPairs.forEach(d => {
      const prev = updatesMap.get(d.existingKeyword.id);
      const curFreq = prev?.frequency ?? d.existingKeyword.frequency;
      const curExact = prev?.exactFrequency ?? d.existingKeyword.exactFrequency;
      const bestFreq = Math.max(curFreq ?? 0, d.movingKeyword.frequency ?? 0);
      const bestExact = Math.max(curExact ?? 0, d.movingKeyword.exactFrequency ?? 0);
      updatesMap.set(d.existingKeyword.id, {
        frequency: bestFreq > 0 ? bestFreq : (curFreq ?? d.movingKeyword.frequency),
        exactFrequency: bestExact > 0 ? bestExact : (curExact ?? d.movingKeyword.exactFrequency)
      });
    });

    if (mode === 'copy') {
      const allToInsert = [
        ...uniqueUpdates.map(u => ({
          sourceKeyword: u.keyword,
          finalText: u.finalText,
          targetGroupId: u.targetGroupId || targetGroupId,
        })),
        ...keywordsToInsert.map(item => ({
          sourceKeyword: item.sourceKeyword,
          finalText: item.finalText,
          targetGroupId: item.targetGroupId || targetGroupId,
        })),
      ];
      const baseTs = Date.now().toString(36);
      const newCloned: Keyword[] = allToInsert.map((item, idx) => ({
        ...item.sourceKeyword,
        id: `${baseTs}_${idx}_${Math.random().toString(36).slice(2, 8)}`,
        text: item.finalText,
        groupId: item.targetGroupId,
        status: trashGroup && item.targetGroupId === trashGroup.id ? 'trash' : 'parsed',
      }));

      updateProject(p => ({
        ...p,
        keywords: [
          ...p.keywords.map(k => {
            const upd = updatesMap.get(k.id);
            return upd ? { ...k, frequency: upd.frequency, exactFrequency: upd.exactFrequency } : k;
          }),
          ...newCloned
        ]
      }));

      setSelection(new Set());
      setDuplicateMoveModal(prev => ({ ...prev, isOpen: false }));
      const parts: string[] = [];
      if (newCloned.length > 0) parts.push(`скопировано ${newCloned.length}`);
      if (mergedPairs.length > 0) parts.push(`объединено ${mergedPairs.length} дублей`);
      showToast(
        `${parts.length > 0 ? parts.join(', ') : 'Выполнено'} (${targetGroupName})`,
        'success'
      );
      return;
    }

    const removeIds = new Set(mergedPairs.map(d => d.movingKeyword.id));
    const moveTextMap = new Map<string, string>();
    uniqueUpdates.forEach(u => moveTextMap.set(u.keyword.id, u.finalText));
    keywordsToInsert.forEach(item => moveTextMap.set(item.sourceKeyword.id, item.finalText));

    updateProject(p => ({
      ...p,
      keywords: p.keywords
        .filter(k => !removeIds.has(k.id))
        .map(k => {
          const upd = updatesMap.get(k.id);
          if (upd) return { ...k, frequency: upd.frequency, exactFrequency: upd.exactFrequency };
          const movedText = moveTextMap.get(k.id);
          if (movedText !== undefined) {
            return { ...k, text: movedText, groupId: targetGroupId, status: 'parsed' };
          }
          return k;
        })
    }));

    setSelection(new Set());
    setDuplicateMoveModal(prev => ({ ...prev, isOpen: false }));
    showToast(
      `Перенесено ${moveTextMap.size} фраз, объединено ${mergedPairs.length} дубликатов в «${targetGroupName}»`,
      'success'
    );
  }, [duplicateMoveModal, trashGroup, updateProject, showToast]);

  // Step 1 of Mass Copy Option 1: Collect collisions across all selected target groups and open DuplicateMoveModal if duplicates exist
  const handleMassCopyToGroups = useCallback((targetGroupIds: string[]) => {
    const curSelection = selectionRef.current;
    if (!currentProject || curSelection.size === 0 || targetGroupIds.length === 0) return;

    const selectedKws = currentProject.keywords.filter(k => curSelection.has(k.id) && !k.isNegative);
    if (selectedKws.length === 0) return;

    const validTargetIds = targetGroupIds.filter(gid => {
      const destGroup = groupMap.get(gid);
      return destGroup && destGroup.enabled !== false && (destGroup as any).enabled !== 'false';
    });
    if (validTargetIds.length === 0) return;

    const targetGroupSet = new Set(validTargetIds);
    const existingByGroup = new Map<string, Map<string, Keyword>>();
    for (const k of currentProject.keywords) {
      if (k.isNegative || !k.groupId || !targetGroupSet.has(k.groupId)) continue;
      const norm = normalizePhraseForMatch(k.text);
      let gMap = existingByGroup.get(k.groupId);
      if (!gMap) {
        gMap = new Map<string, Keyword>();
        existingByGroup.set(k.groupId, gMap);
      }
      if (!gMap.has(norm)) gMap.set(norm, k);
    }

    const duplicatesToMerge: DuplicateMovePair[] = [];
    const uniqueEntries: DuplicateUniqueItem[] = [];

    validTargetIds.forEach((gid) => {
      const destGroup = groupMap.get(gid);
      if (!destGroup) return;

      let destMap = existingByGroup.get(gid);
      if (!destMap) {
        destMap = new Map<string, Keyword>();
        existingByGroup.set(gid, destMap);
      }

      selectedKws.forEach((srcKw, kIdx) => {
        const norm = normalizePhraseForMatch(srcKw.text);
        const existingMatch = destMap!.get(norm);
        const entryId = `${gid}:::${srcKw.id}:::${kIdx}`;

        if (existingMatch) {
          duplicatesToMerge.push({
            entryId,
            movingKeyword: srcKw,
            existingKeyword: existingMatch,
            targetGroupId: gid,
            targetGroupName: destGroup.name,
          });
        } else {
          uniqueEntries.push({
            entryId,
            keyword: srcKw,
            targetGroupId: gid,
            targetGroupName: destGroup.name,
          });
          destMap!.set(norm, srcKw); // prevent intra-batch duplicate within same target group
        }
      });
    });

    if (duplicatesToMerge.length === 0) {
      const baseTs = Date.now().toString(36);
      const newCloned: Keyword[] = uniqueEntries.map((item, idx) => ({
        ...item.keyword,
        id: `${baseTs}_mc_${idx}_${Math.random().toString(36).slice(2, 8)}`,
        groupId: item.targetGroupId!,
        status: trashGroup && item.targetGroupId === trashGroup.id ? 'trash' : 'parsed',
      }));

      updateProject(p => ({
        ...p,
        keywords: [...p.keywords, ...newCloned],
      }));

      setSelection(new Set());
      showToast(
        `Скопировано ${newCloned.length} фраз в ${validTargetIds.length} групп`,
        'success'
      );
      return;
    }

    const targetLabel =
      validTargetIds.length === 1
        ? (groupMap.get(validTargetIds[0])?.name || 'Группа')
        : `${validTargetIds.length} групп`;

    setDuplicateMoveModal({
      isOpen: true,
      mode: 'copy',
      targetGroupName: targetLabel,
      targetGroupId: validTargetIds[0],
      targetGroupIds: validTargetIds,
      duplicatesToMerge,
      uniqueToMove: [],
      uniqueEntries,
      defaultUncheckedDuplicates: false,
      showTargetGroupBadges: validTargetIds.length > 1,
    });
  }, [currentProject, groupMap, trashGroup, updateProject, showToast]);

  // Mass Copy Option 2: Duplicate selected keywords inside their own source groups with Find & Replace modal
  const handleDuplicateInSourceGroups = useCallback(() => {
    const curSelection = selectionRef.current;
    if (!currentProject || curSelection.size === 0) return;

    const selectedKws = currentProject.keywords.filter(k => curSelection.has(k.id) && !k.isNegative && k.groupId);
    if (selectedKws.length === 0) return;

    const sourceGroupIds = Array.from(new Set(selectedKws.map(k => k.groupId)));
    const duplicatesToMerge: DuplicateMovePair[] = selectedKws.map((k, idx) => ({
      entryId: `dup_src:::${k.groupId}:::${k.id}:::${idx}`,
      movingKeyword: k,
      existingKeyword: k,
      targetGroupId: k.groupId,
      targetGroupName: groupMap.get(k.groupId)?.name || 'Группа',
    }));

    const targetLabel =
      sourceGroupIds.length === 1
        ? (groupMap.get(sourceGroupIds[0])?.name || 'Исходная группа')
        : `Исходные группы (${sourceGroupIds.length})`;

    setDuplicateMoveModal({
      isOpen: true,
      mode: 'copy',
      targetGroupName: targetLabel,
      targetGroupId: sourceGroupIds[0] || '',
      targetGroupIds: sourceGroupIds,
      duplicatesToMerge,
      uniqueToMove: [],
      uniqueEntries: [],
      defaultUncheckedDuplicates: true,
      showTargetGroupBadges: sourceGroupIds.length > 1,
    });
  }, [currentProject, groupMap]);

  // Confirm Deduplicate modal (exact duplicates in group)
  const handleConfirmRemoveDuplicates = useCallback((duplicateIds: string[], stats: { totalDuplicates: number; uniquePhrasesAffected: number }) => {
    if (!currentProject || duplicateIds.length === 0) return;
    const dupSet = new Set(duplicateIds);
    updateProject(p => ({
      ...p,
      keywords: p.keywords.filter(k => !dupSet.has(k.id))
    }));
    setSelection(prev => {
      const next = new Set(prev);
      duplicateIds.forEach(id => next.delete(id));
      return next;
    });
    showToast(`Удалено ${stats.totalDuplicates.toLocaleString()} дубликатов (уникальных фраз: ${stats.uniquePhrasesAffected.toLocaleString()})`, 'success');
  }, [currentProject, updateProject, showToast]);

  // Batch Replace (Ctrl+H / Toolbar button)
  const handleBatchReplace = useCallback((find: string, replaceWith: string, matchCase: boolean, targetIds?: Set<string>) => {
    if (!currentProject || !find) return;
    const activeTargets = targetIds ?? selectionRef.current;
    if (activeTargets.size === 0) return;
    let count = 0;
    updateProject(p => {
      const updatedKeywords = p.keywords.map(k => {
        if (!activeTargets.has(k.id)) return k;
        const newText = applyBatchReplace(k.text, find, replaceWith, matchCase)
          .replace(/\s{2,}/g, ' ')
          .trim();
        if (newText && newText !== k.text) {
          count++;
          return { ...k, text: newText };
        }
        return k;
      });
      return { ...p, keywords: updatedKeywords };
    });
    showToast(`Замена выполнена: изменено ${count} фраз`, 'success');
  }, [currentProject, updateProject, showToast]);

  // Append word/text to start or end of selected phrases
  const handleConfirmAppendWords = useCallback((position: AppendPosition, textToAdd: string) => {
    if (!currentProject || !textToAdd || textToAdd.trim().length === 0) return;
    const activeTargets = selectionRef.current;
    if (activeTargets.size === 0) return;
    let changedCount = 0;
    for (let i = 0; i < currentProject.keywords.length; i++) {
      const k = currentProject.keywords[i];
      if (!activeTargets.has(k.id)) continue;
      const newText = applyAppendToPhrase(k.text, position, textToAdd);
      if (newText && newText !== k.text) changedCount++;
    }
    if (changedCount === 0) return;
    updateProject(p => ({
      ...p,
      keywords: p.keywords.map(k => {
        if (!activeTargets.has(k.id)) return k;
        const newText = applyAppendToPhrase(k.text, position, textToAdd);
        return newText && newText !== k.text ? { ...k, text: newText } : k;
      })
    }));
    showToast(
      `Дописано ${position === 'start' ? 'в начало' : 'в конец'} для ${changedCount.toLocaleString()} фраз`,
      'success'
    );
  }, [currentProject, updateProject, showToast]);

  // Word Order Editor apply (updates phrases in place within their existing groups)
  const handleApplyWordOrder = useCallback((updates: Map<string, string>) => {
    if (!currentProject || updates.size === 0) return;
    let changedCount = 0;
    updateProject(p => {
      const updatedKeywords = p.keywords.map(k => {
        const nextText = updates.get(k.id);
        if (nextText !== undefined && nextText !== k.text) {
          changedCount++;
          return { ...k, text: nextText };
        }
        return k;
      });
      return { ...p, keywords: updatedKeywords };
    });
    showToast(`Порядок слов изменён в ${changedCount.toLocaleString()} фр.`, 'success');
  }, [currentProject, updateProject, showToast]);

  // Bulk Add text / file
  const handleBulkAddText = useCallback(async (text: string) => {
    const rawLines = text.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
    if (rawLines.length === 0) return;

    const targetGroupId = (selectedGroupIds[0] === trashGroup?.id ? mainGroup?.id : (selectedGroupIds[0] || mainGroup?.id)) || '';
    const targetGroup = groupMap.get(targetGroupId);
    const targetGroupName = targetGroup?.name || 'Общая';

    const existingInGroup = (currentProject?.keywords || []).filter(k => k.groupId === targetGroupId && !k.isNegative);
    const existingTexts = new Set(existingInGroup.map(k => k.text.trim().toLowerCase()));

    const duplicates: { text: string; frequency?: number }[] = [];
    const uniques: string[] = [];
    const seenNew = new Set<string>();

    rawLines.forEach(line => {
      const lower = line.toLowerCase();
      if (seenNew.has(lower)) return;
      seenNew.add(lower);

      if (existingTexts.has(lower)) {
        duplicates.push({ text: line });
      } else {
        uniques.push(line);
      }
    });

    if (duplicates.length > 0) {
      setDuplicateAddModal({
        isOpen: true,
        targetGroupName,
        targetGroupId,
        duplicates,
        uniques
      });
      setShowBulkAdd(false);
      return;
    }

    const newKeywords: Keyword[] = uniques.map(item => ({
      id: Math.random().toString(36).substr(2, 9),
      text: item,
      status: 'parsed',
      groupId: targetGroupId,
      createdAt: Date.now()
    }));

    updateProject(p => ({
      ...p,
      keywords: [...p.keywords, ...newKeywords]
    }));
    showToast(`Добавлено ${newKeywords.length.toLocaleString()} фраз в группу «${targetGroupName}»`, 'success');
    setShowBulkAdd(false);
  }, [selectedGroupIds, trashGroup, mainGroup, groupMap, currentProject?.keywords, updateProject, showToast]);

  const handleBulkAddFile = useCallback(async (file: File) => {
    const text = await file.text();
    await handleBulkAddText(text);
  }, [handleBulkAddText]);

  const handleConfirmAddWithoutDuplicates = useCallback(() => {
    const { targetGroupId, targetGroupName, uniques } = duplicateAddModal;
    if (uniques.length === 0) {
      setDuplicateAddModal(prev => ({ ...prev, isOpen: false }));
      return;
    }
    const newKeywords: Keyword[] = uniques.map(item => ({
      id: Math.random().toString(36).substr(2, 9),
      text: item,
      status: 'parsed',
      groupId: targetGroupId,
      createdAt: Date.now()
    }));

    updateProject(p => ({ ...p, keywords: [...p.keywords, ...newKeywords] }));
    showToast(`Добавлено ${newKeywords.length.toLocaleString()} уникальных фраз в группу «${targetGroupName}»`, 'success');
    setDuplicateAddModal(prev => ({ ...prev, isOpen: false }));
  }, [duplicateAddModal, updateProject, showToast]);

  // Step 1: Open pre-parse configuration modal when user clicks "Сбор частотностей"
  const handleCollectFrequencies = useCallback(() => {
    if (!currentProject) return;

    if (configuredWordstatAccounts.length === 0) {
      showToast('Нет Wordstat API ключей. Добавьте хотя бы один аккаунт в настройках.', 'error');
      setIsWordstatModalOpen(true);
      return;
    }

    const curSelection = selectionRef.current;
    const targetList = curSelection.size > 0
      ? parsedFilteredKeywords.filter(k => curSelection.has(k.id))
      : parsedFilteredKeywords;

    if (targetList.length === 0) {
      showToast('Нет фраз для сбора частотностей', 'info');
      return;
    }

    setWordstatHourlyUsage(getSavedWordstatHourlyUsage());
    setIsWordstatParseModalOpen(true);
  }, [currentProject, configuredWordstatAccounts.length, parsedFilteredKeywords, showToast]);

  const handleUpdateWordstatAccountsLive = useCallback((updated: WordstatAccount[]) => {
    setWordstatAccounts(updated);
    saveWordstatAccounts(updated);
  }, []);

  // Step 2: Execute Wordstat Frequency Collection with multi-account key rotation & per-account hourly limits
  const handleStartFrequencyCollection = useCallback(async () => {
    if (!currentProject) return;
    setIsWordstatParseModalOpen(false);

    const rawActivePool = getActiveWordstatAccounts(wordstatAccounts);
    const accountsPool = [
      ...rawActivePool.filter(acc => !acc.lastError),
      ...rawActivePool.filter(acc => Boolean(acc.lastError)),
    ].map(acc => ({ ...acc }));

    if (accountsPool.length === 0) {
      showToast('Нет активных Wordstat API ключей. Включите хотя бы один аккаунт.', 'error');
      setIsWordstatParseModalOpen(true);
      return;
    }

    let isBroadEnabled = visibleColumns.frequency;
    let isExactEnabled = visibleColumns.exactFrequency;
    if (!isBroadEnabled && !isExactEnabled) {
      setVisibleColumns(prev => {
        const next = { ...prev, frequency: true };
        localStorage.setItem(VISIBLE_COLUMNS_KEY, JSON.stringify(next));
        return next;
      });
      isBroadEnabled = true;
    }

    const curSelection = selectionRef.current;
    const targetList = curSelection.size > 0
      ? parsedFilteredKeywords.filter(k => curSelection.has(k.id))
      : parsedFilteredKeywords;

    if (targetList.length === 0) {
      showToast('Нет фраз для сбора частотностей', 'info');
      return;
    }

    let liveUsage = getSavedWordstatHourlyUsage();
    let currentHourKey = getLocalHourKey();
    const failedAccountIds = new Set<string>();
    const failedAccountDetails = new Map<string, { name: string; error: string }>();

    const refreshHourIfNeeded = () => {
      const now = new Date();
      const nowHour = getLocalHourKey(now);
      if (nowHour !== currentHourKey) {
        currentHourKey = nowHour;
        liveUsage = getSavedWordstatHourlyUsage(now);
        setWordstatHourlyUsage(liveUsage);
      }
      return now;
    };

    const getRemainingForAccount = (acc: WordstatAccount, now = new Date()): number =>
      getAccountHourlyRemaining(acc, liveUsage, now);

    const formatQuotaLabel = (acc: WordstatAccount, now = new Date()): string => {
      if (!acc.hourlyLimitEnabled) return '∞';
      const rem = getRemainingForAccount(acc, now);
      const lim = normalizeHourlyLimit(acc.hourlyLimit);
      return `ост. ${rem}/${lim}`;
    };

    const findNextAvailableIdx = (startIdx: number, now = new Date()): number => {
      for (let offset = 0; offset < accountsPool.length; offset++) {
        const candidateIdx = (startIdx + offset) % accountsPool.length;
        const candidate = accountsPool[candidateIdx];
        if (!failedAccountIds.has(candidate.id) && getRemainingForAccount(candidate, now) > 0) {
          return candidateIdx;
        }
      }
      return -1;
    };

    const buildNoAccountsHaltedReport = (
      now: Date,
      lastAccName: string,
      phraseIdx: number,
      originalPhraseText: string,
      stepLabel: string,
      lastErrMsg?: string
    ): WordstatHaltedReport => {
      const hasFailed = failedAccountIds.size > 0;
      const hasQuotaExhausted = accountsPool.some(acc => !failedAccountIds.has(acc.id));
      const nextReset = getNextHourResetInfo(now);

      if (hasFailed && !hasQuotaExhausted) {
        const errorEntries = Array.from(failedAccountDetails.values());
        const summaryMsg =
          errorEntries.length === 1
            ? errorEntries[0].error
            : `Сбой API на всех активных аккаунтах (${failedAccountIds.size} шт.). Последняя ошибка: ${lastErrMsg || errorEntries[errorEntries.length - 1]?.error || 'Сбой API'}`;
        return {
          reason: 'error',
          title: 'Сбор остановлен: сбой API на всех ключах',
          message: `${summaryMsg} Проблемные ключи отмечены в списке настроек API.`,
          accountName:
            failedAccountIds.size > 1
              ? `Все активные (${accountsPool.length})`
              : lastAccName,
          stoppedPhraseIndex: phraseIdx,
          totalPhrases: targetList.length,
          stoppedPhraseText: originalPhraseText,
          stoppedStep: stepLabel,
          processedCount,
        };
      }

      if (hasFailed && hasQuotaExhausted) {
        return {
          reason: 'quota_exhausted',
          title: 'Нет доступных API-ключей для продолжения',
          message: `Часть ключей (${accountsPool.length - failedAccountIds.size} шт.) исчерпала часовую квоту, а на остальных (${failedAccountIds.size} шт.) произошёл сбой API.${lastErrMsg ? ` Последний сбой: ${lastErrMsg}` : ''}`,
          accountName: lastAccName || 'Все аккаунты',
          stoppedPhraseIndex: phraseIdx,
          totalPhrases: targetList.length,
          stoppedPhraseText: originalPhraseText,
          stoppedStep: stepLabel,
          processedCount,
          nextResetLabel: `${nextReset.resetTimeLabel} (через ${nextReset.minutesLeft} мин.)`,
        };
      }

      return {
        reason: 'quota_exhausted',
        title: 'Закончились лимиты на всех API-ключах',
        message: `Все активные ключи (${accountsPool.length} шт.) исчерпали лимит запросов на этот час.`,
        accountName: lastAccName || 'Все аккаунты',
        stoppedPhraseIndex: phraseIdx,
        totalPhrases: targetList.length,
        stoppedPhraseText: originalPhraseText,
        stoppedStep: stepLabel,
        processedCount,
        nextResetLabel: `${nextReset.resetTimeLabel} (через ${nextReset.minutesLeft} мин.)`,
      };
    };

    const initialNow = new Date();
    setWordstatHourlyUsage(liveUsage);
    let processedCount = 0;
    let currentAccIdx = findNextAvailableIdx(0, initialNow);
    if (currentAccIdx === -1) {
      const nextReset = getNextHourResetInfo(initialNow);
      const firstPhrase = targetList[0];
      const halted: WordstatHaltedReport = {
        reason: 'quota_exhausted',
        title: 'Закончились лимиты на всех API-ключах',
        message: 'Все включённые аккаунты исчерпали установленный лимит запросов на этот час.',
        accountName: accountsPool.map(a => a.name).join(', '),
        stoppedPhraseIndex: 0,
        totalPhrases: targetList.length,
        stoppedPhraseText: firstPhrase?.text || '',
        stoppedStep: isBroadEnabled ? 'Общая частотность' : 'Точная частотность',
        processedCount: 0,
        nextResetLabel: `${nextReset.resetTimeLabel} (через ${nextReset.minutesLeft} мин.)`,
      };
      setFrequencyProgress({
        total: targetList.length,
        index: 0,
        text: firstPhrase?.text || '',
        step: halted.stoppedStep,
        percent: 0,
        error: halted.message,
        haltedReport: halted,
      });
      showToast(`Лимиты исчерпаны. Сброс в ${nextReset.resetTimeLabel}`, 'error');
      return;
    }

    const isBoth = isBroadEnabled && isExactEnabled;
    stopCollectingRef.current = false;
    const initialAcc = accountsPool[currentAccIdx];
    setFrequencyProgress({
      total: targetList.length,
      index: 0,
      text: targetList[0]?.text || '',
      step: isBoth ? 'Запрос 1/2: общая частотность' : 'Запрос частотности',
      percent: 0,
      error: null,
      activeAccountName: initialAcc.name,
      activeAccountPosition: `${currentAccIdx + 1} / ${accountsPool.length}`,
      activeAccountQuotaLabel: formatQuotaLabel(initialAcc, initialNow),
      haltedReport: null,
    });
    setIsCollectingFrequencies(true);

    let haltedReportResult: WordstatHaltedReport | null = null;

    const executeWithKeyRotation = async (
      queryPhrase: string,
      stepLabel: string,
      phraseIdx: number,
      originalPhraseText: string,
      percentVal: number
    ): Promise<{ ok: boolean; totalCount: number; cancelled?: boolean; halted?: WordstatHaltedReport }> => {
      while (!stopCollectingRef.current) {
        const now = refreshHourIfNeeded();
        const prevAcc = accountsPool[currentAccIdx];
        const availIdx = findNextAvailableIdx(currentAccIdx, now);

        if (availIdx === -1) {
          return {
            ok: false,
            totalCount: 0,
            halted: buildNoAccountsHaltedReport(
              now,
              prevAcc?.name || 'Все аккаунты',
              phraseIdx,
              originalPhraseText,
              stepLabel
            ),
          };
        }

        if (availIdx !== currentAccIdx && prevAcc && !failedAccountIds.has(prevAcc.id)) {
          const nextAcc = accountsPool[availIdx];
          showToast(
            `Лимит ключа «${prevAcc.name}» исчерпан — переключено на «${nextAcc.name}»`,
            'info'
          );
        }

        currentAccIdx = availIdx;
        const activeAcc = accountsPool[availIdx];

        setFrequencyProgress({
          total: targetList.length,
          index: phraseIdx,
          text: originalPhraseText,
          step: stepLabel,
          percent: percentVal,
          error: null,
          activeAccountName: activeAcc.name,
          activeAccountPosition: `${availIdx + 1} / ${accountsPool.length}`,
          activeAccountQuotaLabel: formatQuotaLabel(activeAcc, now),
          haltedReport: null,
        });

        try {
          const res = await fetchWordstatTopRequests(activeAcc, queryPhrase, selectedWordstatRegion);
          const afterNow = new Date();
          liveUsage = incrementWordstatAccountUsage(activeAcc.id, 1, afterNow);
          currentHourKey = getLocalHourKey(afterNow);
          setWordstatHourlyUsage(liveUsage);

          if (activeAcc.lastError) {
            activeAcc.lastError = undefined;
            activeAcc.lastErrorAt = undefined;
            setWordstatAccounts(prev => {
              const next = prev.map(acc =>
                acc.id === activeAcc.id
                  ? { ...acc, lastError: undefined, lastErrorAt: undefined }
                  : acc
              );
              saveWordstatAccounts(next);
              return next;
            });
          }

          return { ok: true, totalCount: res.totalCount };
        } catch (err: any) {
          if (stopCollectingRef.current) {
            return { ok: false, totalCount: 0, cancelled: true };
          }

          if (err instanceof WordstatQuotaError) {
            const errNow = new Date();
            liveUsage = markWordstatAccountExhausted(activeAcc.id, errNow);
            currentHourKey = getLocalHourKey(errNow);
            setWordstatHourlyUsage(liveUsage);

            const nextIdx = findNextAvailableIdx((availIdx + 1) % accountsPool.length, errNow);

            if (nextIdx !== -1) {
              const nextAcc = accountsPool[nextIdx];
              currentAccIdx = nextIdx;
              showToast(
                `Лимит ключа «${activeAcc.name}» исчерпан (429) — переключено на «${nextAcc.name}»`,
                'info'
              );
              setFrequencyProgress(prev => ({
                ...prev,
                step: `Лимит «${activeAcc.name}» исчерпан, переход на «${nextAcc.name}»...`,
                activeAccountName: nextAcc.name,
                activeAccountPosition: `${nextIdx + 1} / ${accountsPool.length}`,
                activeAccountQuotaLabel: formatQuotaLabel(nextAcc, errNow),
              }));
              continue;
            }

            return {
              ok: false,
              totalCount: 0,
              halted: buildNoAccountsHaltedReport(
                errNow,
                activeAcc.name,
                phraseIdx,
                originalPhraseText,
                stepLabel
              ),
            };
          }

          const errMessage =
            err instanceof WordstatAuthError
              ? 'Неверный API-ключ или нет прав доступа к каталогу (401).'
              : err?.message || 'Неизвестный сбой при обращении к Wordstat API.';

          const errNow = new Date();
          const errAt = errNow.getTime();
          failedAccountIds.add(activeAcc.id);
          failedAccountDetails.set(activeAcc.id, { name: activeAcc.name, error: errMessage });
          activeAcc.lastError = errMessage;
          activeAcc.lastErrorAt = errAt;

          setWordstatAccounts(prev => {
            const next = prev.map(acc =>
              acc.id === activeAcc.id
                ? { ...acc, lastError: errMessage, lastErrorAt: errAt }
                : acc
            );
            saveWordstatAccounts(next);
            return next;
          });

          const nextIdx = findNextAvailableIdx((availIdx + 1) % accountsPool.length, errNow);

          if (nextIdx !== -1) {
            const nextAcc = accountsPool[nextIdx];
            currentAccIdx = nextIdx;
            showToast(
              `Сбой API на «${activeAcc.name}» — переключено на «${nextAcc.name}»`,
              'info'
            );
            setFrequencyProgress(prev => ({
              ...prev,
              step: `Сбой «${activeAcc.name}», переход на «${nextAcc.name}»...`,
              activeAccountName: nextAcc.name,
              activeAccountPosition: `${nextIdx + 1} / ${accountsPool.length}`,
              activeAccountQuotaLabel: formatQuotaLabel(nextAcc, errNow),
            }));
            continue;
          }

          return {
            ok: false,
            totalCount: 0,
            halted: buildNoAccountsHaltedReport(
              errNow,
              activeAcc.name,
              phraseIdx,
              originalPhraseText,
              stepLabel,
              errMessage
            ),
          };
        }
      }
      return { ok: false, totalCount: 0, cancelled: true };
    };

    try {
      for (let i = 0; i < targetList.length; i++) {
        if (stopCollectingRef.current) break;
        const kw = targetList[i];
        const basePhrase = kw.text.trim().replace(/\s+/g, ' ');
        const unquotedPhrase = basePhrase.replace(/^["«]+|["»]+$/g, '').trim() || basePhrase;
        const exactQuery = `"${unquotedPhrase}"`;

        let fetchedBroad: number | undefined;
        let fetchedExact: number | undefined;

        if (isBroadEnabled) {
          const stepLabel = isBoth ? 'Запрос 1/2: общая частотность' : 'Запрос общей частотности';
          const res1 = await executeWithKeyRotation(
            basePhrase,
            stepLabel,
            i,
            kw.text,
            Math.round((i / targetList.length) * 100)
          );
          if (!res1.ok) {
            if (res1.halted) haltedReportResult = res1.halted;
            break;
          }
          fetchedBroad = res1.totalCount;
          if (stopCollectingRef.current && isExactEnabled) {
            updateProject(p => ({
              ...p,
              keywords: p.keywords.map(k =>
                k.id === kw.id ? { ...k, frequency: fetchedBroad } : k
              ),
            }));
            break;
          }
        }

        if (isExactEnabled) {
          const stepLabel = isBoth ? 'Запрос 2/2: точная частотность' : 'Запрос точной частотности';
          const res2 = await executeWithKeyRotation(
            exactQuery,
            stepLabel,
            i,
            kw.text,
            Math.round(((isBoth ? i + 0.5 : i) / targetList.length) * 100)
          );
          if (!res2.ok) {
            if (isBroadEnabled && fetchedBroad !== undefined) {
              updateProject(p => ({
                ...p,
                keywords: p.keywords.map(k =>
                  k.id === kw.id ? { ...k, frequency: fetchedBroad } : k
                ),
              }));
            }
            if (res2.halted) haltedReportResult = res2.halted;
            break;
          }
          fetchedExact = res2.totalCount;
        }

        updateProject(p => ({
          ...p,
          keywords: p.keywords.map(k =>
            k.id === kw.id
              ? {
                  ...k,
                  frequency: isBroadEnabled && fetchedBroad !== undefined ? fetchedBroad : k.frequency,
                  exactFrequency: isExactEnabled && fetchedExact !== undefined ? fetchedExact : k.exactFrequency,
                }
              : k
          )
        }));

        // Снимаем галочку выделения сразу после того, как по фразе собраны все нужные частотности
        setSelection(prev => {
          if (!prev.has(kw.id)) return prev;
          const next = new Set(prev);
          next.delete(kw.id);
          return next;
        });

        processedCount++;
      }

      if (haltedReportResult) {
        setFrequencyProgress(prev => ({
          ...prev,
          error: haltedReportResult?.message || null,
          haltedReport: haltedReportResult,
        }));
        showToast(
          `${haltedReportResult.title}. Остановилось на фразе №${haltedReportResult.stoppedPhraseIndex + 1} («${haltedReportResult.stoppedPhraseText}»)`,
          'error'
        );
      } else if (stopCollectingRef.current) {
        showToast(`Сбор остановлен: обработано ${processedCount} из ${targetList.length} фраз`, 'info');
      } else {
        showToast(`Сбор завершен: обработано ${processedCount} фраз`, 'success');
      }
    } catch (err: any) {
      const fallbackHalted: WordstatHaltedReport = {
        reason: 'error',
        title: 'Сбор остановлен из-за ошибки',
        message: err?.message || 'Ошибка сбора частотности',
        accountName: accountsPool[currentAccIdx]?.name || '—',
        stoppedPhraseIndex: Math.min(processedCount, Math.max(0, targetList.length - 1)),
        totalPhrases: targetList.length,
        stoppedPhraseText: targetList[Math.min(processedCount, Math.max(0, targetList.length - 1))]?.text || '',
        stoppedStep: 'Обработка запроса',
        processedCount,
      };
      setFrequencyProgress(prev => ({
        ...prev,
        error: fallbackHalted.message,
        haltedReport: fallbackHalted,
      }));
      showToast(fallbackHalted.message, 'error');
    } finally {
      setIsCollectingFrequencies(false);
    }
  }, [wordstatAccounts, currentProject, visibleColumns, parsedFilteredKeywords, selectedWordstatRegion, updateProject, showToast]);

  const getCurrentExportSnapshot = useCallback(() => {
    if (!currentProject) return null;
    return {
      projectId: currentProject.id,
      projectName: currentProject.name,
      groups: currentProject.groups,
      keywords: currentProject.keywords,
      includeBroadFreq: visibleColumns.frequency,
      includeExactFreq: visibleColumns.exactFrequency,
    };
  }, [
    currentProject,
    visibleColumns.frequency,
    visibleColumns.exactFrequency,
  ]);

  const isSameExportSnapshot = useCallback(
    (
      a: ReturnType<typeof getCurrentExportSnapshot>,
      b: ReturnType<typeof getCurrentExportSnapshot>
    ) => {
      if (!a || !b) return false;
      return (
        a.projectId === b.projectId &&
        a.projectName === b.projectName &&
        a.groups === b.groups &&
        a.keywords === b.keywords &&
        a.includeBroadFreq === b.includeBroadFreq &&
        a.includeExactFreq === b.includeExactFreq
      );
    },
    []
  );

  const startExportJob = useCallback(
    (
      snapshot: NonNullable<ReturnType<typeof getCurrentExportSnapshot>>,
      mode: 'all' | 'enabled'
    ) => {
      const listeners = new Set<(p: ExcelExportProgress) => void>();
      const job: NonNullable<typeof activeExportJobRef.current> = {
        snapshot,
        mode,
        promise: Promise.resolve() as unknown as Promise<CompiledExcelArtifact>,
        cancel: () => {},
        isCancelled: false,
        listeners,
      };

      const task = runExcelExportTask(
        {
          projectName: snapshot.projectName,
          groups: snapshot.groups,
          keywords: snapshot.keywords,
          mode,
          includeBroadFreq: snapshot.includeBroadFreq,
          includeExactFreq: snapshot.includeExactFreq,
        },
        (progress) => {
          job.lastProgress = progress;
          listeners.forEach((fn) => fn(progress));
        }
      );

      job.cancel = () => {
        job.isCancelled = true;
        task.cancel();
      };
      job.promise = task.promise
        .then((artifact) => {
          if (exportCacheRef.current && isSameExportSnapshot(exportCacheRef.current.snapshot, snapshot)) {
            exportCacheRef.current.artifacts[mode] = artifact;
            exportCacheRef.current.attemptedModes.add(mode);
          } else {
            exportCacheRef.current = {
              snapshot,
              artifacts: { [mode]: artifact },
              attemptedModes: new Set([mode]),
            };
          }
          if (activeExportJobRef.current === job) {
            activeExportJobRef.current = null;
          }
          setExportCacheTick((t) => t + 1);
          return artifact;
        })
        .catch((err) => {
          if (err?.message === 'EMPTY_EXPORT') {
            if (exportCacheRef.current && isSameExportSnapshot(exportCacheRef.current.snapshot, snapshot)) {
              exportCacheRef.current.attemptedModes.add(mode);
            } else {
              exportCacheRef.current = {
                snapshot,
                artifacts: {},
                attemptedModes: new Set([mode]),
              };
            }
            setExportCacheTick((t) => t + 1);
          }
          if (activeExportJobRef.current === job) {
            activeExportJobRef.current = null;
          }
          throw err;
        });

      activeExportJobRef.current = job;
      return job;
    },
    [isSameExportSnapshot]
  );

  // Invalidate outdated cache & silently pre-build BOTH 'all' and 'enabled' .xlsx files in background Web Worker
  useEffect(() => {
    if (prebuildTimerRef.current) {
      clearTimeout(prebuildTimerRef.current);
      prebuildTimerRef.current = null;
    }

    const snapshot = getCurrentExportSnapshot();
    if (!snapshot) {
      exportCacheRef.current = null;
      if (activeExportJobRef.current) {
        activeExportJobRef.current.cancel();
        activeExportJobRef.current = null;
      }
      return;
    }

    if (exportCacheRef.current && !isSameExportSnapshot(exportCacheRef.current.snapshot, snapshot)) {
      exportCacheRef.current = null;
    }

    if (
      activeExportJobRef.current &&
      !isSameExportSnapshot(activeExportJobRef.current.snapshot, snapshot)
    ) {
      activeExportJobRef.current.cancel();
      activeExportJobRef.current = null;
    }

    if (snapshot.groups.length === 0 || isCollectingFrequencies) return;

    const currentCache =
      exportCacheRef.current && isSameExportSnapshot(exportCacheRef.current.snapshot, snapshot)
        ? exportCacheRef.current
        : null;

    const nextModeToPrebuild: 'all' | 'enabled' | null =
      !currentCache?.attemptedModes.has('all')
        ? 'all'
        : !currentCache?.attemptedModes.has('enabled')
        ? 'enabled'
        : null;

    const alreadyRunning =
      activeExportJobRef.current &&
      isSameExportSnapshot(activeExportJobRef.current.snapshot, snapshot);

    if (nextModeToPrebuild && !alreadyRunning) {
      const delayMs = nextModeToPrebuild === 'all' && !currentCache ? 2000 : 120;
      prebuildTimerRef.current = setTimeout(() => {
        const latest = getCurrentExportSnapshot();
        if (!latest || !isSameExportSnapshot(latest, snapshot)) return;
        const cacheNow =
          exportCacheRef.current && isSameExportSnapshot(exportCacheRef.current.snapshot, latest)
            ? exportCacheRef.current
            : null;
        if (cacheNow?.attemptedModes.has(nextModeToPrebuild) || activeExportJobRef.current) return;

        startExportJob(latest, nextModeToPrebuild).promise.catch(() => {
          // Background prebuild errors (e.g. EMPTY_EXPORT / CANCELLED) are handled silently
        });
      }, delayMs);
    }

    return () => {
      if (prebuildTimerRef.current) {
        clearTimeout(prebuildTimerRef.current);
        prebuildTimerRef.current = null;
      }
    };
  }, [
    getCurrentExportSnapshot,
    isSameExportSnapshot,
    startExportJob,
    isCollectingFrequencies,
    exportCacheTick,
  ]);

  // Immediately warm up background pre-build for unbuilt modes when user opens the Export modal
  useEffect(() => {
    if (!isExportModalOpen) return;
    const snapshot = getCurrentExportSnapshot();
    if (!snapshot || snapshot.groups.length === 0) return;

    const currentCache =
      exportCacheRef.current && isSameExportSnapshot(exportCacheRef.current.snapshot, snapshot)
        ? exportCacheRef.current
        : null;

    const nextMode: 'all' | 'enabled' | null =
      !currentCache?.attemptedModes.has('all')
        ? 'all'
        : !currentCache?.attemptedModes.has('enabled')
        ? 'enabled'
        : null;

    const isRunning =
      activeExportJobRef.current &&
      isSameExportSnapshot(activeExportJobRef.current.snapshot, snapshot);

    if (nextMode && !isRunning) {
      if (prebuildTimerRef.current) {
        clearTimeout(prebuildTimerRef.current);
        prebuildTimerRef.current = null;
      }
      startExportJob(snapshot, nextMode).promise.catch(() => {});
    }
  }, [isExportModalOpen, getCurrentExportSnapshot, isSameExportSnapshot, startExportJob, exportCacheTick]);

  // Cleanup any active background export worker on unmount
  useEffect(() => {
    return () => {
      if (prebuildTimerRef.current) clearTimeout(prebuildTimerRef.current);
      if (activeExportJobRef.current) {
        activeExportJobRef.current.cancel();
        activeExportJobRef.current = null;
      }
    };
  }, []);

  // Export semantics to Excel (.xlsx) with multi-tab root hierarchy, background pre-build cache, and real-time Worker progress
  const handleExportExcel = useCallback(async (mode: 'all' | 'enabled') => {
    const snapshot = getCurrentExportSnapshot();
    if (!snapshot) return;

    // 1. Instant cache hit if background pre-build already finished for current project state
    const cachedArtifact =
      exportCacheRef.current &&
      isSameExportSnapshot(exportCacheRef.current.snapshot, snapshot)
        ? exportCacheRef.current.artifacts[mode]
        : undefined;

    if (cachedArtifact && cachedArtifact.blob && cachedArtifact.blob.size > 0) {
      triggerBlobDownload(cachedArtifact.blob, cachedArtifact.fileName);
      setExportProgress({
        isOpen: true,
        percent: 100,
        message: 'Файл уже был сформирован в фоне — скачивание началось!',
        stage: 'Готово (мгновенно из кеша)',
        details: `${cachedArtifact.tabCount} вкладок · ${cachedArtifact.groupCount.toLocaleString()} групп · ${cachedArtifact.phraseCount.toLocaleString()} фраз`,
      });
      setTimeout(() => {
        setExportProgress((prev) => ({ ...prev, isOpen: false }));
      }, 750);
      showToast(
        `Выгружено ${cachedArtifact.groupCount.toLocaleString()} групп (${cachedArtifact.tabCount} вкл., ${cachedArtifact.phraseCount.toLocaleString()} фраз) в файл "${cachedArtifact.fileName}"`,
        'success'
      );
      return;
    }

    // Cancel any pending debounce timer
    if (prebuildTimerRef.current) {
      clearTimeout(prebuildTimerRef.current);
      prebuildTimerRef.current = null;
    }

    // 2. Attach to already running background worker if same snapshot & mode, otherwise start fresh
    let job = activeExportJobRef.current;
    if (!job || job.isCancelled || !isSameExportSnapshot(job.snapshot, snapshot) || job.mode !== mode) {
      if (job && !job.isCancelled) {
        job.cancel();
      }
      activeExportJobRef.current = null;
      job = startExportJob(snapshot, mode);
    }

    let userCancelled = false;
    const progressListener = (progress: ExcelExportProgress) => {
      if (userCancelled) return;
      setExportProgress({
        isOpen: true,
        percent: progress.percent,
        message: progress.message,
        stage: progress.stage,
        details: progress.details,
      });
    };

    job.listeners.add(progressListener);
    userExportCancelRef.current = () => {
      userCancelled = true;
      job?.listeners.delete(progressListener);
      job?.cancel();
      if (activeExportJobRef.current === job) {
        activeExportJobRef.current = null;
      }
      setExportProgress((prev) => ({ ...prev, isOpen: false }));
    };

    if (job.lastProgress) {
      progressListener(job.lastProgress);
    } else {
      setExportProgress({
        isOpen: true,
        percent: 2,
        message: 'Запуск фонового сборщика Excel...',
        stage: 'Этап 1 из 4: Подготовка данных',
        details: mode === 'all' ? 'Все верхние группы по вкладкам + Корзина' : 'Только включенные группы',
      });
    }

    const finalizeDownload = (artifact: CompiledExcelArtifact) => {
      setExportProgress({
        isOpen: true,
        percent: 99,
        message: 'Передача готового файла браузеру...',
        stage: 'Этап 4 из 4: Запуск скачивания (99%)',
        details: artifact.fileName,
      });

      triggerBlobDownload(artifact.blob, artifact.fileName);

      setExportProgress({
        isOpen: true,
        percent: 100,
        message: 'Файл успешно сформирован и скачан!',
        stage: 'Готово (100%)',
        details: `${artifact.tabCount} вкладок · ${artifact.groupCount.toLocaleString()} групп · ${artifact.phraseCount.toLocaleString()} фраз`,
      });

      setTimeout(() => {
        setExportProgress((prev) => ({ ...prev, isOpen: false }));
      }, 750);

      showToast(
        `Выгружено ${artifact.groupCount.toLocaleString()} групп (${artifact.tabCount} вкл., ${artifact.phraseCount.toLocaleString()} фраз) в файл "${artifact.fileName}"`,
        'success'
      );
    };

    try {
      const artifact = await job.promise;
      job.listeners.delete(progressListener);
      userExportCancelRef.current = null;
      if (userCancelled) return;
      finalizeDownload(artifact);
    } catch (err: any) {
      job.listeners.delete(progressListener);
      userExportCancelRef.current = null;

      if (userCancelled) {
        setExportProgress((prev) => ({ ...prev, isOpen: false }));
        return;
      }
      if (err?.message === 'EMPTY_EXPORT') {
        setExportProgress((prev) => ({ ...prev, isOpen: false }));
        showToast(
          mode === 'all' ? 'Нет групп для экспорта' : 'Нет включенных групп для экспорта',
          'info'
        );
        return;
      }

      // Guaranteed fallback: build directly on main thread if worker/background job failed or was preempted
      try {
        const directTask = runExcelExportTask(
          {
            projectName: snapshot.projectName,
            groups: snapshot.groups,
            keywords: snapshot.keywords,
            mode,
            includeBroadFreq: snapshot.includeBroadFreq,
            includeExactFreq: snapshot.includeExactFreq,
          },
          (progress) => {
            if (userCancelled) return;
            setExportProgress({
              isOpen: true,
              percent: progress.percent,
              message: progress.message,
              stage: progress.stage,
              details: progress.details,
            });
          },
          { forceMainThread: true }
        );
        userExportCancelRef.current = () => {
          userCancelled = true;
          directTask.cancel();
          setExportProgress((prev) => ({ ...prev, isOpen: false }));
        };
        const directArtifact = await directTask.promise;
        userExportCancelRef.current = null;
        if (userCancelled) return;
        finalizeDownload(directArtifact);
      } catch (retryErr: any) {
        userExportCancelRef.current = null;
        setExportProgress((prev) => ({ ...prev, isOpen: false }));
        if (userCancelled || retryErr?.message === 'CANCELLED') return;
        if (retryErr?.message === 'EMPTY_EXPORT') {
          showToast(
            mode === 'all' ? 'Нет групп для экспорта' : 'Нет включенных групп для экспорта',
            'info'
          );
          return;
        }
        showToast(retryErr?.message || 'Ошибка формирования Excel файла', 'error');
      }
    }
  }, [getCurrentExportSnapshot, isSameExportSnapshot, startExportJob, showToast]);

  // Import from Excel (.xlsx) with duplicate group renaming (" / *1", " / *2", etc.) and frequency pairing
  const handleImportFromExcel = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentProject) return;
    try {
      setLoading(true);
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows: any[][] = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
      if (rows.length < 2) {
        showToast('Файл пуст или содержит только заголовок', 'info');
        return;
      }
      const headerRow = rows[0] as string[];
      let addedPhrases = 0;
      let createdGroupsCount = 0;

      updateProject(p => {
        const newGroups = [...p.groups];
        const newKeywords = [...p.keywords];

        // Track existing group names (case-insensitive)
        const existingNames = new Set<string>();
        for (const g of p.groups) {
          if (g.name !== TRASH_GROUP_NAME) {
            existingNames.add(g.name.trim().toLowerCase());
          }
        }

        // Helper to generate unique group name with " / *1", " / *2", etc. on collision
        const getUniqueName = (base: string): string => {
          const trimmed = base.trim();
          const lower = trimmed.toLowerCase();
          if (!existingNames.has(lower)) {
            existingNames.add(lower);
            return trimmed;
          }
          let counter = 1;
          while (true) {
            const candidate = `${trimmed} / *${counter}`;
            if (!existingNames.has(candidate.toLowerCase())) {
              existingNames.add(candidate.toLowerCase());
              return candidate;
            }
            counter++;
          }
        };

        let col = 0;
        while (col < headerRow.length) {
          const rawColName = String(headerRow[col] || '').trim();
          if (!rawColName) {
            col++;
            continue;
          }

          const lowerName = rawColName.toLowerCase();
          // Skip stray frequency header if not paired with a group
          if (lowerName === 'частотность' || lowerName === 'точная частотность' || lowerName === '!частотность' || lowerName === 'частота') {
            col++;
            continue;
          }

          const finalGroupName = getUniqueName(rawColName);
          const newGrp: Group = {
            id: Math.random().toString(36).substr(2, 9),
            name: finalGroupName,
            enabled: true
          };
          newGroups.push(newGrp);
          createdGroupsCount++;

          // Look ahead to check if the next columns are frequency columns
          let broadFreqCol = -1;
          let exactFreqCol = -1;
          let nextCol = col + 1;

          while (nextCol < headerRow.length) {
            const nextHeader = String(headerRow[nextCol] || '').trim().toLowerCase();
            if (nextHeader.includes('точная') || nextHeader.includes('!') || nextHeader === 'точная частотность') {
              exactFreqCol = nextCol;
              nextCol++;
            } else if (nextHeader.includes('частотность') || nextHeader === 'частота') {
              broadFreqCol = nextCol;
              nextCol++;
            } else {
              break; // Next column is another group
            }
          }

          for (let r = 1; r < rows.length; r++) {
            const phrase = String(rows[r]?.[col] || '').trim();
            if (!phrase) continue;

            let broadFreq: number | undefined = undefined;
            if (broadFreqCol !== -1 && rows[r]?.[broadFreqCol] !== undefined && rows[r]?.[broadFreqCol] !== '') {
              const num = Number(String(rows[r][broadFreqCol]).replace(/\s+/g, '').replace(',', '.'));
              if (!isNaN(num) && num >= 0) broadFreq = num;
            }

            let exactFreq: number | undefined = undefined;
            if (exactFreqCol !== -1 && rows[r]?.[exactFreqCol] !== undefined && rows[r]?.[exactFreqCol] !== '') {
              const num = Number(String(rows[r][exactFreqCol]).replace(/\s+/g, '').replace(',', '.'));
              if (!isNaN(num) && num >= 0) exactFreq = num;
            }

            newKeywords.push({
              id: Math.random().toString(36).substr(2, 9),
              text: phrase,
              groupId: newGrp.id,
              frequency: broadFreq,
              exactFrequency: exactFreq,
              status: 'parsed',
              createdAt: Date.now()
            });
            addedPhrases++;
          }

          col = nextCol;
        }

        return { ...p, groups: newGroups, keywords: newKeywords };
      });

      showToast(`Импортировано ${createdGroupsCount} групп и ${addedPhrases.toLocaleString()} фраз`, 'success');
    } catch (err: any) {
      showToast('Ошибка при чтении Excel файла', 'error');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  }, [currentProject, updateProject, showToast]);

  // Keyword in-place edit
  const handleStartEditKeyword = useCallback((k: Keyword) => {
    setEditingKeywordId(k.id);
    setEditingKeywordText(k.text);
    setTimeout(() => {
      keywordRenameInputRef.current?.focus();
      keywordRenameInputRef.current?.select();
    }, 40);
  }, []);

  const handleSaveKeywordEdit = useCallback(() => {
    if (editingKeywordId && editingKeywordText.trim()) {
      updateProject(p => ({
        ...p,
        keywords: p.keywords.map(k => k.id === editingKeywordId ? { ...k, text: editingKeywordText.trim() } : k)
      }));
    }
    setEditingKeywordId(null);
  }, [editingKeywordId, editingKeywordText, updateProject]);

  const handleCancelKeywordEdit = useCallback(() => {
    setEditingKeywordId(null);
  }, []);

  // Negative words operations from modal
  const handleAddDirectNegativeWord = useCallback((word: string, targetGroupId: string) => {
    const clean = word.trim().replace(/^[-!+]+/, '').trim();
    if (!clean) return;
    const newKw: Keyword = {
      id: Math.random().toString(36).substr(2, 9),
      text: clean,
      isNegative: true,
      negativeGroupId: targetGroupId,
      status: 'negative',
      createdAt: Date.now()
    };
    updateProject(p => ({ ...p, keywords: [...p.keywords, newKw] }));
    showToast(`Минус-слово «${clean}» добавлено`, 'success');
  }, [updateProject, showToast]);

  const handleBulkAddNegativeWords = useCallback((words: string[], targetGroupId: string) => {
    if (!currentProject || words.length === 0) return;

    const existingSet = new Set<string>();
    for (let i = 0; i < currentProject.keywords.length; i++) {
      const k = currentProject.keywords[i];
      if (!k.isNegative) continue;
      if ((k.negativeGroupId || currentProject.negativeGroups?.[0]?.id) === targetGroupId) {
        const norm = normalizePhraseForMatch(k.text);
        if (norm) existingSet.add(norm);
      }
    }

    const seenNew = new Set<string>();
    const toAdd: Keyword[] = [];
    let skippedDuplicates = 0;
    const baseTs = Date.now();

    for (let i = 0; i < words.length; i++) {
      const clean = words[i].trim().replace(/^[-!+]+/, '').trim().replace(/\s+/g, ' ');
      if (!clean) continue;
      const norm = normalizePhraseForMatch(clean);
      if (!norm) continue;
      if (seenNew.has(norm) || existingSet.has(norm)) {
        skippedDuplicates++;
        continue;
      }
      seenNew.add(norm);
      toAdd.push({
        id: `${baseTs.toString(36)}_${i}_${Math.random().toString(36).slice(2, 7)}`,
        text: clean,
        isNegative: true,
        negativeGroupId: targetGroupId,
        status: 'negative',
        createdAt: baseTs
      });
    }

    if (toAdd.length === 0) {
      showToast('Все указанные минус-слова уже есть в этой категории', 'info');
      return;
    }

    updateProject(p => ({ ...p, keywords: [...p.keywords, ...toAdd] }));
    if (skippedDuplicates > 0) {
      showToast(
        `Добавлено ${toAdd.length.toLocaleString()} минус-слов (пропущено дублей: ${skippedDuplicates.toLocaleString()})`,
        'success'
      );
    } else {
      showToast(`Добавлено ${toAdd.length.toLocaleString()} минус-слов`, 'success');
    }
  }, [currentProject, updateProject, showToast]);

  const handleDeleteNegativeKeywords = useCallback((ids: string[]) => {
    const set = new Set(ids);
    updateProject(p => ({ ...p, keywords: p.keywords.filter(k => !set.has(k.id)) }));
  }, [updateProject]);

  const handleMoveNegativeKeywords = useCallback((ids: string[], targetGroupId: string) => {
    const set = new Set(ids);
    updateProject(p => ({
      ...p,
      keywords: p.keywords.map(k => set.has(k.id) ? { ...k, negativeGroupId: targetGroupId } : k)
    }));
    showToast(`Перемещено ${ids.length} минус-слов`, 'success');
  }, [updateProject, showToast]);

  const handleReorderNegativeGroups = useCallback((newGroups: NegativeGroup[]) => {
    updateProject(p => ({
      ...p,
      negativeGroups: newGroups
    }));
  }, [updateProject]);

  const handleCloseNegatives = useCallback(() => {
    setShowNegatives(false);
  }, []);

  const handleCreateNegativeGroup = useCallback(() => {
    const newNeg: NegativeGroup = {
      id: Math.random().toString(36).substr(2, 9),
      name: 'Новая категория'
    };
    updateProject(p => ({
      ...p,
      negativeGroups: [...(p.negativeGroups || []), newNeg]
    }));
    handleSelectNegativeGroup(newNeg.id);
    showToast('Создана новая категория минус-слов', 'success');
  }, [updateProject, handleSelectNegativeGroup, showToast]);

  const handleRenameNegativeGroup = useCallback((id: string, name: string) => {
    updateProject(p => ({
      ...p,
      negativeGroups: (p.negativeGroups || []).map(ng => ng.id === id ? { ...ng, name } : ng)
    }));
  }, [updateProject]);

  const handleRemoveNegativeWordByText = useCallback((wordOrWords: string | string[], targetGroupId?: string) => {
    const rawList = Array.isArray(wordOrWords) ? wordOrWords : [wordOrWords];
    const targets = new Set<string>();

    rawList.forEach(w => {
      if (!w) return;
      const subWords = w.split(/[,\n;]+/).map(s => s.trim()).filter(Boolean);
      subWords.forEach(sw => {
        const lower = sw.toLowerCase();
        targets.add(lower);
        const clean = lower.replace(/^[-!+]+/, '').trim();
        if (clean) targets.add(clean);
      });
      const lower = w.toLowerCase().trim();
      targets.add(lower);
      const clean = lower.replace(/^[-!+]+/, '').trim();
      if (clean) targets.add(clean);
    });

    if (targets.size === 0) return;

    let removedCount = 0;
    updateProject(p => {
      const remainingKeywords = p.keywords.filter(k => {
        if (!k.isNegative) return true;

        if (targetGroupId && targetGroupId !== 'all') {
          const kGroupId = k.negativeGroupId || p.negativeGroups?.[0]?.id;
          if (kGroupId && kGroupId !== targetGroupId) {
            return true;
          }
        }

        const kRaw = k.text.toLowerCase().trim();
        const kClean = kRaw.replace(/^[-!+]+/, '').trim();

        if (targets.has(kRaw) || targets.has(kClean)) {
          removedCount++;
          return false;
        }

        return true;
      });

      return {
        ...p,
        keywords: remainingKeywords
      };
    });

    if (removedCount > 0) {
      showToast(`Удалено ${removedCount} минус-слов`, 'info');
    } else {
      // Fallback: if category filter was specified but nothing removed, try removing across any category
      if (targetGroupId && targetGroupId !== 'all') {
        updateProject(p => {
          const remainingKeywords = p.keywords.filter(k => {
            if (!k.isNegative) return true;
            const kRaw = k.text.toLowerCase().trim();
            const kClean = kRaw.replace(/^[-!+]+/, '').trim();
            if (targets.has(kRaw) || targets.has(kClean)) {
              removedCount++;
              return false;
            }
            return true;
          });
          return {
            ...p,
            keywords: remainingKeywords
          };
        });
        if (removedCount > 0) {
          showToast(`Удалено ${removedCount} минус-слов`, 'info');
        } else {
          showToast('Минус-слово не найдено в списке', 'info');
        }
      } else {
        showToast('Минус-слово не найдено в списке', 'info');
      }
    }
  }, [updateProject, showToast]);

  const handleSearchPhrasesByNegativeWords = useCallback((words: string[]) => {
    if (words.length === 0) return;
    setShowNegatives(false);
    setIsFilterPanelOpen(true);
    setFilterRules(prev => [
      ...prev,
      {
        id: Math.random().toString(36).substr(2, 9),
        type: 'presence',
        presence: 'include',
        matchMode: 'exact',
        logic: 'OR',
        terms: words,
        inputDraft: '',
        wordCountOperator: 'gte',
        wordCountValue: 2,
        active: true
      }
    ]);
    showToast(`Применен фильтр по ${words.length} минус-словам`, 'info');
  }, [showToast]);

  const existingTargetKeywordsForModal = useMemo(() => {
    if (!duplicateMoveModal.isOpen || !currentProject) return [];
    const targetIds = duplicateMoveModal.targetGroupIds;
    if (targetIds && targetIds.length > 0) {
      const targetSet = new Set(targetIds);
      return currentProject.keywords.filter(k => targetSet.has(k.groupId) && !k.isNegative);
    }
    const tid = duplicateMoveModal.targetGroupId;
    return currentProject.keywords.filter(k => k.groupId === tid && !k.isNegative);
  }, [duplicateMoveModal.isOpen, duplicateMoveModal.targetGroupId, duplicateMoveModal.targetGroupIds, currentProject?.keywords]);

  const hasActiveFilterRules = useMemo(
    () => filterRules.some(isRuleActive),
    [filterRules]
  );

  const deduplicateSourceKeywords = useMemo(() => {
    if (!isDeduplicateModalOpen || !currentProject || deduplicateTargetGroupIds.length === 0) {
      return [];
    }
    const targetSet = new Set(deduplicateTargetGroupIds);
    const scoped: Keyword[] = [];
    const allKws = currentProject.keywords;
    for (let i = 0; i < allKws.length; i++) {
      const k = allKws[i];
      if (!k.isNegative && k.status === 'parsed' && k.groupId && targetSet.has(k.groupId)) {
        scoped.push(k);
      }
    }
    return hasActiveFilterRules ? filterKeywordsWithRules(scoped, filterRules) : scoped;
  }, [isDeduplicateModalOpen, currentProject, deduplicateTargetGroupIds, hasActiveFilterRules, filterRules]);

  const handleToggleFilterPanel = useCallback(() => setIsFilterPanelOpen(prev => !prev), []);
  const handleOpenColumnSettings = useCallback(() => setIsColumnSettingsOpen(true), []);
  const handleWordstatRegionChange = useCallback((reg: string) => {
    setSelectedWordstatRegion(reg);
    saveWordstatRegion(reg);
  }, []);
  const handleOpenBulkAdd = useCallback(() => setShowBulkAdd(true), []);
  const handleOpenNegatives = useCallback(() => setShowNegatives(true), []);
  const handleOpenAnalysis = useCallback(() => setShowAnalysis(true), []);
  const handleOpenMassCopyModal = useCallback(() => setIsMassCopyChoiceOpen(true), []);
  const handleOpenReplaceModal = useCallback(() => setIsReplaceModalOpen(true), []);
  const handleOpenAppendModal = useCallback(() => setIsAppendModalOpen(true), []);
  const handleOpenWordOrderModal = useCallback(() => setIsWordOrderModalOpen(true), []);

  return (
    <div className="flex flex-col h-screen overflow-hidden text-slate-800 bg-white">
      {/* Top Application Header */}
      <AppHeader
        currentProject={currentProject}
        onOpenProjectManager={() => setShowProjectManager(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        loading={loading}
        isWordstatConnected={isWordstatConnected}
        onOpenWordstatModal={() => setIsWordstatModalOpen(true)}
        onExportAllToExcel={() => setIsExportModalOpen(true)}
        onImportFromExcel={handleImportFromExcel}
      />

      {/* Main Workspace */}
      <main className="flex-1 flex overflow-hidden bg-white relative">
        {/* Left Group Tree Sidebar */}
        <GroupTreePanel
          currentProject={currentProject}
          selectedGroupIds={selectedGroupIds}
          onSelectGroup={handleSelectGroup}
          groupCounts={groupCounts}
          trashGroup={trashGroup}
          trashGroupCount={trashGroupCount}
          onCreateGroup={handleCreateGroup}
          onRenameGroup={handleRenameGroup}
          onDeleteGroup={handleDeleteGroup}
          onBulkDeleteGroups={handleBulkDeleteGroups}
          onToggleGroupEnabled={handleToggleGroupEnabled}
          onBulkToggleGroupsEnabled={handleBulkToggleGroupsEnabled}
          onMoveGroup={handleMoveGroup}
          onCopyGroup={setCopyingGroup}
          onOpenBatchReplaceGroups={handleOpenBatchReplaceGroupsModal}
          onOpenDeduplicateModal={handleOpenDeduplicateModalCallback}
          sidebarWidth={groupSidebarWidth}
          onSidebarWidthChange={setGroupSidebarWidth}
          revealGroupRequest={revealGroupRequest}
        />

        {/* Center / Right Main Keyword Table */}
        {currentProject && (
          <KeywordTable
            currentProject={currentProject}
            selectedGroupIds={selectedGroupIds}
            trashGroup={trashGroup}
            keywords={parsedFilteredKeywords}
            unfilteredCount={unfilteredCount}
            selection={selection}
            onSelectionChange={setSelection}
            filterRules={filterRules}
            isFilterPanelOpen={isFilterPanelOpen}
            onToggleFilterPanel={handleToggleFilterPanel}
            visibleColumns={visibleColumns}
            onOpenColumnSettings={handleOpenColumnSettings}
            isWordstatConnected={isWordstatConnected}
            isCollectingFrequencies={isCollectingFrequencies}
            onCollectFrequencies={handleCollectFrequencies}
            selectedWordstatRegion={selectedWordstatRegion}
            onWordstatRegionChange={handleWordstatRegionChange}
            onOpenBulkAdd={handleOpenBulkAdd}
            onOpenNegatives={handleOpenNegatives}
            onOpenAnalysis={handleOpenAnalysis}
            onOpenDeduplicateModal={handleOpenDeduplicateModalCallback}
            onCopyGroupKeywords={handleCopyCurrentGroupKeywords}
            onDeleteSelectedKeywords={handleDeleteSelectedKeywords}
            onPermanentlyDeleteSelectedKeywords={handlePermanentlyDeleteSelectedKeywords}
            onStartEditKeyword={handleStartEditKeyword}
            editingKeywordId={editingKeywordId}
            editingKeywordText={editingKeywordText}
            onEditingKeywordTextChange={setEditingKeywordText}
            onSaveKeywordEdit={handleSaveKeywordEdit}
            onCancelKeywordEdit={handleCancelKeywordEdit}
            editInputRef={keywordRenameInputRef}
            onSerpMouseEnter={handleKeywordMouseEnter}
            onSerpMouseLeave={handleKeywordMouseLeave}
            onSelectGroup={handleJumpToOtherGroup}
            otherGroupsByPhrase={otherGroupsByPhrase}
            groupMap={groupMap}
            keywordNegativeMap={keywordNegativeMap}
            keywordNegativeMatchesMap={keywordNegativeMatchesMap}
            activeNegativeGroupId={effectiveNegativeGroupId}
            onSelectNegativeGroup={handleSelectNegativeGroup}
            onMoveToGroup={handleMoveKeywordsToGroup}
            onCopyToGroup={handleCopyKeywordsToGroup}
            onOpenMassCopyModal={handleOpenMassCopyModal}
            onOpenReplaceModal={handleOpenReplaceModal}
            onOpenAppendModal={handleOpenAppendModal}
            onOpenWordOrderModal={handleOpenWordOrderModal}
            showToast={showToast}
          />
        )}
      </main>

      {/* Chained Filter Panel Drawer */}
      {currentProject && (
        <ChainedFilterPanel
          isOpen={isFilterPanelOpen}
          onClose={() => setIsFilterPanelOpen(false)}
          rules={filterRules}
          onChangeRules={setFilterRules}
          onRulesChange={setFilterRules}
          isWordstatConnected={isWordstatConnected}
          totalPhrasesCount={unfilteredCount}
          filteredPhrasesCount={parsedFilteredKeywords.length}
          totalMatchedCount={parsedFilteredKeywords.length}
          totalBaseCount={unfilteredCount}
        />
      )}

      {/* Negative Keywords Modal */}
      {showNegatives && (
        <NegativeKeywordsModal
          isOpen={showNegatives}
          onClose={handleCloseNegatives}
          project={currentProject}
          activeNegativeGroupId={effectiveNegativeGroupId}
          onSelectNegativeGroup={handleSelectNegativeGroup}
          onCreateNegativeGroup={handleCreateNegativeGroup}
          onRenameNegativeGroup={handleRenameNegativeGroup}
          onReorderNegativeGroups={handleReorderNegativeGroups}
          onAddDirectNegativeWord={handleAddDirectNegativeWord}
          onBulkAddNegativeWords={handleBulkAddNegativeWords}
          onDeleteKeywords={handleDeleteNegativeKeywords}
          onMoveKeywordsToNegativeGroup={handleMoveNegativeKeywords}
          onSearchPhrasesByNegativeWords={handleSearchPhrasesByNegativeWords}
          showToast={showToast}
          askConfirm={askConfirm}
        />
      )}

      {/* Bulk Add Modal */}
      {showBulkAdd && (
        <BulkAddModal
          isOpen={showBulkAdd}
          onClose={() => setShowBulkAdd(false)}
          targetGroupName={groupMap.get(selectedGroupIds[0])?.name || 'Общая'}
          onConfirmText={handleBulkAddText}
          onConfirmFile={handleBulkAddFile}
          loading={loading}
        />
      )}

      {/* Word Analysis Modal */}
      {showAnalysis && (
        <WordAnalysisModal
          isOpen={showAnalysis}
          onClose={() => setShowAnalysis(false)}
          project={currentProject}
          keywords={parsedFilteredKeywords}
          activeNegativeGroupId={effectiveNegativeGroupId}
          onNegativeGroupIdChange={handleSelectNegativeGroup}
          onAddNegatives={(words, targetId) => {
            const groups = currentProject?.negativeGroups || [];
            const resolvedTargetId =
              targetId && targetId !== 'all' && groups.some(g => g.id === targetId)
                ? targetId
                : (groups[0]?.id || targetId);
            handleBulkAddNegativeWords(words, resolvedTargetId);
          }}
          onRemoveNegativeWord={handleRemoveNegativeWordByText}
          onMoveKeywordsToTrash={(ids) => {
            if (!trashGroup) return;
            const set = new Set(ids);
            updateProject(p => ({
              ...p,
              keywords: p.keywords.map(k => set.has(k.id) ? { ...k, groupId: trashGroup.id, status: 'trash' } : k)
            }));
            showToast(`Перемещено ${ids.length} фраз в корзину`, 'info');
          }}
          globalSelection={selection}
          onToggleSelectPhrase={(id) => {
            setSelection(prev => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          }}
          onBatchSelectPhrases={(ids, select) => {
            setSelection(prev => {
              const next = new Set(prev);
              ids.forEach(id => select ? next.add(id) : next.delete(id));
              return next;
            });
          }}
          showToast={showToast}
        />
      )}

      {/* Project Selector Modal */}
      {showProjectManager && (
        <ProjectSelectModal
          isOpen={showProjectManager}
          projects={projects}
          currentProjectId={currentProjectId}
          onSelectProject={(id) => {
            setCurrentProjectId(id);
            const targetProj = projects.find(p => p.id === id);
            if (targetProj) {
              const validSet = new Set(targetProj.groups.map(g => g.id));
              const saved = loadSavedSelectedGroupIds(id).filter(gid => validSet.has(gid));
              if (saved.length > 0) {
                setSelectedGroupIds(saved);
              } else {
                const mainGrp = targetProj.groups.find(g => g.name === DEFAULT_GROUP_NAME) || targetProj.groups[0];
                setSelectedGroupIds(mainGrp ? [mainGrp.id] : []);
              }
            }
            setShowProjectManager(false);
          }}
          onCreateProject={(name, theme) => {
            const newP: Project = {
              id: Math.random().toString(36).substr(2, 9),
              name: name.trim(),
              theme: theme.trim(),
              keywords: [],
              groups: [
                { id: Math.random().toString(36).substr(2, 9), name: DEFAULT_GROUP_NAME },
                { id: Math.random().toString(36).substr(2, 9), name: TRASH_GROUP_NAME }
              ],
              negativeGroups: [
                { id: Math.random().toString(36).substr(2, 9), name: DEFAULT_NEGATIVE_GROUP_NAME }
              ],
              createdAt: Date.now()
            };
            setProjects(prev => [...prev, newP]);
            setCurrentProjectId(newP.id);
            setSelectedGroupIds([newP.groups[0].id]);
            setShowProjectManager(false);
            showToast(`Проект «${newP.name}» создан`, 'success');
          }}
          onDeleteProject={(id) => {
            askConfirm('Удаление проекта', 'Удалить этот проект и все его данные?', () => {
              setProjects(prev => prev.filter(p => p.id !== id));
              if (currentProjectId === id) {
                const remaining = projects.filter(p => p.id !== id);
                if (remaining[0]) setCurrentProjectId(remaining[0].id);
              }
              showToast('Проект удален', 'info');
            });
          }}
          onClose={() => setShowProjectManager(false)}
          allowClose={Boolean(currentProjectId && projects.length > 0)}
        />
      )}

      {/* Wordstat Settings Modal */}
      {isWordstatModalOpen && (
        <WordstatSettingsModal
          isOpen={isWordstatModalOpen}
          onClose={() => setIsWordstatModalOpen(false)}
          accounts={wordstatAccounts}
          deletedAccounts={deletedWordstatAccounts}
          onSave={(accounts, deletedAccounts) => {
            setWordstatAccounts(accounts);
            saveWordstatAccounts(accounts);
            setDeletedWordstatAccounts(deletedAccounts);
            saveDeletedWordstatAccounts(deletedAccounts);
          }}
          exhaustedAccountIds={exhaustedWordstatIds}
          hourlyUsageMap={wordstatHourlyUsage}
          showToast={showToast}
        />
      )}

      {/* Pre-Parse Launch Configuration Modal */}
      {isWordstatParseModalOpen && (
        <WordstatParseModal
          isOpen={isWordstatParseModalOpen}
          onClose={() => setIsWordstatParseModalOpen(false)}
          onStart={handleStartFrequencyCollection}
          onOpenApiSettings={() => setIsWordstatModalOpen(true)}
          accounts={wordstatAccounts}
          onUpdateAccounts={handleUpdateWordstatAccountsLive}
          hourlyUsageMap={wordstatHourlyUsage}
          targetPhrasesCount={
            selection.size > 0
              ? parsedFilteredKeywords.filter(k => selection.has(k.id)).length
              : parsedFilteredKeywords.length
          }
          isSelectionMode={selection.size > 0}
          isBroadEnabled={visibleColumns.frequency || !visibleColumns.exactFrequency}
          isExactEnabled={visibleColumns.exactFrequency}
          regionName={WORDSTAT_REGIONS.find(r => r.id === selectedWordstatRegion)?.name || 'Все регионы'}
        />
      )}

      {/* Column Settings Drawer */}
      {isColumnSettingsOpen && (
        <ColumnSettingsDrawer
          isOpen={isColumnSettingsOpen}
          onClose={() => setIsColumnSettingsOpen(false)}
          visibleColumns={visibleColumns}
          onChangeColumns={(cols) => {
            setVisibleColumns(cols);
            localStorage.setItem(VISIBLE_COLUMNS_KEY, JSON.stringify(cols));
          }}
        />
      )}

      {/* Duplicate Add Confirmation Modal */}
      {duplicateAddModal.isOpen && (
        <DuplicateAddModal
          isOpen={duplicateAddModal.isOpen}
          onClose={() => setDuplicateAddModal(prev => ({ ...prev, isOpen: false }))}
          onConfirm={handleConfirmAddWithoutDuplicates}
          targetGroupName={duplicateAddModal.targetGroupName}
          duplicates={duplicateAddModal.duplicates}
          uniquesCount={duplicateAddModal.uniques.length}
        />
      )}

      {/* Duplicate Move/Copy Confirmation Modal */}
      {duplicateMoveModal.isOpen && (
        <DuplicateMoveModal
          isOpen={duplicateMoveModal.isOpen}
          onClose={() => setDuplicateMoveModal(prev => ({ ...prev, isOpen: false }))}
          onConfirm={handleConfirmMoveAndMerge}
          targetGroupName={duplicateMoveModal.targetGroupName}
          duplicatesToMerge={duplicateMoveModal.duplicatesToMerge}
          uniqueToMove={duplicateMoveModal.uniqueToMove}
          uniqueEntries={duplicateMoveModal.uniqueEntries}
          existingTargetKeywords={existingTargetKeywordsForModal}
          mode={duplicateMoveModal.mode}
          defaultUncheckedDuplicates={duplicateMoveModal.defaultUncheckedDuplicates}
          showTargetGroupBadges={duplicateMoveModal.showTargetGroupBadges}
        />
      )}

      {/* Batch Replace Modal */}
      {isReplaceModalOpen && (
        <BatchReplaceModal
          isOpen={isReplaceModalOpen}
          onClose={() => setIsReplaceModalOpen(false)}
          selectedKeywords={currentProject ? currentProject.keywords.filter(k => selection.has(k.id)) : []}
          allKeywords={parsedFilteredKeywords}
          onConfirmReplace={handleBatchReplace}
        />
      )}

      {/* Append Words Modal ("Дописать") */}
      {isAppendModalOpen && (
        <AppendWordsModal
          isOpen={isAppendModalOpen}
          onClose={() => setIsAppendModalOpen(false)}
          selectedKeywords={currentProject ? currentProject.keywords.filter(k => selection.has(k.id)) : []}
          onConfirmAppend={handleConfirmAppendWords}
        />
      )}

      {/* Word Order Editor Modal */}
      {isWordOrderModalOpen && currentProject && (
        <WordOrderModal
          isOpen={isWordOrderModalOpen}
          onClose={() => setIsWordOrderModalOpen(false)}
          keywords={parsedFilteredKeywords}
          groupMap={groupMap}
          showGroupBadge={selectedGroupIds.length > 1}
          onApplyChanges={handleApplyWordOrder}
        />
      )}

      {/* Mass Copy Mode Choice Modal (2 buttons) */}
      {isMassCopyChoiceOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setIsMassCopyChoiceOpen(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setIsMassCopyChoiceOpen(false);
              }
            }}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-sky-50 text-sky-600 rounded-2xl border border-sky-200/80 shrink-0">
                  <CopyPlus size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    Массовое копирование
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Выбрано фраз: <strong className="text-slate-800">{selection.size.toLocaleString()}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMassCopyChoiceOpen(false)}
                className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded-xl transition-colors cursor-pointer"
                title="Закрыть"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsMassCopyChoiceOpen(false);
                  setIsMassCopyModalOpen(true);
                }}
                className="w-full py-3.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-indigo-900/15 cursor-pointer flex items-center justify-center gap-2.5 active:scale-[0.99]"
              >
                <CopyPlus size={16} className="shrink-0" />
                <span>Копировать в каждую из выбранных групп</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMassCopyChoiceOpen(false);
                  handleDuplicateInSourceGroups();
                }}
                className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-emerald-900/15 cursor-pointer flex items-center justify-center gap-2.5 active:scale-[0.99]"
              >
                <Copy size={16} className="shrink-0" />
                <span>Дублировать фразы в исходных группах</span>
              </button>

              <button
                type="button"
                onClick={() => setIsMassCopyChoiceOpen(false)}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl text-xs font-bold transition-all cursor-pointer text-center mt-1"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mass Copy to Multiple Groups Modal */}
      {isMassCopyModalOpen && currentProject && (
        <MassCopyModal
          isOpen={isMassCopyModalOpen}
          onClose={() => setIsMassCopyModalOpen(false)}
          groups={currentProject.groups}
          allKeywords={currentProject.keywords}
          trashGroupId={trashGroup?.id}
          selectedKeywords={currentProject.keywords.filter(k => selection.has(k.id) && !k.isNegative)}
          selectedGroupIds={selectedGroupIds}
          onConfirm={handleMassCopyToGroups}
        />
      )}

      {/* Deduplicate Modal (Exact phrases in group, filtered if filters are active) */}
      {isDeduplicateModalOpen && (
        <DeduplicateModal
          isOpen={isDeduplicateModalOpen}
          onClose={() => setIsDeduplicateModalOpen(false)}
          selectedGroups={currentProject ? currentProject.groups.filter(g => deduplicateTargetGroupIds.includes(g.id)) : []}
          keywords={deduplicateSourceKeywords}
          isFilteredActive={hasActiveFilterRules}
          onConfirmRemove={handleConfirmRemoveDuplicates}
        />
      )}

      {/* Copy Group Modal */}
      {copyingGroup && (
        <CopyGroupModal
          isOpen={Boolean(copyingGroup)}
          onClose={() => setCopyingGroup(null)}
          group={copyingGroup}
          allGroups={currentProject?.groups || []}
          allKeywords={currentProject?.keywords || []}
          onConfirm={handleConfirmCopyGroup}
        />
      )}

      {/* Group Batch Replace Modal */}
      {isGroupReplaceModalOpen && (
        <GroupBatchReplaceModal
          isOpen={isGroupReplaceModalOpen}
          onClose={() => setIsGroupReplaceModalOpen(false)}
          selectedGroups={currentProject ? currentProject.groups.filter(g => selectedGroupIds.includes(g.id)) : []}
          onConfirmReplace={handleConfirmBatchReplaceGroups}
        />
      )}

      {/* Google SERP & Search Intent Preview Tooltip on Hover */}
      <SerpPreviewTooltip
        key={hoveredKeywordPreview?.query || 'empty'}
        query={hoveredKeywordPreview?.query || ''}
        theme={currentProject?.theme}
        anchorRect={hoveredKeywordPreview?.anchorRect || null}
        isOpen={Boolean(hoveredKeywordPreview)}
        onClose={() => setHoveredKeywordPreview(null)}
        onMouseEnterPopup={handlePopupMouseEnter}
        onMouseLeavePopup={handlePopupMouseLeave}
        onAddAsNegative={(phrase) => {
          if (effectiveNegativeGroupId) {
            handleAddDirectNegativeWord(phrase, effectiveNegativeGroupId);
          }
        }}
      />

      {/* Wordstat Frequency Progress Modal */}
      <WordstatProgressModal
        isOpen={isCollectingFrequencies || Boolean(frequencyProgress.haltedReport)}
        totalPhrases={frequencyProgress.total}
        currentPhraseIndex={frequencyProgress.index}
        currentPhraseText={frequencyProgress.text}
        currentStepDescription={frequencyProgress.step}
        percent={frequencyProgress.percent}
        requestsPerPhrase={visibleColumns.frequency && visibleColumns.exactFrequency ? 2 : 1}
        regionName={WORDSTAT_REGIONS.find(r => r.id === selectedWordstatRegion)?.name || 'Все регионы'}
        onStop={() => { stopCollectingRef.current = true; }}
        error={frequencyProgress.error}
        activeAccountName={frequencyProgress.activeAccountName}
        activeAccountPosition={frequencyProgress.activeAccountPosition}
        activeAccountQuotaLabel={frequencyProgress.activeAccountQuotaLabel}
        haltedReport={frequencyProgress.haltedReport}
        onCloseHalted={() => setFrequencyProgress(prev => ({ ...prev, haltedReport: null, error: null }))}
        onOpenSettings={() => setIsWordstatModalOpen(true)}
      />

      {/* Excel Export Scope Modal */}
      {isExportModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-7 shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="flex items-center gap-3.5 mb-4">
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl border border-emerald-200/80 shadow-sm shrink-0">
                <Download size={22} />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900 tracking-tight">Экспорт в Excel (.xlsx)</h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">Верхние группы — отдельные вкладки файла</p>
              </div>
            </div>

            <p className="text-sm text-slate-700 font-bold mb-5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/60 leading-relaxed">
              Скачать все группы или только включенные?
            </p>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsExportModalOpen(false);
                  handleExportExcel('all');
                }}
                className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-emerald-900/20 cursor-pointer flex items-center justify-center gap-2 active:scale-98"
              >
                <span>Все группы</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsExportModalOpen(false);
                  handleExportExcel('enabled');
                }}
                className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-blue-900/20 cursor-pointer flex items-center justify-center gap-2 active:scale-98"
              >
                <span>Только включенные</span>
              </button>
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl text-xs font-bold transition-all cursor-pointer text-center mt-1"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Export Preparation Progress Modal */}
      {exportProgress.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[250] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-7 shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="flex items-center gap-3.5 mb-4">
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl border border-emerald-200/80 shadow-sm shrink-0">
                <Download size={22} className="animate-bounce text-emerald-600" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-black text-slate-900 tracking-tight">Подготовка Excel файла</h3>
                  <span className="text-base font-black text-emerald-600">{exportProgress.percent}%</span>
                </div>
                <p className="text-xs text-slate-700 font-bold truncate mt-0.5">{exportProgress.message}</p>
                {exportProgress.details && (
                  <p className="text-[11px] text-slate-400 font-medium truncate mt-0.5">{exportProgress.details}</p>
                )}
              </div>
            </div>

            {/* Progress Bar Track */}
            <div className="w-full bg-slate-100 rounded-full h-3.5 p-0.5 overflow-hidden mb-3 border border-slate-200/60 shadow-inner">
              <div 
                className="bg-gradient-to-r from-emerald-500 to-teal-500 h-full rounded-full transition-all duration-150 ease-out shadow-sm"
                style={{ width: `${Math.min(100, Math.max(0, exportProgress.percent))}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-bold px-1">
              <span className="text-slate-500 truncate max-w-[260px]">{exportProgress.stage || 'Экспорт структуры и фраз'}</span>
              <span className="text-emerald-600 shrink-0">Осталось {Math.max(0, 100 - exportProgress.percent)}%</span>
            </div>

            {exportProgress.percent < 100 && (
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => userExportCancelRef.current?.()}
                  className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold transition-all cursor-pointer"
                >
                  Отменить
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Dialog Modal */}
      {confirmModal.show && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-7 shadow-2xl animate-in zoom-in-95">
            <h3 className="text-lg font-black text-slate-900 mb-2 uppercase tracking-tight">{confirmModal.title}</h3>
            <p className="text-sm text-slate-500 mb-6 leading-relaxed font-medium">{confirmModal.message}</p>
            <div className="flex gap-3">
              <button 
                type="button"
                onClick={() => setConfirmModal(prev => ({ ...prev, show: false }))}
                className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-200 transition-all cursor-pointer"
              >
                Отмена
              </button>
              <button 
                type="button"
                onClick={() => {
                  confirmModal.onConfirm();
                  setConfirmModal(prev => ({ ...prev, show: false }));
                }}
                className="flex-1 py-3 bg-red-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-red-700 transition-all shadow-lg shadow-red-200 cursor-pointer"
              >
                Подтвердить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {notification.show && (
        <div className={`fixed top-8 left-1/2 -translate-x-1/2 z-[300] px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-4 ${
          notification.type === 'error' ? 'bg-red-600 text-white' : 
          notification.type === 'success' ? 'bg-green-600 text-white' : 
          'bg-slate-900 text-white'
        }`}>
          {notification.type === 'error' ? <AlertCircle size={18} /> : 
           notification.type === 'success' ? <CheckCircle size={18} /> : 
           <Info size={18} />}
          <span className="text-xs font-black uppercase tracking-wider">{notification.message}</span>
        </div>
      )}
    </div>
  );
}
