/**
 * Passes the page's requests on to the salon's API.
 *
 * The browser never holds the session token. It lives in a cookie that page
 * scripts cannot read and that the browser sends to this site alone, and this
 * server turns it into the token the API expects. A script injected into a
 * page could still act while the page is open. It could not carry the session
 * away.
 *
 * A device the salon's staff share has a second cookie, kept the same way. It
 * opens the list of names and nothing else, and it stays when someone signs out.
 *
 * Someone who signs out loses their cookie at once. If the API could not be
 * told, their token waits in a third cookie that is used only to tell it, and
 * the page hears that it is not done yet.
 */

export interface ProxyConfig {
  /** Where the API lives, such as "https://api.velanigroom.com". */
  apiOrigin: string;
  /** Shared with the API, so it believes the browser address this server reports. */
  proxySecret?: string;
  /** False only on a developer's machine, where the site is not served over HTTPS. */
  secure: boolean;
}

const day = 24 * 60 * 60;
/** As long as the API keeps an unused session on a device the person chose to stay signed in on. */
const sessionSeconds = 30 * day;
/** As long as the API keeps an unused shared device. */
const deviceSeconds = 90 * day;
const maxBodyBytes = 1_000_000;
const patienceMs = 25_000;
/** Whoever signs in next waits for the end of the last session, so it is given less time. */
const farewellMs = 8_000;
/** So the cookie stays within what a browser takes. */
const mostLeaving = 20;

export const cookieName = (secure: boolean): string => (secure ? "__Host-velani_session" : "velani_session");

const deviceCookieName = (secure: boolean): string => (secure ? "__Host-pombop_device" : "pombop_device");

const leavingCookieName = (secure: boolean): string => (secure ? "__Host-pombop_leaving" : "pombop_leaving");

/** `seconds` left out makes a cookie that ends with the browser. */
function cookie(config: ProxyConfig, name: string, value: string, seconds?: number): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Strict"];
  if (seconds !== undefined) parts.push(`Max-Age=${seconds}`);
  if (config.secure) parts.push("Secure");
  return parts.join("; ");
}

const noSession = (config: ProxyConfig): string => cookie(config, cookieName(config.secure), "", 0);
const noDevice = (config: ProxyConfig): string => cookie(config, deviceCookieName(config.secure), "", 0);

/**
 * The session's cookie, lasting as long as the person chose. Without the
 * choice to stay it ends with the browser, and the API ends the session itself.
 */
function sessionCookie(config: ProxyConfig, token: string, trustedUntil: unknown): string {
  const left = typeof trustedUntil === "string" ? Math.floor((Date.parse(trustedUntil) - Date.now()) / 1000) : undefined;
  const seconds = left === undefined || Number.isNaN(left) ? undefined : Math.min(sessionSeconds, Math.max(0, left));
  return cookie(config, cookieName(config.secure), token, seconds);
}

/** The same, from what the API says about the person who is signed in. */
function cookieFor(config: ProxyConfig, token: string, me: unknown): string {
  const session = (me as { session?: { trustedUntil?: unknown } } | null | undefined)?.session;
  // An API from before people could choose keeps every session for 30 days.
  return session ? sessionCookie(config, token, session.trustedUntil) : cookie(config, cookieName(config.secure), token, sessionSeconds);
}

function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key !== name) continue;
    try {
      return decodeURIComponent(value.join("=")) || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** The sessions that ended in this browser and that the API was not told about yet. */
const readLeaving = (request: Request, config: ProxyConfig): string[] =>
  (readCookie(request, leavingCookieName(config.secure)) ?? "").split(" ").filter((token) => token !== "");

function leavingCookie(config: ProxyConfig, tokens: string[]): string {
  const waiting = [...new Set(tokens)].slice(-mostLeaving);
  return cookie(config, leavingCookieName(config.secure), waiting.join(" "), waiting.length > 0 ? sessionSeconds : 0);
}

interface Device {
  id: string;
  token: string;
}

const deviceCookie = (config: ProxyConfig, { id, token }: Device): string =>
  cookie(config, deviceCookieName(config.secure), `${id}.${token}`, deviceSeconds);

/** The shared device this browser is: its id and its token, kept together so that removing it here is noticed. */
function readDevice(request: Request, config: ProxyConfig): Device | undefined {
  const [, id, token] = /^([^.]+)\.(.+)$/.exec(readCookie(request, deviceCookieName(config.secure)) ?? "") ?? [];
  return id && token ? { id, token } : undefined;
}

function problem(status: number, code: string, headers: Headers = new Headers()): Response {
  headers.set("content-type", "application/problem+json");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify({ code, status }), { status, headers });
}

/** A change must come from a page of this site. Another site's page cannot use the visitor's cookie to make one. */
function comesFromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/** The browser's address, as the platform reports it. A header the browser sent itself never reaches here unchanged. */
function browserAddress(request: Request): string | undefined {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}

const passedOn = ["accept", "accept-language", "content-type", "idempotency-key"];
const passedBack = ["content-type", "retry-after"];

/** The answers that carry a new session's token. */
const waysIn = ["auth/sessions", "auth/password-sessions", "auth/password-resets", "auth/recovery-sessions", "shared-device/sessions"];
/** A salon's shared devices, or one of them. */
const sharedDevices = /^businesses\/[^/]+\/shared-devices(?:\/([^/]+))?$/;

export async function forward(
  request: Request,
  path: string[],
  config: ProxyConfig,
  send: typeof fetch = fetch,
): Promise<Response> {
  const method = request.method.toUpperCase();
  const reads = method === "GET" || method === "HEAD";
  if (!reads && !comesFromThisSite(request)) return problem(403, "forbidden");
  if (path.length === 0 || path.some((part) => !/^[A-Za-z0-9._~-]+$/.test(part) || part.startsWith("."))) {
    return problem(404, "not_found");
  }

  const headers = new Headers();
  for (const name of passedOn) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const token = readCookie(request, cookieName(config.secure));
  if (token) headers.set("authorization", `Bearer ${token}`);
  const device = readDevice(request, config);
  if (device) headers.set("x-pombop-device", device.token);
  const address = browserAddress(request);
  if (address && config.proxySecret) {
    headers.set("x-velani-client-address", address);
    headers.set("x-velani-proxy-secret", config.proxySecret);
  }

  let body: ArrayBuffer | undefined;
  if (!reads) {
    body = await request.arrayBuffer();
    if (body.byteLength > maxBodyBytes) return problem(413, "validation_failed");
  }

  const route = path.join("/");
  const leaving = readLeaving(request, config);
  if (method === "DELETE" && route === "auth/sessions/current") {
    const ended = await endSessions(leaving, token, headers, config, send);
    ended.headers.append("set-cookie", noSession(config));
    return ended;
  }
  // Only this server knows this address: whoever is signed in now stays.
  if (method === "DELETE" && route === "auth/sessions/leaving") return endSessions(leaving, undefined, headers, config, send);
  const target = `${config.apiOrigin}/api/v1/${route}${new URL(request.url).search}`;

  let answer: Response;
  try {
    answer = await send(target, {
      method,
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(patienceMs),
    });
  } catch {
    return problem(502, "service_unavailable");
  }

  const back = new Headers({ "cache-control": "no-store" });
  for (const name of passedBack) {
    const value = answer.headers.get(name);
    if (value) back.set(name, value);
  }

  /** An answer without its secret. */
  const pass = (body: object): Response => {
    back.set("content-type", "application/json");
    return new Response(JSON.stringify(body), { status: answer.status, headers: back });
  };

  if (method === "POST" && waysIn.includes(route) && answer.ok) {
    // Keep the token here and give the page the person alone.
    const signedIn = await objectIn(answer);
    if (typeof signedIn?.token !== "string" || !signedIn.token) return problem(502, "service_unavailable");
    back.append("set-cookie", cookieFor(config, signedIn.token, signedIn.me));
    // The session this one takes the place of would be out of reach, so it waits to be ended.
    if (token && token !== signedIn.token) back.append("set-cookie", leavingCookie(config, [...leaving, token]));
    // Someone opening the salon is a use of the shared device, so its cookie lasts as long as the API keeps it.
    if (route.startsWith("shared-device/") && device) back.append("set-cookie", deviceCookie(config, device));
    return pass({ me: signedIn.me });
  }

  if (method === "POST" && sharedDevices.test(route) && answer.ok) {
    const { deviceToken, ...shown } = (await objectIn(answer)) ?? {};
    const id = (shown.sharedDevice as { id?: unknown } | undefined)?.id;
    if (typeof deviceToken !== "string" || !deviceToken || typeof id !== "string") return problem(502, "service_unavailable");
    back.append("set-cookie", deviceCookie(config, { id, token: deviceToken }));
    return pass(shown);
  }

  if (answer.status === 401) {
    const refused = await objectIn(answer);
    if (refused?.code === "device_not_authorized") {
      if (device) back.append("set-cookie", noDevice(config));
    } else if (!waysIn.includes(route)) {
      // A wrong password or PIN says nothing about the session this browser already has.
      back.append("set-cookie", noSession(config));
    }
    return new Response(method === "HEAD" ? null : JSON.stringify(refused ?? { code: "unauthorized", status: 401 }), { status: 401, headers: back });
  }

  if (token && answer.ok) {
    // Opening the app is a use, so the cookie lasts as long as the API now keeps the session.
    if (method === "GET" && route === "me") {
      const me = await objectIn(answer);
      if (!me) return problem(502, "service_unavailable");
      back.append("set-cookie", cookieFor(config, token, me));
      return pass(me);
    }
    if (method === "PUT" && route === "me/devices/current/trust") {
      const here = await objectIn(answer);
      if (!here) return problem(502, "service_unavailable");
      back.append("set-cookie", sessionCookie(config, token, here.trustedUntil));
      return pass(here);
    }
    if (method === "POST" && route === "me/deletion") back.append("set-cookie", noSession(config));
  }
  if (device && answer.ok) {
    if (method === "GET" && route === "shared-device") back.append("set-cookie", deviceCookie(config, device));
    const removed = method === "DELETE" ? sharedDevices.exec(route)?.[1] : undefined;
    if (removed?.toLowerCase() === device.id.toLowerCase()) back.append("set-cookie", noDevice(config));
  }

  const empty = answer.status === 204 || answer.status === 304 || method === "HEAD";
  return new Response(empty ? null : answer.body, { status: answer.status, headers: back });
}

/**
 * Ends these sessions on the API. The ones it did not hear about wait in their
 * cookie for the next try, and the answer says what went wrong.
 */
async function endSessions(leaving: string[], current: string | undefined, shared: Headers, config: ProxyConfig, send: typeof fetch): Promise<Response> {
  const tries = await Promise.all(
    [...new Set(current ? [...leaving, current] : leaving)].map(async (token) => {
      const headers = new Headers(shared);
      headers.set("authorization", `Bearer ${token}`);
      try {
        const answer = await send(`${config.apiOrigin}/api/v1/auth/sessions/current`, {
          method: "DELETE",
          headers,
          redirect: "manual",
          cache: "no-store",
          signal: AbortSignal.timeout(farewellMs),
        });
        // A session the API does not know is over already.
        return { token, answer, isOver: answer.ok || answer.status === 401 };
      } catch {
        return { token, isOver: false };
      }
    }),
  );
  const waiting = tries.filter((one) => !one.isOver);
  const headers = new Headers({ "cache-control": "no-store" });
  if (waiting.length > 0 || leaving.length > 0) headers.append("set-cookie", leavingCookie(config, waiting.map((one) => one.token)));
  const [first] = waiting;
  if (!first) return new Response(null, { status: 204, headers });
  const wait = first.answer?.headers.get("retry-after");
  if (wait) headers.set("retry-after", wait);
  if (first.answer?.status === 429) return problem(429, "rate_limited", headers);
  return problem(first.answer && first.answer.status >= 500 ? first.answer.status : 502, "service_unavailable", headers);
}

async function objectIn(answer: Response): Promise<Record<string, unknown> | undefined> {
  const body: unknown = await answer.json().catch(() => undefined);
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
}
