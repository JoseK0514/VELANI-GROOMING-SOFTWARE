// Stands in for the email service in the end-to-end run: keeps the sign-in
// email in a file instead of sending it. `run.sh` loads it into the server
// before anything else, which only a CommonJS file can do.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.startsWith("https://api.resend.com/")) {
    fs.writeFileSync(process.env.CAPTURE_FILE, String(init?.body ?? ""));
    return new Response(JSON.stringify({ id: "local" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return real(input, init);
};
