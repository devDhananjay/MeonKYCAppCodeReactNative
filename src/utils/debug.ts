/** Equivalent of Flutter's debugPrint (no-op in release builds). */
export function debugPrint(...args: unknown[]): void {
  if (__DEV__) {
    // eslint-disable-next-line no-console
    console.log(...args);
  }
}

/**
 * Metro / device logs truncate huge single strings. Chunk so get-context bodies always show.
 * Also uses console.warn so it stands out in React Native LogBox / Metro.
 */
export function debugPrintLarge(label: string, body: string | null | undefined, chunkSize = 800): void {
  if (!__DEV__) return;
  const text = body ?? '';
  // eslint-disable-next-line no-console
  console.warn(`${label} (length=${text.length})`);
  if (text.length === 0) {
    // eslint-disable-next-line no-console
    console.warn(`${label}: <empty>`);
    return;
  }
  const total = Math.ceil(text.length / chunkSize);
  for (let i = 0; i < total; i++) {
    const part = text.substring(i * chunkSize, (i + 1) * chunkSize);
    // eslint-disable-next-line no-console
    console.warn(`${label} [${i + 1}/${total}]\n${part}`);
  }
}
