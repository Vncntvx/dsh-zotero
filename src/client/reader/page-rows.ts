export function mergeReaderPage<T extends { readonly ref: string }>(
  previous: readonly T[] | undefined,
  page: readonly T[],
  offset: number,
): readonly T[] {
  if (!previous || offset === 0) return page
  return [...new Map([...previous, ...page].map((row) => [row.ref, row])).values()]
}
