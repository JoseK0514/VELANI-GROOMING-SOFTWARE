import type { ClientsAPI } from "./clients";

/** An address works for five minutes. It is asked for again a little before that. */
const goodForMs = 4 * 60_000;
/** How many addresses are asked for at a time, so a long day does not hold up the list. */
const atOnce = 3;

/**
 * The addresses of the small photos beside the pets of a list. Each is asked
 * for when its row is seen, once while it works, and never written down.
 */
export class PetFaces {
  private readonly found = new Map<string, { address: Promise<string>; at: number }>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly clients: ClientsAPI,
    private readonly businessId: string,
    private readonly now: () => number = () => Date.now(),
  ) {}

  address(photoId: string): Promise<string> {
    const known = this.found.get(photoId);
    if (known && this.now() - known.at < goodForMs) return known.address;
    const address = this.inTurn(() => this.clients.fileAddress({ kind: "photo", id: photoId }, this.businessId));
    this.found.set(photoId, { address, at: this.now() });
    // A photo that could not be read is asked for again the next time its row shows.
    address.catch(() => this.forget(photoId));
    return address;
  }

  forget(photoId: string): void {
    this.found.delete(photoId);
  }

  private async inTurn(work: () => Promise<string>): Promise<string> {
    if (this.running >= atOnce) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running += 1;
    try {
      return await work();
    } finally {
      this.running -= 1;
      this.waiting.shift()?.();
    }
  }
}

const kept = new WeakMap<ClientsAPI, Map<string, PetFaces>>();

/** One set of addresses for each salon, for as long as the person is signed in. */
export function facesOf(clients: ClientsAPI, businessId: string): PetFaces {
  const salons = kept.get(clients) ?? new Map<string, PetFaces>();
  kept.set(clients, salons);
  const faces = salons.get(businessId) ?? new PetFaces(clients, businessId);
  salons.set(businessId, faces);
  return faces;
}

/** Whoever was signed in has left, and the addresses go with them. */
export function forgetFaces(clients: ClientsAPI): void {
  kept.delete(clients);
}
