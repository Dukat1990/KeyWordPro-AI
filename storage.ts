// IndexedDB wrapper for project & keyword dataset persistence
import { Project } from './types';

const DB_NAME = 'keyword_pro_db_v2';
const DB_VERSION = 2;
const PROJECTS_STORE = 'projects_store';
const GLOBAL_PROJECTS_KEY = 'all_projects';
const LEGACY_STORAGE_KEY = 'keyword_pro_projects_v3';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this environment'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE);
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

export async function loadProjectsFromStorage(): Promise<Project[]> {
  try {
    const db = await openDB();
    
    // Check main global store key
    const globalResult = await new Promise<Project[] | undefined>((resolve, reject) => {
      const transaction = db.transaction(PROJECTS_STORE, 'readonly');
      const store = transaction.objectStore(PROJECTS_STORE);
      const request = store.get(GLOBAL_PROJECTS_KEY);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (globalResult && Array.isArray(globalResult) && globalResult.length > 0) {
      return globalResult;
    }

    // Fallback: check all keys in store in case projects were saved in a partition
    const allStoredProjects: Project[] = await new Promise((resolve) => {
      const transaction = db.transaction(PROJECTS_STORE, 'readonly');
      const store = transaction.objectStore(PROJECTS_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const results = req.result || [];
        const flat: Project[] = [];
        const seenIds = new Set<string>();
        results.forEach((item: any) => {
          if (Array.isArray(item)) {
            item.forEach((p: any) => {
              if (p && p.id && !seenIds.has(p.id)) {
                seenIds.add(p.id);
                flat.push(p);
              }
            });
          }
        });
        resolve(flat);
      };
      req.onerror = () => resolve([]);
    });

    if (allStoredProjects.length > 0) {
      await saveProjectsToStorage(allStoredProjects);
      return allStoredProjects;
    }

    // Fallback to localStorage legacy key
    if (typeof window !== 'undefined' && window.localStorage) {
      const legacyData = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyData) {
        try {
          const parsed = JSON.parse(legacyData);
          if (Array.isArray(parsed) && parsed.length > 0) {
            await saveProjectsToStorage(parsed);
            return parsed;
          }
        } catch (err) {
          console.warn('Failed to parse legacy localStorage data', err);
        }
      }
    }

    return [];
  } catch (err) {
    console.error('Failed to load projects from IndexedDB:', err);
    return [];
  }
}

export async function saveProjectsToStorage(projects: Project[]): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(PROJECTS_STORE, 'readwrite');
      const store = transaction.objectStore(PROJECTS_STORE);
      const request = store.put(projects, GLOBAL_PROJECTS_KEY);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    // IndexedDB uses structured clone algorithm asynchronously without blocking the UI thread
  } catch (err) {
    console.error('Failed to save projects to IndexedDB:', err);
  }
}
