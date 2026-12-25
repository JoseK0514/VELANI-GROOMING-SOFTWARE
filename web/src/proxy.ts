import { type NextRequest, NextResponse } from "next/server";

/**
 * The address of the salon's private file storage, such as
 * "https://files.example". Photos and documents go straight there and come
 * straight from there. Unset, or anything but one plain address, allows none.
 */
function filesOrigin(): string {
  const address = process.env.FILES_ORIGIN;
  if (!address || !URL.canParse(address) || address.includes("*")) return "";
  const { origin, protocol } = new URL(address);
  return protocol === "https:" || protocol === "http:" ? ` ${origin}` : "";
}

/**
 * Gives every page a content security policy: scripts run only when this
 * server sent them with the page's one-time mark, and the page talks to this
 * site and the file storage alone. A script someone managed to inject would not run.
 */
export function proxy(request: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const developing = process.env.NODE_ENV !== "production";
  const files = filesOrigin();
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${developing ? " 'unsafe-eval'" : ""}`,
    `style-src 'self'${developing ? " 'unsafe-inline'" : ` 'nonce-${nonce}'`}`,
    // blob: shows a photo the person just chose, before it is sent.
    `img-src 'self' data: blob:${files}`,
    "font-src 'self'",
    `connect-src 'self'${files}${developing ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", policy);
  return response;
}

export const config = {
  // Pages only. The API pass-through and the built files have nothing to protect this way.
  matcher: [{ source: "/((?!api|_next/static|_next/image|favicon.ico).*)" }],
};
