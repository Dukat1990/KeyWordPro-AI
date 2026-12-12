import React, { useState, useRef, useMemo, useEffect, useLayoutEffect, useDeferredValue, useCallback, memo } from 'react';
import { 
  FolderTree, FolderPlus, Search, X, GripVertical, ChevronDown, 
  ChevronRight, Power, Plus, Copy, Trash2, Hash, Replace
} from 'lucide-react';
import { Group, Project } from '../types';

const ROW_HEIGHT = 34;
const OVERSCAN = 10;
const EXPANDED_GROUPS_STORAGE_KEY = 'keyword_pro_expanded_groups_v1';
const GROUP_TREE_SCROLL_STORAGE_KEY = 'keyword_pro_group_tree_scroll_v1';

const loadSavedExpandedGroups = (projectId: string): Set<string> => {
  try {
    const raw = localStorage.getItem(EXPANDED_GROUPS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return new Set();
    const list = parsed[projectId];
    return Array.isArray(list) ? new Set(list.filter((id): id is string => typeof id === 'string')) : new Set();
  } catch {
    return new Set();
  }
};

const saveExpandedGroupsForProject = (projectId: string, expanded: Set<string>): void => {
  try {
    const raw = localStorage.getItem(EXPANDED_GROUPS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store = parsed && typeof parsed === 'object' ? parsed : {};
    store[projectId] = Array.from(expanded);
    localStorage.setItem(EXPANDED_GROUPS_STORAGE_KEY, JSON.stringify(store));
  } catch {}
};

const loadSavedGroupTreeScrollTop = (projectId: string): number => {
  try {
    const raw = localStorage.getItem(GROUP_TREE_SCROLL_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return 0;
    const val = parsed[projectId];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : 0;
  } catch {
    return 0;
  }
};

const saveGroupTreeScrollTopForProject = (projectId: string, top: number): void => {
  try {
    const raw = localStorage.getItem(GROUP_TREE_SCROLL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store = parsed && typeof parsed === 'object' ? parsed : {};
    store[projectId] = Math.max(0, Math.round(top));
    localStorage.setItem(GROUP_TREE_SCROLL_STORAGE_KEY, JSON.stringify(store));
  } catch {}
};

interface GroupTreePanelProps {
  currentProject: Project | null;
  selectedGroupIds: string[];
  onSelectGroup: (groupId: string, isShift: boolean, isCtrl: boolean, filteredVisibleIds?: string[]) => void;
  groupCounts: Map<string, number>;
  trashGroup: Group | undefined;
  trashGroupCount: number;
  onCreateGroup: (parentId?: string) => string | void;
  onRenameGroup: (group: Group, newName: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onBulkDeleteGroups?: () => void;
  onToggleGroupEnabled: (groupId: string) => void;
  onMoveGroup: (draggedIds: string | string[], targetId: string | null, position: 'before' | 'inside' | 'after' | 'root-end') => void;
  onCopyGroup: (group: Group) => void;
  onOpenBatchReplaceGroups?: () => void;
  onBulkToggleGroupsEnabled?: () => void;
  onOpenDeduplicateModal: (groupIds: string[]) => void;
  sidebarWidth: number;
  onSidebarWidthChange: (newWidth: number) => void;
  revealGroupRequest?: { groupId: string; token: number } | null;
}

interface FlatGroupRow {
  group: Group;
  depth: number;
  isExpanded: boolean;
  hasChildren: boolean;
}

const renderHighlightedGroupName = (
  text: string,
  lowerQuery: string,
  queryLen: number
): React.ReactNode => {
  if (!lowerQuery || queryLen === 0) return text;

  const lowerText = text.toLowerCase();
  let index = lowerText.indexOf(lowerQuery);
  if (index === -1) return text;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  while (index !== -1) {
    if (index > lastIndex) {
      parts.push(text.slice(lastIndex, index));
    }
    parts.push(
      <span
        key={keyIdx++}
        className="bg-amber-200 text-amber-950 font-black rounded-xs px-0.5 shadow-2xs"
      >
        {text.slice(index, index + queryLen)}
      </span>
    );
    lastIndex = index + queryLen;
    index = lowerText.indexOf(lowerQuery, lastIndex);
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <>{parts}</>;
};

export const GroupTreePanel = memo<GroupTreePanelProps>(({
  currentProject,
  selectedGroupIds,
  onSelectGroup,
  groupCounts,
  trashGroup,
  trashGroupCount,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onBulkDeleteGroups,
  onToggleGroupEnabled,
  onMoveGroup,
  onCopyGroup,
  onOpenBatchReplaceGroups,
  onBulkToggleGroupsEnabled,
  sidebarWidth,
  onSidebarWidthChange,
  revealGroupRequest
}) => {
  const [groupFilterQuery, setGroupFilterQuery] = useState('');
  const deferredFilterQuery = useDeferredValue(groupFilterQuery);
  const EMPTY_EXPANDED_SET = useMemo(() => new Set<string>(), []);
  const [expandedState, setExpandedState] = useState<{ projectId: string | null; ids: Set<string> }>({
    projectId: null,
    ids: EMPTY_EXPANDED_SET,
  });
  const expandedGroups =
    currentProject?.id && expandedState.projectId === currentProject.id
      ? expandedState.ids
      : EMPTY_EXPANDED_SET;
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(600);
  const [highlightedGroupId, setHighlightedGroupId] = useState<string | null>(null);
  const [hoveredGroupTooltip, setHoveredGroupTooltip] = useState<{
    id: string;
    name: string;
    top: number;
    left: number;
    placeBelow: boolean;
  } | null>(null);

  const groupRenameInputRef = useRef<HTMLInputElement>(null);
  const groupFilterInputRef = useRef<HTMLInputElement>(null);
  const groupTreeContainerRef = useRef<HTMLDivElement>(null);
  const pendingScrollToGroupIdRef = useRef<string | null>(null);
  const pendingRevealGroupIdRef = useRef<string | null>(null);
  const pendingRestoreScrollTopRef = useRef<number | null>(null);
  const latestScrollTopToSaveRef = useRef<{ projectId: string; top: number } | null>(null);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const tooltipRafRef = useRef<number | null>(null);
  const currentProjectIdRef = useRef<string | null>(currentProject?.id || null);
  currentProjectIdRef.current = currentProject?.id || null;

  const setExpandedGroups = useCallback((updater: React.SetStateAction<Set<string>>) => {
    const pid = currentProjectIdRef.current;
    setExpandedState(prev => {
      const activePrev = pid && prev.projectId === pid ? prev.ids : EMPTY_EXPANDED_SET;
      const nextIds = typeof updater === 'function' ? updater(activePrev) : updater;
      if (nextIds === activePrev && prev.projectId === pid) return prev;
      return { projectId: pid, ids: nextIds };
    });
  }, [EMPTY_EXPANDED_SET]);

  const flushSavedScrollTop = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    const pending = latestScrollTopToSaveRef.current;
    if (pending) {
      saveGroupTreeScrollTopForProject(pending.projectId, pending.top);
      latestScrollTopToSaveRef.current = null;
    }
  }, []);

  const scheduleSaveScrollTop = useCallback((projectId: string, top: number) => {
    latestScrollTopToSaveRef.current = { projectId, top };
    if (scrollSaveTimerRef.current !== null) {
      clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = setTimeout(() => {
      scrollSaveTimerRef.current = null;
      const pending = latestScrollTopToSaveRef.current;
      if (pending) {
        saveGroupTreeScrollTopForProject(pending.projectId, pending.top);
        latestScrollTopToSaveRef.current = null;
      }
    }, 100);
  }, []);

  interface DragState {
    groupIds: string[];
    groupName: string;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    isDragging: boolean;
  }

  // Pointer drag and drop state
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<{ groupId: string; position: 'before' | 'inside' | 'after' } | null>(null);
  const [isOverRootDropZone, setIsOverRootDropZone] = useState(false);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);

  const draggingGroupIdsSet = useMemo(
    () => new Set(dragState?.isDragging ? dragState.groupIds : []),
    [dragState?.isDragging, dragState?.groupIds]
  );
  const isAnyGroupDragging = draggingGroupIdsSet.size > 0;

  const dragRef = useRef<DragState | null>(null);
  dragRef.current = dragState;

  const dropTargetRef = useRef<{ groupId: string; position: 'before' | 'inside' | 'after' } | null>(null);
  dropTargetRef.current = dropTarget;

  const isOverRootRef = useRef(false);
  isOverRootRef.current = isOverRootDropZone;

  const lastPointerCoords = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // O(1) selected group lookup
  const selectedGroupIdsSet = useMemo(() => new Set(selectedGroupIds), [selectedGroupIds]);

  // Selected groups enabled/disabled and deletable aggregate state for header bulk buttons
  const selectedGroupsState = useMemo(() => {
    if (!currentProject || selectedGroupIds.length === 0) {
      return { total: 0, deletableCount: 0, anyDisabled: false, allEnabled: false };
    }
    let total = 0;
    let deletableCount = 0;
    let anyDisabled = false;
    for (let i = 0; i < currentProject.groups.length; i++) {
      const g = currentProject.groups[i];
      if (g.name !== 'Корзина' && selectedGroupIdsSet.has(g.id)) {
        total++;
        if (g.name !== 'Все фразы') deletableCount++;
        if (g.enabled === false) anyDisabled = true;
      }
    }
    if (total === 0) return { total: 0, deletableCount: 0, anyDisabled: false, allEnabled: false };
    return {
      total,
      deletableCount,
      anyDisabled,
      allEnabled: !anyDisabled
    };
  }, [currentProject?.groups, selectedGroupIds.length, selectedGroupIdsSet]);

  // Precompute group maps and lowercased search index ONLY when project groups change
  const { groupsByParentId, groupById, parentMap, searchIndex } = useMemo(() => {
    const byParent = new Map<string | undefined, Group[]>();
    const byId = new Map<string, Group>();
    const pMap = new Map<string, string | undefined>();
    const idx: { id: string; parentId?: string; nameLower: string }[] = [];

    if (!currentProject) {
      return { groupsByParentId: byParent, groupById: byId, parentMap: pMap, searchIndex: idx };
    }

    const groups = currentProject.groups;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      byId.set(g.id, g);
      pMap.set(g.id, g.parentId);
      if (g.name === 'Корзина') continue;

      const pid = g.parentId;
      let list = byParent.get(pid);
      if (!list) {
        list = [];
        byParent.set(pid, list);
      }
      list.push(g);
      idx.push({ id: g.id, parentId: pid, nameLower: g.name.toLowerCase() });
    }

    return { groupsByParentId: byParent, groupById: byId, parentMap: pMap, searchIndex: idx };
  }, [currentProject?.groups]);

  const trimmedDeferredQuery = deferredFilterQuery.trim();
  const lowerDeferredQuery = trimmedDeferredQuery.toLowerCase();
  const isFiltering = Boolean(trimmedDeferredQuery);

  // Fast group search and matching descendant branch calculation over pre-lowercased index
  const { matchingGroupIds, visibleGroupIds, groupsWithMatchingDescendants } = useMemo(() => {
    if (!currentProject || !lowerDeferredQuery) {
      return {
        matchingGroupIds: new Set<string>(),
        visibleGroupIds: new Set<string>(),
        groupsWithMatchingDescendants: new Set<string>()
      };
    }

    const matching = new Set<string>();
    const visible = new Set<string>();
    const withMatchingDesc = new Set<string>();
    const tokens = lowerDeferredQuery.split(/\s+/).filter(Boolean);
    const hasMultiTokens = tokens.length > 1;

    for (let i = 0; i < searchIndex.length; i++) {
      const entry = searchIndex[i];
      let isMatch = entry.nameLower.includes(lowerDeferredQuery);
      if (!isMatch && hasMultiTokens) {
        isMatch = true;
        for (let t = 0; t < tokens.length; t++) {
          if (!entry.nameLower.includes(tokens[t])) {
            isMatch = false;
            break;
          }
        }
      }
      if (isMatch) {
        matching.add(entry.id);
        visible.add(entry.id);
      }
    }

    matching.forEach((matchId) => {
      let currParentId = parentMap.get(matchId);
      while (currParentId) {
        if (withMatchingDesc.has(currParentId)) break; // Ancestor chain already marked
        visible.add(currParentId);
        withMatchingDesc.add(currParentId);
        currParentId = parentMap.get(currParentId);
      }
    });

    return {
      matchingGroupIds: matching,
      visibleGroupIds: visible,
      groupsWithMatchingDescendants: withMatchingDesc
    };
  }, [currentProject, lowerDeferredQuery, searchIndex, parentMap]);

  // Flatten currently visible tree rows in exact top-to-bottom visual order for virtualization & Shift-selection
  const flatVisibleRows = useMemo<FlatGroupRow[]>(() => {
    if (!currentProject) return [];
    if (isFiltering && matchingGroupIds.size === 0) return [];

    const rows: FlatGroupRow[] = [];
    const visited = new Set<string>();

    const walk = (parentId: string | undefined, depth: number) => {
      const allChildren = groupsByParentId.get(parentId) || [];
      for (let i = 0; i < allChildren.length; i++) {
        const group = allChildren[i];
        if (visited.has(group.id)) continue;
        if (isFiltering && !visibleGroupIds.has(group.id)) continue;
        visited.add(group.id);

        const groupChildren = groupsByParentId.get(group.id) || [];
        let hasChildren = false;
        if (isFiltering) {
          for (let c = 0; c < groupChildren.length; c++) {
            if (visibleGroupIds.has(groupChildren[c].id)) {
              hasChildren = true;
              break;
            }
          }
        } else {
          hasChildren = groupChildren.length > 0;
        }

        const isExpanded = isFiltering
          ? (groupsWithMatchingDescendants.has(group.id) || expandedGroups.has(group.id))
          : expandedGroups.has(group.id);

        rows.push({ group, depth, isExpanded, hasChildren });
        if (isExpanded && hasChildren) {
          walk(group.id, depth + 1);
        }
      }
    };

    walk(undefined, 0);
    return rows;
  }, [
    currentProject,
    isFiltering,
    matchingGroupIds.size,
    groupsByParentId,
    visibleGroupIds,
    groupsWithMatchingDescendants,
    expandedGroups
  ]);

  const visibleOrderedIds = useMemo(
    () => flatVisibleRows.map(r => r.group.id),
    [flatVisibleRows]
  );

  const flatVisibleRowsRef = useRef<FlatGroupRow[]>(flatVisibleRows);
  flatVisibleRowsRef.current = flatVisibleRows;

  const visibleOrderedIdsRef = useRef<string[]>(visibleOrderedIds);
  visibleOrderedIdsRef.current = visibleOrderedIds;

  const isFilteringRef = useRef<boolean>(isFiltering);
  isFilteringRef.current = isFiltering;

  // Observe container height for accurate virtualization window
  useEffect(() => {
    const el = groupTreeContainerRef.current;
    if (!el) return;
    setContainerHeight(el.clientHeight || 600);

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const h = entry.contentRect.height;
          if (h > 0) setContainerHeight(h);
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  // Refs for reveal-group and persistence effects
  const groupByIdRef = useRef(groupById);
  groupByIdRef.current = groupById;
  const parentMapRef = useRef(parentMap);
  parentMapRef.current = parentMap;
  const groupFilterQueryRef = useRef(groupFilterQuery);
  groupFilterQueryRef.current = groupFilterQuery;
  const visibleGroupIdsRef = useRef(visibleGroupIds);
  visibleGroupIdsRef.current = visibleGroupIds;

  // Restore expanded groups & queue scroll restoration whenever active project loads or switches
  useEffect(() => {
    flushSavedScrollTop();
    const pid = currentProject?.id || null;
    if (!pid) {
      pendingRestoreScrollTopRef.current = null;
      setExpandedState({ projectId: null, ids: EMPTY_EXPANDED_SET });
      setScrollTop(0);
      return;
    }

    const savedExpanded = loadSavedExpandedGroups(pid);
    const validExpanded = new Set<string>();
    savedExpanded.forEach(id => {
      if (groupByIdRef.current.has(id)) {
        validExpanded.add(id);
      }
    });
    pendingRestoreScrollTopRef.current = loadSavedGroupTreeScrollTop(pid);
    setExpandedState({ projectId: pid, ids: validExpanded });
  }, [currentProject?.id, EMPTY_EXPANDED_SET, flushSavedScrollTop]);

  // Persist expanded groups whenever they change for the active project
  useEffect(() => {
    if (!expandedState.projectId) return;
    saveExpandedGroupsForProject(expandedState.projectId, expandedState.ids);
  }, [expandedState]);

  // Restore scroll position once expanded groups for the active project are rendered
  useLayoutEffect(() => {
    const pid = currentProject?.id || null;
    if (!pid || expandedState.projectId !== pid) return;
    const targetScroll = pendingRestoreScrollTopRef.current;
    if (targetScroll === null) return;

    const el = groupTreeContainerRef.current;
    if (!el) return;
    if (targetScroll > 0 && el.clientHeight === 0) return;

    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const clamped = Math.min(targetScroll, maxScroll);
    el.scrollTop = clamped;
    setScrollTop(el.scrollTop);
    pendingRestoreScrollTopRef.current = null;
  }, [currentProject?.id, expandedState.projectId, flatVisibleRows.length, containerHeight]);

  // Reset scroll to top ONLY when filter query actively changes (skip initial mount & jump reveals)
  const prevLowerDeferredQueryRef = useRef(lowerDeferredQuery);
  useEffect(() => {
    if (prevLowerDeferredQueryRef.current === lowerDeferredQuery) return;
    prevLowerDeferredQueryRef.current = lowerDeferredQuery;
    if (pendingRevealGroupIdRef.current) return;
    if (groupTreeContainerRef.current) {
      groupTreeContainerRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [lowerDeferredQuery]);

  // Expand all ancestor subgroups & queue scroll when jumping from "В других группах"
  useEffect(() => {
    if (!revealGroupRequest) return;
    const targetId = revealGroupRequest.groupId;
    if (!targetId) return;

    const pMap = parentMapRef.current;
    const ancestors: string[] = [];
    let currParentId = pMap.get(targetId);
    const visited = new Set<string>([targetId]);
    while (currParentId && !visited.has(currParentId)) {
      visited.add(currParentId);
      ancestors.push(currParentId);
      currParentId = pMap.get(currParentId);
    }

    if (ancestors.length > 0) {
      setExpandedGroups(prev => {
        let changed = false;
        for (let i = 0; i < ancestors.length; i++) {
          if (!prev.has(ancestors[i])) {
            changed = true;
            break;
          }
        }
        if (!changed) return prev;
        const next = new Set(prev);
        for (let i = 0; i < ancestors.length; i++) {
          next.add(ancestors[i]);
        }
        return next;
      });
    }

    if (groupFilterQueryRef.current.trim() && !visibleGroupIdsRef.current.has(targetId)) {
      setGroupFilterQuery('');
    }

    pendingRevealGroupIdRef.current = targetId;
  }, [revealGroupRequest]);

  // Scroll jumped-to group comfortably into view once ancestors are expanded & filter flushed
  useEffect(() => {
    const targetId = pendingRevealGroupIdRef.current;
    if (!targetId) return;
    if (groupFilterQuery.trim() === '' && isFiltering) return;

    const idx = flatVisibleRows.findIndex(r => r.group.id === targetId);
    if (idx === -1) return;

    pendingRevealGroupIdRef.current = null;
    const el = groupTreeContainerRef.current;
    if (el) {
      const rowTop = 12 + idx * ROW_HEIGHT;
      const centeredScroll = Math.max(0, rowTop - Math.floor((el.clientHeight - ROW_HEIGHT) / 2));
      el.scrollTop = centeredScroll;
      setScrollTop(el.scrollTop);
      if (currentProjectIdRef.current && !isFilteringRef.current) {
        saveGroupTreeScrollTopForProject(currentProjectIdRef.current, el.scrollTop);
      }
    }

    setHighlightedGroupId(targetId);
  }, [flatVisibleRows, groupFilterQuery, isFiltering]);

  // Clear temporary jump highlight after brief visual confirmation
  useEffect(() => {
    if (!highlightedGroupId) return;
    const timer = setTimeout(() => {
      setHighlightedGroupId(prev => (prev === highlightedGroupId ? null : prev));
    }, 1800);
    return () => clearTimeout(timer);
  }, [highlightedGroupId]);

  // Ensure newly created subgroup scrolls into view & focuses rename input
  useEffect(() => {
    const targetId = pendingScrollToGroupIdRef.current;
    if (!targetId) return;
    const idx = flatVisibleRows.findIndex(r => r.group.id === targetId);
    if (idx === -1) return;

    pendingScrollToGroupIdRef.current = null;
    const el = groupTreeContainerRef.current;
    if (el) {
      const rowTop = idx * ROW_HEIGHT;
      const rowBottom = rowTop + ROW_HEIGHT;
      if (rowTop < el.scrollTop) {
        el.scrollTop = rowTop;
        setScrollTop(rowTop);
      } else if (rowBottom > el.scrollTop + el.clientHeight) {
        const nextScroll = Math.max(0, rowBottom - el.clientHeight + 12);
        el.scrollTop = nextScroll;
        setScrollTop(nextScroll);
      }
      if (currentProjectIdRef.current && !isFilteringRef.current) {
        saveGroupTreeScrollTopForProject(currentProjectIdRef.current, el.scrollTop);
      }
    }
    requestAnimationFrame(() => {
      if (groupRenameInputRef.current) {
        groupRenameInputRef.current.focus();
        const len = groupRenameInputRef.current.value.length;
        groupRenameInputRef.current.setSelectionRange(len, len);
      }
    });
  }, [flatVisibleRows]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      flushSavedScrollTop();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushSavedScrollTop();
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, [flushSavedScrollTop]);

  const clearGroupTooltip = useCallback(() => {
    if (tooltipRafRef.current !== null) {
      cancelAnimationFrame(tooltipRafRef.current);
      tooltipRafRef.current = null;
    }
    setHoveredGroupTooltip(null);
  }, []);

  const scheduleGroupTooltipCheck = useCallback((rowEl: HTMLDivElement, group: Group) => {
    if (tooltipRafRef.current !== null) {
      cancelAnimationFrame(tooltipRafRef.current);
    }
    tooltipRafRef.current = requestAnimationFrame(() => {
      tooltipRafRef.current = null;
      const spanEl = rowEl.querySelector('[data-group-name-text="true"]') as HTMLElement | null;
      if (!spanEl) return;
      if (spanEl.scrollWidth <= spanEl.clientWidth + 1) {
        setHoveredGroupTooltip(prev => (prev?.id === group.id ? null : prev));
        return;
      }
      const rowRect = rowEl.getBoundingClientRect();
      const spanRect = spanEl.getBoundingClientRect();
      const maxTooltipWidth = 420;
      const left = Math.max(8, Math.min(spanRect.left, window.innerWidth - maxTooltipWidth - 12));
      const placeBelow = rowRect.top < 72;
      const top = placeBelow ? rowRect.bottom + 6 : rowRect.top - 6;
      setHoveredGroupTooltip({
        id: group.id,
        name: group.name,
        top,
        left,
        placeBelow,
      });
    });
  }, []);

  const handleContainerScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    clearGroupTooltip();
    const nextTop = e.currentTarget.scrollTop;
    const pid = currentProjectIdRef.current;
    if (pid && !isFilteringRef.current && pendingRestoreScrollTopRef.current === null) {
      scheduleSaveScrollTop(pid, nextTop);
    }
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(nextTop);
    });
  }, [clearGroupTooltip, scheduleSaveScrollTop]);

  const toggleGroupExpand = useCallback((id: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleStartRename = useCallback((group: Group) => {
    clearGroupTooltip();
    setEditingGroupId(group.id);
    setEditingGroupName(group.name);
    setTimeout(() => {
      groupRenameInputRef.current?.focus();
      groupRenameInputRef.current?.select();
    }, 50);
  }, [clearGroupTooltip]);

  const handleSaveRename = useCallback(() => {
    if (editingGroupId && editingGroupName) {
      const target = groupById.get(editingGroupId);
      if (target) {
        let finalName = editingGroupName.trim();
        if (editingGroupName.endsWith(' / ') || editingGroupName.endsWith(' /')) {
          finalName = editingGroupName.trimEnd() + ' ';
        }
        if (finalName) {
          onRenameGroup(target, finalName);
        }
      }
    }
    setEditingGroupId(null);
  }, [editingGroupId, editingGroupName, groupById, onRenameGroup]);

  const handleCreateSubgroup = useCallback((parentGroup: Group) => {
    setExpandedGroups(prev => {
      if (prev.has(parentGroup.id)) return prev;
      const next = new Set(prev);
      next.add(parentGroup.id);
      return next;
    });
    const defaultName = `${parentGroup.name} / `;
    const newId = onCreateGroup(parentGroup.id);
    if (typeof newId === 'string') {
      pendingScrollToGroupIdRef.current = newId;
      setEditingGroupId(newId);
      setEditingGroupName(defaultName);
      setTimeout(() => {
        if (groupRenameInputRef.current) {
          groupRenameInputRef.current.focus();
          const len = groupRenameInputRef.current.value.length;
          groupRenameInputRef.current.setSelectionRange(len, len);
        }
      }, 50);
    }
  }, [onCreateGroup]);

  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      const newW = Math.max(200, Math.min(600, startWidth + delta));
      onSidebarWidthChange(newW);
    };

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleRowMouseDown = (e: React.MouseEvent, group: Group) => {
    // Only primary (left) button
    if (e.button !== 0) return;
    if (editingGroupId || group.name === 'Корзина') return;

    const target = e.target as HTMLElement;
    // Don't initiate drag if clicking buttons, inputs, chevrons, or other controls
    if (target.closest('button, input, [data-no-drag]')) return;

    if (e.shiftKey) {
      e.preventDefault();
    }

    const startX = e.clientX;
    const startY = e.clientY;
    lastPointerCoords.current = { x: startX, y: startY };

    // If the dragged group is part of a multi-selection, drag all selected movable groups together
    const movableSelectedIds = selectedGroupIds.filter(id => {
      const g = groupById.get(id);
      return g && g.name !== 'Корзина' && g.name !== 'Все фразы';
    });
    const isMultiDrag = movableSelectedIds.length > 1 && movableSelectedIds.includes(group.id);
    const dragIds = isMultiDrag ? movableSelectedIds : [group.id];

    // Precompute blocked drop targets: all dragged groups + all their descendants
    const blockedTargetIds = new Set<string>();
    const collectBlocked = (gid: string) => {
      if (blockedTargetIds.has(gid)) return;
      blockedTargetIds.add(gid);
      const children = groupsByParentId.get(gid) || [];
      for (const ch of children) {
        collectBlocked(ch.id);
      }
    };
    dragIds.forEach(collectBlocked);

    const initialDrag: DragState = {
      groupIds: dragIds,
      groupName: group.name,
      startX,
      startY,
      currentX: startX,
      currentY: startY,
      isDragging: false,
    };
    setDragState(initialDrag);
    dragRef.current = initialDrag;
    setDropTarget(null);
    dropTargetRef.current = null;
    setIsOverRootDropZone(false);
    isOverRootRef.current = false;

    let animationFrameId: number | null = null;

    const calculateTarget = (clientX: number, clientY: number) => {
      const container = groupTreeContainerRef.current;
      if (!container) return;

      const elements = document.elementsFromPoint(clientX, clientY);

      // 1. Check if over root drop zone
      const rootEl = elements.find(el => el.getAttribute('data-root-drop-zone') === 'true');
      if (rootEl) {
        setIsOverRootDropZone(true);
        isOverRootRef.current = true;
        setDropTarget(null);
        dropTargetRef.current = null;
        return;
      }

      // 2. Check if over a group row
      const rowEl = elements.find(el => el.hasAttribute('data-group-id')) as HTMLElement | undefined;
      if (rowEl) {
        const targetId = rowEl.getAttribute('data-group-id');
        if (targetId && !blockedTargetIds.has(targetId)) {
          const rect = rowEl.getBoundingClientRect();
          const offset = clientY - rect.top;
          const height = rect.height;

          let pos: 'before' | 'inside' | 'after';
          if (offset < height * 0.25) pos = 'before';
          else if (offset > height * 0.75) pos = 'after';
          else pos = 'inside';

          setIsOverRootDropZone(false);
          isOverRootRef.current = false;
          const nextTarget = { groupId: targetId, position: pos };
          setDropTarget(nextTarget);
          dropTargetRef.current = nextTarget;
          return;
        }
      }

      // 3. Check if hovering inside the container below all group rows (O(1) height check)
      const cRect = container.getBoundingClientRect();
      if (
        clientX >= cRect.left &&
        clientX <= cRect.right &&
        clientY >= cRect.top &&
        clientY <= cRect.bottom
      ) {
        const rowCount = flatVisibleRowsRef.current.length;
        if (rowCount > 0) {
          const contentBottomViewportY = cRect.top + 12 + rowCount * ROW_HEIGHT - container.scrollTop;
          if (clientY > contentBottomViewportY) {
            setIsOverRootDropZone(true);
            isOverRootRef.current = true;
            setDropTarget(null);
            dropTargetRef.current = null;
            return;
          }
        }
      }

      setIsOverRootDropZone(false);
      isOverRootRef.current = false;
      setDropTarget(null);
      dropTargetRef.current = null;
    };

    // Fast mouse wheel scroll handler - works smoothly and rapidly while holding the left button!
    const handleWindowWheel = (wheelEvent: WheelEvent) => {
      const container = groupTreeContainerRef.current;
      if (!container) return;

      const cRect = container.getBoundingClientRect();
      const margin = 120;
      if (
        wheelEvent.clientX >= cRect.left - margin &&
        wheelEvent.clientX <= cRect.right + margin &&
        wheelEvent.clientY >= cRect.top - 60 &&
        wheelEvent.clientY <= cRect.bottom + 60
      ) {
        wheelEvent.preventDefault();
        wheelEvent.stopPropagation();
        container.scrollTop += wheelEvent.deltaY * 3.2;

        if (dragRef.current?.isDragging) {
          calculateTarget(lastPointerCoords.current.x, lastPointerCoords.current.y);
        }
      }
    };

    // Edge auto-scrolling loop
    const autoScrollLoop = () => {
      const container = groupTreeContainerRef.current;
      if (container && dragRef.current?.isDragging) {
        const cRect = container.getBoundingClientRect();
        const clientY = lastPointerCoords.current.y;
        const topThreshold = cRect.top + 60;
        const bottomThreshold = cRect.bottom - 60;

        if (clientY >= cRect.top && clientY <= topThreshold) {
          const factor = (topThreshold - clientY) / 60;
          container.scrollTop -= Math.max(5, factor * 26);
          calculateTarget(lastPointerCoords.current.x, lastPointerCoords.current.y);
        } else if (clientY <= cRect.bottom && clientY >= bottomThreshold) {
          const factor = (clientY - bottomThreshold) / 60;
          container.scrollTop += Math.max(5, factor * 26);
          calculateTarget(lastPointerCoords.current.x, lastPointerCoords.current.y);
        }
      }
      animationFrameId = requestAnimationFrame(autoScrollLoop);
    };

    const cleanupListeners = () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
      window.removeEventListener('wheel', handleWindowWheel);
      window.removeEventListener('keydown', handleWindowKeyDown);
      document.body.style.userSelect = '';
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
    };

    const handleWindowMouseMove = (moveEvent: MouseEvent) => {
      lastPointerCoords.current = { x: moveEvent.clientX, y: moveEvent.clientY };

      const dist = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
      if (dist > 4) {
        document.body.style.userSelect = 'none';
        setDragState(prev => prev ? {
          ...prev,
          currentX: moveEvent.clientX,
          currentY: moveEvent.clientY,
          isDragging: true
        } : null);
        if (dragRef.current) {
          dragRef.current.isDragging = true;
          dragRef.current.currentX = moveEvent.clientX;
          dragRef.current.currentY = moveEvent.clientY;
        }
        calculateTarget(moveEvent.clientX, moveEvent.clientY);
      }
    };

    const handleWindowMouseUp = (upEvent: MouseEvent) => {
      cleanupListeners();

      const wasDragging = dragRef.current?.isDragging;
      const activeTarget = dropTargetRef.current;
      const activeOverRoot = isOverRootRef.current;

      setDragState(null);
      dragRef.current = null;
      setDropTarget(null);
      dropTargetRef.current = null;
      setIsOverRootDropZone(false);
      isOverRootRef.current = false;

      if (wasDragging) {
        upEvent.preventDefault();
        upEvent.stopPropagation();

        if (activeOverRoot) {
          onMoveGroup(dragIds, null, 'root-end');
        } else if (activeTarget && !blockedTargetIds.has(activeTarget.groupId)) {
          if (activeTarget.position === 'inside') {
            setExpandedGroups(prev => {
              if (prev.has(activeTarget.groupId)) return prev;
              const next = new Set(prev);
              next.add(activeTarget.groupId);
              return next;
            });
          }
          onMoveGroup(dragIds, activeTarget.groupId, activeTarget.position);
        }
      } else {
        // Normal / Shift / Ctrl click: pass currently visible filtered order when filter is active
        onSelectGroup(
          group.id,
          upEvent.shiftKey,
          upEvent.ctrlKey || upEvent.metaKey,
          isFilteringRef.current ? visibleOrderedIdsRef.current : undefined
        );
      }
    };

    const handleWindowKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        cleanupListeners();
        setDragState(null);
        dragRef.current = null;
        setDropTarget(null);
        dropTargetRef.current = null;
        setIsOverRootDropZone(false);
        isOverRootRef.current = false;
      }
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    window.addEventListener('wheel', handleWindowWheel, { passive: false });
    window.addEventListener('keydown', handleWindowKeyDown);
    animationFrameId = requestAnimationFrame(autoScrollLoop);
  };

  // Compute virtualized slice of rows
  const totalHeight = flatVisibleRows.length * ROW_HEIGHT;
  const effectiveScrollTop = Math.max(0, Math.min(scrollTop, Math.max(0, totalHeight - containerHeight)));
  const startIndex = Math.max(0, Math.floor(effectiveScrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    flatVisibleRows.length,
    Math.ceil((effectiveScrollTop + (containerHeight || 600)) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleSlice = flatVisibleRows.slice(startIndex, endIndex);
  const queryLen = trimmedDeferredQuery.length;

  return (
    <>
      <div 
        style={{ width: `${sidebarWidth}px`, minWidth: `${sidebarWidth}px`, maxWidth: `${sidebarWidth}px` }}
        className="bg-white border-r border-slate-200 flex flex-col shadow-sm z-10 shrink-0 relative"
      >
        <div className="px-3 py-3.5 border-b border-slate-200 flex justify-between items-center gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FolderTree size={16} className="text-slate-400 shrink-0" />
            <h2 className="font-black text-slate-400 uppercase text-[9px] tracking-[0.2em] truncate">Дерево групп</h2>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {/* Bulk Toggle Power Button */}
            {onBulkToggleGroupsEnabled && (
              <button 
                type="button"
                onClick={onBulkToggleGroupsEnabled} 
                disabled={selectedGroupIds.length === 0}
                className={`p-1.5 rounded-lg transition-colors border shadow-2xs flex items-center gap-1 cursor-pointer ${
                  selectedGroupsState.total === 0
                    ? 'opacity-40 cursor-not-allowed text-slate-300 border-slate-100'
                    : selectedGroupsState.allEnabled
                    ? 'bg-emerald-50 text-emerald-600 border-emerald-300 hover:bg-emerald-100 font-bold'
                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-emerald-50 hover:text-emerald-600 hover:border-emerald-200 font-bold'
                }`}
                title={
                  selectedGroupsState.total === 0
                    ? 'Выберите группы для включения/выключения'
                    : selectedGroupsState.anyDisabled
                    ? `Включить все выбранные группы (${selectedGroupsState.total})`
                    : `Выключить все выбранные группы (${selectedGroupsState.total})`
                }
              >
                <Power size={14} className={selectedGroupsState.allEnabled ? "stroke-[2.5]" : "stroke-[2]"} />
                {selectedGroupIds.length > 1 && (
                  <span className="text-[10px] font-black">{selectedGroupIds.length}</span>
                )}
              </button>
            )}

            {onOpenBatchReplaceGroups && (
              <button 
                type="button"
                onClick={onOpenBatchReplaceGroups} 
                disabled={selectedGroupIds.length === 0}
                className={`p-1.5 rounded-lg transition-colors border shadow-2xs flex items-center gap-1 cursor-pointer ${
                  selectedGroupIds.length > 1
                    ? 'bg-blue-50 text-blue-600 border-blue-200 hover:bg-blue-100 font-bold'
                    : selectedGroupIds.length === 1
                    ? 'hover:bg-slate-100 text-slate-600 border-slate-200'
                    : 'opacity-40 cursor-not-allowed text-slate-300 border-slate-100'
                }`}
                title={selectedGroupIds.length > 0 
                  ? `Найти и заменить в названиях выбранных групп (${selectedGroupIds.length})` 
                  : 'Выберите группы для замены в названиях'}
              >
                <Replace size={15} />
                {selectedGroupIds.length > 1 && (
                  <span className="text-[10px] font-black">{selectedGroupIds.length}</span>
                )}
              </button>
            )}

            {onBulkDeleteGroups && (
              <button
                type="button"
                onClick={onBulkDeleteGroups}
                disabled={selectedGroupsState.deletableCount === 0}
                className={`p-1.5 rounded-lg transition-colors border shadow-2xs flex items-center gap-1 cursor-pointer ${
                  selectedGroupsState.deletableCount > 1
                    ? 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100 font-bold'
                    : selectedGroupsState.deletableCount === 1
                    ? 'hover:bg-red-50 text-slate-600 hover:text-red-600 border-slate-200 hover:border-red-200'
                    : 'opacity-40 cursor-not-allowed text-slate-300 border-slate-100'
                }`}
                title={
                  selectedGroupsState.deletableCount > 0
                    ? `Удалить выбранные группы (${selectedGroupsState.deletableCount})`
                    : 'Выберите группы для удаления'
                }
              >
                <Trash2 size={15} />
                {selectedGroupsState.deletableCount > 1 && (
                  <span className="text-[10px] font-black">{selectedGroupsState.deletableCount}</span>
                )}
              </button>
            )}

            <button 
              type="button"
              onClick={() => onCreateGroup()} 
              className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 transition-colors border border-slate-200 shadow-sm cursor-pointer"
              title="Создать группу верхнего уровня"
            >
              <FolderPlus size={16} />
            </button>
          </div>
        </div>

        {/* Group Search / Partial Word Filter */}
        <div className="p-2.5 border-b border-slate-200/80 bg-slate-50/70">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              ref={groupFilterInputRef}
              type="text"
              value={groupFilterQuery}
              onChange={(e) => setGroupFilterQuery(e.target.value)}
              placeholder="Фильтр по части слова..."
              className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-2xs"
            />
            {groupFilterQuery && (
              <button
                type="button"
                onClick={() => {
                  setGroupFilterQuery('');
                  groupFilterInputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
          {groupFilterQuery.trim() && (
            <div className="mt-1.5 flex items-center justify-between px-1 text-[10px]">
              <span className="text-slate-500 font-medium">
                Найдено групп: <strong className="text-blue-600 font-bold">{matchingGroupIds.size}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setGroupFilterQuery('');
                  groupFilterInputRef.current?.focus();
                }}
                className="text-slate-400 hover:text-blue-600 underline cursor-pointer text-[10px]"
              >
                Сбросить
              </button>
            </div>
          )}
        </div>

        <div 
          ref={groupTreeContainerRef}
          onScroll={handleContainerScroll}
          className="flex-1 overflow-y-auto p-3 custom-scrollbar flex flex-col"
        >
          {currentProject ? (
            <>
              <div className="flex-1">
                {isFiltering && matchingGroupIds.size === 0 ? (
                  <div className="py-8 px-3 text-center flex flex-col items-center justify-center">
                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                      <Search size={16} />
                    </div>
                    <p className="text-xs text-slate-700 font-bold mb-0.5">Группы не найдены</p>
                    <p className="text-[11px] text-slate-400 max-w-[200px] mb-3 leading-snug">
                      Нет групп, содержащих «{trimmedDeferredQuery}»
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setGroupFilterQuery('');
                        groupFilterInputRef.current?.focus();
                      }}
                      className="px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                    >
                      Сбросить фильтр
                    </button>
                  </div>
                ) : (
                  <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
                    {visibleSlice.map((row, sliceIdx) => {
                      const rowIndex = startIndex + sliceIdx;
                      const { group, depth, isExpanded, hasChildren } = row;
                      const isSelected = selectedGroupIdsSet.has(group.id);
                      const isEditing = editingGroupId === group.id;
                      const isEnabled = group.enabled !== false;
                      const count = groupCounts.get(group.id) || 0;
                      const isBeingDragged = draggingGroupIdsSet.has(group.id);
                      const isTarget = dropTarget?.groupId === group.id && !isBeingDragged;
                      const targetPos = dropTarget?.position;
                      const indentPx = depth * 12;

                      return (
                        <div
                          key={group.id}
                          style={{
                            position: 'absolute',
                            top: `${rowIndex * ROW_HEIGHT}px`,
                            left: 0,
                            right: 0,
                            height: `${ROW_HEIGHT}px`,
                            paddingLeft: `${indentPx}px`,
                          }}
                          className="flex flex-col justify-center"
                        >
                          {depth > 0 && (
                            <div
                              style={{ left: `${indentPx - 1}px` }}
                              className="absolute top-0 bottom-0 w-px bg-slate-100 pointer-events-none"
                            />
                          )}

                          {isTarget && targetPos === 'before' && (
                            <div
                              style={{ left: `${indentPx}px` }}
                              className="absolute -top-1 right-0 z-30 flex items-center pointer-events-none"
                            >
                              <div className="w-2.5 h-2.5 rounded-full bg-blue-600 shadow-md ring-2 ring-white -ml-1 shrink-0" />
                              <div className="h-1 flex-1 bg-blue-600 rounded-full shadow-md" />
                            </div>
                          )}

                          {isTarget && targetPos === 'after' && (
                            <div
                              style={{ left: `${indentPx}px` }}
                              className="absolute -bottom-1 right-0 z-30 flex items-center pointer-events-none"
                            >
                              <div className="w-2.5 h-2.5 rounded-full bg-blue-600 shadow-md ring-2 ring-white -ml-1 shrink-0" />
                              <div className="h-1 flex-1 bg-blue-600 rounded-full shadow-md" />
                            </div>
                          )}

                          <div
                            data-group-id={group.id}
                            onMouseDown={(e) => {
                              clearGroupTooltip();
                              handleRowMouseDown(e, group);
                            }}
                            onMouseEnter={(e) => {
                              if (isEditing || isAnyGroupDragging) return;
                              const target = e.target as HTMLElement;
                              if (target.closest('button')) return;
                              scheduleGroupTooltipCheck(e.currentTarget, group);
                            }}
                            onMouseMove={(e) => {
                              if (isEditing || isAnyGroupDragging) return;
                              const target = e.target as HTMLElement;
                              if (target.closest('button')) {
                                if (hoveredGroupTooltip?.id === group.id) clearGroupTooltip();
                              } else if (hoveredGroupTooltip?.id !== group.id) {
                                scheduleGroupTooltipCheck(e.currentTarget, group);
                              }
                            }}
                            onMouseLeave={() => {
                              clearGroupTooltip();
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (group.name !== 'Все фразы' && group.name !== 'Корзина') {
                                handleStartRename(group);
                              }
                            }}
                            className={`group flex items-center h-[32px] px-2 rounded-lg cursor-pointer transition-colors select-none ${
                              isTarget && targetPos === 'inside'
                                ? 'ring-2 ring-blue-500 bg-blue-50/90 text-blue-800 shadow-md'
                                : highlightedGroupId === group.id
                                ? 'ring-2 ring-blue-500 bg-blue-100/90 text-blue-800 shadow-sm'
                                : isSelected
                                ? 'bg-blue-50 text-blue-700 shadow-xs'
                                : 'hover:bg-slate-50 text-slate-700'
                            } ${isBeingDragged ? 'opacity-35 bg-slate-100/90 border border-dashed border-slate-300' : ''}`}
                          >
                            <span
                              className="mr-0.5 shrink-0 flex items-center cursor-grab active:cursor-grabbing"
                              title={
                                isSelected && selectedGroupIds.length > 1
                                  ? `Потяните, чтобы перенести все выбранные группы (${selectedGroupIds.length})`
                                  : 'Потяните для перемещения группы'
                              }
                            >
                              <GripVertical
                                size={13}
                                className={`select-none transition-opacity ${
                                  isSelected && selectedGroupIds.length > 1
                                    ? 'text-blue-400 group-hover:text-blue-600 opacity-85 group-hover:opacity-100'
                                    : 'text-slate-300 group-hover:text-slate-500 opacity-30 group-hover:opacity-100'
                                }`}
                              />
                            </span>

                            <div
                              data-no-drag="true"
                              className="p-1 hover:bg-slate-200/50 rounded transition-colors shrink-0"
                              onClick={(e) => { e.stopPropagation(); toggleGroupExpand(group.id); }}
                            >
                              {hasChildren ? (
                                isExpanded ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronRight size={14} className="text-slate-400" />
                              ) : (
                                <div className="w-3.5" />
                              )}
                            </div>

                            <button
                              data-no-drag="true"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleGroupEnabled(group.id);
                              }}
                              className={`p-1 -ml-0.5 mr-1 rounded-md transition-colors cursor-pointer shrink-0 ${
                                isEnabled
                                  ? 'text-emerald-500 hover:text-emerald-600 hover:bg-emerald-50'
                                  : 'text-slate-300 hover:text-slate-500 hover:bg-slate-200/70'
                              }`}
                              title={isEnabled ? "Группа включена" : "Группа выключена"}
                            >
                              <Power size={13} className={isEnabled ? "stroke-[2.5]" : "stroke-[2]"} />
                            </button>

                            {isEditing ? (
                              <input
                                data-no-drag="true"
                                ref={groupRenameInputRef}
                                className="flex-1 min-w-0 bg-white border border-blue-400 rounded px-1.5 py-0.5 text-xs font-bold outline-none shadow-inner"
                                value={editingGroupName}
                                onChange={(e) => setEditingGroupName(e.target.value)}
                                onBlur={handleSaveRename}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveRename();
                                  if (e.key === 'Escape') setEditingGroupId(null);
                                }}
                                onClick={(e) => e.stopPropagation()}
                              />
                            ) : (
                              <span
                                data-group-name-text="true"
                                className={`text-xs flex-1 truncate ${
                                  !isEnabled
                                    ? 'text-slate-400 font-medium'
                                    : isSelected ? 'font-black' : 'font-medium'
                                }`}
                              >
                                {isFiltering
                                  ? renderHighlightedGroupName(group.name, lowerDeferredQuery, queryLen)
                                  : group.name}
                              </span>
                            )}

                            {isTarget && (
                              <span className="text-[8px] bg-blue-600 text-white font-black px-1.5 py-0.5 rounded uppercase tracking-wider animate-pulse ml-1 shrink-0">
                                {targetPos === 'inside' ? '+ в подгруппу' : targetPos === 'before' ? '↑ выше' : '↓ ниже'}
                              </span>
                            )}

                            <span className={`text-[9px] border px-1.5 py-0.5 rounded font-black ml-2 shrink-0 ${
                              !isEnabled
                                ? 'bg-slate-100/90 border-slate-200 text-slate-400 opacity-60'
                                : 'bg-white border-slate-100 opacity-60'
                            }`}>{count}</span>

                            {!isEditing && (
                              <div data-no-drag="true" className="hidden group-hover:flex gap-1 ml-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleCreateSubgroup(group); }}
                                  className="p-1 hover:text-blue-500 transition-colors bg-white/80 rounded shadow-sm border border-slate-100 cursor-pointer"
                                  title="Создать подгруппу"
                                >
                                  <Plus size={12} />
                                </button>
                                {group.name !== 'Все фразы' && group.name !== 'Корзина' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onCopyGroup(group);
                                    }}
                                    className="p-1 hover:text-blue-600 transition-colors bg-white/80 rounded shadow-sm border border-slate-100 cursor-pointer"
                                    title={`Копировать группу «${group.name}»`}
                                  >
                                    <Copy size={12} />
                                  </button>
                                )}
                                {group.name !== 'Все фразы' && group.name !== 'Корзина' && (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); onDeleteGroup(group.id); }}
                                    className="p-1 hover:text-red-500 transition-colors bg-white/80 rounded shadow-sm border border-slate-100 cursor-pointer"
                                    title="Удалить группу"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Root drop zone */}
                {isAnyGroupDragging && (
                  <div 
                    data-root-drop-zone="true"
                    className={`my-3 py-3 px-2 rounded-xl border-2 border-dashed transition-all flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-wider select-none ${
                      isOverRootDropZone 
                        ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-md scale-[1.02]' 
                        : 'border-blue-200 text-blue-600 bg-blue-50/50 hover:bg-blue-50 hover:border-blue-400'
                    }`}
                  >
                    <FolderTree size={14} className={isOverRootDropZone ? 'text-blue-600' : 'text-blue-400'} />
                    <span>В корень (верхний уровень)</span>
                  </div>
                )}
              </div>

              {/* Trash Group */}
              {trashGroup && (() => {
                const isTrashSelected = selectedGroupIdsSet.has(trashGroup.id);
                return (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <div 
                      className={`group flex items-center p-2 rounded-lg cursor-pointer transition-colors ${
                        isTrashSelected ? 'bg-red-50 text-red-700 shadow-sm' : 'hover:bg-slate-50 text-slate-500'
                      }`}
                      onClick={(e) => onSelectGroup(trashGroup.id, e.shiftKey, e.ctrlKey || e.metaKey)}
                    >
                      <Trash2 size={14} className={`mr-2 ${isTrashSelected ? 'text-red-500' : 'text-gray-300'}`} />
                      <span
                        className={`text-xs flex-1 truncate ${isTrashSelected ? 'font-black' : 'font-medium'}`}
                        title={trashGroup.name}
                      >
                        {trashGroup.name}
                      </span>
                      <span className="text-[9px] bg-white border border-slate-100 px-1.5 py-0.5 rounded font-black opacity-60 ml-2">
                        {trashGroupCount}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-300 space-y-2 grayscale opacity-50">
              <Hash size={32} />
              <span className="text-[10px] font-bold uppercase tracking-widest">Нет проекта</span>
            </div>
          )}
        </div>
      </div>

      {/* Full Group Name Hover Tooltip */}
      {hoveredGroupTooltip && !isAnyGroupDragging && !editingGroupId && (
        <div
          style={{
            top: `${hoveredGroupTooltip.top}px`,
            left: `${hoveredGroupTooltip.left}px`,
            transform: hoveredGroupTooltip.placeBelow ? 'none' : 'translateY(-100%)',
          }}
          className="fixed z-[9999] max-w-[420px] px-3 py-1.5 rounded-lg bg-slate-900/95 text-white text-xs font-semibold shadow-xl border border-slate-700/80 pointer-events-none select-none break-words leading-snug backdrop-blur-xs"
        >
          {hoveredGroupTooltip.name}
        </div>
      )}

      {/* Floating Drag Preview Badge */}
      {dragState && dragState.isDragging && (
        <div 
          style={{
            left: `${dragState.currentX + 16}px`,
            top: `${dragState.currentY + 16}px`,
            pointerEvents: 'none'
          }}
          className="fixed z-50 flex items-center gap-2 bg-blue-600 text-white px-3 py-1.5 rounded-lg shadow-xl border border-blue-400/50 text-xs font-bold pointer-events-none select-none transition-transform"
        >
          <GripVertical size={13} className="opacity-75 shrink-0" />
          {dragState.groupIds.length > 1 ? (
            <span className="flex items-center gap-1.5 max-w-[230px]">
              <span className="px-1.5 py-0.5 rounded bg-white text-blue-700 font-black text-[10px] shrink-0">
                {dragState.groupIds.length}
              </span>
              <span className="truncate">Перенос групп</span>
            </span>
          ) : (
            <span className="max-w-[200px] truncate">{dragState.groupName}</span>
          )}
          {dropTarget && (
            <span className="text-[9px] bg-blue-800 text-blue-100 px-1.5 py-0.5 rounded uppercase font-black tracking-wider">
              {dropTarget.position === 'inside' ? '+ в подгруппу' : dropTarget.position === 'before' ? '↑ выше' : '↓ ниже'}
            </span>
          )}
          {isOverRootDropZone && (
            <span className="text-[9px] bg-blue-800 text-blue-100 px-1.5 py-0.5 rounded uppercase font-black tracking-wider">
              В корень
            </span>
          )}
        </div>
      )}

      {/* Resizer Handle */}
      <div 
        onMouseDown={handleStartResize}
        className={`w-2 -ml-1 cursor-col-resize z-20 shrink-0 select-none group flex items-center justify-center transition-colors ${
          isResizingSidebar ? 'bg-blue-500' : 'hover:bg-blue-400/50 active:bg-blue-600'
        }`}
        title="Потяните за край, чтобы изменить ширину дерева групп"
      >
        <div className={`w-[2px] h-8 rounded-full transition-all ${
          isResizingSidebar ? 'bg-white h-12' : 'bg-slate-300 group-hover:bg-white'
        }`} />
      </div>
    </>
  );
});

GroupTreePanel.displayName = 'GroupTreePanel';
