/** Machine-readable error codes emitted by `@seedstudio/storage`. */
export type StorageErrorCode =
  | 'INVALID_PATH'
  | 'PATH_TRAVERSAL'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'DATABASE_ERROR'
  | 'MIGRATION_ERROR'
  | 'INVALID_STATE';

/** Structured error thrown by `@seedstudio/storage` operations. */
export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly details?: unknown | undefined;

  constructor(
    code: StorageErrorCode,
    message: string,
    options?: { readonly cause?: unknown | undefined; readonly details?: unknown | undefined },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'StorageError';
    this.code = code;
    if (options?.details !== undefined) {
      this.details = options.details;
    }
  }
}
