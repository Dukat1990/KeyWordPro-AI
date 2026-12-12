
export type KeywordStatus = 'preliminary' | 'selected' | 'negative' | 'parsed' | 'trash';

export interface NegativeGroup {
  id: string;
  name: string;
}

export interface Keyword {
  id: string;
  text: string;
  status: KeywordStatus;
  isNegative?: boolean; 
  negativeGroupId?: string; // Reference to NegativeGroup
  groupId?: string;
  frequency?: number;
  exactFrequency?: number;
  aiSuggestedNegative?: boolean;
  createdAt?: number;
}

export interface Group {
  id: string;
  name: string;
  parentId?: string; 
  enabled?: boolean;
}

export interface Project {
  id: string;
  name: string;
  theme: string;
  keywords: Keyword[];
  groups: Group[];
  negativeGroups: NegativeGroup[]; // New field
  createdAt: number;
}

export interface UserAccount {
  id: string;
  email: string;
  name: string;
  provider: 'email' | 'google' | 'yandex';
  avatar?: string;
  passwordHash?: string;
  createdAt: number;
}

export interface AppState {
  currentUser: UserAccount | null;
  projects: Project[];
  currentProjectId: string | null;
}

export type FilterPresence = 'include' | 'exclude';
export type MatchMode = 'contains' | 'exact';
export type FilterLogic = 'AND' | 'OR' | 'REPEAT';
export type WordCountOperator = 'lt' | 'lte' | 'gt' | 'gte' | 'eq';

export interface FilterRule {
  id: string;
  type: 'presence' | 'wordCount';
  presence: FilterPresence;
  matchMode: MatchMode;
  logic: FilterLogic;
  terms: string[];
  inputDraft: string;
  wordCountOperator: WordCountOperator;
  wordCountValue: number;
  active?: boolean;
}

export interface VisibleColumns {
  phrase: boolean; // Всегда true, нельзя выключить
  frequency: boolean; // Частотность (общая)
  exactFrequency: boolean; // Точная частотность ("фраза")
  serpIntent: boolean; // Столбец Google Интент с вопросиком [?]
  duplicateGroups: boolean; // Столбец с группами, содержащими такую же фразу
  negativeMatches?: boolean; // Столбец с найденными минус-словами и их группами
}

export interface TableColumnWidths {
  phrase: number;
  serpIntent: number;
  duplicateGroups: number;
  negativeMatches: number;
  frequency: number;
  exactFrequency: number;
}

export const DEFAULT_COLUMN_WIDTHS: TableColumnWidths = {
  phrase: 380,
  serpIntent: 56,
  duplicateGroups: 220,
  negativeMatches: 250,
  frequency: 110,
  exactFrequency: 130,
};

export interface SerpIntent {
  label: string;
  percent: number;
  explanation: string;
}

export interface SerpAiOverview {
  title: string;
  summary: string;
  keyPoints: string[];
}

export interface SerpAd {
  title: string;
  displayedUrl: string;
  description: string;
  sitelinks?: string[];
}

export interface SerpOrganicResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SerpPreviewResult {
  query: string;
  intents: SerpIntent[];
  aiOverview: SerpAiOverview;
  ads: SerpAd[];
  organicResults: SerpOrganicResult[];
}

