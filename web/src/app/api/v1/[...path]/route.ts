import { forward, type ProxyConfig } from "@/server/apiProxy";

export const dynamic = "force-dynamic";

function config(): ProxyConfig | undefined {
  const apiOrigin = process.env.API_ORIGIN?.replace(/\/+$/, "");
  if (!apiOrigin) return undefined;
  return {
    apiOrigin,
    proxySecret: process.env.WEB_PROXY_SECRET || undefined,
    secure: process.env.NODE_ENV === "production",
  };
}

async function handle(request: Request, context: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const settings = config();
  if (!settings) {
    console.error("API_ORIGIN is not set, so no request can reach the API.");
    return new Response(JSON.stringify({ code: "service_unavailable", status: 503 }), {
      status: 503,
      headers: { "content-type": "application/problem+json", "cache-control": "no-store" },
    });
  }
  return forward(request, (await context.params).path, settings);
}

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT };
