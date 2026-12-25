import { Model } from "@/core/model";
import { type AttentionKind, attentionKinds } from "@/core/salon";

/** Where a person is inside a salon. Each place has an address, so the browser's back button and a reload both work. */
export type Route =
  | { place: "today"; visitId?: string; attention?: AttentionKind }
  | { place: "calendar" }
  | { place: "clients" }
  | { place: "more" };

export function routeFrom(path: string): Route {
  const [first, second, third] = path.split("/").filter(Boolean);
  if (first === "calendar" || first === "clients" || first === "more") return { place: first };
  if (first === "today" && second === "visits" && third) return { place: "today", visitId: third };
  if (first === "today" && second === "attention" && (attentionKinds as readonly string[]).includes(third ?? "")) {
    return { place: "today", attention: third as AttentionKind };
  }
  return { place: "today" };
}

export function pathOf(route: Route): string {
  if (route.place !== "today") return `/${route.place}`;
  if (route.visitId) return `/today/visits/${encodeURIComponent(route.visitId)}`;
  if (route.attention) return `/today/attention/${route.attention}`;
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
