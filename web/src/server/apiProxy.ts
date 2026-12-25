/**
 * Passes the page's requests on to the salon's API.
 *
 * The browser never holds the session token. It lives in a cookie that page
 * scripts cannot read and that the browser sends to this site alone, and this
 * server turns it into the token the API expects. A script injected into a
 * page could still act while the page is open. It could not carry the session
 * away.
 */

export interface ProxyConfig {
  /** Where the API lives, such as "https://api.velanigroom.com". */
  apiOrigin: string;
  /** Shared with the API, so it believes the browser address this server reports. */
  proxySecret?: string;
  /** False only on a developer's machine, where the site is not served over HTTPS. */
  secure: boolean;
}

/** As long as the API keeps an unused session: 30 days. */
const sessionSeconds = 30 * 24 * 60 * 60;
const maxBodyBytes = 1_000_000;
const patienceMs = 25_000;

export const cookieName = (secure: boolean): string => (secure ? "__Host-velani_session" : "velani_session");

function sessionCookie(config: ProxyConfig, token: string | undefined): string {
  const parts = [
    `${cookieName(config.secure)}=${token === undefined ? "" : encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${token === undefined ? 0 : sessionSeconds}`,
  ];
  if (config.secure) parts.push("Secure");
  return parts.join("; ");
}

function readToken(request: Request, config: ProxyConfig): string | undefined {
  const name = cookieName(config.secure);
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
  const token = readToken(request, config);
  if (token) headers.set("authorization", `Bearer ${token}`);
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
  const signingOut = method === "DELETE" && route === "auth/sessions/current";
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
    // Signing out drops the cookie whether or not the API heard about it.
    if (signingOut) return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(config, undefined) } });
    return problem(502, "service_unavailable");
  }

  const back = new Headers({ "cache-control": "no-store" });
  for (const name of passedBack) {
    const value = answer.headers.get(name);
    if (value) back.set(name, value);
  }

  if (signingOut) {
    back.set("set-cookie", sessionCookie(config, undefined));
    return new Response(null, { status: 204, headers: back });
  }

  if (method === "POST" && route === "auth/sessions" && answer.status === 201) {
    // Keep the token here and give the page the person alone.
    const signedIn = (await answer.json()) as { token?: unknown; me?: unknown };
    if (typeof signedIn.token !== "string" || !signedIn.token) return problem(502, "service_unavailable");
    back.set("set-cookie", sessionCookie(config, signedIn.token));
    back.set("content-type", "application/json");
    return new Response(JSON.stringify({ me: signedIn.me }), { status: 201, headers: back });
  }

  if (answer.status === 401) {
    back.set("set-cookie", sessionCookie(config, undefined));
  } else if (token && method === "GET" && route === "me" && answer.ok) {
    // The API keeps a session for 30 days after its last use. Opening the app is a use, so the cookie lasts as long.
    back.set("set-cookie", sessionCookie(config, token));
  }

  const empty = answer.status === 204 || answer.status === 304 || method === "HEAD";
  return new Response(empty ? null : answer.body, { status: answer.status, headers: back });
}
