/**
 * Calls `place` for a popover each time it opens, before it is drawn. The
 * browser says "toggle" only after it opened, and by then a frame can show the
 * popover in the corner of the screen. Returns what stops it.
 */
export function placesBeforeDrawn(popover: HTMLElement, place: () => void): () => void {
  const opens = (event: Event) => {
    if ((event as ToggleEvent).newState === "open") requestAnimationFrame(place);
  };
  popover.addEventListener("beforetoggle", opens);
  return () => popover.removeEventListener("beforetoggle", opens);
}
