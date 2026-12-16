// Yandex Wordstat API Client & Types

export interface WordstatConfig {
  apiKey: string;
  folderId: string;
}

export interface WordstatAccount extends WordstatConfig {
  id: string;
  name: string;
  enabled: boolean;
  hourlyLimitEnabled?: boolean;
  hourlyLimit?: number;
  lastError?: string;
  lastErrorAt?: number;
}

export interface WordstatDeletedAccount extends WordstatAccount {
  deletedAt: number;
}

export interface WordstatAccountHourlyUsage {
  hourKey: string;
  count: number;
  exhausted?: boolean;
}

export interface WordstatRegion {
  id: string;
  name: string;
}

// Yandex Cloud Search API Wordstat (/v2/wordstat/topRequests) quotas:
// - 100 requests per hour per account (resets every hour at :00)
// - Request cadence: no artificial client delay (0ms), paced solely by API response RTT
export const WORDSTAT_HOURLY_LIMIT_PER_ACCOUNT = 100;
export const WORDSTAT_REQUEST_DELAY_MS = 0;
export const WORDSTAT_RECOMMENDED_ACCOUNTS = 36;
export const WORDSTAT_RESERVE_ACCOUNTS = 2;
export const MAX_WORDSTAT_ACCOUNTS = WORDSTAT_RECOMMENDED_ACCOUNTS + WORDSTAT_RESERVE_ACCOUNTS; // 38

export const WORDSTAT_REGIONS: WordstatRegion[] = [
  { id: '', name: 'Все регионы' },
  { id: '225', name: '225 — Россия' },
  { id: '213', name: '213 — Москва' },
  { id: '2', name: '2 — Санкт-Петербург' },
  { id: '1', name: '1 — Москва и Московская область' },
  { id: '159', name: '159 — Казахстан' },
  { id: '187', name: '187 — Украина' },
  { id: '149', name: '149 — Беларусь' },
  { id: '157', name: '157 — Минск и Минская область' },
  { id: '153', name: '153 — Брест' },
  { id: '154', name: '154 — Витебск' },
  { id: '155', name: '155 — Гомель' },
  { id: '10231', name: '10231 — Гродно' },
  { id: '158', name: '158 — Могилев' },
];

export class WordstatError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'WordstatError';
    this.status = status;
  }
}

export class WordstatAuthError extends WordstatError {
  constructor(message = 'Неверный API-ключ') {
    super(message, 401);
    this.name = 'WordstatAuthError';
  }
}

export class WordstatQuotaError extends WordstatError {
  constructor(message = 'Превышение квоты (429). Лимит 100 запр./час исчерпан.') {
    super(message, 429);
    this.name = 'WordstatQuotaError';
  }
}

const STORAGE_KEY_ACCOUNTS = 'wordstat_accounts';
const STORAGE_KEY_DELETED_ACCOUNTS = 'wordstat_deleted_accounts';
const STORAGE_KEY_API_KEY = 'wordstat_api_key';
const STORAGE_KEY_FOLDER_ID = 'wordstat_folder_id';
const STORAGE_KEY_REGION = 'wordstat_selected_region';
const STORAGE_KEY_HOURLY_USAGE = 'wordstat_hourly_usage_v1';

export function normalizeHourlyLimit(value?: number | string | null): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 1) {
    return WORDSTAT_HOURLY_LIMIT_PER_ACCOUNT;
  }
  return Math.floor(num);
}

export function createWordstatAccountId(): string {
  return `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyWordstatAccount(index = 1): WordstatAccount {
  return {
    id: createWordstatAccountId(),
    name: `Аккаунт ${index}`,
    apiKey: '',
    folderId: '',
    enabled: true,
    hourlyLimitEnabled: false,
    hourlyLimit: WORDSTAT_HOURLY_LIMIT_PER_ACCOUNT,
  };
}

export function getSavedWordstatAccounts(): WordstatAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACCOUNTS);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.slice(0, MAX_WORDSTAT_ACCOUNTS).map((item: any, idx: number) => ({
          id: typeof item?.id === 'string' && item.id ? item.id : createWordstatAccountId(),
          name: typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : `Аккаунт ${idx + 1}`,
          apiKey: typeof item?.apiKey === 'string' ? item.apiKey : '',
          folderId: typeof item?.folderId === 'string' ? item.folderId : '',
          enabled: typeof item?.enabled === 'boolean' ? item.enabled : true,
          hourlyLimitEnabled: typeof item?.hourlyLimitEnabled === 'boolean' ? item.hourlyLimitEnabled : false,
          hourlyLimit: normalizeHourlyLimit(item?.hourlyLimit),
          ...(typeof item?.lastError === 'string' && item.lastError.trim()
            ? { lastError: item.lastError.trim() }
            : {}),
          ...(typeof item?.lastErrorAt === 'number' &&
          Number.isFinite(item.lastErrorAt) &&
          item.lastErrorAt > 0
            ? { lastErrorAt: item.lastErrorAt }
            : {}),
        }));
      }
      return [];
    }

    // Legacy single-account migration
    const legacyApiKey = localStorage.getItem(STORAGE_KEY_API_KEY) || '';
    const legacyFolderId = localStorage.getItem(STORAGE_KEY_FOLDER_ID) || '';
    if (legacyApiKey.trim() || legacyFolderId.trim()) {
      return [
        {
          id: 'acc_migrated_1',
          name: 'Аккаунт 1',
          apiKey: legacyApiKey.trim(),
          folderId: legacyFolderId.trim(),
          enabled: true,
          hourlyLimitEnabled: false,
          hourlyLimit: WORDSTAT_HOURLY_LIMIT_PER_ACCOUNT,
        },
      ];
    }

    return [];
  } catch {
    return [];
  }
}

export function saveWordstatAccounts(accounts: WordstatAccount[]): void {
  try {
    const normalized = accounts.slice(0, MAX_WORDSTAT_ACCOUNTS).map((acc, idx) => ({
      id: acc.id || createWordstatAccountId(),
      name: acc.name?.trim() || `Аккаунт ${idx + 1}`,
      apiKey: acc.apiKey.trim(),
      folderId: acc.folderId.trim(),
      enabled: Boolean(acc.enabled),
      hourlyLimitEnabled: Boolean(acc.hourlyLimitEnabled),
      hourlyLimit: normalizeHourlyLimit(acc.hourlyLimit),
      ...(typeof acc.lastError === 'string' && acc.lastError.trim()
        ? { lastError: acc.lastError.trim() }
        : {}),
      ...(typeof acc.lastErrorAt === 'number' &&
      Number.isFinite(acc.lastErrorAt) &&
      acc.lastErrorAt > 0
        ? { lastErrorAt: acc.lastErrorAt }
        : {}),
    }));
    localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(normalized));
    localStorage.removeItem(STORAGE_KEY_API_KEY);
    localStorage.removeItem(STORAGE_KEY_FOLDER_ID);
  } catch (e) {
    console.error('Failed to save Wordstat accounts to localStorage', e);
  }
}

export function getSavedDeletedWordstatAccounts(): WordstatDeletedAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DELETED_ACCOUNTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item: any, idx: number) => ({
      id: typeof item?.id === 'string' && item.id ? item.id : createWordstatAccountId(),
      name: typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : `Аккаунт ${idx + 1}`,
      apiKey: typeof item?.apiKey === 'string' ? item.apiKey : '',
      folderId: typeof item?.folderId === 'string' ? item.folderId : '',
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : true,
      hourlyLimitEnabled: typeof item?.hourlyLimitEnabled === 'boolean' ? item.hourlyLimitEnabled : false,
      hourlyLimit: normalizeHourlyLimit(item?.hourlyLimit),
      ...(typeof item?.lastError === 'string' && item.lastError.trim()
        ? { lastError: item.lastError.trim() }
        : {}),
      ...(typeof item?.lastErrorAt === 'number' &&
      Number.isFinite(item.lastErrorAt) &&
      item.lastErrorAt > 0
        ? { lastErrorAt: item.lastErrorAt }
        : {}),
      deletedAt: typeof item?.deletedAt === 'number' ? item.deletedAt : Date.now(),
    }));
  } catch {
    return [];
  }
}

export function saveDeletedWordstatAccounts(accounts: WordstatDeletedAccount[]): void {
  try {
    const normalized = accounts.map((acc, idx) => ({
      id: acc.id || createWordstatAccountId(),
      name: acc.name?.trim() || `Аккаунт ${idx + 1}`,
      apiKey: acc.apiKey.trim(),
      folderId: acc.folderId.trim(),
      enabled: Boolean(acc.enabled),
      hourlyLimitEnabled: Boolean(acc.hourlyLimitEnabled),
      hourlyLimit: normalizeHourlyLimit(acc.hourlyLimit),
      ...(typeof acc.lastError === 'string' && acc.lastError.trim()
        ? { lastError: acc.lastError.trim() }
        : {}),
      ...(typeof acc.lastErrorAt === 'number' &&
      Number.isFinite(acc.lastErrorAt) &&
      acc.lastErrorAt > 0
        ? { lastErrorAt: acc.lastErrorAt }
        : {}),
      deletedAt: typeof acc.deletedAt === 'number' ? acc.deletedAt : Date.now(),
    }));
    localStorage.setItem(STORAGE_KEY_DELETED_ACCOUNTS, JSON.stringify(normalized));
  } catch (e) {
    console.error('Failed to save deleted Wordstat accounts to localStorage', e);
  }
}

export function clearWordstatAccounts(): void {
  try {
    localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify([]));
    localStorage.removeItem(STORAGE_KEY_API_KEY);
    localStorage.removeItem(STORAGE_KEY_FOLDER_ID);
  } catch (e) {
    console.error('Failed to clear Wordstat accounts from localStorage', e);
  }
}

export function getActiveWordstatAccounts(accounts: WordstatAccount[]): WordstatAccount[] {
  return accounts.filter(
    (acc) => acc.enabled && acc.apiKey.trim().length > 0 && acc.folderId.trim().length > 0
  );
}

export function getConfiguredWordstatAccounts(accounts: WordstatAccount[]): WordstatAccount[] {
  return accounts.filter(
    (acc) => acc.apiKey.trim().length > 0 && acc.folderId.trim().length > 0
  );
}

export function getLocalHourKey(date = new Date()): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${date.getHours()}`;
}

export function getNextHourResetInfo(now = new Date()): { resetTimeLabel: string; minutesLeft: number } {
  const next = new Date(now);
  next.setHours(now.getHours() + 1, 0, 0, 0);
  const diffMs = Math.max(0, next.getTime() - now.getTime());
  const minutesLeft = Math.max(1, Math.ceil(diffMs / 60000));
  const hh = String(next.getHours()).padStart(2, '0');
  return {
    resetTimeLabel: `${hh}:00`,
    minutesLeft,
  };
}

export function getSavedWordstatHourlyUsage(
  now = new Date()
): Record<string, WordstatAccountHourlyUsage> {
  const currentHourKey = getLocalHourKey(now);
  try {
    const raw = localStorage.getItem(STORAGE_KEY_HOURLY_USAGE);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const cleaned: Record<string, WordstatAccountHourlyUsage> = {};
    let hadStale = false;
    for (const [accId, entry] of Object.entries(parsed)) {
      const item = entry as any;
      if (item && item.hourKey === currentHourKey) {
        const count =
          typeof item.count === 'number' && Number.isFinite(item.count) && item.count >= 0
            ? Math.floor(item.count)
            : 0;
        cleaned[accId] = {
          hourKey: currentHourKey,
          count,
          exhausted: Boolean(item.exhausted),
        };
      } else {
        hadStale = true;
      }
    }

    if (hadStale) {
      localStorage.setItem(STORAGE_KEY_HOURLY_USAGE, JSON.stringify(cleaned));
    }

    return cleaned;
  } catch {
    return {};
  }
}

export function saveWordstatHourlyUsage(
  usage: Record<string, WordstatAccountHourlyUsage>,
  now = new Date()
): Record<string, WordstatAccountHourlyUsage> {
  const currentHourKey = getLocalHourKey(now);
  const cleaned: Record<string, WordstatAccountHourlyUsage> = {};
  for (const [accId, entry] of Object.entries(usage)) {
    if (entry && entry.hourKey === currentHourKey) {
      cleaned[accId] = {
        hourKey: currentHourKey,
        count: Math.max(0, Math.floor(entry.count || 0)),
        exhausted: Boolean(entry.exhausted),
      };
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY_HOURLY_USAGE, JSON.stringify(cleaned));
  } catch (e) {
    console.error('Failed to save Wordstat hourly usage', e);
  }
  return cleaned;
}

export function incrementWordstatAccountUsage(
  accountId: string,
  delta = 1,
  now = new Date()
): Record<string, WordstatAccountHourlyUsage> {
  const currentHourKey = getLocalHourKey(now);
  const current = getSavedWordstatHourlyUsage(now);
  const prev = current[accountId];
  const nextCount = Math.max(
    0,
    (prev && prev.hourKey === currentHourKey ? prev.count : 0) + Math.max(0, Math.floor(delta))
  );
  const nextMap: Record<string, WordstatAccountHourlyUsage> = {
    ...current,
    [accountId]: {
      hourKey: currentHourKey,
      count: nextCount,
      exhausted: prev?.hourKey === currentHourKey ? Boolean(prev.exhausted) : false,
    },
  };
  return saveWordstatHourlyUsage(nextMap, now);
}

export function markWordstatAccountExhausted(
  accountId: string,
  now = new Date()
): Record<string, WordstatAccountHourlyUsage> {
  const currentHourKey = getLocalHourKey(now);
  const current = getSavedWordstatHourlyUsage(now);
  const prev = current[accountId];
  const nextMap: Record<string, WordstatAccountHourlyUsage> = {
    ...current,
    [accountId]: {
      hourKey: currentHourKey,
      count: prev && prev.hourKey === currentHourKey ? prev.count : 0,
      exhausted: true,
    },
  };
  return saveWordstatHourlyUsage(nextMap, now);
}

export function getAccountHourlyUsed(
  accountId: string,
  usageMap: Record<string, WordstatAccountHourlyUsage>,
  now = new Date()
): number {
  const currentHourKey = getLocalHourKey(now);
  const entry = usageMap[accountId];
  if (!entry || entry.hourKey !== currentHourKey) return 0;
  return Math.max(0, Math.floor(entry.count || 0));
}

export function isAccountApiExhausted(
  accountId: string,
  usageMap: Record<string, WordstatAccountHourlyUsage>,
  now = new Date()
): boolean {
  const currentHourKey = getLocalHourKey(now);
  const entry = usageMap[accountId];
  return Boolean(entry && entry.hourKey === currentHourKey && entry.exhausted);
}

export function getAccountHourlyRemaining(
  account: WordstatAccount,
  usageMap: Record<string, WordstatAccountHourlyUsage>,
  now = new Date()
): number {
  if (isAccountApiExhausted(account.id, usageMap, now)) {
    return 0;
  }
  if (!account.hourlyLimitEnabled) {
    return Infinity;
  }
  const limit = normalizeHourlyLimit(account.hourlyLimit);
  const used = getAccountHourlyUsed(account.id, usageMap, now);
  return Math.max(0, limit - used);
}

export function getSavedWordstatRegion(): string {
  try {
    return localStorage.getItem(STORAGE_KEY_REGION) || '';
  } catch {
    return '';
  }
}

export function saveWordstatRegion(regionId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_REGION, regionId);
  } catch (e) {
    console.error('Failed to save Wordstat region', e);
  }
}

/**
 * Execute single request to Wordstat GetTop (/topRequests)
 */
export async function fetchWordstatTopRequests(
  config: WordstatConfig,
  phrase: string,
  regionId?: string
): Promise<{ totalCount: number }> {
  const cleanRegion = regionId && typeof regionId === 'string' ? regionId.trim() : '';
  const regions = cleanRegion ? [cleanRegion] : undefined;

  const requestBody: Record<string, any> = {
    apiKey: config.apiKey,
    folderId: config.folderId,
    phrase,
    numPhrases: 1,
    devices: ['DEVICE_ALL'],
  };

  if (regions && regions.length > 0) {
    requestBody.regions = regions;
  }

  const response = await fetch('/api/wordstat/topRequests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    let errorData: any = null;
    try {
      errorData = await response.json();
    } catch {
      // ignore
    }

    if (response.status === 401) {
      throw new WordstatAuthError('Неверный API-ключ или нет прав доступа');
    }
    if (response.status === 429) {
      throw new WordstatQuotaError('Превышение квоты (429). Повторите запрос позже.');
    }

    const message = errorData?.error || `Ошибка Wordstat API (HTTP ${response.status})`;
    throw new WordstatError(message, response.status);
  }

  const data = await response.json();

  // Yandex Cloud Search API (proto3 JSON) omits int64 `totalCount` when its value is 0,
  // while `results` may still contain broad-match rows (e.g. for `"exact query"` where totalCount = 0).
  // Therefore, missing/null/empty `totalCount` strictly means 0 and must NOT fall back to `results[0].count`.
  let count = 0;
  if (data?.totalCount !== undefined && data?.totalCount !== null && data?.totalCount !== '') {
    const parsed = parseInt(String(data.totalCount).replace(/\s+/g, ''), 10);
    if (!isNaN(parsed) && parsed > 0) {
      count = parsed;
    }
  }

  return { totalCount: count };
}

/**
 * Test connectivity and validity of credentials
 */
export async function testWordstatConnection(config: WordstatConfig): Promise<{ success: boolean; message: string }> {
  try {
    await fetchWordstatTopRequests(config, 'тест', '');
    return { success: true, message: 'Соединение успешно установлено!' };
  } catch (err: any) {
    if (err instanceof WordstatAuthError) {
      return { success: false, message: 'Неверный API-ключ или нет доступа к каталогу' };
    }
    if (err instanceof WordstatQuotaError) {
      return { success: false, message: 'Превышение квоты (429) — лимит на час исчерпан' };
    }
    return { success: false, message: err?.message || 'Ошибка подключения' };
  }
}
