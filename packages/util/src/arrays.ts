/**
 * Returns the intersection of two arrays, i.e., the elements that are present in both arrays.
 * @param a First array.
 * @param b Second array.
 * @returns An array containing the elements that are present in both input arrays.
 */
export function intersect<T>(a: T[], b: T[], removeDuplicates = false): T[] {
  // Keeps the longer array's order; Set lookups keep this linear.
  const [items, other] = b.length > a.length ? [b, a] : [a, b];
  const lookup = new Set(other);
  const filtered = items.filter((e) => lookup.has(e));
  return removeDuplicates ? [...new Set(filtered)] : filtered;
}
