// Stands in for the email service in the end-to-end run: keeps the last email
// in a file instead of sending it. While a file with the same name and
// ".refuse" exists, it refuses every email. `run.sh` loads it into the server
// before anything else, which only a CommonJS file can do.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.startsWith("https://api.resend.com/")) {
    if (fs.existsSync(`${process.env.CAPTURE_FILE}.refuse`)) return new Response("{}", { status: 500 });
    fs.writeFileSync(process.env.CAPTURE_FILE, String(init?.body ?? ""));
    // And every one of them, a line each, for a check that reads several people's letters.
    fs.appendFileSync(`${process.env.CAPTURE_FILE}.all`, `${String(init?.body ?? "")}\n`);
    return new Response(JSON.stringify({ id: "local" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return real(input, init);
};
