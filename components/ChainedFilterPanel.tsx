import React, { useRef, useEffect, useState } from 'react';
import { 
  Filter, Plus, Trash2, X, ChevronDown, Check, Hash, Search, 
  ArrowDown, RotateCcw, HelpCircle, Layers, GripHorizontal
} from 'lucide-react';
import { FilterRule, FilterPresence, MatchMode, FilterLogic, WordCountOperator } from '../types';

export const countWordsInText = (text: string): number => {
  return text.trim().split(/[\s\-_,./\\|]+/).filter(w => w.length > 0).length;
};

export const checkWordMatch = (phraseText: string, term: string, mode: MatchMode): boolean => {
  const cleanTerm = term.toLowerCase().trim();
  if (!cleanTerm) return true;
  const cleanPhrase = phraseText.toLowerCase();

  if (mode === 'exact') {
    const termWords = cleanTerm.split(/[^a-zа-яё0-9]+/).filter(Boolean);
    if (termWords.length === 0) return true;
    const phraseWords = cleanPhrase.split(/[^a-zа-яё0-9]+/).filter(Boolean);
    if (termWords.length === 1) {
      return phraseWords.includes(termWords[0]);
    }
    // For multi-word exact match, verify exact consecutive words
    const seqLen = termWords.length;
    for (let i = 0; i <= phraseWords.length - seqLen; i++) {
      let match = true;
      for (let j = 0; j < seqLen; j++) {
        if (phraseWords[i + j] !== termWords[j]) {
          match = false;
          break;
        }
      }
      if (match) return true;
    }
    return false;
  } else {
    return cleanPhrase.includes(cleanTerm);
  }
};

export const checkWordCountRule = (text: string, operator: WordCountOperator, targetValue: number): boolean => {
  const count = countWordsInText(text);
  switch (operator) {
    case 'lt': return count < targetValue;
    case 'lte': return count <= targetValue;
    case 'gt': return count > targetValue;
    case 'gte': return count >= targetValue;
    case 'eq': return count === targetValue;
    default: return true;
  }
};

export const isRuleActive = (rule: FilterRule): boolean => {
  if (!rule) return false;
  if (rule.type === 'wordCount') return true;
  const termsCount = Array.isArray(rule.terms) ? rule.terms.length : 0;
  const draftLen = typeof rule.inputDraft === 'string' ? rule.inputDraft.trim().length : 0;
  return termsCount > 0 || draftLen > 0;
};

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const normalizeRussian = (str: string): string => {
  return str.toLowerCase().replace(/ё/g, 'е').trim();
};

interface CompiledTerm {
  raw: string;
  normalized: string;
  words: string[];
  isSingle: boolean;
}

interface PreprocessedRule {
  isWordCount: boolean;
  wordCountOperator?: WordCountOperator;
  wordCountValue?: number;

  presence: FilterPresence;
  logic: FilterLogic;
  matchMode: MatchMode;

  terms: CompiledTerm[];
  exactSingleSet: Set<string>;
  exactMultiTerms: string[][];
  containsRegex: RegExp | null;
}

export function compileChainedRules(rules: FilterRule[]): (phrase: string) => boolean {
  const activeRules = rules.filter(isRuleActive);
  if (activeRules.length === 0) return () => true;

  const preprocessed: PreprocessedRule[] = activeRules.map(rule => {
    if (rule.type === 'wordCount') {
      return {
        isWordCount: true,
        wordCountOperator: rule.wordCountOperator,
        wordCountValue: rule.wordCountValue,
        presence: rule.presence,
        logic: rule.logic,
        matchMode: rule.matchMode,
        terms: [],
        exactSingleSet: new Set(),
        exactMultiTerms: [],
        containsRegex: null
      };
    }

    // Split any comma/semicolon/newline/tab-delimited values in terms or inputDraft
    const rawTokens: string[] = [];
    const termList = Array.isArray(rule.terms) ? rule.terms : [];
    for (const t of termList) {
      if (typeof t !== 'string') continue;
      if (/[,\n\r;\t]/.test(t)) {
        rawTokens.push(...t.split(/[,\n\r;\t]+/).map(s => s.trim()).filter(Boolean));
      } else if (t.trim()) {
        rawTokens.push(t.trim());
      }
    }
    const draft = typeof rule.inputDraft === 'string' ? rule.inputDraft.trim() : '';
    if (draft) {
      rawTokens.push(...draft.split(/[,\n\r;\t]+/).map(s => s.trim()).filter(Boolean));
    }

    // Deduplicate tokens
    const uniqueTokens = Array.from(new Set(rawTokens.filter(Boolean)));

    const compiledTerms: CompiledTerm[] = [];
    const exactSingleSet = new Set<string>();
    const exactMultiTerms: string[][] = [];

    for (let i = 0; i < uniqueTokens.length; i++) {
      const raw = uniqueTokens[i];
      // Strip leading modifiers like !, +, -, quotes, brackets
      const clean = raw.replace(/^[-!+""«»[\]()]+|[-!+""«»[\]()]+$/g, '').trim();
      const norm = normalizeRussian(clean || raw);
      if (!norm) continue;

      const words = norm.split(/[^a-zа-я0-9]+/).filter(Boolean);
      if (words.length === 0) continue;

      const isSingle = words.length === 1;
      compiledTerms.push({
        raw,
        normalized: norm,
        words,
        isSingle
      });

      if (isSingle) {
        exactSingleSet.add(words[0]);
      } else {
        exactMultiTerms.push(words);
      }
    }

    // Precompile regex for contains mode when feasible
    let containsRegex: RegExp | null = null;
    if (rule.matchMode === 'contains' && compiledTerms.length > 0 && compiledTerms.length <= 5000) {
      try {
        const patterns = compiledTerms.map(t => escapeRegExp(t.normalized));
        containsRegex = new RegExp(patterns.join('|'), 'i');
      } catch {
        containsRegex = null;
      }
    }

    return {
      isWordCount: false,
      presence: rule.presence,
      logic: rule.logic,
      matchMode: rule.matchMode,
      terms: compiledTerms,
      exactSingleSet,
      exactMultiTerms,
      containsRegex
    };
  });

  return (phrase: string): boolean => {
    let lower: string | null = null;
    let normPhrase: string | null = null;
    let words: string[] | null = null;
    let wordSet: Set<string> | null = null;
    let count: number | null = null;

    const getLower = () => (lower !== null ? lower : (lower = phrase.toLowerCase()));
    const getNormPhrase = () => (normPhrase !== null ? normPhrase : (normPhrase = normalizeRussian(phrase)));
    const getWords = () => (words !== null ? words : (words = getNormPhrase().split(/[^a-zа-я0-9]+/).filter(Boolean)));
    const getWordSet = () => (wordSet !== null ? wordSet : (wordSet = new Set(getWords())));
    const getWordCount = () => (count !== null ? count : (count = countWordsInText(phrase)));

    for (let r = 0; r < preprocessed.length; r++) {
      const rule = preprocessed[r];

      // 1. Word count rule
      if (rule.isWordCount) {
        const c = getWordCount();
        const target = rule.wordCountValue ?? 0;
        let pass = true;
        switch (rule.wordCountOperator) {
          case 'lt': pass = c < target; break;
          case 'lte': pass = c <= target; break;
          case 'gt': pass = c > target; break;
          case 'gte': pass = c >= target; break;
          case 'eq': pass = c === target; break;
        }
        if (!pass) return false;
        continue;
      }

      // If rule has no terms after parsing, it passes everything
      if (rule.terms.length === 0) {
        continue;
      }

      const matchMode = rule.matchMode;
      const presence = rule.presence;
      const logic = rule.logic;

      // 2. Contains (Близкий) Mode
      if (matchMode === 'contains') {
        const phraseText = getNormPhrase();

        if (logic === 'REPEAT') {
          let hasRepeat = false;
          for (let i = 0; i < rule.terms.length; i++) {
            const needle = rule.terms[i].normalized;
            if (!needle) continue;
            const firstIdx = phraseText.indexOf(needle);
            if (firstIdx !== -1 && phraseText.indexOf(needle, firstIdx + needle.length) !== -1) {
              hasRepeat = true;
              break;
            }
          }
          if (presence === 'include' ? !hasRepeat : hasRepeat) return false;
          continue;
        }

        if (presence === 'include') {
          // Есть (Include)
          if (logic === 'AND') {
            // Must contain ALL terms
            for (let i = 0; i < rule.terms.length; i++) {
              if (!phraseText.includes(rule.terms[i].normalized)) return false;
            }
          } else {
            // logic === 'OR': Must contain AT LEAST ONE term
            if (rule.containsRegex) {
              if (!rule.containsRegex.test(phraseText)) return false;
            } else {
              let matched = false;
              for (let i = 0; i < rule.terms.length; i++) {
                if (phraseText.includes(rule.terms[i].normalized)) {
                  matched = true;
                  break;
                }
              }
              if (!matched) return false;
            }
          }
        } else {
          // Нет (Exclude)
          if (logic === 'OR') {
            // "ИЛИ (любое слово)" - Exclude if phrase contains ANY of the terms!
            if (rule.containsRegex) {
              if (rule.containsRegex.test(phraseText)) return false;
            } else {
              for (let i = 0; i < rule.terms.length; i++) {
                if (phraseText.includes(rule.terms[i].normalized)) return false;
              }
            }
          } else {
            // logic === 'AND' - "И (все слова вместе)" - Exclude ONLY if phrase contains ALL terms simultaneously!
            let allPresent = true;
            for (let i = 0; i < rule.terms.length; i++) {
              if (!phraseText.includes(rule.terms[i].normalized)) {
                allPresent = false;
                break;
              }
            }
            if (allPresent) return false;
          }
        }
      } 
      // 3. Exact (Точный) Mode
      else {
        const singleSet = rule.exactSingleSet;
        const multiTerms = rule.exactMultiTerms;

        if (logic === 'REPEAT') {
          const wList = getWords();
          let hasRepeat = false;

          if (singleSet.size > 0) {
            let counts: Map<string, number> | null = null;
            let firstMatchedWord: string | null = null;
            for (let i = 0; i < wList.length; i++) {
              const w = wList[i];
              if (!singleSet.has(w)) continue;
              if (firstMatchedWord === null) {
                firstMatchedWord = w;
              } else if (firstMatchedWord === w) {
                hasRepeat = true;
                break;
              } else {
                if (!counts) {
                  counts = new Map<string, number>();
                  counts.set(firstMatchedWord, 1);
                }
                const prev = counts.get(w) || 0;
                if (prev >= 1) {
                  hasRepeat = true;
                  break;
                }
                counts.set(w, 1);
              }
            }
          }

          if (!hasRepeat && multiTerms.length > 0) {
            for (let m = 0; m < multiTerms.length; m++) {
              const mWords = multiTerms[m];
              const seqLen = mWords.length;
              let matchesCount = 0;
              if (seqLen <= wList.length) {
                for (let i = 0; i <= wList.length - seqLen; ) {
                  let subMatch = true;
                  for (let j = 0; j < seqLen; j++) {
                    if (wList[i + j] !== mWords[j]) {
                      subMatch = false;
                      break;
                    }
                  }
                  if (subMatch) {
                    matchesCount++;
                    if (matchesCount >= 2) {
                      hasRepeat = true;
                      break;
                    }
                    i += seqLen;
                  } else {
                    i++;
                  }
                }
              }
              if (hasRepeat) break;
            }
          }

          if (presence === 'include' ? !hasRepeat : hasRepeat) return false;
          continue;
        }

        if (presence === 'include') {
          // Есть (Include)
          if (logic === 'AND') {
            // Must match ALL terms
            const wSet = getWordSet();
            const wList = getWords();

            // All single word terms must be in the phrase
            for (const t of singleSet) {
              if (!wSet.has(t)) return false;
            }

            // All multi-word terms must be in the phrase as sequences
            if (multiTerms.length > 0) {
              for (let m = 0; m < multiTerms.length; m++) {
                const mWords = multiTerms[m];
                const seqLen = mWords.length;
                let foundSeq = false;
                if (seqLen <= wList.length) {
                  for (let i = 0; i <= wList.length - seqLen; i++) {
                    let subMatch = true;
                    for (let j = 0; j < seqLen; j++) {
                      if (wList[i + j] !== mWords[j]) {
                        subMatch = false;
                        break;
                      }
                    }
                    if (subMatch) {
                      foundSeq = true;
                      break;
                    }
                  }
                }
                if (!foundSeq) return false;
              }
            }
          } else {
            // logic === 'OR': Must match AT LEAST ONE term
            const wList = getWords();
            let matched = false;

            // Check if any single word matches
            for (let i = 0; i < wList.length; i++) {
              if (singleSet.has(wList[i])) {
                matched = true;
                break;
              }
            }

            // If not matched yet, check multi-word terms
            if (!matched && multiTerms.length > 0) {
              for (let m = 0; m < multiTerms.length; m++) {
                const mWords = multiTerms[m];
                const seqLen = mWords.length;
                if (seqLen <= wList.length) {
                  for (let i = 0; i <= wList.length - seqLen; i++) {
                    let subMatch = true;
                    for (let j = 0; j < seqLen; j++) {
                      if (wList[i + j] !== mWords[j]) {
                        subMatch = false;
                        break;
                      }
                    }
                    if (subMatch) {
                      matched = true;
                      break;
                    }
                  }
                }
                if (matched) break;
              }
            }

            if (!matched) return false;
          }
        } else {
          // Нет (Exclude)
          if (logic === 'OR') {
            // "ИЛИ (любое слово)" - Exclude if ANY term matches!
            const wList = getWords();

            // Exclude if any single word is in phrase
            for (let i = 0; i < wList.length; i++) {
              if (singleSet.has(wList[i])) return false;
            }

            // Exclude if any multi-word sequence is in phrase
            if (multiTerms.length > 0) {
              for (let m = 0; m < multiTerms.length; m++) {
                const mWords = multiTerms[m];
                const seqLen = mWords.length;
                if (seqLen <= wList.length) {
                  for (let i = 0; i <= wList.length - seqLen; i++) {
                    let subMatch = true;
                    for (let j = 0; j < seqLen; j++) {
                      if (wList[i + j] !== mWords[j]) {
                        subMatch = false;
                        break;
                      }
                    }
                    if (subMatch) return false;
                  }
                }
              }
            }
          } else {
            // logic === 'AND' - "И (все слова вместе)" - Exclude ONLY if ALL terms match!
            const wSet = getWordSet();
            const wList = getWords();
            let allMatch = true;

            for (const t of singleSet) {
              if (!wSet.has(t)) {
                allMatch = false;
                break;
              }
            }

            if (allMatch && multiTerms.length > 0) {
              for (let m = 0; m < multiTerms.length; m++) {
                const mWords = multiTerms[m];
                const seqLen = mWords.length;
                let foundSeq = false;
                if (seqLen <= wList.length) {
                  for (let i = 0; i <= wList.length - seqLen; i++) {
                    let subMatch = true;
                    for (let j = 0; j < seqLen; j++) {
                      if (wList[i + j] !== mWords[j]) {
                        subMatch = false;
                        break;
                      }
                    }
                    if (subMatch) {
                      foundSeq = true;
                      break;
                    }
                  }
                }
                if (!foundSeq) {
                  allMatch = false;
                  break;
                }
              }
            }

            if (allMatch) return false;
          }
        }
      }
    }

    return true;
  };
}

let cachedRulesRef: FilterRule[] | null = null;
let cachedCompiledFn: ((phrase: string) => boolean) | null = null;

// Evaluate chained filters on a phrase (with auto compilation caching)
export const evaluateChainedRules = (phrase: string, rules: FilterRule[]): boolean => {
  const activeRules = rules.filter(isRuleActive);
  if (activeRules.length === 0) return true;

  if (cachedRulesRef !== rules || !cachedCompiledFn) {
    cachedRulesRef = rules;
    cachedCompiledFn = compileChainedRules(activeRules);
  }

  return cachedCompiledFn(phrase);
};

// High-performance filter function for keyword lists
export function filterKeywordsWithRules<T extends { text: string }>(keywords: T[], rules: FilterRule[]): T[] {
  const activeRules = rules.filter(isRuleActive);
  if (activeRules.length === 0) return keywords;
  const compiled = compileChainedRules(activeRules);
  return keywords.filter(k => compiled(k.text));
}

export interface ChainedFilterPanelProps {
  isOpen: boolean;
  onClose: () => void;
  rules: FilterRule[];
  onRulesChange?: (rules: FilterRule[]) => void;
  onChangeRules?: (rules: FilterRule[]) => void;
  totalPhrasesCount?: number;
  totalBaseCount?: number;
  filteredPhrasesCount?: number;
  totalMatchedCount?: number;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  isWordstatConnected?: boolean;
}

export const ChainedFilterPanel: React.FC<ChainedFilterPanelProps> = ({
  isOpen,
  onClose,
  rules = [],
  onRulesChange,
  onChangeRules,
  totalPhrasesCount,
  totalBaseCount,
  filteredPhrasesCount,
  totalMatchedCount,
  buttonRef
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>(() => {
    if (typeof window !== 'undefined') {
      return {
        top: 130,
        left: Math.max(16, window.innerWidth - 340)
      };
    }
    return { top: 130, left: 200 };
  });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initialLeft: number; initialTop: number }>({
    startX: 0,
    startY: 0,
    initialLeft: 0,
    initialTop: 0
  });
  const hasUserMovedRef = useRef<boolean>(false);
  const lastAddedRuleIdRef = useRef<string | null>(null);
  const prevIsOpenRef = useRef<boolean>(false);
  const prevRulesLenRef = useRef<number>(rules?.length || 0);
  const ruleInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rulesListRef = useRef<HTMLDivElement>(null);

  const resetRulesScrollTop = () => {
    if (rulesListRef.current) {
      rulesListRef.current.scrollTop = 0;
    }
    requestAnimationFrame(() => {
      if (rulesListRef.current) {
        rulesListRef.current.scrollTop = 0;
      }
    });
  };

  const focusRuleInput = (ruleId: string) => {
    const input = ruleInputRefs.current.get(ruleId);
    if (input) {
      input.focus();
    } else {
      requestAnimationFrame(() => {
        ruleInputRefs.current.get(ruleId)?.focus();
      });
    }
  };

  const handleRulesUpdate = (nextRules: FilterRule[]) => {
    const fn = onRulesChange || onChangeRules;
    if (typeof fn === 'function') {
      fn(nextRules);
    }
  };

  const handleClose = () => {
    // Commit any uncommitted drafts into terms before closing
    const updated = (rules || []).map(r => {
      if (r.type === 'presence' && r.inputDraft?.trim()) {
        const pieces = r.inputDraft.split(/[,\n\r;\t]+/).map(p => p.trim()).filter(Boolean);
        const existing = new Set((r.terms || []).map(t => t.toLowerCase().trim()));
        const toAdd = pieces.filter(p => !existing.has(p.toLowerCase()));
        return {
          ...r,
          terms: [...(r.terms || []), ...toAdd],
          inputDraft: ''
        };
      }
      return r;
    });
    const cleanRules = updated.filter(isRuleActive);
    handleRulesUpdate(cleanRules);
    onClose();
  };

  // If no filters exist when opening, default to having clicked the "Есть" button.
  // When opening existing/populated rules (e.g. from NegativeKeywordsModal), keep scroll at the very top.
  useEffect(() => {
    const currentLen = rules?.length || 0;
    const lastRule = currentLen > 0 ? rules[currentLen - 1] : null;
    const lastRuleHasTerms = Boolean(lastRule && Array.isArray(lastRule.terms) && lastRule.terms.length > 0);

    if (isOpen && !prevIsOpenRef.current) {
      if (!rules || rules.length === 0) {
        const newId = Math.random().toString(36).substring(2, 9);
        lastAddedRuleIdRef.current = newId;
        const defaultIncludeRule: FilterRule = {
          id: newId,
          type: 'presence',
          presence: 'include',
          matchMode: 'contains',
          logic: 'AND',
          terms: [],
          inputDraft: '',
          wordCountOperator: 'gte',
          wordCountValue: 2
        };
        handleRulesUpdate([defaultIncludeRule]);
      } else {
        if (lastRule && lastRule.type === 'presence' && !lastRuleHasTerms) {
          lastAddedRuleIdRef.current = lastRule.id;
        } else {
          lastAddedRuleIdRef.current = null;
        }
        resetRulesScrollTop();
      }
    } else if (isOpen && currentLen > prevRulesLenRef.current && lastRuleHasTerms) {
      // External insertion of a pre-populated rule (e.g. from NegativeKeywordsModal) while open
      lastAddedRuleIdRef.current = null;
      resetRulesScrollTop();
    }

    prevIsOpenRef.current = isOpen;
    prevRulesLenRef.current = currentLen;
  }, [isOpen, rules]);

  // Compute fixed position relative to trigger button
  useEffect(() => {
    if (!isOpen) {
      hasUserMovedRef.current = false;
      return;
    }
    if (!hasUserMovedRef.current) {
      const triggerBtn = buttonRef?.current || (typeof document !== 'undefined' ? (document.querySelector('[data-filter-button="true"]') as HTMLElement | null) : null);
      if (triggerBtn) {
        const rect = triggerBtn.getBoundingClientRect();
        const panelWidth = 285;
        let left = rect.left;
        if (left + panelWidth > window.innerWidth - 10) {
          left = Math.max(10, window.innerWidth - panelWidth - 10);
        }
        let top = rect.bottom + 6;
        if (top + 420 > window.innerHeight) {
          top = Math.max(10, rect.top - 420);
        }
        setCoords({ top, left });
      } else {
        const panelWidth = 285;
        const left = Math.max(10, window.innerWidth - panelWidth - 24);
        setCoords({ top: 130, left });
      }
    }
  }, [isOpen, buttonRef]);

  // Dragging event listeners
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - dragStartRef.current.startX;
      const deltaY = e.clientY - dragStartRef.current.startY;
      const newLeft = Math.max(10, Math.min(window.innerWidth - 290, dragStartRef.current.initialLeft + deltaX));
      const newTop = Math.max(10, Math.min(window.innerHeight - 80, dragStartRef.current.initialTop + deltaY));
      setCoords({ left: newLeft, top: newTop });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    // Ignore if clicked on a button or inside one
    if ((e.target as HTMLElement).closest('button')) return;
    setIsDragging(true);
    hasUserMovedRef.current = true;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialLeft: coords.left,
      initialTop: coords.top
    };
    e.preventDefault();
  };

  // Close on outside click (only when not dragging)
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (isDragging) return;
      const target = e.target as HTMLElement | null;
      if (
        panelRef.current && 
        !panelRef.current.contains(e.target as Node) &&
        (!buttonRef?.current || !buttonRef.current.contains(e.target as Node)) &&
        !target?.closest('[data-filter-button="true"]') &&
        !target?.closest('[data-filter-chip="true"]')
      ) {
        handleClose();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleMouseDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isOpen, buttonRef, isDragging, rules]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, rules]);

  if (!isOpen) return null;

  const effectiveTotalCount = totalPhrasesCount ?? totalBaseCount ?? 0;
  const effectiveFilteredCount = filteredPhrasesCount ?? totalMatchedCount ?? 0;

  const handleAddRule = (type: 'presence' | 'wordCount', presence: FilterPresence = 'include') => {
    const newId = Math.random().toString(36).substring(2, 9);
    lastAddedRuleIdRef.current = newId;
    const newRule: FilterRule = {
      id: newId,
      type,
      presence,
      matchMode: 'contains',
      logic: presence === 'exclude' ? 'OR' : 'AND',
      terms: [],
      inputDraft: '',
      wordCountOperator: 'gte',
      wordCountValue: 2
    };
    handleRulesUpdate([...(rules || []), newRule]);
  };

  const handleUpdateRule = (id: string, patch: Partial<FilterRule>) => {
    handleRulesUpdate((rules || []).map(r => r.id === id ? { ...r, ...patch } : r));
  };

  const handleRemoveRule = (id: string) => {
    handleRulesUpdate((rules || []).filter(r => r.id !== id));
  };

  const handleAddTerm = (id: string, term: string) => {
    const pieces = term.split(/[,\n\r;\t]+/).map(p => p.trim()).filter(Boolean);
    if (pieces.length === 0) return;
    const rule = (rules || []).find(r => r.id === id);
    if (!rule) return;
    const existing = new Set((rule.terms || []).map(t => t.toLowerCase().trim()));
    const toAdd: string[] = [];
    for (const p of pieces) {
      if (!existing.has(p.toLowerCase())) {
        existing.add(p.toLowerCase());
        toAdd.push(p);
      }
    }
    handleUpdateRule(id, {
      terms: [...(rule.terms || []), ...toAdd],
      inputDraft: ''
    });
  };

  const handleRemoveTerm = (id: string, indexToRemove: number) => {
    const rule = (rules || []).find(r => r.id === id);
    if (!rule) return;
    handleUpdateRule(id, {
      terms: (rule.terms || []).filter((_, i) => i !== indexToRemove)
    });
    focusRuleInput(id);
    requestAnimationFrame(() => {
      ruleInputRefs.current.get(id)?.focus();
    });
  };

  return (
    <div 
      ref={panelRef}
      style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
      className={`fixed w-[285px] bg-white border border-slate-200 rounded-xl shadow-2xl z-[9999] overflow-hidden flex flex-col max-h-[440px] text-[11px] animate-in fade-in zoom-in-95 duration-150 ${
        isDragging ? 'select-none shadow-blue-500/20' : ''
      }`}
    >
      {/* Draggable header bar */}
      <div 
        onMouseDown={handleHeaderMouseDown}
        className={`px-2.5 py-1.5 flex items-center justify-between bg-slate-50 shrink-0 cursor-grab active:cursor-grabbing select-none ${
          (rules || []).length > 0 ? 'border-b border-slate-100' : ''
        }`}
        title="Зажмите и тяните для перемещения табло по экрану"
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal size={13} className="text-slate-400" />
          <span className="text-[10px] font-bold text-slate-500">
            Найдено: <strong className="text-slate-900 font-black">{effectiveFilteredCount.toLocaleString()}</strong>
            <span className="text-slate-400">/{effectiveTotalCount.toLocaleString()}</span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          {(rules || []).length > 0 && (
            <button
              type="button"
              onClick={() => handleRulesUpdate([])}
              className="text-[9px] font-bold text-slate-400 hover:text-red-500 px-1 py-0.5 rounded cursor-pointer transition-colors"
              title="Сбросить все"
            >
              Сброс
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            className="text-slate-400 hover:text-slate-700 p-0.5 rounded cursor-pointer transition-colors"
            title="Закрыть"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Rules list with visible styled scrollbar - rendered ONLY when rules exist */}
      {(rules || []).length > 0 && (
        <div 
          ref={rulesListRef}
          className="flex-1 overflow-y-auto p-2 space-y-1.5 max-h-[320px] custom-scrollbar"
          style={{
            scrollbarWidth: 'thin',
            scrollbarColor: '#cbd5e1 #f1f5f9'
          }}
        >
          {(rules || []).map((rule, index) => {
            if (!rule) return null;
            const terms = Array.isArray(rule.terms) ? rule.terms : [];
            const inputDraft = typeof rule.inputDraft === 'string' ? rule.inputDraft : '';
            const presence = rule.presence || 'include';
            const matchMode = rule.matchMode || 'contains';
            const logic = rule.logic || (presence === 'exclude' ? 'OR' : 'AND');
            const isWordCount = rule.type === 'wordCount';

            return (
              <div 
                key={rule.id || index}
                className={`p-1.5 rounded-lg border text-[10px] ${
                  isWordCount
                    ? 'bg-blue-50/40 border-blue-200'
                    : presence === 'include'
                    ? 'bg-emerald-50/30 border-emerald-200'
                    : 'bg-red-50/30 border-red-200'
                }`}
              >
                {/* Top row of a rule */}
                <div className="flex items-center justify-between gap-1 mb-1">
                  <div className="flex items-center gap-1">
                    {!isWordCount ? (
                      <div className="flex items-center bg-slate-100 p-0.5 rounded">
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateRule(rule.id, { 
                              presence: 'include', 
                              logic: logic === 'REPEAT' ? 'REPEAT' : (presence === 'exclude' ? 'AND' : logic)
                            });
                            focusRuleInput(rule.id);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black cursor-pointer transition-colors ${
                            presence === 'include' ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Есть
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateRule(rule.id, { 
                              presence: 'exclude', 
                              logic: logic === 'REPEAT' ? 'REPEAT' : (presence === 'include' ? 'OR' : logic)
                            });
                            focusRuleInput(rule.id);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black cursor-pointer transition-colors ${
                            presence === 'exclude' ? 'bg-red-600 text-white' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Нет
                        </button>
                      </div>
                    ) : (
                      <span className="px-1.5 py-0.5 bg-blue-100 text-blue-800 font-bold rounded text-[9px]">
                        Слов
                      </span>
                    )}

                    {!isWordCount && (
                      <>
                        <select
                          value={matchMode}
                          onChange={(e) => handleUpdateRule(rule.id, { matchMode: e.target.value as MatchMode })}
                          className="bg-white border border-slate-200 rounded px-1 py-0.5 text-[9px] font-medium text-slate-700 outline-none cursor-pointer"
                          title="Режим соответствия: Близкий (содержит подстроку) или Точный (целое слово)"
                        >
                          <option value="contains">Близкий</option>
                          <option value="exact">Точный</option>
                        </select>

                        <select
                          value={logic}
                          onChange={(e) => handleUpdateRule(rule.id, { logic: e.target.value as FilterLogic })}
                          className="bg-white border border-slate-200 rounded px-1 py-0.5 text-[9px] font-bold text-blue-700 outline-none cursor-pointer max-w-[96px]"
                          title={
                            presence === 'include'
                              ? 'Условие: И (все слова), ИЛИ (любое) или Повтор 2+ (слово/часть слова встречается в фразе минимум 2 раза)'
                              : 'Условие: ИЛИ (исключить любое), И (все вместе) или Повтор 2+ (исключить если встречается минимум 2 раза)'
                          }
                        >
                          {presence === 'include' ? (
                            <>
                              <option value="AND">И (все)</option>
                              <option value="OR">ИЛИ (любое)</option>
                              <option value="REPEAT">Повтор (2+)</option>
                            </>
                          ) : (
                            <>
                              <option value="OR">ИЛИ (любое)</option>
                              <option value="AND">И (все вместе)</option>
                              <option value="REPEAT">Повтор (2+)</option>
                            </>
                          )}
                        </select>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveRule(rule.id)}
                    className="text-slate-300 hover:text-red-500 p-0.5 transition-colors cursor-pointer"
                    title="Удалить"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>

                {/* Rule Content */}
                {!isWordCount ? (
                  <div
                    onClick={() => focusRuleInput(rule.id)}
                    className="flex flex-wrap items-center gap-1 bg-white border border-slate-200 rounded-md p-1 min-h-[26px] cursor-text focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-400/30"
                  >
                    {terms.map((term, tIdx) => (
                      <span 
                        key={tIdx}
                        onClick={(e) => e.stopPropagation()}
                        className={`inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[9px] font-bold ${
                          presence === 'include'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-red-50 text-red-800 border border-red-200'
                        }`}
                      >
                        <span>{term}</span>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveTerm(rule.id, tIdx);
                          }}
                          className="cursor-pointer hover:opacity-70 inline-flex items-center justify-center"
                          title="Удалить слово"
                        >
                          <X size={9} />
                        </button>
                      </span>
                    ))}
                    <input
                      ref={(el) => {
                        if (el) {
                          ruleInputRefs.current.set(rule.id, el);
                          if (lastAddedRuleIdRef.current === rule.id) {
                            if (terms.length === 0) {
                              el.focus({ preventScroll: true });
                              setTimeout(() => el?.focus({ preventScroll: true }), 40);
                            }
                            lastAddedRuleIdRef.current = null;
                          }
                        } else {
                          ruleInputRefs.current.delete(rule.id);
                        }
                      }}
                      type="text"
                      placeholder="Слово..."
                      value={inputDraft}
                      onChange={(e) => handleUpdateRule(rule.id, { inputDraft: e.target.value })}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ',' || e.key === ';') && inputDraft.trim()) {
                          e.preventDefault();
                          handleAddTerm(rule.id, inputDraft);
                        } else if (e.key === 'Backspace' && !inputDraft && terms.length > 0) {
                          handleRemoveTerm(rule.id, terms.length - 1);
                        }
                      }}
                      onPaste={(e) => {
                        const text = e.clipboardData.getData('text');
                        if (text && /[,\n\r;\t]/.test(text)) {
                          e.preventDefault();
                          handleAddTerm(rule.id, text);
                        }
                      }}
                      className="flex-1 min-w-[60px] bg-transparent text-[10px] outline-none text-slate-800 placeholder:text-slate-300"
                    />
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-md p-1">
                    <select
                      value={rule.wordCountOperator || 'gte'}
                      onChange={(e) => handleUpdateRule(rule.id, { wordCountOperator: e.target.value as WordCountOperator })}
                      className="bg-slate-50 border border-slate-200 rounded px-1 py-0.5 text-[9px] font-bold text-slate-700 outline-none cursor-pointer"
                    >
                      <option value="lt">&lt; Меньше</option>
                      <option value="lte">&le; Не более</option>
                      <option value="gt">&gt; Больше</option>
                      <option value="gte">&ge; Не менее</option>
                      <option value="eq">= Ровно</option>
                    </select>
                    <input
                      ref={(el) => {
                        if (el && lastAddedRuleIdRef.current === rule.id) {
                          el.focus();
                          lastAddedRuleIdRef.current = null;
                        }
                      }}
                      type="number"
                      min={1}
                      max={20}
                      value={rule.wordCountValue ?? 2}
                      onChange={(e) => handleUpdateRule(rule.id, { wordCountValue: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                      className="w-10 bg-slate-50 border border-slate-200 rounded px-1 py-0.5 text-[10px] font-bold text-center text-slate-800 outline-none"
                    />
                    <span className="text-[9px] text-slate-400">сл.</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Quick compact action buttons: + Есть / + Нет / + Слов */}
      <div className={`p-1.5 bg-slate-50 shrink-0 ${rules.length > 0 ? 'border-t border-slate-100' : 'border-t border-slate-200/60'}`}>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={() => handleAddRule('presence', 'include')}
            className="py-1 bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-emerald-700 rounded text-[9px] font-black uppercase transition-colors flex items-center justify-center gap-0.5 cursor-pointer shadow-xs"
          >
            <Plus size={10} /> Есть
          </button>
          <button
            type="button"
            onClick={() => handleAddRule('presence', 'exclude')}
            className="py-1 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-300 text-red-700 rounded text-[9px] font-black uppercase transition-colors flex items-center justify-center gap-0.5 cursor-pointer shadow-xs"
          >
            <Plus size={10} /> Нет
          </button>
          <button
            type="button"
            onClick={() => handleAddRule('wordCount')}
            className="py-1 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-blue-700 rounded text-[9px] font-black uppercase transition-colors flex items-center justify-center gap-0.5 cursor-pointer shadow-xs"
          >
            <Plus size={10} /> Слов
          </button>
        </div>
      </div>
    </div>
  );
};
