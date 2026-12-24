/**
 * Whether `query` matches now. `MediaQueryList.matches` is live, so one list
 * per `matchMedia` implementation serves every read without parsing again.
 */
export function createMediaQuery(query: string): () => boolean {
  const lists = new WeakMap<typeof matchMedia, MediaQueryList>();
  return () => {
    const match = globalThis.matchMedia as typeof matchMedia | undefined;
    if (typeof match !== "function") return false;
    let list = lists.get(match);
    if (list === undefined) {
      list = match.call(globalThis, query) as MediaQueryList | undefined;
      if (list === undefined || list === null) return false;
      lists.set(match, list);
    }
    return list.matches;
  };
}
