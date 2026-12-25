// A file storage for one run, in this process's memory. It answers the few
// calls the API and the browser make to the real one: a signed PUT that never
// replaces a file, a GET of a whole file or of its start, and the browser's
// question before it sends to another address.
//
// It checks that an address is signed, names a file and has not expired, and
// that the signed headers came along. It cannot check the signature itself.
// Usage: node fileStandIn.mjs <port> <the web app's address>
import { createServer } from "node:http";

const [port, web] = process.argv.slice(2);
const files = new Map();

const problem = (response, status, code) => {
  response.writeHead(status, { "content-type": "application/xml" });
  response.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`);
};

createServer((request, response) => {
  const url = new URL(request.url, "http://storage");
  const signed = url.searchParams;
  // The browser may talk to this storage only from the web app's own address.
  if (request.headers.origin === web) {
    response.setHeader("access-control-allow-origin", web);
    response.setHeader("vary", "origin");
  }
  if (request.method === "OPTIONS") {
    response.setHeader("access-control-allow-methods", "GET, PUT");
    response.setHeader("access-control-allow-headers", "content-type, if-none-match");
    response.writeHead(request.headers.origin === web ? 204 : 403).end();
    return;
  }
  // The API's own requests are signed in a header, and an address handed to the app in its query.
  if (!request.headers.authorization) {
    const made = signed.get("X-Amz-Date")?.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z");
    const ends = Date.parse(made ?? "") + Number(signed.get("X-Amz-Expires")) * 1000;
    if (!signed.get("X-Amz-Signature") || !(ends > Date.now())) return problem(response, 403, "AccessDenied");
    const missing = (signed.get("X-Amz-SignedHeaders") ?? "").split(";").filter((name) => request.headers[name] === undefined);
    if (missing.length > 0) return problem(response, 403, "SignatureDoesNotMatch");
  }
  if (request.method === "PUT") {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => {
      if (files.has(url.pathname)) return problem(response, 412, "PreconditionFailed");
      files.set(url.pathname, { type: request.headers["content-type"] ?? "", bytes: Buffer.concat(parts) });
      response.writeHead(200).end();
    });
    return;
  }
  const file = files.get(url.pathname);
  if (!file) return problem(response, 404, "NoSuchKey");
  const last = /^bytes=0-(\d+)$/.exec(request.headers.range ?? "")?.[1];
  if (last === undefined) {
    response.writeHead(200, { "content-type": file.type, "content-length": file.bytes.length });
    return void response.end(file.bytes);
  }
  const start = file.bytes.subarray(0, Number(last) + 1);
  response.writeHead(206, { "content-type": file.type, "content-length": start.length, "content-range": `bytes 0-${start.length - 1}/${file.bytes.length}` });
  response.end(start);
}).listen(Number(port));
