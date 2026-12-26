import { afterEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/core/failure";
import { call } from "@/core/http";

function answerWith(response: Response | Error) {
  const send = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", send);
  return send;
}
const failureOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    if (error instanceof APIError) return error.failure;
  }
  throw new Error("the call did not fail");
};

afterEach(() => vi.unstubAllGlobals());

describe("a call to the server", () => {
  it("goes to this site's own address, with the cookie and a try key when one is given", async () => {
    const send = answerWith(Response.json({ ok: true }));
    await call("POST", "/businesses/b-1/appointments/a-1/check-in", { body: {}, idempotencyKey: "try-1" });
    const [address, request] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(address).toBe("/api/v1/businesses/b-1/appointments/a-1/check-in");
    expect(request.credentials).toBe("same-origin");
    expect(request.headers).toMatchObject({ "content-type": "application/json", "idempotency-key": "try-1" });
    expect(request.headers).not.toHaveProperty("authorization");
  });

  it("returns what the server sent", async () => {
    answerWith(Response.json({ name: "Kiara" }, { status: 200 }));
    expect(await call("GET", "/me")).toEqual({ status: 200, body: { name: "Kiara" } });
  });

  it("takes an accepted request with nothing in it as done, as when a sign-in code is on its way", async () => {
    answerWith(new Response(null, { status: 202 }));
    expect(await call("POST", "/auth/codes", { body: { email: "kiara@patitas.example" } })).toEqual({ status: 202, body: undefined });
  });

  it("takes an answer with no content as done", async () => {
    answerWith(new Response(null, { status: 204 }));
    expect(await call("DELETE", "/auth/sessions/current")).toEqual({ status: 204, body: undefined });
  });

  it("names the server's reason when it refuses", async () => {
    answerWith(Response.json({ code: "invalid_code", status: 401 }, { status: 401 }));
    expect(await failureOf(call("POST", "/auth/sessions", { body: {} }))).toEqual({ kind: "wrongCode" });
  });

  it("says how long to wait when the server asks for a pause", async () => {
    answerWith(Response.json({ code: "rate_limited", status: 429 }, { status: 429, headers: { "retry-after": "120" } }));
    expect(await failureOf(call("POST", "/auth/codes", { body: {} }))).toEqual({ kind: "wait", seconds: 120 });
  });

  it("does not take a page of text for an answer", async () => {
    answerWith(new Response("<html>gateway</html>", { status: 200 }));
    expect(await failureOf(call("GET", "/me"))).toEqual({ kind: "unexpected", status: 200 });
  });

  it("treats a refusal it cannot read as one the contract does not describe", async () => {
    answerWith(new Response("<html>bad gateway</html>", { status: 502 }));
    expect((await failureOf(call("GET", "/me"))).kind).not.toBe("wrongCode");
  });

  it("says no answer came when the request never completes", async () => {
    answerWith(new TypeError("fetch failed"));
    expect(await failureOf(call("GET", "/me"))).toEqual({ kind: "noAnswer" });
  });

  it("says the device is offline when the browser knows it is", async () => {
    answerWith(new TypeError("fetch failed"));
    vi.stubGlobal("navigator", { onLine: false });
    expect(await failureOf(call("GET", "/me"))).toEqual({ kind: "offline" });
    expect(await failureOf(call("POST", "/auth/codes", { body: {} }))).toEqual({ kind: "offline" });
  });

  it("does not say a change was never sent when the connection was lost on the way", async () => {
    const browser = { onLine: true };
    vi.stubGlobal("navigator", browser);
    vi.stubGlobal("fetch", async () => {
      browser.onLine = false;
      throw new TypeError("fetch failed");
    });
    expect(await failureOf(call("POST", "/auth/codes", { body: {} }))).toEqual({ kind: "noAnswer" });
    // Reading changes nothing, so there the lost connection is all there is to say.
    browser.onLine = true;
    expect(await failureOf(call("GET", "/me"))).toEqual({ kind: "offline" });
  });
});
