/** Stellen, an denen sich die Zeichen zweier Bilder unterscheiden, in out (wird geleert und wiederverwendet). */
export function changedCells(prev: readonly string[], next: readonly string[], out: number[] = []): number[] {
  out.length = 0;
  for (let i = 0; i < next.length; i++) if (next[i] !== prev[i]) out.push(i);
  return out;
}
