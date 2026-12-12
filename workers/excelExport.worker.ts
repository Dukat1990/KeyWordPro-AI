import {
  buildXlsxFromExportData,
  ExcelExportInput,
  ExcelExportProgress,
} from '../utils/excelExportBuilder';

interface WorkerRequestMessage {
  jobId: number;
  payload: ExcelExportInput;
}

const workerScope = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequestMessage>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

let activeJobId = 0;

workerScope.onmessage = async (e: MessageEvent<WorkerRequestMessage>) => {
  const { jobId, payload } = e.data;
  activeJobId = jobId;

  try {
    const result = await buildXlsxFromExportData(
      payload,
      (progress: ExcelExportProgress) => {
        if (activeJobId !== jobId) return;
        workerScope.postMessage({
          type: 'progress',
          jobId,
          progress,
        });
      },
      () => activeJobId !== jobId,
      false
    );

    if (activeJobId !== jobId) return;

    workerScope.postMessage(
      {
        type: 'done',
        jobId,
        result,
      },
      [result.buffer]
    );
  } catch (err: any) {
    if (activeJobId !== jobId) return;
    workerScope.postMessage({
      type: 'error',
      jobId,
      error: err?.message || 'EXPORT_FAILED',
    });
  }
};
