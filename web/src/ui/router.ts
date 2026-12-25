import { Model } from "@/core/model";
import { type AttentionKind, attentionKinds } from "@/core/salon";

/** Where a person is inside a salon. Each place has an address, so the browser's back button and a reload both work. */
export type Route =
  | { place: "today"; visitId?: string; /** With `visitId`, the visit is open beside this list. */ attention?: AttentionKind; /** A page of the salon's setup that a step on Today opened, such as ["hours"]. */ setup?: string[]; /** The money received on a day. */ money?: true }
  /** `rest` is the address after the place. Each feature reads its own, such as /clients/<id>. */
  | { place: "calendar" | "clients" | "more"; rest?: string[] };

const decoded = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

export function routeFrom(path: string): Route {
  const parts = path.split("/").filter(Boolean).map(decoded);
  const [first, second, third] = parts;
  if (first === "calendar" || first === "clients" || first === "more") return parts.length > 1 ? { place: first, rest: parts.slice(1) } : { place: first };
  if (first === "today" && second === "visits" && third) return { place: "today", visitId: third };
  if (first === "today" && second === "money") return { place: "today", money: true };
  if (first === "today" && second === "setup" && third) return { place: "today", setup: parts.slice(2) };
  if (first === "today" && second === "attention" && (attentionKinds as readonly string[]).includes(third ?? "")) {
    const visitId = parts[3] === "visits" ? parts[4] : undefined;
    return { place: "today", attention: third as AttentionKind, ...(visitId ? { visitId } : {}) };
  }
  return { place: "today" };
}

export function pathOf(route: Route): string {
  if (route.place !== "today") return `/${[route.place, ...(route.rest ?? []).map(encodeURIComponent)].join("/")}`;
  const visit = route.visitId ? `/visits/${encodeURIComponent(route.visitId)}` : "";
  if (route.attention) return `/today/attention/${route.attention}${visit}`;
  if (visit) return `/today${visit}`;
  if (route.setup) return `/${["today", "setup", ...route.setup.map(encodeURIComponent)].join("/")}`;
  if (route.money) return "/today/money";
  return "/today";
}

/** Keeps the place on screen and the browser's address in step. */
export class Router extends Model {
  route: Route;

  constructor(
    path: string,
    private readonly history?: History,
  ) {
    super();
    this.route = routeFrom(path);
  }

  go(route: Route, replace = false): void {
    const path = pathOf(route);
    if (path === pathOf(this.route)) return;
    this.route = route;
    if (replace) this.history?.replaceState(null, "", path);
    else this.history?.pushState(null, "", path);
    this.changed();
  }

  /** The browser moved, by its back or forward button. */
  moved(path: string): void {
    this.route = routeFrom(path);
    this.changed();
  }
}
