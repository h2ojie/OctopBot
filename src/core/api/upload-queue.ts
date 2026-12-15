let tail = Promise.resolve();

/** Reserve room for multipart headers below the server's 32 MiB request threshold. */
export function scheduleUpload<T>(
  size: number | undefined,
  send: (large: boolean) => Promise<T>,
): Promise<T> {
  if (size !== undefined && size > 0 && size < 31 * 1024 * 1024) return send(false);
  const next = tail.then(() => send(true));
  tail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}
