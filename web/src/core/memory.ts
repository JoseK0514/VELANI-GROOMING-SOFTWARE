/** The few choices the browser remembers between visits, such as which salon was open. */
export interface Memory {
  read(key: string): string | undefined;
  write(key: string, value: string): void;
  forget(key: string): void;
  /** Forgets everything but what belongs to the device itself. */
  forgetAllBut(keeps: (key: string) => boolean): void;
}

/** Kept in the browser's own storage. A browser that refuses storage just forgets. */
export const browserMemory: Memory = {
  read(key) {
    try {
      return window.localStorage.getItem(key) ?? undefined;
    } catch {
      return undefined;
    }
  },
  write(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Nothing to do: the choice lasts until the page closes.
    }
  },
  forget(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Nothing to do.
    }
  },
  forgetAllBut(keeps) {
    try {
      for (const key of Object.keys(window.localStorage)) if (!keeps(key)) window.localStorage.removeItem(key);
    } catch {
      // Nothing to do.
    }
  },
};

/** For tests and scenes. */
export class PlainMemory implements Memory {
  private readonly values = new Map<string, string>();

  read(key: string): string | undefined {
    return this.values.get(key);
  }

  write(key: string, value: string): void {
    this.values.set(key, value);
  }

  forget(key: string): void {
    this.values.delete(key);
  }

  forgetAllBut(keeps: (key: string) => boolean): void {
    for (const key of [...this.values.keys()]) if (!keeps(key)) this.values.delete(key);
  }
}
