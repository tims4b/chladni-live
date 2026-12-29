// Haelt den Bildschirm an, solange gewuenscht. Ohne Fehler, wenn der Browser das nicht kann.

export function createWakeLock(wanted: () => boolean): { update(): void } {
  let lock: WakeLockSentinel | null = null;
  let pending = false;
  const want = () => wanted() && !document.hidden;
  const release = () => {
    void lock?.release().catch(() => {});
    lock = null;
  };
  const update = async () => {
    if (!want()) return release();
    if (pending || (lock && !lock.released) || !('wakeLock' in navigator)) return;
    pending = true;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      lock = null; // z. B. Stromsparmodus
    }
    pending = false;
    if (!want()) release();
  };
  return { update: () => void update() };
}
