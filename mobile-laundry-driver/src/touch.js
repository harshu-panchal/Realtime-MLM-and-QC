/**
 * Touches anywhere in the app, reported by the root view. Used for what the web ties to a
 * touch: asking for notifications on the first touch (useLaundryPush) and closing an open
 * dropdown when the touch lands outside it (Select).
 */
const listeners = new Set();

export function emitTouch(event) {
  const { pageX, pageY } = event.nativeEvent;
  [...listeners].forEach((listener) => listener({ x: pageX, y: pageY }));
}

/** Calls `listener({ x, y })` for each touch until the returned function is called. */
export function onTouch(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
