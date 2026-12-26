import { describe, expect, test, vi } from "vitest";
import { liveAccount } from "@/core/account";
import { PlainMemory } from "@/core/memory";
import { ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import { cookieName, forward, type ProxyConfig } from "@/server/apiProxy";
import * as fx from "./fixtures";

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

const device = "__Host-pombop_device=d-1.dev%2Ftok.en";
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const me = (trustedUntil: string | null) => ({ id: "p-1", session: { id: "s-1", kind: "personal", businessId: null, trustedUntil } });
const go = (method: string, path: string, send: typeof fetch, some: Parameters<typeof ask>[2] = {}, on = config) =>
  forward(ask(method, path, some), path.split("/"), on, send);
const refused = (code: string) => () => json(401, { code, status: 401 }, { "content-type": "application/problem+json" });
const maxAge = (cookie: string | undefined) => Number(/Max-Age=(\d+)/.exec(cookie ?? "")?.[1]);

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

  test("Signing out ends the session on the API and drops the cookie", async () => {
    const up = api(() => new Response(null, { status: 204 }));
    const online = await go("DELETE", "auth/sessions/current", up.send, { cookie: session });
    expect(online.status).toBe(204);
    expect(up.sent.map((one) => one.headers.get("authorization"))).toEqual(["Bearer tok/en.1"]);
    expect(online.headers.getSetCookie().find((one) => one.startsWith(`${cookieName(true)}=;`))).toContain("Max-Age=0");
    expect(online.headers.get("set-cookie")).not.toContain("tok");
  });

  test("The API says the session was over already, so there is nothing left to tell", async () => {
    const response = await go("DELETE", "auth/sessions/current", api(refused("unauthorized")).send, { cookie: session });
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).not.toContain("tok");
  });

  test.each([
    ["is down", 502, () => { throw new TypeError("fetch failed"); }],
    ["answers 500", 500, () => json(500, { code: "internal_error", status: 500 })],
    ["answers 503", 503, () => json(503, { code: "service_unavailable", status: 503 })],
    ["answers 429", 429, () => json(429, { code: "rate_limited", status: 429 }, { "retry-after": "30" })],
  ] as [string, number, () => Response][])("When the API %s, signing out takes the access away and says it is not done", async (_, status, answer) => {
    const response = await go("DELETE", "auth/sessions/current", api(answer).send, { cookie: session });
    expect(response.status).toBe(status);
    expect(response.headers.get("retry-after")).toBe(status === 429 ? "30" : null);
    const cookies = response.headers.getSetCookie();
    expect(cookies.find((one) => one.startsWith("__Host-velani_session="))).toMatch(/^__Host-velani_session=;.*Max-Age=0/);
    const leaving = cookies.find((one) => one.startsWith("__Host-pombop_leaving="))!;
    expect(leaving).toContain("tok%2Fen.1");
    for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) expect(leaving).toContain(part);
    expect(await response.text()).not.toContain("tok");
  });

  test("What waits to be ended opens nothing, and the next try ends it", async () => {
    const leaving = "__Host-pombop_leaving=tok%2Fen.1";
    const reading = api(() => json(200, { id: "p-1" }));
    await go("GET", "me", reading.send, { cookie: leaving });
    expect(reading.sent[0]!.headers.get("authorization")).toBeNull();

    const up = api(() => new Response(null, { status: 204 }));
    const response = await go("DELETE", "auth/sessions/current", up.send, { cookie: leaving });
    expect(response.status).toBe(204);
    expect(up.sent.map((one) => [one.method, one.url, one.headers.get("authorization")])).toEqual([["DELETE", "https://api.example/api/v1/auth/sessions/current", "Bearer tok/en.1"]]);
    expect(response.headers.getSetCookie().find((one) => one.startsWith("__Host-pombop_leaving="))).toMatch(/^__Host-pombop_leaving=;.*Max-Age=0/);
  });

  test("The next person stays signed in while the last one's session is ended", async () => {
    const cookie = `${cookieName(true)}=hers; __Host-pombop_leaving=his`;
    const up = api(() => new Response(null, { status: 204 }));
    const response = await go("DELETE", "auth/sessions/leaving", up.send, { cookie });
    expect(response.status).toBe(204);
    expect(up.sent.map((one) => [one.url, one.headers.get("authorization")])).toEqual([["https://api.example/api/v1/auth/sessions/current", "Bearer his"]]);
    expect(response.headers.getSetCookie().some((one) => one.startsWith(cookieName(true)))).toBe(false);
  });

  test("Two people who left are both ended, and only the one the API did not hear of still waits", async () => {
    let turn = 0;
    const { sent, send } = api(() => ((turn += 1) === 1 ? new Response(null, { status: 204 }) : json(503, { code: "service_unavailable", status: 503 })));
    const response = await go("DELETE", "auth/sessions/current", send, { cookie: `${cookieName(true)}=second; __Host-pombop_leaving=first` });
    expect(sent.map((one) => one.headers.get("authorization"))).toEqual(["Bearer first", "Bearer second"]);
    expect(response.status).toBe(503);
    expect(response.headers.getSetCookie().find((one) => one.startsWith("__Host-pombop_leaving="))).toMatch(/^__Host-pombop_leaving=second;/);
  });

  test("A sign-in over another session does not lose the one it replaces", async () => {
    const { send } = api(() => json(201, { token: "new", me: me(null) }));
    const response = await go("POST", "auth/sessions", send, { cookie: session, body: {} });
    const cookies = response.headers.getSetCookie();
    expect(cookies[0]).toContain("__Host-velani_session=new");
    expect(cookies.find((one) => one.startsWith("__Host-pombop_leaving="))).toContain("tok%2Fen.1");
  });

  test("Signing out while the API is down: the page says so, a reload opens nothing, and the API is told once it is back", async () => {
    const jar = new Map<string, string>([[cookieName(true), "his"]]);
    const live = new Set(["his"]);
    let isDown = true;
    const upstream = (async (url: string | URL | Request, init?: RequestInit) => {
      if (isDown) return json(503, { code: "service_unavailable", status: 503 });
      const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
      if (!live.has(token)) return refused("unauthorized")();
      if (init?.method === "DELETE") {
        live.delete(token);
        return new Response(null, { status: 204 });
      }
      return json(200, me(null));
    }) as typeof fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const path = url.replace("/api/v1/", "");
      const response = await go(init?.method ?? "GET", path, upstream, { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") });
      for (const one of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(one)!;
        if (value) jar.set(name!, value);
        else jar.delete(name!);
      }
      return response;
    });
    try {
      const memory = new PlainMemory();
      const page = new Session(liveAccount, new ScriptedSalon(), memory, { kind: "signedIn", person: fx.person({ salons: [fx.salon] }) });
      await page.signOut();
      expect(page.phase.kind).toBe("signedOut");
      expect(page.note).toBe("notTold");
      expect(jar.has(cookieName(true))).toBe(false);
      expect(live.has("his")).toBe(true);
      isDown = false;
      await page.settleLeaving();
      expect(page.note).toBeUndefined();
      expect(live.has("his")).toBe(false);
      expect(jar.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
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

  test.each(["auth/sessions", "auth/password-sessions", "auth/password-resets", "auth/recovery-sessions", "shared-device/sessions"])(
    "No token of %s reaches the page",
    async (path) => {
      const { send } = api(() => json(201, { token: "tok/en.1", me: me(null) }));
      const response = await go("POST", path, send, { body: {} });
      expect(response.status).toBe(201);
      expect(await response.text()).toBe(JSON.stringify({ me: me(null) }));
      const [cookie, ...others] = response.headers.getSetCookie();
      expect(cookie).toContain("__Host-velani_session=tok%2Fen.1");
      expect(cookie).toContain("HttpOnly");
      expect(others).toEqual([]);
      // The person did not choose to stay, so the cookie ends with the browser.
      expect(cookie).not.toMatch(/Max-Age|Expires/);

      const broken = api(() => json(201, { me: me(null) }));
      expect((await go("POST", path, broken.send, { body: {} })).status).toBe(502);
    },
  );

  test("On a device the person chose to stay on, the cookie lasts as long as the API keeps the session", async () => {
    for (const [left, days] of [[90, 30], [30, 30], [2, 2]] as const) {
      const { send } = api(() => json(200, me(inDays(left))));
      const opened = await go("GET", "me", send, { cookie: session });
      expect(await opened.json()).toMatchObject({ id: "p-1" });
      expect(Math.abs(maxAge(opened.headers.getSetCookie()[0]) - days * 86_400)).toBeLessThan(5);
    }
    const { send } = api(() => json(200, me(null)));
    expect((await go("GET", "me", send, { cookie: session })).headers.get("set-cookie")).not.toContain("Max-Age");
  });

  test("Choosing to stay, or not to, changes the cookie at once", async () => {
    const path = "me/devices/current/trust";
    const stay = api(() => json(200, { id: "s-1", trustedUntil: inDays(90) }));
    const stayed = await go("PUT", path, stay.send, { cookie: session, body: { trusted: true } });
    expect(stayed.headers.get("set-cookie")).toContain("__Host-velani_session=tok%2Fen.1");
    expect(maxAge(stayed.headers.getSetCookie()[0])).toBe(2_592_000);
    const leave = api(() => json(200, { id: "s-1", trustedUntil: null }));
    const left = await go("PUT", path, leave.send, { cookie: session, body: { trusted: false } });
    expect(left.headers.get("set-cookie")).toContain("__Host-velani_session=tok%2Fen.1");
    expect(left.headers.get("set-cookie")).not.toContain("Max-Age");
  });

  test("The token of a shared device goes into its own cookie, and from there to the API", async () => {
    const shared = api(() => json(201, { sharedDevice: { id: "d-1", name: "Counter" }, deviceToken: "dev/tok.en" }));
    const made = await go("POST", "businesses/b-1/shared-devices", shared.send, { cookie: session, body: {} });
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({ sharedDevice: { id: "d-1", name: "Counter" } });
    const cookies = made.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    for (const part of [device, "HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=7776000"]) expect(cookies[0]).toContain(part);

    const { sent, send } = api(() => json(200, { id: "d-1", staff: [] }));
    const names = await go("GET", "shared-device", send, { cookie: device, headers: { "x-pombop-device": "from-the-page" } });
    expect(sent[0]?.headers.get("x-pombop-device")).toBe("dev/tok.en");
    expect(sent[0]?.headers.get("authorization")).toBeNull();
    // Used again, it lasts another 90 days.
    expect(names.headers.getSetCookie()).toEqual(cookies);

    await go("GET", "shared-device", send, { headers: { "x-pombop-device": "from-the-page" } });
    expect(sent[1]?.headers.get("x-pombop-device")).toBeNull();

    const broken = api(() => json(201, { sharedDevice: { id: "d-1" } }));
    expect((await go("POST", "businesses/b-1/shared-devices", broken.send, { cookie: session, body: {} })).status).toBe(502);
  });

  test("Opening the salon with a PIN keeps both cookies", async () => {
    const { send } = api(() => json(201, { token: "staff", me: me(null) }));
    const opened = await go("POST", "shared-device/sessions", send, { cookie: device, body: { memberId: "m-1", pin: "2580" } });
    const [first, second] = opened.headers.getSetCookie();
    expect(first).toContain("__Host-velani_session=staff;");
    expect(second).toContain(device);
  });

  test("Signing out never drops the shared device", async () => {
    const both = `${session}; ${device}`;
    const { send } = api(() => new Response(null, { status: 204 }));
    const down = api(() => {
      throw new TypeError("fetch failed");
    });
    for (const answer of [await go("DELETE", "auth/sessions/current", send, { cookie: both }), await go("DELETE", "auth/sessions/current", down.send, { cookie: both })]) {
      expect(answer.headers.get("set-cookie")).toContain("__Host-velani_session=;");
      expect(answer.headers.get("set-cookie")).not.toContain("pombop_device");
    }
    // Nor does a session that ended by itself.
    const ended = await go("GET", "me", api(refused("unauthorized")).send, { cookie: both });
    expect(ended.headers.getSetCookie()).toHaveLength(1);
    expect(ended.headers.getSetCookie()[0]).toContain("__Host-velani_session=;");
    expect(await ended.json()).toEqual({ code: "unauthorized", status: 401 });
  });

  test("Removing this device drops its cookie, and removing another one does not", async () => {
    const { send } = api(() => new Response(null, { status: 204 }));
    const both = `${session}; ${device}`;
    const other = await go("DELETE", "businesses/b-1/shared-devices/d-2", send, { cookie: both });
    expect(other.headers.getSetCookie()).toEqual([]);
    const own = await go("DELETE", "businesses/b-1/shared-devices/D-1", send, { cookie: both });
    expect(own.headers.getSetCookie()).toHaveLength(1);
    expect(own.headers.getSetCookie()[0]).toMatch(/^__Host-pombop_device=;.*Max-Age=0/);

    const gone = await go("GET", "shared-device", api(refused("device_not_authorized")).send, { cookie: both });
    expect(gone.status).toBe(401);
    expect(await gone.json()).toEqual({ code: "device_not_authorized", status: 401 });
    expect(gone.headers.getSetCookie()).toHaveLength(1);
    expect(gone.headers.getSetCookie()[0]).toMatch(/^__Host-pombop_device=;.*Max-Age=0/);
  });

  test("A wrong password, code or PIN leaves both cookies alone", async () => {
    for (const [path, code] of [
      ["auth/sessions", "invalid_code"],
      ["auth/password-sessions", "invalid_credentials"],
      ["auth/recovery-sessions", "invalid_recovery_code"],
      ["shared-device/sessions", "invalid_pin"],
    ] as const) {
      const wrong = await go("POST", path, api(refused(code)).send, { cookie: `${session}; ${device}`, body: {} });
      expect(wrong.headers.getSetCookie()).toEqual([]);
      expect(await wrong.json()).toEqual({ code, status: 401 });
    }
  });

  test("Deleting the account ends the session here, and a refusal does not", async () => {
    const gone = await go("POST", "me/deletion", api(() => new Response(null, { status: 204 })).send, { cookie: session, headers: { "idempotency-key": "k-1" } });
    expect(gone.status).toBe(204);
    expect(gone.headers.get("set-cookie")).toContain("__Host-velani_session=;");
    const kept = await go("POST", "me/deletion", api(() => json(409, { code: "only_owner", status: 409 })).send, { cookie: session });
    expect(kept.headers.getSetCookie()).toEqual([]);
  });

  test("On a developer's machine the shared device works without HTTPS too", async () => {
    const { sent, send } = api(() => json(200, { id: "d-1" }));
    const answer = await go("GET", "shared-device", send, { cookie: "pombop_device=d-1.t" }, { ...config, secure: false });
    expect(sent[0]?.headers.get("x-pombop-device")).toBe("t");
    expect(answer.headers.get("set-cookie")).not.toContain("Secure");
  });
});
