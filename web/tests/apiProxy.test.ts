import { describe, expect, test } from "vitest";
import { cookieName, forward, type ProxyConfig } from "@/server/apiProxy";

const config: ProxyConfig = { apiOrigin: "https://api.example", proxySecret: "s".repeat(40), secure: true };
const site = "https://app.example";

interface Sent {
  url: string;
  method: string;
  headers: Headers;
  body?: string;
}

function api(answer: () => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const send = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body ? new TextDecoder().decode(init.body as ArrayBuffer) : undefined,
    });
    return answer();
  }) as typeof fetch;
  return { sent, send };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function ask(method: string, path: string, some: { cookie?: string; origin?: string | null; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers = new Headers({ host: "app.example", "x-real-ip": "203.0.113.9", ...some.headers });
  if (some.cookie) headers.set("cookie", some.cookie);
  if (some.origin !== null && method !== "GET") headers.set("origin", some.origin ?? site);
  if (some.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`${site}/api/v1/${path}`, {
    method,
    headers,
    body: some.body === undefined ? undefined : JSON.stringify(some.body),
  });
}

const session = `${cookieName(true)}=tok%2Fen.1`;

describe("The web server between the page and the API", () => {
  test("Signing in keeps the token in a cookie the page cannot read, and gives the page the person alone", async () => {
    const { sent, send } = api(() => json(201, { token: "tok/en.1", me: { id: "p-1" } }));
    const response = await forward(ask("POST", "auth/sessions", { body: { email: "a@b.example", code: "12345678" } }), ["auth", "sessions"], config, send);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ me: { id: "p-1" } });
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toContain("__Host-velani_session=tok%2Fen.1");
    for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=2592000"]) expect(cookie).toContain(part);
    expect(cookie).not.toContain("Domain");
    expect(sent[0]?.url).toBe("https://api.example/api/v1/auth/sessions");
    expect(sent[0]?.body).toBe('{"email":"a@b.example","code":"12345678"}');
  });

  test("A request with the cookie reaches the API with the token, the try's key and the browser's address", async () => {
    const { sent, send } = api(() => json(200, { ok: true }));
    const request = ask("POST", "businesses/b-1/appointments/a-1/check-in", {
      cookie: `other=1; ${session}`,
      body: { occurredAt: "2026-12-24T13:00:00.000Z" },
      headers: { "idempotency-key": "k-1", authorization: "Bearer from-the-page", "x-velani-client-address": "10.0.0.1" },
    });
    const response = await forward(request, ["businesses", "b-1", "appointments", "a-1", "check-in"], config, send);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const headers = sent[0]!.headers;
    expect(headers.get("authorization")).toBe("Bearer tok/en.1");
    expect(headers.get("idempotency-key")).toBe("k-1");
    expect(headers.get("x-velani-client-address")).toBe("203.0.113.9");
    expect(headers.get("x-velani-proxy-secret")).toBe(config.proxySecret);
    expect(headers.get("cookie")).toBeNull();
  });

  test("Without a cookie no token is sent, and the page's own headers cannot stand in for one", async () => {
    const { sent, send } = api(() => json(401, { code: "unauthorized", status: 401 }, { "content-type": "application/problem+json" }));
    const response = await forward(ask("GET", "me", { headers: { authorization: "Bearer made-up" } }), ["me"], config, send);
    expect(sent[0]?.headers.get("authorization")).toBeNull();
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  test("Opening the app keeps the cookie as long as the API keeps the session", async () => {
    const { send } = api(() => json(200, { id: "p-1" }));
    const opened = await forward(ask("GET", "me", { cookie: session }), ["me"], config, send);
    expect(opened.headers.get("set-cookie")).toContain("Max-Age=2592000");
    const other = await forward(ask("GET", "businesses/b-1/locations", { cookie: session }), ["businesses", "b-1", "locations"], config, send);
    expect(other.headers.get("set-cookie")).toBeNull();
  });

  test("A change from another site's page is refused before it reaches the API", async () => {
    const { sent, send } = api(() => json(200, {}));
    for (const origin of ["https://evil.example", "null", "not a url"]) {
      const response = await forward(ask("POST", "businesses", { cookie: session, origin, body: {} }), ["businesses"], config, send);
      expect(response.status).toBe(403);
    }
    const bare = await forward(ask("DELETE", "auth/sessions/current", { cookie: session, origin: null }), ["auth", "sessions", "current"], config, send);
    expect(bare.status).toBe(403);
    expect(sent).toHaveLength(0);
    const sameSite = ask("POST", "businesses", { cookie: session, origin: null, body: {}, headers: { "sec-fetch-site": "same-origin" } });
    expect((await forward(sameSite, ["businesses"], config, send)).status).toBe(200);
  });

  test("Signing out drops the cookie even when the API cannot be reached", async () => {
    const down = api(() => {
      throw new TypeError("fetch failed");
    });
    const offline = await forward(ask("DELETE", "auth/sessions/current", { cookie: session }), ["auth", "sessions", "current"], config, down.send);
    expect(offline.status).toBe(204);
    expect(offline.headers.get("set-cookie")).toContain("Max-Age=0");

    const up = api(() => new Response(null, { status: 204 }));
    const online = await forward(ask("DELETE", "auth/sessions/current", { cookie: session }), ["auth", "sessions", "current"], config, up.send);
    expect(online.status).toBe(204);
    expect(online.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(up.sent[0]?.headers.get("authorization")).toBe("Bearer tok/en.1");
  });

  test("When the API does not answer the page hears so, and a refusal passes through with its wait", async () => {
    const down = api(() => {
      throw new TypeError("fetch failed");
    });
    const failed = await forward(ask("GET", "me", { cookie: session }), ["me"], config, down.send);
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ code: "service_unavailable", status: 502 });

    const busy = api(() => json(429, { code: "rate_limited", status: 429 }, { "content-type": "application/problem+json", "retry-after": "120" }));
    const limited = await forward(ask("POST", "auth/codes", { body: { email: "a@b.example" } }), ["auth", "codes"], config, busy.send);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("120");
    expect(await limited.json()).toEqual({ code: "rate_limited", status: 429 });
  });

  test("Only paths of the API are passed on, with their query", async () => {
    const { sent, send } = api(() => json(200, {}));
    for (const path of [[], ["..", "admin"], ["businesses", "a b"], ["businesses", "%2e%2e"], [".env"]]) {
      expect((await forward(ask("GET", "x"), path, config, send)).status).toBe(404);
    }
    expect(sent).toHaveLength(0);
    await forward(new Request(`${site}/api/v1/businesses/b-1/customers?search=ana&limit=20`), ["businesses", "b-1", "customers"], config, send);
    expect(sent[0]?.url).toBe("https://api.example/api/v1/businesses/b-1/customers?search=ana&limit=20");
  });

  test("On a developer's machine the cookie works without HTTPS", async () => {
    const { send } = api(() => json(201, { token: "t", me: {} }));
    const local = { ...config, secure: false };
    const response = await forward(ask("POST", "auth/sessions", { body: {} }), ["auth", "sessions"], local, send);
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie.startsWith("velani_session=t;")).toBe(true);
    expect(cookie).not.toContain("Secure");
  });
});
