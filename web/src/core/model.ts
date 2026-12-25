/**
 * What a screen decides, kept apart from how it is drawn, so the decisions
 * are tested without a browser. A screen reads a model with `useModel` and
 * draws again each time the model says it changed.
 */
export class Model {
  private readonly listeners = new Set<() => void>();
  private version = 0;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): number => this.version;

  /** Call after any change a screen should show. */
  protected changed(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }
}
