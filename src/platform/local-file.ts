/** A file already sitting on local storage, ready to preview, share, or save. */
export interface LocalFile {
  uri: string;
  fileName: string;
  mimeType: string;
  size?: number;
}

export const PDF_EXPORTS_FOLDER = 'pdf-exports';
export const SAVE_STAGING_FOLDER = 'save-staging';

export type ExportFailure =
  | 'unavailable'
  | 'empty'
  | 'too-large'
  | 'render'
  | 'download'
  | 'storage'
  | 'share'
  | 'timeout'
  | 'no-app';

export class ExportError extends Error {
  constructor(readonly reason: ExportFailure) {
    super(reason);
    this.name = 'ExportError';
  }
}

let modalChain: Promise<void> = Promise.resolve();

/**
 * Serializes native file-modal presentations (Quick Look / Android viewer,
 * share sheet, directory picker) so concurrent actions cannot collide on
 * single-instance native activity/presenter locks.
 */
export function withSystemFileModalLock<T>(task: () => Promise<T>): Promise<T> {
  const run = modalChain.then(task, task);
  modalChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
