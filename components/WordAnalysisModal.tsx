import React, { useState, useMemo, useCallback, useRef, useEffect, memo } from 'react';
import { 
  Scissors, X, Search, ChevronDown, ChevronRight, Check, Trash2, MinusSquare, MinusCircle, Minus, Copy, ListFilter
} from 'lucide-react';
import { Keyword, Project } from '../types';

interface WordAnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | null;
  keywords: Keyword[]; // usually filtered parsed keywords in current group
  activeNegativeGroupId: string | null;
  onNegativeGroupIdChange: (id: string) => void;
  onAddNegatives: (words: string[], targetGroupId: string) => void;
  onRemoveNegativeWord?: (wordOrWords: string | string[], targetGroupId?: string) => void;
  onMoveKeywordsToTrash: (phraseIds: string[]) => void;
  globalSelection: Set<string>;
  onToggleSelectPhrase: (phraseId: string) => void;
  onBatchSelectPhrases: (phraseIds: string[], select: boolean) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export interface AnalyzedWordGroup {
  label: string;
  words: string[];
  ids: string[];
}

const grammarKeyCache = new Map<string, string>();

/**
 * Normalizes Russian word form into a grammatical group key:
 * - Nouns decline across case forms (ремонт, ремонта, ремонту, ремонтом, ремонте, ремонты, ремонтов... -> 'noun:ремонт')
 * - Adjectives decline across gender/number/cases (ремонтный, ремонтная, ремонтное, ремонтные, ремонтного... -> 'adj:ремонтн')
 * - Verbs inflect across tense/person (купить, купил, купила, купили, купите... -> 'verb:куп')
 * 
 * Nouns and adjectives never mix!
 */
export function getWordGrammarGroupKey(rawWord: string): string {
  const word = rawWord.toLowerCase().trim().replace(/ё/g, 'е');
  if (word.length <= 2) return word;

  const cached = grammarKeyCache.get(word);
  if (cached !== undefined) return cached;

  // Non-cyrillic fallback
  if (!/[а-я]/.test(word)) {
    // English plural handling (iphones -> iphone)
    if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) {
      const stem = word.endsWith('es') ? word.slice(0, -2) : word.slice(0, -1);
      grammarKeyCache.set(word, 'en:' + stem);
      return 'en:' + stem;
    }
    grammarKeyCache.set(word, 'other:' + word);
    return 'other:' + word;
  }

  // 1. Check Adjectives (Прилагательные)
  // Endings:
  // 3-letter: -ого, -его, -ому, -ему, -ыми, -ими
  // 2-letter: -ый, -ий, -ая, -яя, -ое, -ее, -ые, -ую, -юю, -ых, -их
  // Conditional with adjective suffixes: -ой, -ей, -ым, -им, -ом, -ем
  if (word.length >= 5) {
    if (/(ого|его|ому|ему|ыми|ими)$/.test(word)) {
      const stem = word.slice(0, -3);
      const key = 'adj:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }
  }

  if (word.length >= 4) {
    if (/(ый|ая|яя|ое|ее|ые|ую|юю|ых|их)$/.test(word)) {
      const stem = word.slice(0, -2);
      const key = 'adj:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }

    if (word.endsWith('ий')) {
      if (!/(арий|орий|ерий|ирий|урий)$/.test(word)) {
        const stem = word.slice(0, -2);
        const key = 'adj:' + stem;
        grammarKeyCache.set(word, key);
        return key;
      }
    }

    // Adjectival forms ending in -ой, -ей, -ым, -им, -ом, -ем
    // Preceded by adjective suffixes (-н-, -ск-, -ов-, -ев-, -ическ-, -тельн-, -альн-)
    if (/(ной|ней|ным|ним|ном|нем|ской|скей|ским|ском|овой|евой|овым|евым|овом|евом|тельней|тельным|тельном|альней|альным|альном|ической|ическим|ическом)$/.test(word)) {
      const stem = word.slice(0, -2);
      const key = 'adj:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }

    // Common root adjectives with -ой/-ей/-ым/-им/-ом/-ем
    if (/^(больш|дорог|нов|бел|черн|красн|жив|глубок|высок|низк|широк|узк|стар|молод|главн|перв|втор|трет)(ой|ей|ым|им|ом|ем)$/.test(word)) {
      const stem = word.slice(0, -2);
      const key = 'adj:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }
  }

  // 2. Check Verbs (Глаголы)
  if (word.length >= 5) {
    if (/(ться|тися|тись)$/.test(word)) {
      const stem = word.replace(/(аться|яться|иться|еться|уться|ться|тися|тись)$/, '');
      const key = 'verb:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }
    if (/(ать|ять|ить|еть|уть)$/.test(word)) {
      const stem = word.slice(0, -3);
      const key = 'verb:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }
    if (/(али|или|ели|ала|ила|ела|ало|ило|ело)$/.test(word)) {
      const stem = word.slice(0, -3);
      const key = 'verb:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }
    if (/(ают|яют|уют|еют|аем|яем|уем|еем|аете|яете|уете|еете)$/.test(word)) {
      const stem = word.replace(/(ают|яют|уют|еют|аем|яем|уем|еем|аете|яете|уете|еете)$/, '');
      const key = 'verb:' + stem;
      grammarKeyCache.set(word, key);
      return key;
    }
  }

  // 3. Nouns (Существительные)
  // Decline by grammatical cases (именительный, родительный, дательный, винительный, творительный, предложный)
  let nounStem = word;

  if (word.length >= 6 && /(иями)$/.test(word)) {
    nounStem = word.slice(0, -4);
  } else if (word.length >= 5 && /(ами|ями|иям|иях)$/.test(word)) {
    nounStem = word.slice(0, -3);
  } else if (word.length >= 4 && /(ах|ях|ам|ям|ов|ев|ей|ом|ем|ой|ей|ою|ею|ью)$/.test(word)) {
    nounStem = word.slice(0, -2);
  } else if (word.length >= 4 && /(а|я|у|ю|е|и|ы|о)$/.test(word)) {
    nounStem = word.slice(0, -1);
  }

  // Strip trailing soft sign from noun stem (дверь -> двер, автомобиль -> автомобил)
  if (nounStem.endsWith('ь')) {
    nounStem = nounStem.slice(0, -1);
  }

  // Fleeting vowels normalization in suffixes (-ок, -ек, -ец) for words with >= 2 vowels
  // e.g. рынок/рынка -> рынк, подарок/подарка -> подарк, скидка/скидок -> скидк, образец/образца -> образц
  const vowelCount = (nounStem.match(/[аеиоуыэюя]/g) || []).length;
  if (vowelCount >= 2 && nounStem.length >= 4) {
    if (/[бвгджзклмнпрстфхцчшщ][ое]к$/.test(nounStem)) {
      nounStem = nounStem.slice(0, -2) + 'к';
    } else if (/[бвгджзклмнпрстфхцчшщ]ец$/.test(nounStem)) {
      nounStem = nounStem.slice(0, -2) + 'ц';
    }
  }

  const key = 'noun:' + nounStem;
  grammarKeyCache.set(word, key);
  return key;
}

// -------------------------------------------------------------
// Ultra-fast Memoized Single Word Row
// -------------------------------------------------------------
interface WordRowItemProps {
  group: AnalyzedWordGroup;
  isExpanded: boolean;
  isGrouping: boolean;
  isSelectedForNegative: boolean;
  isAlreadyNegative: boolean;
  globalSelection: Set<string>;
  keywordTextMap: Map<string, string>;
  visiblePhraseLimit: number;
  onToggleExpand: (label: string) => void;
  onToggleWordSelectNegative: (label: string, e: React.MouseEvent) => void;
  onRemoveNegativeWord?: (wordOrWords: string | string[], targetGroupId?: string) => void;
  targetGroupId?: string | null;
  onTogglePhraseBatchCheckbox: (ids: string[], isCurrentlySelected: boolean) => void;
  onTogglePhrase: (phraseId: string) => void;
  onBatchPhrases: (ids: string[], select: boolean) => void;
  onLoadMorePhrases: (label: string, total: number) => void;
}

const WordRowItem = memo<WordRowItemProps>(({
  group,
  isExpanded,
  isGrouping,
  isSelectedForNegative,
  isAlreadyNegative,
  globalSelection,
  keywordTextMap,
  visiblePhraseLimit,
  onToggleExpand,
  onToggleWordSelectNegative,
  onRemoveNegativeWord,
  targetGroupId,
  onTogglePhraseBatchCheckbox,
  onTogglePhrase,
  onBatchPhrases,
  onLoadMorePhrases
}) => {
  const { label, words, ids } = group;

  // Count how many phrases belonging to this word are selected in global selection
  let selectedCount = 0;
  for (let i = 0; i < ids.length; i++) {
    if (globalSelection.has(ids[i])) {
      selectedCount++;
    }
  }

  const isAllPhrasesChecked = ids.length > 0 && selectedCount === ids.length;
  const isSomePhrasesChecked = selectedCount > 0 && selectedCount < ids.length;

  const checkboxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate = !isAllPhrasesChecked && isSomePhrasesChecked;
    }
  }, [isAllPhrasesChecked, isSomePhrasesChecked]);

  const visibleIds = isExpanded ? ids.slice(0, visiblePhraseLimit) : null;

  return (
    <div className={`transition-colors overflow-hidden border-b border-slate-100 last:border-0 ${
      isSelectedForNegative 
        ? 'bg-amber-50/50 border-l-4 border-l-amber-500' 
        : 'bg-white hover:bg-slate-50/80'
    }`}>
      <div 
        className="flex items-center py-1.5 px-4 select-none cursor-pointer group"
        onClick={() => onToggleExpand(label)}
        title={isExpanded ? "Свернуть фразы" : "Раскрыть фразы"}
      >
        {/* Minus word button to the left of the checkbox ("возле галочки выделения слова, левее") */}
        <div 
          className="mr-1.5 flex items-center shrink-0" 
          onClick={(e) => e.stopPropagation()}
        >
          {isAlreadyNegative ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const formsToRemove = Array.from(new Set([
                  ...words,
                  label,
                  ...label.split(/[,\n;]+/).map(w => w.trim()).filter(Boolean)
                ]));
                onRemoveNegativeWord?.(formsToRemove, targetGroupId || undefined);
              }}
              className="w-5 h-5 rounded-md bg-red-100 hover:bg-red-200 text-red-600 border border-red-300 flex items-center justify-center transition-all cursor-pointer active:scale-90"
              title={`Слово «${label}» уже в минус-словах выбранной категории. Нажмите, чтобы удалить`}
            >
              <Trash2 size={11} />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWordSelectNegative(label, e);
              }}
              className={`w-5 h-5 rounded-md transition-all cursor-pointer flex items-center justify-center shrink-0 active:scale-90 shadow-2xs ${
                isSelectedForNegative
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border border-amber-600 shadow-sm'
                  : 'bg-slate-100 hover:bg-amber-100 text-slate-400 hover:text-amber-700 border border-slate-200 hover:border-amber-400'
              }`}
              title={isSelectedForNegative ? `Слово «${label}» выбрано для добавления в минус-слова (нажмите, чтобы снять)` : `Добавить «${label}» в минус-слова`}
            >
              <Minus size={12} strokeWidth={2.8} />
            </button>
          )}
        </div>

        {/* Phrase selection checkbox (for Trash / Bulk operations) */}
        <div 
          className="mr-2.5 flex items-center shrink-0" 
          onClick={(e) => e.stopPropagation()}
        >
          <input 
            ref={checkboxRef}
            type="checkbox" 
            checked={isAllPhrasesChecked}
            onChange={() => onTogglePhraseBatchCheckbox(ids, isAllPhrasesChecked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            title={`Отметить фразы с этим словом (${ids.length} шт.) для перемещения в корзину или группу`}
          />
        </div>
        
        {/* Word Text area - clicking anywhere expands/collapses */}
        <div className="flex-1 flex items-center gap-2.5 py-0.5 min-w-0">
          <div className="min-w-0 flex-1 flex items-center">
            <span 
              className={`text-xs tracking-tight transition-colors truncate ${
                isSelectedForNegative 
                  ? 'font-black text-amber-900 underline decoration-amber-400 decoration-2' 
                  : 'font-bold text-slate-800 group-hover:text-indigo-600'
              }`}
              title={label}
            >
              {label}
            </span>
          </div>
          
          {/* Badge: count of phrases (clicking also expands/collapses) */}
          <div
            className={`text-[9px] font-black px-2 py-0.5 rounded-full transition-all flex items-center gap-1 shrink-0 ${
              isExpanded 
                ? 'bg-indigo-600 text-white shadow-xs' 
                : 'bg-slate-100 group-hover:bg-indigo-100 text-slate-600 group-hover:text-indigo-700'
            }`}
          >
            <span>{ids.length} {ids.length === 1 ? 'фраза' : 'фраз'}</span>
            {selectedCount > 0 && (
              <span className={isExpanded ? 'text-indigo-200' : 'text-indigo-600 font-black'}>
                ({selectedCount} отм.)
              </span>
            )}
            {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </div>

          {/* Dedicated Minus Word Button or Already Negative badge */}
          {isAlreadyNegative ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const formsToRemove = Array.from(new Set([
                  ...words,
                  label,
                  ...label.split(/[,\n;]+/).map(w => w.trim()).filter(Boolean)
                ]));
                onRemoveNegativeWord?.(formsToRemove, targetGroupId || undefined);
              }}
              className="ml-auto mr-1.5 px-2 py-0.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[9px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer active:scale-95 shrink-0"
              title={`Слово «${label}» уже в минус-словах выбранной категории. Нажмите, чтобы удалить из минус-слов (фразы затронуты не будут)`}
            >
              <span>в минусах</span>
              <X size={10} strokeWidth={3} />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWordSelectNegative(label, e);
              }}
              className={`ml-auto mr-1.5 w-6 h-6 rounded-lg transition-all cursor-pointer flex items-center justify-center shrink-0 shadow-xs active:scale-90 ${
                isSelectedForNegative
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border border-amber-500 shadow-amber-500/20'
                  : 'bg-slate-50 hover:bg-amber-50 text-slate-400 hover:text-amber-600 border border-slate-200/80 hover:border-amber-300'
              }`}
              title={isSelectedForNegative ? `Слова «${label}» выбраны для минус-слов (нажмите, чтобы снять)` : `Добавить в минус-слова: ${label}`}
            >
              <MinusCircle size={14} strokeWidth={2.2} />
            </button>
          )}
        </div>

        {/* Expand button on the right */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand(label);
          }}
          className="p-1 hover:bg-slate-200/60 rounded-lg text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
          title={isExpanded ? "Свернуть фразы" : "Развернуть фразы"}
        >
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      </div>

      {/* Expanded list of matching phrases */}
      {isExpanded && visibleIds && (
        <div className="px-6 py-2 bg-slate-50/90 border-t border-slate-100 space-y-1 animate-in fade-in duration-100">
          <div className="flex items-center justify-end pb-1 text-[9px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-200/60">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onBatchPhrases(ids, true)}
                className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer"
              >
                Отметить все
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => onBatchPhrases(ids, false)}
                className="text-slate-500 hover:text-slate-700 font-bold cursor-pointer"
              >
                Снять отметки
              </button>
            </div>
          </div>

          <div className="space-y-0.5 max-h-56 overflow-y-auto custom-scrollbar pr-1">
            {visibleIds.map(id => {
              const phraseText = keywordTextMap.get(id);
              if (!phraseText) return null;
              const isPhraseSelected = globalSelection.has(id);

              return (
                <label 
                  key={id} 
                  className={`flex items-center py-1 px-2 rounded-md cursor-pointer transition-colors ${
                    isPhraseSelected ? 'bg-indigo-50/80 font-bold text-indigo-900' : 'hover:bg-white text-slate-700'
                  }`}
                >
                  <input 
                    type="checkbox" 
                    checked={isPhraseSelected}
                    onChange={() => onTogglePhrase(id)}
                    className="mr-2 h-3 w-3 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span className="text-[11px] truncate flex-1 font-medium">
                    {phraseText}
                  </span>
                </label>
              );
            })}

            {ids.length > visiblePhraseLimit && (
              <div className="pt-1.5 text-center">
                <button
                  type="button"
                  onClick={() => onLoadMorePhrases(label, ids.length)}
                  className="px-3 py-1 bg-white border border-slate-200 hover:border-indigo-300 text-indigo-600 rounded-lg text-[9px] font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer"
                >
                  Показать еще ({ids.length - visiblePhraseLimit} фраз)...
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

WordRowItem.displayName = 'WordRowItem';

// -------------------------------------------------------------
// Main Word Analysis Modal
// -------------------------------------------------------------
export const WordAnalysisModal: React.FC<WordAnalysisModalProps> = ({
  isOpen,
  onClose,
  project,
  keywords,
  activeNegativeGroupId,
  onNegativeGroupIdChange,
  onAddNegatives,
  onRemoveNegativeWord,
  onMoveKeywordsToTrash,
  globalSelection,
  onToggleSelectPhrase,
  onBatchSelectPhrases,
  showToast
}) => {
  const [analysisSortMode, setAnalysisSortMode] = useState<'count' | 'alpha' | 'alpha_desc'>('count');
  const [analysisGrouping, setAnalysisGrouping] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [expandedWords, setExpandedWords] = useState<Set<string>>(new Set());
  const [expandedLimitMap, setExpandedLimitMap] = useState<Record<string, number>>({});
  
  // Dedicated state for selected words to be added as negative keywords (via clicking word rows)
  const [selectedWordsForNegative, setSelectedWordsForNegative] = useState<Set<string>>(new Set());
  
  // Incremental / Progressive rendering state for high performance
  const [renderedCount, setRenderedCount] = useState<number>(150);
  const listContainerRef = useRef<HTMLDivElement>(null);

  // Negative confirm state
  const [showNegativeConfirm, setShowNegativeConfirm] = useState(false);
  const [negativesToConfirm, setNegativesToConfirm] = useState<{ word: string; checked: boolean }[]>([]);

  const effectiveNegGroupId = useMemo(() => {
    if (!project) return null;
    const groups = project.negativeGroups || [];
    if (activeNegativeGroupId === 'all') return 'all';
    if (activeNegativeGroupId && groups.some(g => g.id === activeNegativeGroupId)) {
      return activeNegativeGroupId;
    }
    return groups[0]?.id || null;
  }, [project, activeNegativeGroupId]);

  const targetAddGroup = useMemo(() => {
    const groups = project?.negativeGroups || [];
    if (effectiveNegGroupId && effectiveNegGroupId !== 'all') {
      const found = groups.find(g => g.id === effectiveNegGroupId);
      if (found) return found;
    }
    return groups[0] || null;
  }, [project?.negativeGroups, effectiveNegGroupId]);

  // Set of existing negative words in the active negative category (or all) for quick lookup
  const existingNegativesSet = useMemo(() => {
    if (!project || !effectiveNegGroupId) return new Set<string>();
    const set = new Set<string>();
    project.keywords.forEach(k => {
      if (!k.isNegative) return;
      if (effectiveNegGroupId !== 'all') {
        const kGroupId = k.negativeGroupId || project.negativeGroups?.[0]?.id;
        if (kGroupId !== effectiveNegGroupId) return;
      }
      const text = k.text.toLowerCase().trim();
      if (!text) return;
      const clean = text.replace(/^[-!+]+/, '').trim();
      if (clean) set.add(clean);
      set.add(text);
    });
    return set;
  }, [project?.keywords, project?.negativeGroups, effectiveNegGroupId]);

  // Reset rendered chunk when search or sort or open state changes
  useEffect(() => {
    if (isOpen) {
      setRenderedCount(150);
      if (listContainerRef.current) {
        listContainerRef.current.scrollTop = 0;
      }
    }
  }, [isOpen, searchFilter, analysisSortMode, analysisGrouping]);

  // 1. High-speed O(1) keyword text lookup map
  const keywordTextMap = useMemo(() => {
    const map = new Map<string, string>();
    for (let i = 0; i < keywords.length; i++) {
      map.set(keywords[i].id, keywords[i].text);
    }
    return map;
  }, [keywords]);

  // 2. High-speed word tokenization and frequency aggregation
  const rawWordMap = useMemo(() => {
    if (!isOpen || keywords.length === 0) return new Map<string, string[]>();

    const wordToIds = new Map<string, string[]>();
    const wordRegex = /[a-zа-яё0-9]+/gu;

    for (let i = 0; i < keywords.length; i++) {
      const k = keywords[i];
      const text = k.text.toLowerCase();
      const matches = text.match(wordRegex);
      if (!matches) continue;

      for (let j = 0; j < matches.length; j++) {
        const w = matches[j];
        if (j > 0 && matches.indexOf(w) < j) continue;
        let arr = wordToIds.get(w);
        if (!arr) {
          arr = [];
          wordToIds.set(w, arr);
        }
        arr.push(k.id);
      }
    }
    return wordToIds;
  }, [isOpen, keywords]);

  // 3. Clustered and sorted word groups
  const analyzedWordGroups = useMemo<AnalyzedWordGroup[]>(() => {
    if (!isOpen || rawWordMap.size === 0) return [];

    let result: AnalyzedWordGroup[] = [];

    if (analysisGrouping) {
      const stemMap = new Map<string, { words: Set<string>; ids: Set<string> }>();
      
      rawWordMap.forEach((ids, word) => {
        const stem = getWordGrammarGroupKey(word);
        let data = stemMap.get(stem);
        if (!data) {
          data = { words: new Set(), ids: new Set() };
          stemMap.set(stem, data);
        }
        data.words.add(word);
        for (let i = 0; i < ids.length; i++) {
          data.ids.add(ids[i]);
        }
      });

      stemMap.forEach((data) => {
        const wordsArray = Array.from(data.words);
        
        // Sort words in group:
        // Most frequent or shorter base form first, then alphabetical
        wordsArray.sort((a, b) => {
          const countA = rawWordMap.get(a)?.length || 0;
          const countB = rawWordMap.get(b)?.length || 0;
          if (countB !== countA) {
            return countB - countA;
          }
          return a.length - b.length || a.localeCompare(b, 'ru');
        });

        // Group title displays all words in group separated by commas
        const groupLabel = wordsArray.join(', ');

        result.push({
          label: groupLabel,
          words: wordsArray,
          ids: Array.from(data.ids)
        });
      });
    } else {
      rawWordMap.forEach((ids, word) => {
        result.push({
          label: word,
          words: [word],
          ids
        });
      });
    }

    // Filter by search query if any
    const query = searchFilter.toLowerCase().trim();
    if (query) {
      result = result.filter(item => 
        item.label.toLowerCase().includes(query) || 
        item.words.some(w => w.toLowerCase().includes(query))
      );
    }

    // Sort
    if (analysisSortMode === 'count') {
      result.sort((a, b) => b.ids.length - a.ids.length);
    } else if (analysisSortMode === 'alpha') {
      result.sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    } else {
      result.sort((a, b) => b.label.localeCompare(a.label, 'ru'));
    }

    return result;
  }, [isOpen, rawWordMap, analysisGrouping, searchFilter, analysisSortMode]);

  // Infinite progressive scroll handler
  const handleScroll = useCallback(() => {
    const el = listContainerRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) {
      setRenderedCount(prev => Math.min(prev + 80, analyzedWordGroups.length));
    }
  }, [analyzedWordGroups.length]);

  // Expand / Collapse
  const toggleWordExpand = useCallback((label: string) => {
    setExpandedWords(prev => {
      const next = new Set(prev);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  }, []);

  const loadMorePhrases = useCallback((label: string, total: number) => {
    setExpandedLimitMap(prev => {
      const current = prev[label] || 40;
      return { ...prev, [label]: Math.min(current + 80, total) };
    });
  }, []);

  // Word selection for negative list (clicking row / text, supports Ctrl/Cmd multi-selection)
  const toggleWordSelectForNegative = useCallback((label: string, _e: React.MouseEvent) => {
    setSelectedWordsForNegative(prev => {
      const next = new Set(prev);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  }, []);

  // Checkbox batch toggle: modifies phrase checkboxes in globalSelection
  const togglePhraseBatchCheckbox = useCallback((ids: string[], currentlyActive: boolean) => {
    onBatchSelectPhrases(ids, !currentlyActive);
  }, [onBatchSelectPhrases]);

  // Checked phrases belonging to current keywords in analysis
  const selectedPhraseIdsInAnalysis = useMemo(() => {
    const ids: string[] = [];
    globalSelection.forEach(id => {
      if (keywordTextMap.has(id)) {
        ids.push(id);
      }
    });
    return ids;
  }, [globalSelection, keywordTextMap]);

  // Prepare Negative Confirmation (strictly uses selectedWordsForNegative only!)
  const handleNegativeWordsFromAnalysis = useCallback(() => {
    if (selectedWordsForNegative.size === 0) return;

    const wordsToMinus = new Set<string>();

    for (let i = 0; i < analyzedWordGroups.length; i++) {
      const { label, words } = analyzedWordGroups[i];
      if (selectedWordsForNegative.has(label)) {
        for (let w = 0; w < words.length; w++) {
          wordsToMinus.add(words[w]);
        }
      }
    }

    if (wordsToMinus.size === 0) return;

    const uniqueWords = Array.from(wordsToMinus).filter(w => !existingNegativesSet.has(w.toLowerCase().trim()));

    if (uniqueWords.length === 0) {
      showToast("Все выбранные слова уже есть в списке минус-слов выбранной категории.", 'info');
      return;
    }

    setNegativesToConfirm(uniqueWords.map(w => ({ word: w, checked: true })));
    setShowNegativeConfirm(true);
  }, [analyzedWordGroups, selectedWordsForNegative, existingNegativesSet, showToast]);

  const confirmNegativeWords = useCallback(() => {
    const finalWords = negativesToConfirm.filter(n => n.checked).map(n => n.word);
    if (finalWords.length === 0) {
      setShowNegativeConfirm(false);
      return;
    }

    const targetGroupId = targetAddGroup?.id || project?.negativeGroups?.[0]?.id || 'default';
    onAddNegatives(finalWords, targetGroupId);
    
    setSelectedWordsForNegative(new Set());
    setShowNegativeConfirm(false);
    onClose();
  }, [negativesToConfirm, targetAddGroup, project?.negativeGroups, onAddNegatives, onClose]);

  const handleMoveSelectedPhrasesToTrash = useCallback(() => {
    if (selectedPhraseIdsInAnalysis.length === 0) return;
    onMoveKeywordsToTrash(selectedPhraseIdsInAnalysis);
    onClose();
  }, [selectedPhraseIdsInAnalysis, onMoveKeywordsToTrash, onClose]);

  const handleCopyWords = useCallback(() => {
    let wordsToCopy: string[] = [];
    if (selectedWordsForNegative.size > 0) {
      for (let i = 0; i < analyzedWordGroups.length; i++) {
        const g = analyzedWordGroups[i];
        if (selectedWordsForNegative.has(g.label)) {
          wordsToCopy.push(...g.words);
        }
      }
    } else {
      wordsToCopy = analyzedWordGroups.map(g => g.label);
    }

    if (wordsToCopy.length === 0) {
      showToast("Нет слов для копирования", "info");
      return;
    }

    navigator.clipboard.writeText(wordsToCopy.join('\n'))
      .then(() => showToast(`Скопировано ${wordsToCopy.length} элементов в буфер обмена`, 'success'))
      .catch(() => showToast('Не удалось скопировать', 'error'));
  }, [selectedWordsForNegative, analyzedWordGroups, showToast]);

  if (!isOpen) return null;

  const visibleGroups = analyzedWordGroups.slice(0, renderedCount);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[110] flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-[2rem] w-full max-w-4xl h-[92vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95">
        
        {/* Header */}
        <div className="px-5 py-2.5 border-b border-slate-100 flex justify-between items-center bg-indigo-50/30 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-md shadow-indigo-100">
              <Scissors size={18} />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900 leading-tight uppercase tracking-tight">
                Анализ по словам
              </h2>
              <p className="text-[10px] text-indigo-600 font-bold uppercase tracking-wider">
                {analyzedWordGroups.length.toLocaleString()} уникальных слов из {keywords.length.toLocaleString()} фраз
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            title="Закрыть анализ слов"
            className="p-1.5 hover:bg-indigo-50 text-indigo-500 hover:text-indigo-700 rounded-full transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Controls bar */}
        <div className="px-5 py-2 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          
          {/* Quick Word Search Input */}
          <div className="relative flex-1 min-w-[170px] max-w-xs">
            <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
            <input
              type="text"
              placeholder="Поиск по словам..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="w-full pl-8 pr-6 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-xs transition-all"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600 cursor-pointer text-xs"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {/* Sorting */}
            <div className="flex items-center gap-1">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Сортировка:</span>
              <div className="flex bg-white p-0.5 rounded-lg border border-slate-200 shadow-xs">
                <button 
                  type="button"
                  onClick={() => setAnalysisSortMode('count')}
                  className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-md transition-all cursor-pointer ${
                    analysisSortMode === 'count' 
                      ? 'bg-indigo-600 text-white shadow-xs' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  По частоте
                </button>
                <button 
                  type="button"
                  onClick={() => setAnalysisSortMode('alpha')}
                  className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-md transition-all cursor-pointer ${
                    analysisSortMode === 'alpha' 
                      ? 'bg-indigo-600 text-white shadow-xs' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  А-Я
                </button>
              </div>
            </div>

            {/* Grouping Toggle */}
            <button 
              type="button"
              onClick={() => {
                setAnalysisGrouping(prev => !prev);
                setSelectedWordsForNegative(new Set());
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border shadow-xs transition-all cursor-pointer ${
                analysisGrouping 
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700 font-black' 
                  : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800 font-bold'
              }`}
              title="Объединять похожие формы слов (однокоренные)"
            >
              <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-all ${
                analysisGrouping ? 'bg-indigo-600 border-indigo-600' : 'border-slate-300'
              }`}>
                {analysisGrouping && <Check size={9} className="text-white" strokeWidth={4} />}
              </div>
              <span className="text-[9px] uppercase tracking-wider">Похожие слова</span>
            </button>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-2 text-[10px] font-bold">
            <button
              type="button"
              onClick={handleCopyWords}
              className="flex items-center gap-1 text-slate-600 hover:text-indigo-600 cursor-pointer"
              title="Скопировать слова"
            >
              <Copy size={11} />
              <span>Копировать</span>
            </button>
          </div>
        </div>

        {/* Word list container with lazy virtual pagination */}
        <div 
          ref={listContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto bg-white custom-scrollbar"
        >
          {analyzedWordGroups.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-300">
              <ListFilter size={40} className="mb-2 stroke-1" />
              <p className="text-xs font-bold text-slate-400">Слова не найдены</p>
            </div>
          ) : (
            <div>
              {visibleGroups.map(group => (
                <WordRowItem
                  key={group.label}
                  group={group}
                  isExpanded={expandedWords.has(group.label)}
                  isGrouping={analysisGrouping}
                  isSelectedForNegative={selectedWordsForNegative.has(group.label)}
                  isAlreadyNegative={group.words.some(w => existingNegativesSet.has(w)) || existingNegativesSet.has(group.label.toLowerCase().trim())}
                  globalSelection={globalSelection}
                  keywordTextMap={keywordTextMap}
                  visiblePhraseLimit={expandedLimitMap[group.label] || 40}
                  onToggleExpand={toggleWordExpand}
                  onToggleWordSelectNegative={toggleWordSelectForNegative}
                  onRemoveNegativeWord={onRemoveNegativeWord}
                  targetGroupId={effectiveNegGroupId}
                  onTogglePhraseBatchCheckbox={togglePhraseBatchCheckbox}
                  onTogglePhrase={onToggleSelectPhrase}
                  onBatchPhrases={onBatchSelectPhrases}
                  onLoadMorePhrases={loadMorePhrases}
                />
              ))}

              {renderedCount < analyzedWordGroups.length && (
                <div className="py-3 text-center">
                  <button
                    type="button"
                    onClick={() => setRenderedCount(prev => Math.min(prev + 150, analyzedWordGroups.length))}
                    className="px-4 py-1.5 bg-slate-50 hover:bg-indigo-50 text-indigo-600 rounded-lg text-[9px] font-black uppercase tracking-wider border border-slate-200 shadow-xs transition-all cursor-pointer"
                  >
                    Показать еще слова ({analyzedWordGroups.length - renderedCount} осталось)...
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Footer Actions */}
        <div className="px-5 py-2.5 bg-white border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-4 min-w-[220px]">
            <div className="flex flex-col">
              <span className="text-[8px] text-slate-400 uppercase font-black tracking-widest mb-1">
                Категория минус-слов:
              </span>
              <div className="relative group/select">
                <select 
                  value={effectiveNegGroupId || ''} 
                  onChange={(e) => onNegativeGroupIdChange(e.target.value)}
                  className="appearance-none w-full bg-red-50 border border-red-100 text-red-700 text-[11px] font-black uppercase py-1.5 pl-3 pr-7 rounded-lg cursor-pointer outline-none hover:bg-red-100 transition-all shadow-xs"
                >
                  {project?.negativeGroups?.map(ng => (
                    <option key={ng.id} value={ng.id}>{ng.name}</option>
                  ))}
                  <option value="all">Все категории</option>
                </select>
                <ChevronDown size={13} className="absolute right-2.5 top-2 text-red-500 pointer-events-none group-hover/select:translate-y-0.5 transition-transform" />
              </div>
            </div>
            
            <div className="flex items-center gap-2 pt-3">
              <span className="text-xs font-black text-amber-600">
                Слов: {selectedWordsForNegative.size}
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-xs font-bold text-slate-500">
                Фраз: {selectedPhraseIdsInAnalysis.length}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button 
              type="button"
              disabled={selectedWordsForNegative.size === 0}
              onClick={handleNegativeWordsFromAnalysis} 
              className="px-5 py-2.5 bg-amber-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-amber-100 hover:bg-amber-700 transition-all disabled:opacity-30 cursor-pointer active:scale-95 flex items-center gap-1.5"
            >
              <MinusSquare size={14} />
              <span>В минус-список ({selectedWordsForNegative.size})</span>
            </button>

            <button 
              type="button"
              disabled={selectedPhraseIdsInAnalysis.length === 0}
              onClick={handleMoveSelectedPhrasesToTrash} 
              className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-slate-100 hover:bg-black transition-all disabled:opacity-30 cursor-pointer active:scale-95 flex items-center gap-1.5"
            >
              <Trash2 size={14} />
              <span>В корзину фразы ({selectedPhraseIdsInAnalysis.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Negative Confirmation Modal */}
      {showNegativeConfirm && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[130] flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl w-full max-w-[320px] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95">
            <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-red-50/40 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-red-600 text-white rounded-lg shadow-sm shadow-red-200">
                  <MinusSquare size={15} />
                </div>
                <h2 className="text-xs font-black text-slate-900 uppercase tracking-tight">Подтверждение</h2>
              </div>
              <button 
                type="button"
                onClick={() => setShowNegativeConfirm(false)} 
                className="p-1 hover:bg-red-50 text-red-500 rounded-lg transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="p-3 flex-1 overflow-y-auto max-h-[45vh] custom-scrollbar">
              <p className="text-[9px] text-slate-400 font-black uppercase tracking-wider mb-2">
                Добавить в категорию: <span className="text-red-600">{targetAddGroup?.name || 'Общие минус-слова'}</span>
              </p>
              <div className="space-y-1">
                {negativesToConfirm.map((item, idx) => (
                  <label key={idx} className="flex items-center px-2 py-1 rounded-lg border border-slate-100 hover:bg-slate-50 transition-all cursor-pointer group">
                    <input 
                      type="checkbox" 
                      checked={item.checked}
                      onChange={() => {
                        const next = [...negativesToConfirm];
                        next[idx].checked = !next[idx].checked;
                        setNegativesToConfirm(next);
                      }}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer shrink-0"
                    />
                    <span className={`ml-2 text-[11px] font-bold transition-colors truncate ${item.checked ? 'text-red-600' : 'text-slate-400 line-through'}`}>
                      {item.word}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="p-2.5 bg-slate-50 border-t border-slate-100 flex gap-2">
              <button 
                type="button"
                onClick={() => setShowNegativeConfirm(false)}
                className="flex-1 py-2 bg-white border border-slate-200 text-slate-600 rounded-lg text-[9px] font-black uppercase tracking-wider hover:bg-slate-100 transition-all cursor-pointer"
              >
                Отмена
              </button>
              <button 
                type="button"
                onClick={confirmNegativeWords}
                className="flex-1 py-2 bg-red-600 text-white rounded-lg text-[9px] font-black uppercase tracking-wider shadow-md shadow-red-100 hover:bg-red-700 transition-all cursor-pointer"
              >
                Добавить ({negativesToConfirm.filter(n => n.checked).length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
