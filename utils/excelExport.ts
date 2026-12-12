import {
  buildXlsxFromExportData,
  ExcelExportInput,
  ExcelExportProgress,
} from './excelExportBuilder';

export type { ExcelExportInput, ExcelExportProgress };

export interface CompiledExcelArtifact {
  blob: Blob;
  fileName: string;
  tabCount: number;
  groupCount: number;
  phraseCount: number;
}

export interface ExcelExportOptions {
  forceMainThread?: boolean;
}

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function runExcelExportTask(
  input: ExcelExportInput,
  onProgress?: (progress: ExcelExportProgress) => void,
  options?: ExcelExportOptions
): { promise: Promise<CompiledExcelArtifact>; cancel: () => void } {
  let cancelled = false;
  let settled = false;
  let fallbackStarted = false;
  let worker: Worker | null = null;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let rejectPromise: ((reason?: any) => void) | null = null;

  const clearWatchdog = () => {
    if (watchdogTimer !== null) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  };

  const cleanupWorker = () => {
    clearWatchdog();
    if (worker) {
      try {
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
      } catch {}
      worker = null;
    }
  };

  const cancel = () => {
    cancelled = true;
    cleanupWorker();
    if (!settled) {
      settled = true;
      rejectPromise?.(new Error('CANCELLED'));
    }
  };

  const promise = new Promise<CompiledExcelArtifact>((resolve, reject) => {
    rejectPromise = reject;

    const finishResolve = (artifact: CompiledExcelArtifact) => {
      if (settled) return;
      settled = true;
      cleanupWorker();
      resolve(artifact);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanupWorker();
      reject(err);
    };

    const fallbackMainThread = async () => {
      if (fallbackStarted || cancelled || settled) return;
      fallbackStarted = true;
      cleanupWorker();

      try {
        const res = await buildXlsxFromExportData(
          input,
          onProgress,
          () => cancelled,
          true
        );
        if (cancelled) {
          finishReject(new Error('CANCELLED'));
          return;
        }
        finishResolve({
          blob: new Blob([res.buffer], { type: XLSX_MIME }),
          fileName: res.fileName,
          tabCount: res.tabCount,
          groupCount: res.groupCount,
          phraseCount: res.phraseCount,
        });
      } catch (err) {
        finishReject(err);
      }
    };

    if (options?.forceMainThread || typeof Worker === 'undefined') {
      fallbackMainThread();
      return;
    }

    const resetWatchdog = () => {
      clearWatchdog();
      watchdogTimer = setTimeout(() => {
        if (!cancelled && !settled && !fallbackStarted) {
          fallbackMainThread();
        }
      }, 15000);
    };

    try {
      worker = new Worker(
        new URL('../workers/excelExport.worker.ts', import.meta.url),
        { type: 'module' }
      );
      const jobId = Date.now() + Math.floor(Math.random() * 10000);
      resetWatchdog();

      worker.onmessage = (event: MessageEvent<any>) => {
        if (cancelled || settled) return;
        const msg = event.data;
        if (!msg || msg.jobId !== jobId) return;

        if (msg.type === 'progress') {
          resetWatchdog();
          onProgress?.(msg.progress);
        } else if (msg.type === 'done') {
          const res = msg.result;
          if (!res || !res.buffer || res.buffer.byteLength === 0) {
            fallbackMainThread();
            return;
          }
          finishResolve({
            blob: new Blob([res.buffer], { type: XLSX_MIME }),
            fileName: res.fileName,
            tabCount: res.tabCount,
            groupCount: res.groupCount,
            phraseCount: res.phraseCount,
          });
        } else if (msg.type === 'error') {
          if (msg.error === 'EMPTY_EXPORT' || msg.error === 'CANCELLED') {
            finishReject(new Error(msg.error));
          } else {
            // Retry seamlessly on main thread if worker threw an unexpected error
            fallbackMainThread();
          }
        }
      };

      worker.onerror = (ev) => {
        ev?.preventDefault?.();
        fallbackMainThread();
      };

      worker.onmessageerror = () => {
        fallbackMainThread();
      };

      worker.postMessage({ jobId, payload: input });
    } catch {
      fallbackMainThread();
    }
  });

  return { promise, cancel };
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  if (!blob || blob.size === 0) {
    throw new Error('EMPTY_EXPORT_BLOB');
  }
  const safeName =
    (fileName || 'Семантика.xlsx')
      .replace(/[\x00-\x1F\x7F\\/:*?"<>|]/g, '_')
      .trim() || 'Семантика.xlsx';

  const blobUrl = URL.createObjectURL(blob);
  const downloadLink = document.createElement('a');
  downloadLink.style.display = 'none';
  downloadLink.rel = 'noopener';
  downloadLink.href = blobUrl;
  downloadLink.download = safeName;
  document.body.appendChild(downloadLink);
  downloadLink.click();
  setTimeout(() => {
    try {
      if (downloadLink.parentNode) {
        downloadLink.parentNode.removeChild(downloadLink);
      }
    } catch {}
  }, 100);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {}
  }, 60000);
}
