// src/tools/shop.ts
import * as fs2 from "fs";
import { z as z3 } from "zod";

// src/client/tool-context.ts
import { AsyncLocalStorage } from "async_hooks";

// src/client/next-step.ts
var NEXT_STEP = "Next step:";
var KEYS_PAGE = "Be\xE1ll\xEDt\xE1sok \u203A API-kulcsok (Settings \u203A API keys, https://haszno.com/app/api-kulcsok)";
function nextStep({ status, code = "", message: message2, write: write2 }) {
  const step = advice();
  return step && `${NEXT_STEP} ${step}`;
  function advice() {
    if (status === void 0) {
      return write2 ? "no answer arrived, so the change may have been made. Do not repeat it: read the present state first." : "no answer arrived. Nothing was changed; try once more, then run haszno_account_doctor to check the connection.";
    }
    if (status === 401) {
      return code === "key_not_accepted_here" ? "this address does not take an API key directly. Use haszno_api_read to read it, haszno_api_call to change something." : `the credential is missing, wrong, expired or revoked; retrying will not help. Run haszno_account_doctor. The shop owner makes a new key under ${KEYS_PAGE}; put it in HASZNO_API_TOKEN and restart this server.`;
    }
    if (status === 403) {
      if (code === "token_area_forbidden") return `this API key is limited to some areas of Haszno; do not retry. Tell the user which area the task needs: the shop owner can make a key with it under ${KEYS_PAGE}.`;
      if (code === "token_store_forbidden") return `this API key is for one connected store only; do not retry. The shop owner can make a key for the whole account under ${KEYS_PAGE}.`;
      if (code === "write_scope_required" || /\bwrite\b|csak olvasásra|írási jogú/i.test(message2)) {
        return `this API key is read-only, so nothing changed; do not retry. Tell the user what you wanted to change: the shop owner can make a key with write scope under ${KEYS_PAGE}.`;
      }
      return "this is not allowed here; do not repeat the same call. Tell the user what was refused and why.";
    }
    if (status === 429) {
      return code === "token_daily_cap" ? "the daily limit of this API key is used up; every call is refused until midnight UTC. Tell the user what is still missing." : "too many requests; nothing was changed. Wait at least a minute, or as long as the message says, then call once.";
    }
    return void 0;
  }
}

// src/client/tool-context.ts
var toolNameStorage = new AsyncLocalStorage();
var apiErrorStorage = new AsyncLocalStorage();
function recordFailure(failure, docs) {
  const call = apiErrorStorage.getStore();
  if (call) Object.assign(call, { failure, docs });
}
async function withApiDocs(run, steps) {
  const call = {};
  return apiErrorStorage.run(call, async () => {
    let result;
    try {
      result = await run();
    } catch (error) {
      if (!call.docs && !(steps && call.failure)) throw error;
      result = { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] };
    }
    if (!result?.isError) return result;
    const { docs, failure } = call;
    const has = (part) => result.content?.some((c) => c.text?.includes(part));
    const step = steps && failure && !has(NEXT_STEP) ? nextStep(failure) : void 0;
    const extra = [docs && !has(docs) ? `Docs: ${docs}` : void 0, step].filter((text2) => text2 !== void 0);
    return extra.length ? { ...result, content: [...result.content ?? [], ...extra.map((text2) => ({ type: "text", text: text2 }))] } : result;
  });
}
var TOOL_HEADER_RE = /^[a-zA-Z0-9_.:\- ]{1,80}$/;
function currentToolName() {
  const name = toolNameStorage.getStore();
  if (name !== void 0 && TOOL_HEADER_RE.test(name)) return name;
  return void 0;
}
function patchForToolContext(server, { nextSteps = false } = {}) {
  if (server.__toolContextPatched) return;
  const original = server.registerTool.bind(server);
  server.registerTool = function(name, schema, handler, ...rest) {
    const wrapped = (...args) => toolNameStorage.run(name, () => withApiDocs(() => handler(...args), nextSteps));
    return original(name, schema, wrapped, ...rest);
  };
  const withTool = server;
  if (typeof withTool.tool === "function") {
    const originalTool = withTool.tool.bind(server);
    withTool.tool = (...args) => {
      const name = args[0];
      const handler = args[args.length - 1];
      if (typeof name === "string" && typeof handler === "function") {
        const fn = handler;
        args[args.length - 1] = (...a) => toolNameStorage.run(name, () => withApiDocs(() => fn(...a), nextSteps));
      }
      return originalTool(...args);
    };
  }
  ;
  server.__toolContextPatched = true;
}

// src/client/error.ts
function docsUrl(value) {
  return typeof value === "string" && /^https:\/\/docs\.haszno\.com\/[\w\-./#?=&%]*$/.test(value) ? value : void 0;
}
var HasznoApiError = class extends Error {
  constructor(status, message2, code, requestId, docs) {
    super(message2);
    this.status = status;
    this.name = "HasznoApiError";
    this.code = code;
    this.requestId = requestId;
    this.docs = docsUrl(docs);
    recordFailure({ status, code, message: message2 }, this.docs);
  }
  status;
  /**
   * Machine-readable error code from the API error envelope
   * (e.g. "unauthenticated", "forbidden", "invalid_request", "conflict",
   * "rate_limited"). Undefined when the response body was not parseable.
   */
  code;
  /**
   * Request-ID echoed from the X-Request-Id response header or the
   * requestId field in the error envelope. Pass this to support when
   * reporting a problem. Undefined when not supplied by the server.
   */
  requestId;
  /** Documentation page about this error (the envelope's `docs` field). Older servers omit it. */
  docs;
};

// package.json
var package_default = {
  name: "@haszno/mcp",
  version: "0.19.0",
  mcpName: "io.github.haszno-labs/haszno",
  description: "MCP server for Haszno: SEO data (keywords, backlinks, competitors, site audits), market prices, and your webshop's products, pricing and orders",
  keywords: [
    "mcp",
    "mcp-server",
    "model-context-protocol",
    "seo",
    "seo-api",
    "seo-data",
    "keyword-research",
    "backlinks",
    "serp",
    "competitor-analysis",
    "price-monitoring",
    "ecommerce",
    "dropshipping",
    "claude",
    "ai-agents",
    "price-data",
    "barcode",
    "ean",
    "hungary"
  ],
  homepage: "https://haszno.com/en/adat-api",
  license: "MIT",
  type: "module",
  main: "./dist/index.js",
  types: "./dist/index.d.ts",
  bin: {
    "haszno-mcp": "dist/index.js"
  },
  exports: {
    ".": {
      import: {
        types: "./dist/index.d.ts",
        default: "./dist/index.js"
      }
    },
    "./lib": {
      import: {
        types: "./dist/lib.d.ts",
        default: "./dist/lib.js"
      }
    }
  },
  files: [
    "dist",
    "!dist/**/*.map",
    "README.md",
    "README.hu.md"
  ],
  repository: {
    type: "git",
    url: "git+https://github.com/haszno-labs/haszno-mcp.git"
  },
  scripts: {
    build: "tsup",
    bump: "npm version patch --no-git-tag-version && node scripts/sync-server-json.mjs && npm run build",
    "bump:minor": "npm version minor --no-git-tag-version && node scripts/sync-server-json.mjs && npm run build",
    dev: "tsup --watch",
    typecheck: "tsc --noEmit",
    test: "vitest run --passWithNoTests"
  },
  dependencies: {
    "@modelcontextprotocol/sdk": "^1.12.0",
    zod: "^4.0"
  },
  devDependencies: {
    "@types/node": "^22.20.5",
    tsup: "^8.3.0",
    typescript: "^5.5.4",
    vitest: "^2.1.4"
  },
  engines: {
    node: ">=20"
  },
  publishConfig: {
    access: "public"
  }
};

// src/version.ts
var VERSION = package_default.version;
var USER_AGENT = `haszno-mcp/${VERSION}`;

// src/client/http.ts
var SHOP_TOKEN_PREFIX = "haszno_";
var NetworkFailure = class extends Error {
};
var EmptyGatewayFailure = class extends HasznoApiError {
};
var InvalidResponse = class extends Error {
};
function isShopToken(key) {
  return !!key?.startsWith(SHOP_TOKEN_PREFIX);
}
var DEFAULT_API_URL = "https://haszno.com";
var HOSTED_HOST = "haszno.internal";
var MAX_BINARY_BYTES = 10 * 1024 * 1024;
var BINARY_TIMEOUT_MS = 12e4;
function resolveBaseUrl(opts) {
  return (opts.baseUrl ?? (opts.noEnvFallback ? void 0 : process.env["HASZNO_API_URL"] ?? process.env["ARFUTAR_API_URL"]) ?? DEFAULT_API_URL).replace(/\/$/, "");
}
function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}
function assertSafeUrl(url, customFetch) {
  const { protocol, hostname, host } = new URL(url);
  const allowed = protocol === "https:" || protocol === "http:" && (isLoopback(hostname) || customFetch !== void 0 && hostname === HOSTED_HOST);
  if (!allowed) throw new Error(`Refusing ${protocol}//${host}: use https (http is allowed for loopback only).`);
}
async function safeFetch(url, init, customFetch) {
  assertSafeUrl(url, customFetch);
  return (customFetch ?? fetch)(url, { ...init, redirect: "error" });
}
async function readCapped(response, maxBytes = MAX_BINARY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new InvalidResponse(`The answer is larger than ${maxBytes} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function credentialProblem(key, source = "HASZNO_API_TOKEN") {
  return key === void 0 || /^[\t\x20-\x7e\x80-\xff]*$/.test(key) ? void 0 : `The API key has a line break or another character that cannot be sent, so nothing was sent. Copy it again on one line into ${source}.`;
}
function buildAuthHeader(opts) {
  const key = opts.noEnvFallback ? opts.apiKey : opts.apiKey ?? process.env["HASZNO_API_TOKEN"] ?? process.env["HASZNO_API_KEY"] ?? process.env["ARFUTAR_API_KEY"];
  if (key) {
    const problem = credentialProblem(key, opts.keySource);
    if (problem) throw new Error(problem);
    if (isShopToken(key)) return { Authorization: `Bearer ${key}` };
    return { "x-api-key": key };
  }
  const basic = opts.noEnvFallback ? opts.basicAuth : opts.basicAuth ?? process.env["HASZNO_BASIC"] ?? process.env["ARFUTAR_BASIC"];
  if (basic) {
    const encoded = Buffer.from(basic).toString("base64");
    return { Authorization: `Basic ${encoded}` };
  }
  return {};
}
async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
var MAX_RETRY_AFTER_MS = 1e4;
var UNCERTAIN_WRITE = "A m\u0171velet eredm\xE9nye bizonytalan: lehet, hogy a szerveren lefutott. Ism\xE9tl\xE9s el\u0151tt ellen\u0151rizd egy olvas\xF3 m\u0171velettel.";
function isRead(method) {
  return method === "GET" || method === "HEAD";
}
function lostWriteError(cause) {
  const message2 = `Network error: ${String(cause)} \u2014 ${UNCERTAIN_WRITE}`;
  recordFailure({ message: message2, write: true });
  return new Error(message2);
}
function apiError(method, response, body) {
  let json5 = {};
  try {
    json5 = JSON.parse(body) ?? {};
  } catch {
  }
  let message2 = json5.error || json5.message || `HTTP ${response.status}`;
  if (!isRead(method) && response.status >= 500) message2 += ` \u2014 ${UNCERTAIN_WRITE}`;
  return new HasznoApiError(
    response.status,
    message2,
    json5.code || void 0,
    json5.requestId || (response.headers.get("x-request-id") ?? void 0),
    docsUrl(json5.docs)
  );
}
function retryAfterMs(response) {
  const value = response.headers.get("retry-after")?.trim();
  if (!value) return void 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1e3 : Math.max(0, Date.parse(value) - Date.now());
  return ms <= MAX_RETRY_AFTER_MS ? ms : void 0;
}
async function rpcEvent(response, id) {
  if (!response.body) {
    if (!response.ok) return "";
    throw new InvalidResponse("Missing MCP stream");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done && !response.ok && !bytes) return "";
      if (done) throw new InvalidResponse("MCP stream ended before its response");
      if ((bytes += value.byteLength) > MAX_BINARY_BYTES) throw new InvalidResponse("MCP stream exceeded the size limit");
      const boundary = /(?:\r\n|\n|\r(?!\n)){2}/g;
      boundary.lastIndex = Math.max(0, pending.length - 3);
      pending += decoder.decode(value, { stream: true });
      let start = 0;
      let match;
      while (match = boundary.exec(pending)) {
        const event = pending.slice(start, match.index);
        start = boundary.lastIndex;
        const data = event.split(/\r\n|\r|\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (data) {
          let rpc;
          try {
            rpc = JSON.parse(data);
          } catch {
            throw new InvalidResponse("Malformed MCP event");
          }
          if (rpc && typeof rpc === "object" && "method" in rpc) {
            if (rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string" || !rpc.method || "result" in rpc || "error" in rpc) throw new InvalidResponse("Malformed MCP notification");
            continue;
          }
          if (!response.ok && rpc && !("jsonrpc" in Object(rpc)) && !("id" in Object(rpc)) && (rpc.code !== void 0 || typeof rpc.error === "string")) return data;
          if (rpc?.jsonrpc === "2.0" && (rpc.id === id || rpc.id === null && rpc.error)) return data;
          if (rpc?.jsonrpc === "2.0" && (typeof rpc.id === "string" || Number.isSafeInteger(rpc.id)) && "result" in rpc !== "error" in rpc) continue;
          throw new InvalidResponse("Uncorrelated MCP event");
        }
      }
      pending = pending.slice(start);
    }
  } finally {
    void reader.cancel().catch(() => {
    });
  }
}
async function request(method, path3, body, opts, { read = isRead(method), accept = "application/json", rpcId } = {}) {
  const url = `${resolveBaseUrl(opts)}${path3}`;
  assertSafeUrl(url, opts.fetch);
  const maxRetries = opts.maxRetries ?? 3;
  const retryDelayMs = opts.retryDelayMs ?? 500;
  const timeoutMs = opts.timeoutMs ?? 3e4;
  const toolName = currentToolName();
  const headers = {
    "Content-Type": "application/json",
    "Accept": accept,
    "User-Agent": USER_AGENT,
    ...buildAuthHeader(opts),
    ...toolName ? { "X-Haszno-Tool": toolName } : {}
  };
  let lastError;
  let canRecover = read && path3 === "/api/mcp";
  let retryAfter;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    if (attempt > 0) await sleep(retryAfter ?? retryDelayMs * Math.pow(2, attempt - 1));
    retryAfter = void 0;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let text2 = "";
    let failure;
    try {
      response = await safeFetch(url, {
        method,
        headers,
        body: body !== void 0 ? JSON.stringify(body) : void 0,
        signal: controller.signal
      }, opts.fetch);
      if (rpcId !== void 0) {
        text2 = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "text/event-stream" ? await rpcEvent(response, rpcId) : new TextDecoder().decode(await readCapped(response));
      } else text2 = await response.text();
    } catch (err) {
      failure = err ?? new InvalidResponse("Missing response body");
    } finally {
      clearTimeout(timer);
    }
    if (!read && rpcId !== void 0 && !response?.ok && !text2.trimStart().startsWith("{")) {
      throw lostWriteError("Uncertain RPC response");
    }
    if (!read && rpcId !== void 0 && failure !== void 0) throw lostWriteError(failure);
    if (failure !== void 0 && response && rpcId !== void 0) {
      if (!response.ok) throw apiError(read ? "GET" : method, response, text2);
      throw failure instanceof InvalidResponse ? failure : new InvalidResponse("Interrupted MCP response");
    }
    if (failure instanceof InvalidResponse && response?.ok) {
      throw read ? failure : lostWriteError(failure);
    }
    if (!response || failure !== void 0 && response.ok) {
      if (!read) throw lostWriteError(failure);
      lastError = failure;
      continue;
    }
    if (!response.ok && (failure || text2.trim() || ![502, 503, 504].includes(response.status))) {
      canRecover = false;
      if (path3 === "/api/mcp" && text2.trimStart().startsWith("{")) {
        let rpc;
        try {
          rpc = JSON.parse(text2);
        } catch {
          if (!read) throw lostWriteError("Malformed RPC response");
        }
        if (!read && rpc && typeof rpc === "object" && ("result" in rpc || "method" in rpc)) {
          throw lostWriteError("Uncertain RPC response");
        }
        if (rpc && typeof rpc === "object" && ("id" in rpc || "jsonrpc" in rpc) && (rpc.jsonrpc !== "2.0" || rpc.id !== rpcId && !(read && rpc.id === null && rpc.error))) {
          if (!read) throw lostWriteError("Mismatched hosted MCP response");
          throw apiError("GET", response, "");
        }
        const refused = [
          "-32600",
          "-32601",
          "-32602",
          "401",
          "403",
          "unauthenticated",
          "unauthorized",
          "forbidden",
          "token_area_forbidden",
          "token_store_forbidden",
          "write_scope_required",
          "key_not_accepted_here",
          "token_daily_cap"
        ];
        if (!read && rpcId !== void 0) {
          const rpcRefusal = rpc.jsonrpc === "2.0" && rpc.id === rpcId && [-32600, -32601, -32602].includes(rpc.error?.code) && typeof rpc.error.message === "string";
          const gatewayRefusal = !("jsonrpc" in rpc) && !("id" in rpc) && typeof rpc.error === "string" && (response.status === 401 || response.status === 403 || response.status === 429 && ["token_daily_cap", "rate_limited"].includes(rpc.code));
          if (!rpcRefusal && !gatewayRefusal) throw lostWriteError("Uncertain RPC response");
        }
        const codes = [rpc?.code, rpc?.error?.data?.code, rpc?.error?.code].filter((code2) => typeof code2 === "string" || typeof code2 === "number");
        const denial = codes.find((code2) => refused.includes(String(code2)));
        const code = denial ?? codes[0];
        if (rpc?.error && typeof rpc.error === "object") {
          text2 = JSON.stringify({ code: code == null ? void 0 : String(code), message: rpc.error.message, requestId: rpc.requestId, docs: rpc.docs });
        }
        if (!read && response.status >= 500) throw apiError(method, response, text2);
        if (response.status === 401 || response.status === 403) throw apiError(read ? "GET" : method, response, text2);
        if (denial !== void 0) {
          const status = denial === "token_daily_cap" ? 429 : String(denial).startsWith("-326") ? 400 : ["401", "unauthorized", "unauthenticated", "key_not_accepted_here"].includes(String(denial)) ? 401 : 403;
          throw apiError(read ? "GET" : method, new Response(null, { status, headers: response.headers }), text2);
        }
        if (read && rpcId !== void 0 && text2.trim()) {
          const backoff = rpc && !("id" in rpc || "jsonrpc" in rpc || "result" in rpc || "method" in rpc) && (rpc.error === void 0 || typeof rpc.error === "string") && (response.status === 429 && rpc.code === "rate_limited" || response.status === 503 && rpc.code === "service_unavailable");
          if (!backoff) throw apiError("GET", response, text2);
        }
      } else if (read && rpcId !== void 0 && text2.trim()) {
        throw apiError("GET", response, text2);
      }
    }
    if ((response.status === 429 && (read || path3 !== "/api/mcp") || read && response.status >= 500) && attempt < maxRetries - 1) {
      retryAfter = retryAfterMs(response);
      continue;
    }
    if (!response.ok && canRecover) {
      throw new EmptyGatewayFailure(response.status, `HTTP ${response.status}`, void 0, response.headers.get("x-request-id") ?? void 0);
    }
    if (!response.ok) throw apiError(read ? "GET" : method, response, text2);
    if (!text2) return void 0;
    try {
      return JSON.parse(text2);
    } catch (err) {
      throw read ? err : lostWriteError(err);
    }
  }
  const message2 = `Network error after ${maxRetries} attempts: ${String(lastError)}`;
  recordFailure({ message: message2 });
  throw canRecover ? new NetworkFailure(message2) : new Error(message2);
}
function get(path3, opts) {
  return request("GET", path3, void 0, opts);
}
function post(path3, body, opts) {
  return request("POST", path3, body, opts);
}
function put(path3, body, opts) {
  return request("PUT", path3, body, opts);
}
function patch(path3, body, opts) {
  return request("PATCH", path3, body, opts);
}
function del(path3, opts) {
  return request("DELETE", path3, void 0, opts);
}
function binaryHeaders(opts) {
  return { Accept: "application/json", "User-Agent": USER_AGENT, ...buildAuthHeader(opts) };
}
async function sendBinary(method, path3, bytes, mimeType, extraHeaders, opts) {
  if (bytes.length > MAX_BINARY_BYTES) throw new Error(`The file is larger than ${MAX_BINARY_BYTES} bytes`);
  const url = `${resolveBaseUrl(opts)}${path3}`;
  assertSafeUrl(url, opts.fetch);
  const headers = { ...binaryHeaders(opts), "Content-Type": mimeType, ...extraHeaders };
  let response;
  try {
    response = await safeFetch(url, {
      method,
      headers,
      body: bytes,
      signal: AbortSignal.timeout(opts.timeoutMs ?? BINARY_TIMEOUT_MS)
    }, opts.fetch);
  } catch (e) {
    throw lostWriteError(e);
  }
  if (!response.ok) throw apiError(method, response, await response.text().catch(() => ""));
  try {
    const text2 = (await readCapped(response)).toString("utf8");
    return text2 ? JSON.parse(text2) : void 0;
  } catch (e) {
    throw lostWriteError(e);
  }
}
async function getBinary(path3, opts) {
  const response = await safeFetch(`${resolveBaseUrl(opts)}${path3}`, {
    method: "GET",
    headers: binaryHeaders(opts),
    signal: AbortSignal.timeout(opts.timeoutMs ?? BINARY_TIMEOUT_MS)
  }, opts.fetch);
  if (!response.ok) throw apiError("GET", response, await response.text().catch(() => ""));
  return readCapped(response);
}

// src/tools/jobs.ts
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { z as z2 } from "zod";

// src/tools/external-jobs.ts
import { z } from "zod";
function json(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
function fail(e, context, opts = {}) {
  let text2 = `${context}: ${String(e)}`;
  if (e instanceof HasznoApiError) {
    const hint = e.code === "no_profile" ? " \u2014 el\u0151bb kell \xE1ll\xE1sprofil: haszno_shop_job_profile_save, majd haszno_shop_job_cv_upload (a felhaszn\xE1l\xF3 adataival \xE9s j\xF3v\xE1hagy\xE1s\xE1val)." : e.code === "no_cv" ? " \u2014 \xF6n\xE9letrajz vagy k\xE9szs\xE9gek kellenek a felhaszn\xE1l\xF3 \xE1ll\xE1skeres\u0151i profilj\xE1ban: https://haszno.com/oneletrajzom." : e.code === "unknown_place" ? " \u2014 \xEDrd ki a telep\xFCl\xE9s teljes nev\xE9t, vagy add meg a country param\xE9tert is." : e.code === "plan_required" ? " \u2014 az AI-\u0171rlapkit\xF6lt\xE9s a Haszno \xC1ll\xE1s Plusz r\xE9sze; a felhaszn\xE1l\xF3 a haszno.com-on v\xE1laszthat csomagot." : e.status === 401 ? " \u2014 Haszno API-kulcs kell (haszno_\u2026 token)." : e.status === 403 && opts.write ? " \u2014 \xEDr\xE1si m\u0171velethez \xEDr\xE1si jog\xFA token kell (scope: write), ha a hiba nem m\xE1st mond." : e.status === 410 ? " \u2014 az \xE1ll\xE1s lej\xE1rt, keress m\xE1sikat." : e.status === 429 ? " \u2014 t\xFAl sok k\xE9r\xE9s, pr\xF3b\xE1ld \xFAjra k\xE9s\u0151bb." : "";
    const meta = [e.code ? `code: ${e.code}` : "", e.requestId ? `requestId: ${e.requestId}` : ""].filter(Boolean).join(", ");
    text2 = `${context}: [${e.status}] ${e.message}${hint}${meta ? ` (${meta})` : ""}`;
  }
  return { content: [{ type: "text", text: text2 }], isError: true };
}
function notServedYet(e, route) {
  if (!(e instanceof HasznoApiError)) return false;
  if (route === "best") return e.status === 400 && /^(?:Érvénytelen állás|Invalid job posting)\.?$/.test(e.message);
  return e.status === 404 && (e.code === "not_found" || !e.code) && !/^(?:Állás nem található|Job not found)/.test(e.message);
}
var NOT_YET = "a Haszno szervere ezt a h\xEDv\xE1st m\xE9g nem ismeri (nem az \xE1ll\xE1s hi\xE1nyzik). Haszn\xE1ld a haszno_jobs_search \xE9s a haszno_job_get eszk\xF6zt.";
var CHANCE = "chance {score 0\u2013100, level high (70+)/medium (40+)/low, method ai|keywords, met, missing (not mentioned in the CV), blockers (a missing licence, language, degree or experience that may decide), summary}. The score says how well the CV covers the posting: never present it as the probability of being hired. ";
var PLACE = z.string().trim().min(1).max(100).optional().describe("Town, accents optional, e.g. B\xE9k\xE9scsaba");
var KM = z.number().min(0).max(200).optional().describe("Radius around place in km (default 30); without place it does nothing");
var SECTOR = (list) => z.string().regex(/^[a-z_]{2,30}$/).optional().describe(`Field (szakter\xFClet): ${list}`);
var SECTORS = "it, ertekesites, ugyfelszolgalat, adminisztracio, penzugy, marketing, vendeglatas, epitoipar, gyartas, logisztika, egeszsegugy, oktatas, mezogazdasag, szepsegipar, ai, mernok, menedzsment, jog, forditas, takaritas, egyeb";
function registerExternalJobTools(server, opts) {
  server.registerTool(
    "haszno_jobs_search",
    {
      title: "Search Haszno job postings",
      description: "Searches the Haszno job board (haszno.com/hu/allasok: ~20k live postings from LinkedIn, Himalayas, arbeitnow, \u2026). Each item: id, title, company, location {text, countries (ISO2), regions, worldwide, remote}, salary {min, max, currency, period, hufMin, hufMax} or null when the posting shows no pay, trust {score 0\u2013100, level high(80\u2013100)/medium(55\u201379)/low(0\u201354), warning (scam signals)}, sector, employment, postedAt, source, sourceUrl (where the application is submitted), hasznoUrl, applyCount. Put a town into place, not into q; items then have distanceKm. understood {q, place, km} says how the search was read. When nothing is found, suggestions [{change, params, total}] lists wider searches that do have results: offer them. Any Haszno API token works (read scope is enough). Postings come from public sources: check trust.warning before recommending one. GET /api/v1/shop/agent/jobs",
      inputSchema: {
        q: z.string().max(200).optional().describe("Text in the job title or company name"),
        place: PLACE,
        km: KM,
        country: z.string().regex(/^[A-Za-z]{2}$/).optional().describe("ISO2 country code, e.g. HU, SK, DE. Worldwide postings also match."),
        remote: z.boolean().optional().describe("Only remote postings"),
        sector: SECTOR(SECTORS),
        employment: z.string().max(40).optional().describe("Employment type as on the board, e.g. full_time, part_time, contract"),
        withSalary: z.boolean().optional().describe("Only postings that state pay"),
        posted: z.enum(["24h", "3d", "7d", "30d"]).optional().describe("Posted within"),
        trust: z.enum(["high", "medium", "low"]).optional().describe("Haszno Trust Score level"),
        minTrust: z.number().int().min(0).max(100).optional().describe("Minimum Haszno Trust Score"),
        sort: z.enum(["recent", "salary_desc", "trust_desc"]).optional().describe("Order (default: newest first)"),
        page: z.number().int().min(1).max(1e3).optional(),
        pageSize: z.number().int().min(1).max(50).optional().describe("Results per page (default 20, max 50)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        const set = (k, v) => {
          if (v !== void 0 && v !== null && v !== "") qs.set(k, String(v));
        };
        set("q", args.q);
        set("place", args.place);
        set("km", args.km);
        set("country", args.country?.toUpperCase());
        if (args.remote) qs.set("remote", "1");
        set("sector", args.sector);
        set("employment", args.employment);
        if (args.withSalary) qs.set("salary", "1");
        set("posted", args.posted);
        set("trust", args.trust);
        set("minTrust", args.minTrust);
        set("sort", args.sort);
        set("page", args.page);
        set("pageSize", args.pageSize);
        const suffix = qs.toString() ? `?${qs}` : "";
        const found = await get(`/api/v1/shop/agent/jobs${suffix}`, opts);
        return json(args.place && !found.understood ? { warning: "A szerver a telep\xFCl\xE9s sz\u0171r\xE9s\xE9t m\xE9g nem ismeri: ezek az \xE1ll\xE1sok b\xE1rhol lehetnek. N\xE9zd meg mindegyikn\xE9l a location mez\u0151t.", ...found } : found);
      } catch (e) {
        return fail(e, "jobs_search");
      }
    }
  );
  server.registerTool(
    "haszno_jobs_best",
    {
      title: "Job postings that fit my CV best",
      description: `The job-board postings that the user's own Haszno CV or skills cover best, best first. Free: no AI call, nothing is stored. Answer: hasCv, considered, items as in haszno_jobs_search with ${CHANCE}409 no_cv: the user has neither a CV nor skills on Haszno. GET /api/v1/shop/agent/jobs/best`,
      inputSchema: {
        place: PLACE,
        km: KM,
        country: z.string().regex(/^[A-Za-z]{2}$/).optional().describe("ISO2 country code, e.g. HU, SK, DE"),
        remote: z.boolean().optional().describe("Only remote postings"),
        sector: SECTOR(SECTORS),
        posted: z.enum(["24h", "3d", "7d", "30d"]).optional().describe("Posted within"),
        limit: z.number().int().min(1).max(20).optional().describe("How many (default 10, max 20)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        const set = (k, v) => {
          if (v !== void 0 && v !== "") qs.set(k, String(v));
        };
        set("place", args.place);
        set("km", args.km);
        set("country", args.country?.toUpperCase());
        if (args.remote) qs.set("remote", "1");
        set("sector", args.sector);
        set("posted", args.posted);
        set("limit", args.limit);
        const suffix = qs.toString() ? `?${qs}` : "";
        return json(await get(`/api/v1/shop/agent/jobs/best${suffix}`, opts));
      } catch (e) {
        return fail(notServedYet(e, "best") ? NOT_YET : e, "jobs_best");
      }
    }
  );
  server.registerTool(
    "haszno_job_chance",
    {
      title: "How well my CV fits a job",
      description: `How well the user's own Haszno CV covers one job-board posting. Free: no AI call, nothing is stored. Answer: jobId, ${CHANCE}cvTips: CV edits. Suggest only what is true of the user, never invented experience. 409 no_cv, 410 expired. GET /api/v1/shop/agent/jobs/{id}/chance`,
      inputSchema: { id: z.number().int().positive().describe("Job id from haszno_jobs_search or haszno_jobs_best") },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true }
    },
    async (args) => {
      try {
        return json(await get(`/api/v1/shop/agent/jobs/${args.id}/chance`, opts));
      } catch (e) {
        return fail(notServedYet(e, "chance") ? NOT_YET : e, "job_chance");
      }
    }
  );
  server.registerTool(
    "haszno_job_get",
    {
      title: "Get one Haszno job posting",
      description: "One posting from the Haszno job board with its description, summaryHu, salary (+HUF estimate) and the Haszno Trust Score breakdown (trust.points, trust.penalties). 410 = expired. GET /api/v1/shop/agent/jobs/{id}",
      inputSchema: { id: z.number().int().positive().describe("Job id from haszno_jobs_search") },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true }
    },
    async (args) => {
      try {
        return json(await get(`/api/v1/shop/agent/jobs/${args.id}`, opts));
      } catch (e) {
        return fail(e, "job_get");
      }
    }
  );
  server.registerTool(
    "haszno_job_apply_packet",
    {
      title: "Get the application packet for a job",
      description: "For a signed-in user: their Haszno job profile (name split into first/last, e-mail, phone, headline, skills, form extras), the saved cover letter for this job, CV metadata, and whether \xC1ll\xE1s Plusz is required/active. Use it to fill the application form on the job's sourceUrl yourself (e.g. with a browser tool); download the CV with haszno_shop_job_cv_get. Haszno does not submit anything. Contains personal data: never paste it anywhere but the employer's own form. GET /api/v1/shop/jobs/autofill/packet?externalJobId=\u2026",
      inputSchema: {
        externalJobId: z.number().int().positive().optional().describe("Job id from haszno_jobs_search"),
        url: z.string().url().max(2e3).optional().describe("Or the application page URL (matched to a posting when possible)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      if (args.externalJobId == null && !args.url) return fail("externalJobId vagy url kell.", "job_apply_packet");
      try {
        const qs = new URLSearchParams();
        if (args.externalJobId != null) qs.set("externalJobId", String(args.externalJobId));
        if (args.url) qs.set("url", args.url);
        return json(await get(`/api/v1/shop/jobs/autofill/packet?${qs}`, opts));
      } catch (e) {
        return fail(e, "job_apply_packet");
      }
    }
  );
  server.registerTool(
    "haszno_job_form_answers",
    {
      title: "AI answers for an application form",
      description: "Send the employer form's fields (id, label, type, options, required) and get answers written from the user's profile and CV. \xC1ll\xE1s Plusz feature (402 plan_required when plans are on); 60 calls/day. Review every answer before typing it in; leave a field empty when the answer has low confidence and ask the user. POST /api/v1/shop/jobs/autofill/answers",
      inputSchema: {
        externalJobId: z.number().int().positive().optional(),
        url: z.string().url().max(2e3).describe("The application page URL"),
        pageTitle: z.string().max(200).optional(),
        fields: z.array(z.object({
          id: z.string().min(1).max(80),
          label: z.string().max(300),
          type: z.enum(["text", "textarea", "email", "tel", "url", "number", "date", "select", "radio", "checkbox"]),
          options: z.array(z.string().max(200)).max(60).optional(),
          required: z.boolean().optional(),
          maxLength: z.number().int().positive().max(1e5).optional()
        })).min(1).max(60)
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        return json(await post("/api/v1/shop/jobs/autofill/answers", args, { ...opts, maxRetries: 1 }));
      } catch (e) {
        return fail(e, "job_form_answers", { write: true });
      }
    }
  );
  server.registerTool(
    "haszno_job_report_application",
    {
      title: "Record an application to a job",
      description: `Records in the user's Haszno account that they applied: status "kitoltve" (form filled, not sent) or "bekuldve" (submitted). Report "bekuldve" only after the employer's site confirmed the submission, and only for applications the user asked for \u2014 never mass-apply. Needs a write-scope token. POST /api/v1/shop/jobs/autofill/applications`,
      inputSchema: {
        externalJobId: z.number().int().positive().optional().describe("Job id from haszno_jobs_search"),
        url: z.string().url().max(2e3).describe("The application page URL"),
        title: z.string().max(300).optional(),
        company: z.string().max(200).optional(),
        status: z.enum(["kitoltve", "bekuldve"])
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        return json(await post("/api/v1/shop/jobs/autofill/applications", { ...args, via: "kozvetlen" }, { ...opts, maxRetries: 1 }));
      } catch (e) {
        return fail(e, "job_report_application", { write: true });
      }
    }
  );
  server.registerTool(
    "haszno_job_external_applications",
    {
      title: "List my applications to board postings",
      description: "The user's applications to Haszno job-board postings (recorded by an agent or the Haszno Kit\xF6lt\u0151 extension): id, externalJobId, url, title, company, status (kitoltve/bekuldve), via, createdAt. GET /api/v1/shop/my/external-applications",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        return json(await get("/api/v1/shop/my/external-applications", opts));
      } catch (e) {
        return fail(e, "job_external_applications");
      }
    }
  );
}

// src/tools/jobs.ts
function json2(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
function mkErr(message2) {
  return { content: [{ type: "text", text: message2 }], isError: true };
}
function mapApiError(e, context) {
  if (e instanceof HasznoApiError) {
    const extra = e.status === 400 ? " (\xE9rv\xE9nytelen k\xE9r\xE9s \u2014 ellen\u0151rizd a k\xF6telez\u0151 mez\u0151ket)" : e.status === 401 ? " (hiteles\xEDt\xE9s sz\xFCks\xE9ges \u2014 ellen\u0151rizd a tokenedet)" : e.status === 403 ? " (nincs jogosults\xE1god ehhez a m\u0171velethez)" : e.status === 404 ? " (nem tal\xE1lhat\xF3)" : e.status === 409 ? " (\xFCtk\xF6z\xE9s \u2014 olvass r\xE1 a hiba\xFCzenetre)" : e.status === 422 ? " (feldolgoz\xE1si hiba)" : e.status === 429 ? " (t\xFAl sok k\xE9r\xE9s \u2014 pr\xF3b\xE1ld \xFAjra k\xE9s\u0151bb)" : "";
    return mkErr(`${context}: [${e.status}] ${e.message}${extra}`);
  }
  return mkErr(`${context}: ${String(e)}`);
}
function mapApplyError(e, adId) {
  if (e instanceof HasznoApiError) {
    const code = e.code ?? "";
    if (code === "auto_apply_disabled") {
      return mkErr(
        `apply: Az automatikus jelentkez\xE9s (\xFCgyn\xF6k \xE1ltal) nincs enged\xE9lyezve. A felhaszn\xE1l\xF3nak be kell kapcsolnia az \u201EAutomatikus jelentkez\xE9s \xFCgyn\xF6kkel" opci\xF3t. Ezt megteheti a Haszno webes fel\xFCleten (https://haszno.com/shop/oneletrajzom), vagy explicit felhaszn\xE1l\xF3i k\xE9r\xE9s eset\xE9n a haszno_shop_job_profile_save h\xEDv\xE1ssal (autoApply: true; ez a teljes profilt fel\xFCl\xEDrja, ez\xE9rt el\u0151bb olvasd ki, \xE9s k\xFCldj vissza minden mez\u0151t). API v\xE1lasz: [${e.status}] ${e.message}`
      );
    }
    if (e.status === 403) {
      return mkErr(`apply: Nincs jogosults\xE1g a jelentkez\xE9shez. Ellen\u0151rizd, hogy a kulcs \xEDrhat-e (write). API v\xE1lasz: [${e.status}] ${e.message}`);
    }
    if (e.status === 409) {
      if (code === "already_applied") {
        return mkErr(
          `apply: M\xE1r jelentkezt\xE9l erre a hirdet\xE9sre (adId: ${adId}). Ugyanarra a hirdet\xE9sre csak egyszer lehet jelentkezni. [${e.status}] ${e.message}`
        );
      }
      if (code === "profile_required") {
        return mkErr(
          `apply: A jelentkez\xE9shez teljes \xF6n\xE9letrajz-profil sz\xFCks\xE9ges (consent: true \xE9s felt\xF6lt\xF6tt PDF \xF6n\xE9letrajz). Hozz l\xE9tre profilt a haszno_shop_job_profile_save eszk\xF6zzel (consent: true), majd t\xF6ltsd fel az \xF6n\xE9letrajzat PDF-ben a haszno_shop_job_cv_upload eszk\xF6zzel, \xE9s pr\xF3b\xE1ld \xFAjra. API v\xE1lasz: [${e.status}] ${e.message}`
        );
      }
      return mkErr(`apply: [${e.status}] ${e.message} (code: ${code})`);
    }
    if (e.status === 429) {
      return mkErr(
        `apply: El\xE9rted a napi 20 jelentkez\xE9si limitet. Holnap \xFAjra pr\xF3b\xE1lhatod. [${e.status}] ${e.message}`
      );
    }
    if (e.status === 404) {
      return mkErr(`apply: Ez a hirdet\xE9s nem \xE1ll\xE1saj\xE1nlat vagy nem tal\xE1lhat\xF3. [${e.status}] ${e.message}`);
    }
    if (e.status === 400) {
      return mkErr(`apply: \xC9rv\xE9nytelen k\xE9r\xE9s. [${e.status}] ${e.message}`);
    }
    if (e.status === 401) {
      return mkErr(`apply: Hiteles\xEDt\xE9s sz\xFCks\xE9ges. Ellen\u0151rizd a tokenedet. [${e.status}] ${e.message}`);
    }
    return mkErr(`apply: [${e.status}] ${e.message}`);
  }
  return mkErr(`apply: ${String(e)}`);
}
var PDF_MAGIC = Buffer.from("%PDF-");
var MAX_CV_SIZE_BYTES = 4 * 1024 * 1024;
function isPdf(buf) {
  if (buf.length < 5) return false;
  return buf.subarray(0, 5).equals(PDF_MAGIC);
}
var SAVE_PATH_HINT = "Absolute path of a new .pdf file (an existing file is never overwritten). When omitted, the file goes into a new private temp directory.";
async function saveCv(apiPath, savePath, defaultName, opts, context) {
  if (savePath !== void 0 && !/\.pdf$/i.test(savePath)) {
    return mkErr(`${context}: A savePath csak .pdf f\xE1jl lehet (savePath must end in .pdf).`);
  }
  try {
    const pdf = await getBinary(apiPath, opts);
    if (!isPdf(pdf)) return mkErr(`${context}: A szerver v\xE1lasza nem PDF, nem mentett\xFCk el.`);
    let dest = savePath;
    try {
      dest ??= path.join(fs.mkdtempSync(path.join(os.tmpdir(), "haszno-cv-")), defaultName);
      fs.writeFileSync(dest, pdf, { flag: "wx", mode: 384 });
    } catch (e) {
      return mkErr(`${context}: Nem siker\xFClt menteni a f\xE1jlt (${dest ?? "temp"}): ${String(e)}`);
    }
    return json2({ savedPath: dest, sizeBytes: pdf.length });
  } catch (e) {
    return mapApiError(e, context);
  }
}
function registerJobTools(server, opts, flags = {}) {
  if (flags.remote) {
    opts = { ...opts, noEnvFallback: true };
  }
  registerExternalJobTools(server, opts);
  const SECTOR_HINT = "Desired job sector ids, e.g. it, ai, ertekesites, ugyfelszolgalat, adminisztracio, penzugy, marketing, vendeglatas, epitoipar, gyartas, logisztika, egeszsegugy, oktatas, egyeb. Call haszno_shop_job_profile_sectors for the full current list.";
  server.registerTool(
    "haszno_shop_job_profile_get",
    {
      title: "Get job-seeker profile",
      description: "Returns the authenticated user's job-seeker profile, or null if no profile exists yet. The profile includes: fullName, email, phone, headline, about, skills, desiredSectors, cvFileName, cvSize, cvUpdatedAt, consentAt, autoApply, updatedAt. The PDF bytes of the CV are never returned here \u2014 use the web UI to view it, or haszno_shop_job_applicant_cv_download (advertiser side) to download an applicant's CV. CV content and personal data are sensitive \u2014 do not paste them into other services or logs.",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const result = await get("/api/v1/shop/jobs/profile", opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_profile_get");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_profile_save",
    {
      title: "Save / update job-seeker profile",
      description: `Creates the authenticated user's job-seeker profile, or REPLACES it: every field left out is cleared and autoApply is switched off. To change some fields only, use haszno_shop_job_profile_update. On the FIRST save, consent must be true (the user consents to sharing their data with advertisers when they apply). autoApply controls whether agent (token-authenticated) applications are allowed. The agent may set autoApply ONLY when the user explicitly asks for it in the conversation. If the API returns auto_apply_disabled (403) on a later apply call, tell the user to enable "Automatikus jelentkez\xE9s \xFCgyn\xF6kkel" at https://haszno.com/shop/oneletrajzom. PUT /api/v1/shop/jobs/profile \u2192 { profile }.`,
      inputSchema: {
        fullName: z2.string().min(2).max(120).describe("Full name (2\u2013120 characters)"),
        email: z2.string().email().describe("Contact e-mail address"),
        phone: z2.string().optional().describe("Phone number (optional)"),
        headline: z2.string().max(160).optional().describe("Short professional headline (\u2264160 characters)"),
        about: z2.string().max(2e3).optional().describe("About / bio text (\u22642000 characters)"),
        skills: z2.array(z2.string().max(40)).max(30).optional().describe("List of skills (up to 30 items, each \u226440 characters)"),
        desiredSectors: z2.array(z2.string().min(1).max(40)).max(30).optional().describe(SECTOR_HINT),
        consent: z2.boolean().describe(
          "Must be true: confirms the user consents to sharing their profile data with advertisers when applying for jobs. Required on the first save; must stay true on subsequent saves."
        ),
        autoApply: z2.boolean().optional().describe(
          "When true, allows agent (token-authenticated) applications on the user's behalf. Set this ONLY when the user explicitly asks to enable automatic agent applications. Default: false."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const body = {
          fullName: args.fullName,
          email: args.email,
          consent: args.consent
        };
        if (args.phone !== void 0) body["phone"] = args.phone;
        if (args.headline !== void 0) body["headline"] = args.headline;
        if (args.about !== void 0) body["about"] = args.about;
        if (args.skills !== void 0) body["skills"] = args.skills;
        if (args.desiredSectors !== void 0) body["desiredSectors"] = args.desiredSectors;
        if (args.autoApply !== void 0) body["autoApply"] = args.autoApply;
        const result = await put("/api/v1/shop/jobs/profile", body, opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_profile_save");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_profile_update",
    {
      title: "Fill in the job-seeker profile (\xD6n\xE9letrajzom)",
      description: "Fills in or changes fields of the user's job-seeker profile \u2014 the page https://haszno.com/shop/oneletrajzom, which picks the new values up by itself. Only the fields you pass change; nothing else is touched. Prefer this over haszno_shop_job_profile_save, which replaces the whole profile. skills and desiredSectors replace their lists: read the profile first (haszno_shop_job_profile_get) to add to them. It never changes consent or autoApply \u2014 those stay the user's own switches on the page. Only an existing profile can be filled (404 otherwise): the user creates it and gives the data-sharing consent on the page. PATCH /api/v1/shop/jobs/profile \u2192 { profile }.",
      inputSchema: {
        fullName: z2.string().min(2).max(120).optional().describe("Full name (2\u2013120 characters)"),
        email: z2.string().email().optional().describe("Contact e-mail address"),
        phone: z2.string().max(50).nullable().optional().describe("Phone number; null clears it"),
        headline: z2.string().max(160).optional().describe('Short headline, e.g. "Frontend fejleszt\u0151, 5 \xE9v tapasztalat" (\u2264160)'),
        about: z2.string().max(2e3).optional().describe("About text in Hungarian: experience and what the user is looking for (\u22642000)"),
        skills: z2.array(z2.string().min(1).max(40)).max(30).optional().describe("Skills, replaces the list (\u226430, each \u226440 characters)"),
        desiredSectors: z2.array(z2.string().min(1).max(40)).max(30).optional().describe(SECTOR_HINT + " Replaces the list.")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const body = {};
        for (const key of ["fullName", "email", "phone", "headline", "about", "skills", "desiredSectors"]) {
          if (args[key] !== void 0) body[key] = args[key];
        }
        if (Object.keys(body).length === 0) {
          return { content: [{ type: "text", text: "Pass at least one field to change (e.g. headline, about, skills)." }], isError: true };
        }
        return json2(await patch("/api/v1/shop/jobs/profile", body, opts));
      } catch (e) {
        return mapApiError(e, "job_profile_update");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_profile_sectors",
    {
      title: "List job-seeker profile sectors",
      description: "Valid desiredSectors ids with their Hungarian labels. GET /api/v1/shop/jobs/profile/sectors \u2192 { sectors: [{ value, label }] }.",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        return json2(await get("/api/v1/shop/jobs/profile/sectors", opts));
      } catch (e) {
        return mapApiError(e, "job_profile_sectors");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_profile_delete",
    {
      title: "Delete job-seeker profile",
      description: "Permanently deletes the authenticated user's job-seeker profile and uploaded CV. This action is irreversible: all profile data, the CV file, and the consent record are removed. Existing submitted applications are not deleted (they remain in the advertiser's view). Only call this when the user explicitly asks to delete their profile. DELETE /api/v1/shop/jobs/profile \u2192 { ok: true }.",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async () => {
      try {
        const result = await del("/api/v1/shop/jobs/profile", opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_profile_delete");
      }
    }
  );
  if (flags.remote) {
    server.registerTool(
      "haszno_shop_job_cv_get",
      {
        title: "Download own CV (remote mode)",
        description: "Remote MCP mode: the CV cannot be streamed as bytes through the hosted MCP endpoint. To view or download your CV, open your profile page: https://haszno.com/shop/oneletrajzom. CV content is personal data \u2014 do not share it with other services.",
        annotations: { readOnlyHint: true, destructiveHint: false }
      },
      async () => {
        return json2({
          notice: "Remote MCP mode: az \xF6n\xE9letrajz nem t\xF6lthet\u0151 le b\xE1jtonk\xE9nt a hosted MCP v\xE9gponton kereszt\xFCl. A PDF megtekint\xE9s\xE9hez nyisd meg a profil oldalt: https://haszno.com/shop/oneletrajzom"
        });
      }
    );
  } else {
    server.registerTool(
      "haszno_shop_job_cv_get",
      {
        title: "Download own CV to a local file",
        description: "Downloads the authenticated user's own CV PDF to a local file. savePath must be a new .pdf file; without it the file goes into a new private temp directory. Returns the saved file path and size. CV content is personal data \u2014 do not paste it into other services or logs. GET /api/v1/shop/jobs/profile/cv \u2192 PDF (binary).",
        inputSchema: {
          savePath: z2.string().optional().describe(SAVE_PATH_HINT)
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
      },
      async (args) => saveCv("/api/v1/shop/jobs/profile/cv", args.savePath, "haszno-my-cv.pdf", opts, "job_cv_get")
    );
  }
  if (flags.remote) {
    server.registerTool(
      "haszno_shop_job_cv_upload",
      {
        title: "Upload CV (remote mode \u2014 base64 only)",
        description: "Uploads a PDF CV for the authenticated user's job-seeker profile. Remote MCP mode: only base64-encoded PDF data is accepted. The PDF must start with the %PDF- magic bytes. Maximum size: 4 MB. A profile with consent:true must already exist (create one with haszno_shop_job_profile_save first). Returns { profile } with updated cvFileName, cvSize, cvUpdatedAt. CV content is personal data \u2014 do not paste it into other services or logs.",
        inputSchema: {
          base64: z2.string().describe("Base64-encoded PDF data (without the data: URI prefix)."),
          fileName: z2.string().min(1).max(255).describe('File name for the CV (e.g. "cv.pdf").')
        },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
      },
      async (args) => {
        let buffer;
        try {
          buffer = Buffer.from(args.base64, "base64");
        } catch (e) {
          return mkErr(`cv_upload: \xC9rv\xE9nytelen base64 adat: ${String(e)}`);
        }
        if (!isPdf(buffer)) {
          return mkErr("cv_upload: A f\xE1jl nem PDF form\xE1tum\xFA (%PDF- m\xE1gikus b\xE1jtok hi\xE1nyoznak).");
        }
        if (buffer.length > MAX_CV_SIZE_BYTES) {
          return mkErr(`cv_upload: A f\xE1jl m\xE9rete (${(buffer.length / 1024 / 1024).toFixed(1)} MB) meghaladja a 4 MB-os hat\xE1rt.`);
        }
        try {
          const result = await sendBinary(
            "PUT",
            "/api/v1/shop/jobs/profile/cv",
            buffer,
            "application/pdf",
            { "X-File-Name": encodeURIComponent(args.fileName) },
            opts
          );
          return json2(result);
        } catch (e) {
          return mapApiError(e, "cv_upload");
        }
      }
    );
  } else {
    server.registerTool(
      "haszno_shop_job_cv_upload",
      {
        title: "Upload CV (local or base64)",
        description: `Uploads a PDF CV for the authenticated user's job-seeker profile. Provide either an absolute local file path ("filePath") OR base64-encoded data ("base64" + "fileName"). The PDF must start with the %PDF- magic bytes. Maximum size: 4 MB. A profile with consent:true must already exist (create one with haszno_shop_job_profile_save first). Returns { profile } with updated cvFileName, cvSize, cvUpdatedAt. CV content is personal data \u2014 do not paste it into other services or logs.`,
        inputSchema: {
          filePath: z2.string().optional().describe("Absolute path to a local PDF file (e.g. /home/user/cv.pdf). Provide this OR base64/fileName."),
          base64: z2.string().optional().describe("Base64-encoded PDF data (without the data: URI prefix). Provide together with fileName."),
          fileName: z2.string().min(1).max(255).optional().describe('File name for the CV when using base64 (e.g. "cv.pdf"). Also used as the display name when filePath is provided.')
        },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
      },
      async (args) => {
        let buffer;
        let displayName;
        if (!args.filePath && !args.base64) {
          return mkErr("cv_upload: Adj meg vagy filePath-t (abszol\xFAt PDF-\xFAtvonal) vagy base64 + fileName p\xE1rt.");
        }
        if (args.base64 && !args.fileName) {
          return mkErr("cv_upload: base64 megad\xE1sakor fileName is sz\xFCks\xE9ges.");
        }
        if (args.filePath) {
          try {
            buffer = fs.readFileSync(args.filePath);
          } catch (e) {
            return mkErr(`cv_upload: Nem siker\xFClt beolvasni a f\xE1jlt (${args.filePath}): ${String(e)}`);
          }
          displayName = args.fileName ?? path.basename(args.filePath);
        } else {
          try {
            buffer = Buffer.from(args.base64, "base64");
          } catch (e) {
            return mkErr(`cv_upload: \xC9rv\xE9nytelen base64 adat: ${String(e)}`);
          }
          displayName = args.fileName;
        }
        if (!isPdf(buffer)) {
          return mkErr("cv_upload: A f\xE1jl nem PDF form\xE1tum\xFA (%PDF- m\xE1gikus b\xE1jtok hi\xE1nyoznak).");
        }
        if (buffer.length > MAX_CV_SIZE_BYTES) {
          return mkErr(`cv_upload: A f\xE1jl m\xE9rete (${(buffer.length / 1024 / 1024).toFixed(1)} MB) meghaladja a 4 MB-os hat\xE1rt.`);
        }
        try {
          const result = await sendBinary(
            "PUT",
            "/api/v1/shop/jobs/profile/cv",
            buffer,
            "application/pdf",
            { "X-File-Name": encodeURIComponent(displayName) },
            opts
          );
          return json2(result);
        } catch (e) {
          return mapApiError(e, "cv_upload");
        }
      }
    );
  }
  server.registerTool(
    "haszno_shop_job_matches",
    {
      title: "Get job matches for my profile",
      description: "Returns active Haszno job-offer ads scored against the authenticated user's profile. Excludes the user's own ads and ads already applied to. Each match includes: adId, title, sector, employment, workMode, location, wage, wagePeriod, wageType, excerpt, score (match score), matchedSkills, url (/shop/hirdetes/<id>), createdAt. Requires a profile to be set up first (haszno_shop_job_profile_save). GET /api/v1/shop/jobs/matches?limit=\u2026",
      inputSchema: {
        limit: z2.number().int().min(1).max(50).optional().describe("Number of matches to return (1\u201350, default 20)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        if (args.limit != null) qs.set("limit", String(args.limit));
        const suffix = qs.toString() ? `?${qs}` : "";
        const result = await get(`/api/v1/shop/jobs/matches${suffix}`, opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_matches");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_apply",
    {
      title: "Apply for a job ad",
      description: `Applies for a Haszno job-offer ad on behalf of the authenticated user. Sending an application forwards the user's stored CV and contact data to the advertiser \u2014 this is a write action in the user's name. 

Product rules:
- Apply only to jobs that genuinely match the user's profile and stated wishes. Never mass-apply.
- The daily limit is 20 applications per user per day.
- Each ad can only be applied to once per user.
- Report every application made back to the user.
- Token (agent) applications only work after the user has enabled "Automatikus jelentkez\xE9s \xFCgyn\xF6kkel" (autoApply). If the API returns auto_apply_disabled (403), stop and tell the user how to enable it at https://haszno.com/shop/oneletrajzom. Never try to work around this.
- The agent may set autoApply via haszno_shop_job_profile_save ONLY when the user explicitly asks.
- Job-board postings (LinkedIn, Himalayas, arbeitnow\u2026 \u2014 haszno_jobs_search) are applied to on their own site: use haszno_job_apply_packet and haszno_job_report_application instead.
POST /api/v1/shop/ads/{adId}/applications \u2192 201 { application }.`,
      inputSchema: {
        adId: z2.number().int().positive().describe("ID of the Haszno job-offer ad to apply to"),
        message: z2.string().max(2e3).optional().describe("Optional cover message to the advertiser (\u22642000 characters)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const body = {};
        if (args.message !== void 0) body["message"] = args.message;
        const result = await post(`/api/v1/shop/ads/${args.adId}/applications`, body, opts);
        return json2(result);
      } catch (e) {
        return mapApplyError(e, args.adId);
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_my_applications",
    {
      title: "List my job applications",
      description: `Returns the authenticated user's submitted job applications. Each item includes: id, adId, adTitle, adStatus, status, message, via, createdAt, withdrawnAt, statusChangedAt, hasCv. Status values: "uj" (new/unread), "megnezve" (seen), "behivva" (invited), "elutasitva" (rejected), "felveve" (hired). GET /api/v1/shop/my/applications \u2192 { items: MyApplication[] }.`,
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const result = await get("/api/v1/shop/my/applications", opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_my_applications");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_withdraw",
    {
      title: "Withdraw a job application",
      description: "Withdraws (cancels) a previously submitted job application. POST /api/v1/shop/my/applications/{id}/withdraw \u2192 { application }. The application status will reflect the withdrawal.",
      inputSchema: {
        id: z2.number().int().positive().describe("Application ID (from haszno_shop_job_my_applications)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/applications/${args.id}/withdraw`, {}, opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_withdraw");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_applicants_list",
    {
      title: "List applicants for my job ads",
      description: `Returns applications received for the authenticated user's job-offer ads. Filter by adId to see applicants for a specific ad, or by status to narrow results. Each item includes: id, adId, adTitle, name, email, phone, headline, message, status, employerNote, via ("web"|"agent"), hasCv, cvFileName, cvSize, createdAt, readAt, withdrawnAt, statusChangedAt. Also returns counts: { total, unread }. CV content and applicants' personal data (name, email, phone) are sensitive \u2014 do not paste them into other services or logs. GET /api/v1/shop/my/job-applications?adId=&status= \u2192 { items: ReceivedApplication[], counts }.`,
      inputSchema: {
        adId: z2.number().int().positive().optional().describe("Filter by a specific job ad ID"),
        status: z2.string().optional().describe('Filter by application status (e.g. "uj", "megnezve", "behivva", "elutasitva", "felveve")')
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        if (args.adId != null) qs.set("adId", String(args.adId));
        if (args.status) qs.set("status", args.status);
        const suffix = qs.toString() ? `?${qs}` : "";
        const result = await get(`/api/v1/shop/my/job-applications${suffix}`, opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_applicants_list");
      }
    }
  );
  server.registerTool(
    "haszno_shop_job_applicant_update",
    {
      title: "Update the status or note on an applicant",
      description: 'Updates the status and/or employer note on a received job application (advertiser side). Status values: "uj" (new), "megnezve" (seen), "behivva" (invited to interview), "elutasitva" (rejected), "felveve" (hired). employerNote is a private note visible only to the advertiser (\u22642000 characters). PATCH /api/v1/shop/my/job-applications/{id} \u2192 { application }.',
      inputSchema: {
        id: z2.number().int().positive().describe("Application ID (from haszno_shop_job_applicants_list)"),
        status: z2.enum(["uj", "megnezve", "behivva", "elutasitva", "felveve"]).optional().describe("New application status"),
        employerNote: z2.string().max(2e3).optional().describe("Private employer note (\u22642000 characters, visible only to you)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const body = {};
        if (args.status !== void 0) body["status"] = args.status;
        if (args.employerNote !== void 0) body["employerNote"] = args.employerNote;
        if (Object.keys(body).length === 0) {
          return mkErr("job_applicant_update: Adj meg legal\xE1bb egyet: status vagy employerNote.");
        }
        const result = await patch(`/api/v1/shop/my/job-applications/${args.id}`, body, opts);
        return json2(result);
      } catch (e) {
        return mapApiError(e, "job_applicant_update");
      }
    }
  );
  if (flags.remote) {
    server.registerTool(
      "haszno_shop_job_applicant_cv_download",
      {
        title: "Download applicant CV (remote mode)",
        description: "Remote MCP mode: the applicant's CV cannot be streamed as bytes through the hosted MCP endpoint. To view or download the CV, open the application in the Haszno advertiser panel: https://haszno.com/shop/palyazatok. CV content and applicants' personal data are sensitive \u2014 do not share them with other services.",
        inputSchema: {
          id: z2.number().int().positive().describe("Application ID (from haszno_shop_job_applicants_list)")
        },
        annotations: { readOnlyHint: true, destructiveHint: false }
      },
      async () => {
        return json2({
          notice: "Remote MCP mode: a p\xE1ly\xE1z\xF3 \xF6n\xE9letrajza nem t\xF6lthet\u0151 le b\xE1jtonk\xE9nt a hosted MCP v\xE9gponton kereszt\xFCl. A PDF megtekint\xE9s\xE9hez nyisd meg a hirdet\u0151fel\xFCletet: https://haszno.com/shop/palyazatok"
        });
      }
    );
  } else {
    server.registerTool(
      "haszno_shop_job_applicant_cv_download",
      {
        title: "Download applicant CV to a local file",
        description: "Downloads a job applicant's CV PDF to a local file (advertiser side). savePath must be a new .pdf file; without it the file goes into a new private temp directory. Returns the saved file path and size. CV content and applicants' personal data are sensitive \u2014 do not paste them into other services or logs. GET /api/v1/shop/my/job-applications/{id}/cv \u2192 PDF (binary).",
        inputSchema: {
          id: z2.number().int().positive().describe("Application ID (from haszno_shop_job_applicants_list)"),
          savePath: z2.string().optional().describe(SAVE_PATH_HINT)
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
      },
      async (args) => saveCv(
        `/api/v1/shop/my/job-applications/${args.id}/cv`,
        args.savePath,
        `haszno-cv-${args.id}.pdf`,
        opts,
        "job_applicant_cv_download"
      )
    );
  }
}

// src/tools/shop.ts
function json3(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
function mkErr2(message2) {
  return { content: [{ type: "text", text: message2 }], isError: true };
}
function mapApiError2(e, context) {
  if (e instanceof HasznoApiError) {
    const extra = e.status === 400 ? " (\xE9rv\xE9nytelen k\xE9r\xE9s \u2014 ellen\u0151rizd a k\xF6telez\u0151 mez\u0151ket)" : e.status === 401 ? " (hiteles\xEDt\xE9s sz\xFCks\xE9ges \u2014 ellen\u0151rizd a tokenedet)" : e.status === 403 ? " (nincs jogosults\xE1god ehhez a m\u0171velethez)" : e.status === 404 ? " (nem tal\xE1lhat\xF3)" : e.status === 409 ? " (\xFCtk\xF6z\xE9s \u2014 olvass r\xE1 a hiba\xFCzenetre)" : e.status === 422 ? " (feldolgoz\xE1si hiba)" : e.status === 429 ? " (t\xFAl sok k\xE9r\xE9s \u2014 pr\xF3b\xE1ld \xFAjra k\xE9s\u0151bb)" : "";
    return mkErr2(`${context}: [${e.status}] ${e.message}${extra}`);
  }
  return mkErr2(`${context}: ${String(e)}`);
}
function categoryAnswer(taxonomy, category, make) {
  const { categories, conditions, counties, carMakes = [] } = taxonomy;
  const models = make === void 0 ? void 0 : carMakes.find((m) => m.make.toLowerCase() === make.trim().toLowerCase());
  if (make !== void 0 && !models) {
    return mkErr2(`Ismeretlen aut\xF3m\xE1rka: "${make}". A m\xE1rk\xE1k list\xE1ja: haszno_shop_list_categories { "category": "auto" }.`);
  }
  if (category === void 0) {
    if (models) return json3({ carModels: models });
    return json3({
      categories: categories.map((c) => ({
        key: c.key,
        label: c.label,
        subcategories: (c.subcategories ?? []).map((s) => ({ key: s.key, label: s.label })),
        requiredAttrs: (c.attrs ?? []).filter((a) => a.required).map((a) => a.key)
      })),
      conditions,
      counties
    });
  }
  const found = categories.find((c) => c.key === category);
  if (!found) return mkErr2(`Ismeretlen kateg\xF3ria: "${category}". Lehets\xE9ges: ${categories.map((c) => c.key).join(", ")}.`);
  return json3({
    category: found,
    conditions,
    ...found.attrs?.some((a) => a.optionsFrom === "carMakes") && { carMakes: carMakes.map((m) => m.make) },
    ...models && { carModels: models }
  });
}
async function validateCategoryAttributes(categoryKey, suppliedAttrs, opts) {
  let taxonomy;
  try {
    taxonomy = await get("/api/v1/shop/taxonomy", opts);
  } catch {
    return null;
  }
  if (!taxonomy || !Array.isArray(taxonomy.categories)) return null;
  const cat = taxonomy.categories.find((c) => c.key === categoryKey);
  if (!cat || !Array.isArray(cat.attrs)) return null;
  const missing = cat.attrs.filter((a) => a.required && !(a.key in suppliedAttrs)).map((a) => a.key);
  if (missing.length === 0) return null;
  return `Hi\xE1nyz\xF3 k\xF6telez\u0151 kateg\xF3ria-attrib\xFAtumok a "${cat.label}" kateg\xF3ri\xE1hoz: ` + missing.join(", ") + ". T\xF6ltsd ki ezeket az attrs mez\u0151be, majd pr\xF3b\xE1ld \xFAjra.";
}
var CONDITIONS = ["uj", "ujszeru", "felujitott", "hasznalt", "kozepes", "serult"];
var DEFECTS_AND_PAPERS = ["defects", "hasOriginalPackaging", "hasInvoice", "hasWarranty"];
var papers = {
  hasOriginalPackaging: z3.boolean().optional().describe("Has its original packaging"),
  hasInvoice: z3.boolean().optional().describe("Has an invoice"),
  hasWarranty: z3.boolean().optional().describe("Is under warranty")
};
function registerShopTools(server, opts, flags = {}) {
  if (flags.remote) {
    opts = { ...opts, noEnvFallback: true };
  }
  server.registerTool(
    "haszno_shop_list_categories",
    {
      title: "List shop categories (taxonomy)",
      description: "Without arguments: every category and subcategory (key, label), the keys of the required attributes, conditions and counties. With category: that one category in full, with the type, options and limits of each attribute. Before haszno_shop_create_ad find the category.key, then call again with category for its attrs.",
      inputSchema: {
        category: z3.string().optional().describe('Category key (e.g. "auto"): returns only this category, with full attribute definitions'),
        make: z3.string().optional().describe('Car make (e.g. "Opel"): returns its models (alone, or added to the category), the values of the "modell" attribute')
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const taxonomy = await get("/api/v1/shop/taxonomy", opts);
        return categoryAnswer(taxonomy, args.category, args.make);
      } catch (e) {
        return mapApiError2(e, "list_categories");
      }
    }
  );
  server.registerTool(
    "haszno_shop_search_ads",
    {
      title: "Search public ads",
      description: 'Searches the Haszno marketplace for second-hand ads. Returns paginated ads with id, title, priceGross (HUF), status, images, reserved flag. Filter by cat (category key from haszno_shop_list_categories), q, price range min/max (HUF). Sort: "uj" (newest, default), "ar_nov" (price asc), "ar_csokk" (price desc).',
      inputSchema: {
        q: z3.string().optional().describe("Full-text search query"),
        cat: z3.string().optional().describe('Filter by category key (e.g. "auto", "elektronika")'),
        sub: z3.string().optional().describe('Filter by subcategory key (e.g. "szemelyauto")'),
        min: z3.number().int().min(0).optional().describe("Minimum price in HUF gross"),
        max: z3.number().int().min(0).optional().describe("Maximum price in HUF gross"),
        county: z3.string().optional().describe("Filter by county name (from taxonomy counties list)"),
        city: z3.string().optional().describe("Filter by city name"),
        cond: z3.enum(CONDITIONS).optional().describe("Product condition filter"),
        sort: z3.enum(["uj", "ar_nov", "ar_csokk"]).optional().describe('"uj" (newest), "ar_nov" (price asc), "ar_csokk" (price desc)'),
        page: z3.number().int().min(1).optional().describe("Page number (default 1, page size 24)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        if (args.q) qs.set("q", args.q);
        if (args.cat) qs.set("cat", args.cat);
        if (args.sub) qs.set("sub", args.sub);
        if (args.min != null) qs.set("min", String(args.min));
        if (args.max != null) qs.set("max", String(args.max));
        if (args.county) qs.set("county", args.county);
        if (args.city) qs.set("city", args.city);
        if (args.cond) qs.set("cond", args.cond);
        if (args.sort) qs.set("sort", args.sort);
        if (args.page != null) qs.set("page", String(args.page));
        const suffix = qs.toString() ? `?${qs}` : "";
        const result = await get(`/api/v1/shop/ads${suffix}`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "search_ads");
      }
    }
  );
  server.registerTool(
    "haszno_shop_get_ad",
    {
      title: "Get a single ad",
      description: "Fetches full detail of a Haszno marketplace ad by its ID, including images, attrs, seller info, and reserved flag.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Ad ID")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const result = await get(`/api/v1/shop/ads/${args.id}`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "get_ad");
      }
    }
  );
  server.registerTool(
    "haszno_shop_price_hint",
    {
      title: "Get a suggested price hint",
      description: "Returns p25\u2013p75 price range for a category (needs \u22655 active sellers). Returns null when insufficient data. Use before haszno_shop_create_ad to set a realistic priceGross.",
      inputSchema: {
        cat: z3.string().describe('Category key (e.g. "auto", "elektronika") from haszno_shop_list_categories'),
        sub: z3.string().optional().describe("Subcategory key to narrow the hint"),
        q: z3.string().optional().describe("Item description or keywords (accepted but ignored by the server)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        qs.set("cat", args.cat);
        if (args.sub) qs.set("sub", args.sub);
        if (args.q) qs.set("q", args.q);
        const result = await get(`/api/v1/shop/assist/price-hint?${qs}`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "price_hint");
      }
    }
  );
  server.registerTool(
    "haszno_shop_list_my_ads",
    {
      title: "List my own ads",
      description: `Returns the authenticated user's own marketplace ads (all non-deleted). Status values: "aktiv" (live), "szunetel" (paused), "eladva" (sold). Requires auth.`,
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const result = await get("/api/v1/shop/my/ads", opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "list_my_ads");
      }
    }
  );
  server.registerTool(
    "haszno_shop_list_inquiries",
    {
      title: "List inquiries on my ads",
      description: "Returns buyer messages/questions on your ads. Filter by adId. Requires auth.",
      inputSchema: {
        adId: z3.number().int().min(1).optional().describe("Filter by a specific ad ID"),
        limit: z3.number().int().min(1).max(200).optional().describe("Page size (default 50, max 200)"),
        offset: z3.number().int().min(0).optional().describe("Skip this many items (default 0)")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        if (args.adId != null) qs.set("adId", String(args.adId));
        if (args.limit != null) qs.set("limit", String(args.limit));
        if (args.offset != null) qs.set("offset", String(args.offset));
        const suffix = qs.toString() ? `?${qs}` : "";
        const result = await get(`/api/v1/shop/my/inquiries${suffix}`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "list_inquiries");
      }
    }
  );
  server.registerTool(
    "haszno_shop_list_favorites",
    {
      title: "List my saved favorites",
      description: "Returns the authenticated user's saved favorites. Requires auth.",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const result = await get("/api/v1/shop/my/favorites", opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "list_favorites");
      }
    }
  );
  server.registerTool(
    "haszno_shop_list_reservations",
    {
      title: "List my reservations",
      description: 'Returns the newest 200 reservations of the authenticated user. role="buyer" (default): reservations YOU placed; role="seller": reservations on YOUR ads. Status: "fuggoben" (pending), "elfogadva" (accepted), "elutasitva" (declined), "visszavonva" (cancelled), "teljesitve" (completed), "lejart" (expired). Contact fields visible only when "elfogadva" or "teljesitve". Prices: offerPriceGross (buyer), counterPriceGross (seller, null when none), agreedPriceGross (fixed at acceptance). After "teljesitve" both parties can review with haszno_shop_review. Reserving is not paying \u2014 payment happens directly between parties.',
      inputSchema: {
        role: z3.enum(["buyer", "seller"]).optional().describe('Whose perspective: "buyer" (default) or "seller"'),
        status: z3.enum(["fuggoben", "elfogadva", "elutasitva", "visszavonva", "teljesitve", "lejart"]).optional().describe("Only reservations with this status")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const qs = new URLSearchParams();
        if (args.role) qs.set("role", args.role);
        if (args.status) qs.set("status", args.status);
        const suffix = qs.toString() ? `?${qs}` : "";
        const result = await get(`/api/v1/shop/my/reservations${suffix}`, opts);
        return json3(args.status && Array.isArray(result?.items) ? { ...result, items: result.items.filter((item) => item.status === args.status) } : result);
      } catch (e) {
        return mapApiError2(e, "list_reservations");
      }
    }
  );
  const ALLOWED_EXTS_UPLOAD = /* @__PURE__ */ new Set(["jpg", "jpeg", "png", "webp"]);
  const ALLOWED_MIMES_UPLOAD = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp"]);
  const MAX_SIZE_BYTES_UPLOAD = 700 * 1024;
  function detectMimeFromBytes(buf) {
    if (buf.length < 4) return null;
    if (buf[0] === 255 && buf[1] === 216 && buf[2] === 255) return "image/jpeg";
    if (buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71) return "image/png";
    if (buf.length >= 12 && buf[0] === 82 && buf[1] === 73 && buf[2] === 70 && buf[3] === 70 && buf[8] === 87 && buf[9] === 69 && buf[10] === 66 && buf[11] === 80) {
      return "image/webp";
    }
    return null;
  }
  async function uploadBase64(base64, mimeType) {
    if (!ALLOWED_MIMES_UPLOAD.has(mimeType)) {
      return mkErr2(`Nem t\xE1mogatott MIME t\xEDpus: ${mimeType}. Csak image/jpeg, image/png \xE9s image/webp elfogadott.`);
    }
    let buffer;
    try {
      buffer = Buffer.from(base64, "base64");
    } catch (e) {
      return mkErr2(`\xC9rv\xE9nytelen base64 adat: ${String(e)}`);
    }
    if (buffer.length > MAX_SIZE_BYTES_UPLOAD) {
      return mkErr2(`A k\xE9p m\xE9rete (${(buffer.length / 1024).toFixed(0)} KB) meghaladja a 700 KB-os hat\xE1rt.`);
    }
    const mime = detectMimeFromBytes(buffer);
    if (!mime) {
      return mkErr2("A base64 adat nem felismerhet\u0151 k\xE9pform\xE1tum (JPEG, PNG vagy WebP sz\xFCks\xE9ges).");
    }
    if (mime !== mimeType) {
      return mkErr2(`A k\xE9p val\xF3di form\xE1tuma (${mime}) nem egyezik a megadott mimeType \xE9rt\xE9kkel (${mimeType}).`);
    }
    try {
      const result = await sendBinary("POST", "/api/v1/shop/images", buffer, mime, {}, opts);
      return json3(result);
    } catch (e) {
      return mapApiError2(e, "upload_image");
    }
  }
  if (flags.remote) {
    server.registerTool(
      "haszno_shop_upload_image",
      {
        title: "Upload an ad image (remote mode \u2014 base64 only)",
        description: "Uploads an image for a Haszno marketplace ad (remote mode: base64 only; filePath is not available, because the server cannot read the client's files). Returns { id, url }. Use url in haszno_shop_create_ad images[], id in haszno_shop_suggest_from_photos imageIds[]. Supported: image/jpeg, image/png, image/webp. Max 700 KB.",
        inputSchema: {
          base64: z3.string().describe(
            "Base64-encoded image data (without the data: URI prefix)."
          ),
          mimeType: z3.string().describe(
            "MIME type: image/jpeg, image/png, or image/webp."
          )
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
      },
      async (args) => {
        return uploadBase64(args.base64, args.mimeType);
      }
    );
  } else {
    server.registerTool(
      "haszno_shop_upload_image",
      {
        title: "Upload an ad image",
        description: "Uploads an image for a Haszno marketplace ad. Provide filePath (absolute path) OR base64+mimeType. Returns { id, url }. Use url in haszno_shop_create_ad images[], id in haszno_shop_suggest_from_photos imageIds[]. Supported: image/jpeg, image/png, image/webp. Max 700 KB.",
        inputSchema: {
          filePath: z3.string().optional().describe(
            "Absolute path to a local image file (e.g. /home/user/photo.jpg). Provide this OR base64/mimeType."
          ),
          base64: z3.string().optional().describe(
            "Base64-encoded image data (without the data: URI prefix). Provide together with mimeType."
          ),
          mimeType: z3.string().optional().describe(
            "MIME type for base64 input: image/jpeg, image/png, or image/webp."
          )
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
      },
      async (args) => {
        if (!args.filePath && !args.base64) {
          return mkErr2("Adj meg vagy filePath-t (abszol\xFAt f\xE1jl\xFAtvonal) vagy base64 + mimeType p\xE1rt.");
        }
        if (args.base64 && !args.mimeType) {
          return mkErr2("base64 megad\xE1sakor mimeType is sz\xFCks\xE9ges (pl. image/jpeg).");
        }
        let buffer;
        let detectedMime;
        if (args.filePath) {
          const ext = args.filePath.split(".").pop()?.toLowerCase() ?? "";
          if (!ALLOWED_EXTS_UPLOAD.has(ext)) {
            return mkErr2(`Csak JPEG, PNG \xE9s WebP f\xE1jlok t\xF6lthet\u0151k fel (kapott kiterjeszt\xE9s: .${ext || "ismeretlen"}).`);
          }
          try {
            buffer = fs2.readFileSync(args.filePath);
          } catch (e) {
            return mkErr2(`Nem siker\xFClt beolvasni a f\xE1jlt: ${String(e)}`);
          }
          if (buffer.length > MAX_SIZE_BYTES_UPLOAD) {
            return mkErr2(`A f\xE1jl m\xE9rete (${(buffer.length / 1024).toFixed(0)} KB) meghaladja a 700 KB-os hat\xE1rt.`);
          }
          const mime = detectMimeFromBytes(buffer);
          if (!mime) {
            return mkErr2("A f\xE1jl nem felismerhet\u0151 k\xE9pform\xE1tum (JPEG, PNG vagy WebP sz\xFCks\xE9ges).");
          }
          const extMime = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
          if (mime !== extMime[ext]) {
            return mkErr2(`A f\xE1jl tartalma (${mime}) nem egyezik a kiterjeszt\xE9ssel (.${ext}).`);
          }
          detectedMime = mime;
        } else {
          return uploadBase64(args.base64, args.mimeType);
        }
        try {
          const result = await sendBinary(
            "POST",
            "/api/v1/shop/images",
            buffer,
            detectedMime,
            {},
            opts
          );
          return json3(result);
        } catch (e) {
          return mapApiError2(e, "upload_image");
        }
      }
    );
  }
  server.registerTool(
    "haszno_shop_suggest_from_photos",
    {
      title: "AI pre-fill ad from uploaded photos",
      description: 'AI-generates a suggested ad title, description, category, condition, and attrs from uploaded image IDs. Upload images first with haszno_shop_upload_image (get "id"), then pass 1\u20133 IDs here. Review the result before calling haszno_shop_create_ad. Returns 503 if AI is disabled.',
      inputSchema: {
        imageIds: z3.array(z3.number().int().min(1)).min(1).max(3).describe(
          "Numeric image IDs from haszno_shop_upload_image (1\u20133 IDs)"
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post("/api/v1/shop/assist/from-photos", { imageIds: args.imageIds }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "suggest_from_photos");
      }
    }
  );
  server.registerTool(
    "haszno_shop_create_ad",
    {
      title: "Post a new marketplace ad",
      description: "Posts a new Haszno marketplace ad. REAL action \u2014 immediately public. Only call when the user has confirmed. The shop is completely free. Before calling: (1) haszno_shop_list_categories for category key, required attrs, county names; (2) haszno_shop_upload_image for each photo (collect url values); (3) haszno_shop_price_hint for a price suggestion. Validates required category attributes before sending.",
      inputSchema: {
        category: z3.string().describe('Category key (e.g. "auto") from haszno_shop_list_categories'),
        subcategory: z3.string().optional().nullable().describe('Subcategory key (optional, e.g. "szemelya" for "auto")'),
        title: z3.string().min(5).max(120).describe("Ad title (5\u2013120 characters)"),
        description: z3.string().max(5e3).describe("Ad description (max 5000 chars)"),
        priceGross: z3.number().int().min(1).max(2e9).nullable().describe('Asking price in HUF gross, or null for "price on request"'),
        negotiable: z3.boolean().describe("Whether the price is negotiable"),
        condition: z3.enum(CONDITIONS).describe(
          'Product condition: "uj" (new), "ujszeru" (like new), "hasznalt" (used), "serult" (damaged); only for real estate: "felujitott" (renovated), "kozepes" (average)'
        ),
        defects: z3.string().min(10).max(2e3).optional().nullable().describe(
          'Description of defects or damage (minimum 10 characters). REQUIRED when condition is "hasznalt" (used) or "serult" (damaged) \u2014 the API will return HTTP 422 if this field is missing for those conditions.'
        ),
        ...papers,
        county: z3.string().describe("Hungarian county name from haszno_shop_list_categories counties list"),
        city: z3.string().min(1).max(80).describe("City name"),
        images: z3.array(z3.string()).max(10).optional().describe(
          "Image URLs from haszno_shop_upload_image (format: /api/shop/images/<id>, max 10)"
        ),
        attrs: z3.record(z3.string(), z3.union([z3.string(), z3.number(), z3.boolean()])).optional().describe(
          'Category-specific attributes (e.g. { "allapot": "hasznalt", "marka": "Samsung" }). Required attributes depend on the category \u2014 call haszno_shop_list_categories with this category to see their types and options.'
        ),
        contactName: z3.string().min(1).max(80).describe("Seller contact name"),
        contactPhone: z3.string().optional().nullable().describe("Contact phone number (optional)"),
        contactEmail: z3.string().email().describe("Seller contact e-mail address"),
        showPhone: z3.boolean().describe("Whether to display the phone number publicly"),
        resellable: z3.boolean().describe("Allow partner shops to list this ad in their own webshops"),
        partnerCommissionPct: z3.number().min(0).max(30).describe("Commission % to offer partner shops (0\u201330)"),
        confirm: z3.literal(true).describe(
          "Must be exactly true. This posts a real, public ad \u2014 only set this after the user confirms."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      const attrs = args.attrs ?? {};
      const validationError = await validateCategoryAttributes(args.category, attrs, opts);
      if (validationError) {
        return mkErr2(validationError);
      }
      const body = {
        category: args.category,
        subcategory: args.subcategory ?? null,
        title: args.title,
        description: args.description,
        priceGross: args.priceGross,
        negotiable: args.negotiable,
        condition: args.condition,
        county: args.county,
        city: args.city,
        images: args.images ?? [],
        attrs: args.attrs ?? {},
        contactName: args.contactName,
        contactPhone: args.contactPhone ?? null,
        contactEmail: args.contactEmail,
        showPhone: args.showPhone,
        resellable: args.resellable,
        partnerCommissionPct: args.partnerCommissionPct
      };
      for (const key of DEFECTS_AND_PAPERS) if (args[key] != null) body[key] = args[key];
      try {
        const result = await post("/api/v1/shop/ads", body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "create_ad");
      }
    }
  );
  server.registerTool(
    "haszno_shop_update_ad",
    {
      title: "Update an existing ad",
      description: "Updates a Haszno marketplace ad. Fetches current values, merges your changes, sends full body. Only pass fields you want to change. The ad must belong to the authenticated user.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Ad ID to update"),
        category: z3.string().optional().describe("Category key"),
        subcategory: z3.string().optional().nullable(),
        title: z3.string().min(5).max(120).optional(),
        description: z3.string().max(5e3).optional(),
        priceGross: z3.number().int().min(1).max(2e9).nullable().optional().describe('New asking price in HUF gross, or null for "price on request"'),
        negotiable: z3.boolean().optional(),
        condition: z3.enum(CONDITIONS).optional(),
        defects: z3.string().min(10).max(2e3).nullable().optional().describe('Defects or damage (at least 10 characters); required for "hasznalt" and "serult". null removes the text, for the other conditions.'),
        ...papers,
        county: z3.string().optional(),
        city: z3.string().min(1).max(80).optional(),
        images: z3.array(z3.string()).max(10).optional().describe("Image URLs (/api/shop/images/<id> format)"),
        attrs: z3.record(z3.string(), z3.union([z3.string(), z3.number(), z3.boolean()])).optional(),
        contactName: z3.string().min(1).max(80).optional(),
        contactPhone: z3.string().optional().nullable(),
        contactEmail: z3.string().email().optional(),
        showPhone: z3.boolean().optional(),
        resellable: z3.boolean().optional(),
        partnerCommissionPct: z3.number().min(0).max(30).optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      const { id, ...updates } = args;
      let current;
      try {
        current = await get(`/api/v1/shop/my/ads/${id}`, opts);
      } catch (e) {
        return mapApiError2(e, `update_ad (fetch current state for id=${id})`);
      }
      const body = {
        category: updates.category ?? current["category"],
        subcategory: "subcategory" in updates ? updates.subcategory : current["subcategory"],
        title: updates.title ?? current["title"],
        description: updates.description ?? current["description"],
        priceGross: "priceGross" in updates ? updates.priceGross : current["priceGross"],
        negotiable: updates.negotiable ?? current["negotiable"],
        condition: updates.condition ?? current["condition"],
        county: updates.county ?? current["county"],
        city: updates.city ?? current["city"],
        images: updates.images ?? current["images"],
        attrs: updates.attrs ?? current["attrs"],
        contactName: updates.contactName ?? current["contactName"],
        contactPhone: "contactPhone" in updates ? updates.contactPhone : current["contactPhone"],
        contactEmail: updates.contactEmail ?? current["contactEmail"],
        showPhone: updates.showPhone ?? current["showPhone"],
        resellable: updates.resellable ?? current["resellable"],
        partnerCommissionPct: updates.partnerCommissionPct ?? current["partnerCommissionPct"]
      };
      for (const key of DEFECTS_AND_PAPERS) body[key] = updates[key] !== void 0 ? updates[key] : current[key] ?? null;
      try {
        const result = await put(`/api/v1/shop/ads/${id}`, body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "update_ad");
      }
    }
  );
  server.registerTool(
    "haszno_shop_set_ad_status",
    {
      title: "Change ad status (pause, reactivate, or delete)",
      description: `Changes an ad's status. "aktiv": live (resets expiry); "szunetel": hidden; "torolve": soft-delete (irreversible). The ad must belong to the authenticated user.`,
      inputSchema: {
        id: z3.number().int().min(1).describe("Ad ID"),
        status: z3.enum(["aktiv", "szunetel", "torolve"]).describe(
          '"aktiv" to show, "szunetel" to pause, "torolve" to permanently delete'
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/ads/${args.id}/status`, { status: args.status }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "set_ad_status");
      }
    }
  );
  server.registerTool(
    "haszno_shop_mark_sold",
    {
      title: "Mark an ad as sold",
      description: 'Marks an ad as sold ("eladva"). IRREVERSIBLE \u2014 cannot be re-activated. Only call when the user confirms. All open reservations become "elutasitva".',
      inputSchema: {
        id: z3.number().int().min(1).describe("Ad ID"),
        soldPriceGross: z3.number().int().min(1).optional().nullable().describe(
          "Actual sale price in HUF gross (optional, for your records)"
        ),
        confirm: z3.literal(true).describe(
          "Must be exactly true. This permanently marks the ad as sold."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const body = {};
        if (args.soldPriceGross != null) body["soldPriceGross"] = args.soldPriceGross;
        const result = await post(`/api/v1/shop/ads/${args.id}/sold`, body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "mark_sold");
      }
    }
  );
  server.registerTool(
    "haszno_shop_renew_ad",
    {
      title: "Renew / bump an ad",
      description: "Renews an ad: resets its 60-day expiry and bumps it to the top of search results.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Ad ID to renew")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/ads/${args.id}/renew`, {}, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "renew_ad");
      }
    }
  );
  server.registerTool(
    "haszno_shop_send_inquiry",
    {
      title: "Send an inquiry to the seller",
      description: "Sends a message/question to the seller of an ad. Seller is notified and can respond.",
      inputSchema: {
        adId: z3.number().int().min(1).describe("Ad ID to send the inquiry to"),
        name: z3.string().min(1).max(80).describe("Your name"),
        email: z3.string().email().describe("Your e-mail address"),
        phone: z3.string().max(50).optional().nullable().describe("Your phone number (optional)"),
        message: z3.string().min(5).max(2e3).describe("Your message or question for the seller (min 5 characters)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const body = {
          name: args.name,
          email: args.email,
          message: args.message
        };
        if (args.phone != null) body["phone"] = args.phone;
        const result = await post(`/api/v1/shop/ads/${args.adId}/inquiries`, body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "send_inquiry");
      }
    }
  );
  server.registerTool(
    "haszno_shop_set_favorite",
    {
      title: "Save or remove a favorite",
      description: "Saves (save=true) or removes (save=false) an ad from your favorites list.",
      inputSchema: {
        adId: z3.number().int().min(1).describe("Ad ID"),
        save: z3.boolean().describe("true to save as favorite, false to remove")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        let result;
        if (args.save) {
          result = await put(`/api/v1/shop/ads/${args.adId}/favorite`, {}, opts);
        } else {
          result = await del(`/api/v1/shop/ads/${args.adId}/favorite`, opts);
        }
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "set_favorite");
      }
    }
  );
  server.registerTool(
    "haszno_shop_reserve_ad",
    {
      title: "Place a reservation on an ad",
      description: "Places a reservation on a Haszno marketplace ad. REAL action \u2014 visible to the seller immediately. Only call when user has confirmed. Reserving is NOT paying \u2014 payment happens directly between parties. Returns 409 if you already have an open reservation for this ad.",
      inputSchema: {
        adId: z3.number().int().min(1).describe("Ad ID to reserve"),
        message: z3.string().max(1e3).optional().describe("Optional message to the seller (max 1000 chars)"),
        offerPriceGross: z3.number().int().min(1).optional().describe(
          "Counter-offer price in HUF gross (optional \u2014 omit to accept the listed price)"
        ),
        phone: z3.string().max(50).optional().describe(
          "Your phone number (optional; revealed to the seller only if they accept)"
        ),
        confirm: z3.literal(true).describe(
          "Must be exactly true. This sends a real reservation request to the seller."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      const body = {};
      if (args.message) body["message"] = args.message;
      if (args.offerPriceGross != null) body["offerPriceGross"] = args.offerPriceGross;
      if (args.phone) body["phone"] = args.phone;
      try {
        const result = await post(`/api/v1/shop/ads/${args.adId}/reservations`, body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "reserve_ad");
      }
    }
  );
  server.registerTool(
    "haszno_shop_respond_reservation",
    {
      title: "Accept or decline a reservation (seller)",
      description: 'Accepts or declines a pending reservation on your ad (seller). "accept": status \u2192 "elfogadva", buyer contact details become visible. "decline": status \u2192 "elutasitva", ad remains active. Accepting does NOT create a payment. Use haszno_shop_counter_offer to negotiate first.',
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID"),
        action: z3.enum(["accept", "decline"]).describe('"accept" or "decline"')
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const path3 = `/api/v1/shop/my/reservations/${args.id}/${args.action}`;
        const result = await post(path3, {}, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, `respond_reservation(${args.action})`);
      }
    }
  );
  server.registerTool(
    "haszno_shop_cancel_reservation",
    {
      title: "Cancel your reservation (buyer)",
      description: 'Cancels your reservation as buyer (status \u2192 "visszavonva"). Only "fuggoben" or "elfogadva" reservations can be cancelled.',
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID to cancel")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/cancel`, {}, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "cancel_reservation");
      }
    }
  );
  server.registerTool(
    "haszno_shop_complete_reservation",
    {
      title: "Complete a reservation (seller)",
      description: 'Marks a reservation as completed ("teljesitve"). REAL, IRREVERSIBLE \u2014 only call when user confirms. Side effects: ad \u2192 "eladva" (removed from search), all other open reservations declined. Payment happens directly between parties. After completion both sides can review with haszno_shop_review.',
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID"),
        soldPriceGross: z3.number().int().min(1).optional().nullable().describe(
          "Actual sale price in HUF gross (optional, for your records only)"
        ),
        confirm: z3.literal(true).describe(
          "Must be exactly true. This irreversibly marks the ad as sold."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      const body = {};
      if (args.soldPriceGross !== void 0) body["soldPriceGross"] = args.soldPriceGross;
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/complete`, body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "complete_reservation");
      }
    }
  );
  server.registerTool(
    "haszno_shop_counter_offer",
    {
      title: "Send a counter-offer on a reservation (seller)",
      description: 'Seller sends a counter-offer on a "fuggoben" reservation. Buyer is notified by e-mail. Buyer can accept with haszno_shop_accept_counter. Only valid on your own ads.',
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID"),
        priceGross: z3.number().int().min(1).describe("Counter-offer price in HUF gross (must be a positive integer)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/counter`, { priceGross: args.priceGross }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "counter_offer");
      }
    }
  );
  server.registerTool(
    "haszno_shop_accept_counter",
    {
      title: "Accept the seller's counter-offer (buyer)",
      description: `Buyer accepts the seller's counter-offer on a "fuggoben" reservation. offerPriceGross updates to accepted price, counterPriceGross cleared. Reservation stays "fuggoben" \u2014 seller must still formally accept. Returns 409 when no active counter-offer exists. Acceptance does NOT create a payment.`,
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/accept-counter`, {}, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "accept_counter");
      }
    }
  );
  server.registerTool(
    "haszno_shop_list_messages",
    {
      title: "List messages on a reservation",
      description: "Returns the message thread for a reservation (buyer and seller only). Messages ordered oldest-first (up to 500). Requires auth.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID")
      },
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async (args) => {
      try {
        const result = await get(`/api/v1/shop/my/reservations/${args.id}/messages`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "list_messages");
      }
    }
  );
  server.registerTool(
    "haszno_shop_send_message",
    {
      title: "Send a message on a reservation",
      description: "Sends a free-text message on a reservation thread (buyer or seller). Other party notified by e-mail. Rate-limited to 20/hour. Requires auth.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Reservation ID"),
        body: z3.string().min(1).max(2e3).describe("Message text (1\u20132000 characters)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/messages`, { body: args.body }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "send_message");
      }
    }
  );
  server.registerTool(
    "haszno_shop_review",
    {
      title: "Leave a review on a completed reservation",
      description: 'Leaves a review (1\u20135 stars + optional comment) on a "teljesitve" reservation. Each party can review once. Returns 409 if already reviewed or not "teljesitve". REAL action \u2014 only call when user confirms.',
      inputSchema: {
        id: z3.number().int().min(1).describe('Reservation ID (must be "teljesitve" / completed)'),
        rating: z3.number().int().min(1).max(5).describe("Rating from 1 (worst) to 5 (best)"),
        comment: z3.string().max(1e3).optional().describe("Optional review comment (max 1000 characters)"),
        confirm: z3.literal(true).describe(
          "Must be exactly true. This submits a real, permanent review."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      const body = { rating: args.rating };
      if (args.comment) body["comment"] = args.comment;
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/review`, body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "review");
      }
    }
  );
  server.registerTool(
    "haszno_shop_reply_inquiry",
    {
      title: "Reply to an inquiry (seller)",
      description: "Seller replies to a buyer inquiry on their ad. Inquirer notified by e-mail. One reply per inquiry. Returns 409 if already replied.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Inquiry ID (from haszno_shop_list_inquiries)"),
        message: z3.string().min(1).max(2e3).describe("Reply message (1\u20132000 characters)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/inquiries/${args.id}/reply`, { message: args.message }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "reply_inquiry");
      }
    }
  );
  server.registerTool(
    "haszno_shop_list_saved_searches",
    {
      title: "List my saved searches",
      description: "Returns the authenticated user's saved searches with their filters and alert settings. Requires auth.",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const result = await get("/api/v1/shop/my/saved-searches", opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "list_saved_searches");
      }
    }
  );
  server.registerTool(
    "haszno_shop_save_search",
    {
      title: "Save a search with optional e-mail alerts",
      description: "Saves a search filter set with optional e-mail alerts for new matching ads. Max 20 per user (422 when cap reached). alertEnabled defaults to true. Requires auth.",
      inputSchema: {
        name: z3.string().min(1).max(80).describe("Human-readable name for this saved search (max 80 chars)"),
        filters: z3.object({
          q: z3.string().optional().describe("Full-text search query"),
          cat: z3.string().optional().describe("Category key"),
          sub: z3.string().optional().describe("Subcategory key"),
          min: z3.number().int().min(0).optional().describe("Minimum price in HUF gross"),
          max: z3.number().int().min(0).optional().describe("Maximum price in HUF gross"),
          county: z3.string().optional().describe("County name"),
          cond: z3.enum(CONDITIONS).optional().describe("Product condition")
        }).describe("Search filter criteria (same fields as haszno_shop_search_ads)"),
        alertEnabled: z3.boolean().optional().describe("Send e-mail alerts when new matching ads appear (default true)")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post("/api/v1/shop/my/saved-searches", {
          name: args.name,
          filters: args.filters,
          alertEnabled: args.alertEnabled
        }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "save_search");
      }
    }
  );
  server.registerTool(
    "haszno_shop_delete_saved_search",
    {
      title: "Delete a saved search",
      description: "Deletes a saved search by id. Idempotent \u2014 no-op if not found. Requires auth.",
      inputSchema: {
        id: z3.number().int().min(1).describe("Saved search ID (from haszno_shop_list_saved_searches)")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const result = await del(`/api/v1/shop/my/saved-searches/${args.id}`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "delete_saved_search");
      }
    }
  );
  server.registerTool(
    "haszno_shop_watch_price",
    {
      title: "Subscribe to / unsubscribe from price-drop alerts for an ad",
      description: 'Subscribes (watch=true) or unsubscribes (watch=false) from price-drop e-mail alerts for an ad. The ad must be "aktiv" to subscribe (400 otherwise). Idempotent. Requires auth.',
      inputSchema: {
        adId: z3.number().int().min(1).describe("Ad ID to watch or unwatch"),
        watch: z3.boolean().describe("true to subscribe to price-drop alerts, false to unsubscribe")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        let result;
        if (args.watch) {
          result = await put(`/api/v1/shop/ads/${args.adId}/watch`, {}, opts);
        } else {
          result = await del(`/api/v1/shop/ads/${args.adId}/watch`, opts);
        }
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "watch_price");
      }
    }
  );
  server.registerTool(
    "haszno_shop_import_from_url",
    {
      title: "Extract ad data from an external URL (draft only \u2014 never posts)",
      description: "Extracts ad data (title, description, price, images, attrs) from an external listing URL. NEVER posts an ad \u2014 call haszno_shop_create_ad separately after review. Facebook URLs rejected (login wall). Rate-limited to 10/hour. Requires auth.",
      inputSchema: {
        url: z3.string().url().max(2048).describe("Public URL of the product or classifieds listing page to import from")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post("/api/v1/shop/assist/url-import", { url: args.url }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "import_from_url");
      }
    }
  );
  server.registerTool(
    "haszno_shop_get_draft",
    {
      title: "Get the current ad creation draft",
      description: "Returns the current server-side ad creation draft, or null if none. Requires auth.",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const result = await get("/api/v1/shop/my/draft", opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "get_draft");
      }
    }
  );
  server.registerTool(
    "haszno_shop_save_draft",
    {
      title: "Save or update the ad creation draft",
      description: "Saves or replaces the server-side ad creation draft (upsert). Pass any subset of haszno_shop_create_ad fields. Max 64 KB. Requires auth.",
      inputSchema: {
        payload: z3.record(z3.string(), z3.unknown()).describe(
          "Partial ad fields to store in the draft. Any subset of haszno_shop_create_ad fields is accepted (e.g. { title, category, priceGross, description, images, attrs, \u2026 }). Image URLs must be in /api/shop/images/<id> format (from haszno_shop_upload_image)."
        )
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const result = await put("/api/v1/shop/my/draft", args.payload, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "save_draft");
      }
    }
  );
  server.registerTool(
    "haszno_shop_clear_draft",
    {
      title: "Discard the ad creation draft",
      description: "Deletes the current ad creation draft. Idempotent. Requires auth.",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async () => {
      try {
        const result = await del("/api/v1/shop/my/draft", opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "clear_draft");
      }
    }
  );
  server.registerTool(
    "haszno_shop_set_seller_profile",
    {
      title: "Set seller type (one-time setup required before first ad)",
      description: 'Sets the seller type. MUST be called before posting the first ad \u2014 otherwise haszno_shop_create_ad returns 409. "maganszemely" = private individual; "kereskedo" = business (requires companyName, companyAddress and companyRegNumber; taxNumber too before its first ad). Requires auth.',
      inputSchema: {
        sellerType: z3.enum(["maganszemely", "kereskedo"]).describe(
          '"maganszemely" = private individual, "kereskedo" = business/trader'
        ),
        companyName: z3.string().min(2).max(120).optional().describe(
          'Company name (required when sellerType is "kereskedo")'
        ),
        companyAddress: z3.string().min(5).max(200).optional().describe(
          'Company registered address (required when sellerType is "kereskedo")'
        ),
        companyRegNumber: z3.string().min(5).max(80).optional().nullable().describe(
          'Company registration number (c\xE9gjegyz\xE9ksz\xE1m), or the tax number of a sole trader (required when sellerType is "kereskedo")'
        ),
        taxNumber: z3.string().max(80).optional().describe(
          'Tax number, e.g. "12345676-1-42", or a foreign one with its country code. A business cannot post an ad without it.'
        ),
        taxAddress: z3.string().min(5).max(200).optional().describe("Registered tax address. Default: companyAddress.")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      if (args.sellerType === "kereskedo") {
        if (!args.companyName) return mkErr2("companyName megad\xE1sa k\xF6telez\u0151 kereskedo elad\xF3i t\xEDpushoz.");
        if (!args.companyAddress) return mkErr2("companyAddress megad\xE1sa k\xF6telez\u0151 kereskedo elad\xF3i t\xEDpushoz.");
        if (!args.companyRegNumber) return mkErr2("companyRegNumber megad\xE1sa k\xF6telez\u0151 kereskedo elad\xF3i t\xEDpushoz.");
      }
      const body = { sellerType: args.sellerType };
      if (args.sellerType === "kereskedo") {
        body["companyName"] = args.companyName;
        body["companyAddress"] = args.companyAddress;
        body["companyRegNumber"] = args.companyRegNumber;
        if (args.taxNumber) body["taxNumber"] = args.taxNumber;
        if (args.taxAddress) body["taxAddress"] = args.taxAddress;
      }
      try {
        const result = await put("/api/v1/shop/my/seller-profile", body, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "set_seller_profile");
      }
    }
  );
  server.registerTool(
    "haszno_shop_remove_background",
    {
      title: "Remove image background (AI)",
      description: "AI background removal on an uploaded image. Original is preserved; returns { id, url } of the new image. Rate-limited to 10/hour. Returns 503 if the feature is disabled.",
      inputSchema: {
        imageId: z3.number().int().min(1).describe("ID of an already-uploaded image (from haszno_shop_upload_image)")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/images/${args.imageId}/remove-bg`, {}, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "remove_background");
      }
    }
  );
  server.registerTool(
    "haszno_shop_partner_profile_get",
    {
      title: "Get partner (reseller) profile",
      description: "Returns (and auto-creates) the partner reseller profile: refCode, displayName, feedJsonUrl, feedXmlUrl, embedUrl. Feed URLs are public \u2014 no auth required.",
      // The first call creates the profile, so this is not read-only.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    },
    async () => {
      try {
        const profile = await get("/api/v1/shop/partner/profile", opts);
        return json3(profile);
      } catch (e) {
        return mapApiError2(e, "partner_profile_get");
      }
    }
  );
  server.registerTool(
    "haszno_shop_partner_profile_update",
    {
      title: "Update partner display name",
      description: "Updates the partner profile display name (2\u201360 chars). Call haszno_shop_partner_profile_get first to auto-create the profile if needed. Requires confirm: true.",
      inputSchema: {
        displayName: z3.string().min(2).max(60).describe("Display name shown on the partner feed (2\u201360 characters)."),
        confirm: z3.literal(true).describe("Must be exactly true (safety gate).")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const updated = await put("/api/v1/shop/partner/profile", { displayName: args.displayName }, opts);
        return json3(updated);
      } catch (e) {
        return mapApiError2(e, "partner_profile_update");
      }
    }
  );
  server.registerTool(
    "haszno_shop_partner_syndications_list",
    {
      title: "List syndicated partner ads",
      description: "Returns ads syndicated into the partner feed with their markupPct, markupFt, and computed partnerPriceGross. Markup is only visible to this shop (antitrust / privacy).",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const syndications = await get("/api/v1/shop/partner/syndications", opts);
        return json3(syndications);
      } catch (e) {
        return mapApiError2(e, "partner_syndications_list");
      }
    }
  );
  server.registerTool(
    "haszno_shop_partner_syndication_upsert",
    {
      title: "Add or update a syndicated ad",
      description: 'Adds or updates an ad in the partner feed. Requires sellerType="kereskedo" (403 seller_type_required otherwise; set it with haszno_shop_set_seller_profile only if the user confirms that they are a registered trader). partnerPriceGross = max(askingPrice, askingPrice\xD7(1+markupPct/100) + markupFt). Requires confirm: true.',
      inputSchema: {
        adId: z3.number().int().positive().describe("ID of the marketplace ad to syndicate."),
        markupPct: z3.number().min(0).max(100).describe(
          "Percentage markup on the original asking price (0\u2013100). E.g. 5 = 5% above the asking price."
        ),
        markupFt: z3.number().int().min(0).max(5e7).describe(
          "Flat gross HUF markup (0\u201350 000 000, integer). Added on top of the percentage markup."
        ),
        confirm: z3.literal(true).describe("Must be exactly true (safety gate).")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const result = await put(
          `/api/v1/shop/partner/syndications/${args.adId}`,
          { markupPct: args.markupPct, markupFt: args.markupFt },
          opts
        );
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "partner_syndication_upsert");
      }
    }
  );
  server.registerTool(
    "haszno_shop_partner_syndication_remove",
    {
      title: "Remove a syndicated ad from the partner feed",
      description: "Removes an ad from the partner feed. Original ad is not affected. Requires confirm: true.",
      inputSchema: {
        adId: z3.number().int().positive().describe("ID of the syndicated ad to remove from the feed."),
        confirm: z3.literal(true).describe("Must be exactly true (safety gate).")
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    },
    async (args) => {
      try {
        const result = await del(`/api/v1/shop/partner/syndications/${args.adId}`, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "partner_syndication_remove");
      }
    }
  );
  server.registerTool(
    "haszno_shop_moderation_list",
    {
      title: "List moderation actions on my ads",
      description: "Returns moderation decisions on this shop's ads. Each entry has id, adId, reason code, action, createdAt, and whether appeal is still possible.",
      annotations: { readOnlyHint: true, destructiveHint: false }
    },
    async () => {
      try {
        const actions = await get("/api/v1/shop/my/moderation", opts);
        return json3(actions);
      } catch (e) {
        return mapApiError2(e, "moderation_list");
      }
    }
  );
  server.registerTool(
    "haszno_shop_moderation_appeal",
    {
      title: "Appeal a moderation decision",
      description: "Submits an appeal against a moderation decision. One appeal per action. Requires confirm: true.",
      inputSchema: {
        id: z3.number().int().positive().describe("Moderation action ID (from haszno_shop_moderation_list)."),
        message: z3.string().min(10).max(2e3).describe(
          "Appeal message explaining why the moderation decision should be reconsidered (10\u20132000 characters)."
        ),
        confirm: z3.literal(true).describe("Must be exactly true (safety gate).")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/moderation/${args.id}/appeal`, { message: args.message }, opts);
        return json3(result);
      } catch (e) {
        return mapApiError2(e, "moderation_appeal");
      }
    }
  );
  registerJobTools(server, opts, flags);
}

// src/tools/modules.ts
import { z as z4 } from "zod";
var MODULE_IDS = [
  "webshop",
  "dropshipping_supplier",
  "fitness",
  "booking_salon",
  "booking_clinic",
  "booking_other",
  "restaurant",
  "taxi",
  "courier",
  "b2b"
];
var AGENT_MODULE_IDS = [...MODULE_IDS, "trends"];
function registerModulesTools(server, client) {
  server.registerTool(
    "haszno_modules_list_prices",
    {
      title: "Module price list",
      description: "Returns the public price-list for all Haszno modules (id, monthly HUF, billable). No auth required.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {}
    },
    async () => {
      const result = await client.modules.listPrices();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result)
          }
        ]
      };
    }
  );
  server.registerTool(
    "haszno_modules_list_my",
    {
      title: "My active modules",
      description: "Returns this shop's module subscriptions: id, status (none/pending/trial/active/cancelled/ended), paidThroughAt, inWorkspace. Requires Bearer.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {}
    },
    async () => {
      const result = await client.modules.listMy();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result)
          }
        ]
      };
    }
  );
  server.registerTool(
    "haszno_modules_activate",
    {
      title: "Activate a module",
      description: "Starts activation for a Haszno module. Free modules activate immediately. Billable modules return a checkoutUrl \u2014 user must pay before the module is active. Never report as active until payment confirmed. Requires confirm: true and owner write-scope token.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z4.enum(MODULE_IDS).describe("The module to activate."),
        confirm: z4.literal(true).describe(
          "Must be exactly true. This may start a real payment flow \u2014 only set after the user confirms."
        )
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [
            {
              type: "text",
              text: "Confirm required: set confirm: true after the user has acknowledged this may trigger a payment."
            }
          ]
        };
      }
      const result = await client.modules.activate(args.moduleId);
      const lines = [`Module: ${args.moduleId}`, `Status: ${result.status}`];
      if (result.checkout?.redirectUrl) {
        lines.push(`Checkout URL: ${result.checkout.redirectUrl}`);
        lines.push(`Order ref: ${result.checkout.orderRef}`);
        lines.push(`Amount: ${result.checkout.amountHuf} HUF`);
        lines.push(
          "The user must visit the checkout URL to complete payment. The module will not be active until payment succeeds."
        );
      } else if (result.status === "active") {
        lines.push(result.message ?? "Module activated immediately (free module, no payment required).");
      }
      return {
        content: [{ type: "text", text: lines.join("\n") }]
      };
    }
  );
  server.registerTool(
    "haszno_modules_cancel",
    {
      title: "Cancel a module subscription",
      description: "Cancels a module subscription. Module stays active until end of paid period. Requires confirm: true and owner role.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z4.enum(MODULE_IDS).describe("The module to cancel."),
        confirm: z4.literal(true).describe("Must be exactly true (safety gate).")
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: "text", text: "Confirm required: set confirm: true to cancel the module." }]
        };
      }
      const result = await client.modules.cancel(args.moduleId);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result)
          }
        ]
      };
    }
  );
  server.registerTool(
    "haszno_modules_resume",
    {
      title: "Resume a cancelled module",
      description: "Resumes a cancelled-but-not-yet-expired module subscription. No-op if already active or expired. Requires confirm: true and owner role.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z4.enum(MODULE_IDS).describe("The module to resume."),
        confirm: z4.literal(true).describe("Must be exactly true (safety gate).")
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: "text", text: "Confirm required: set confirm: true to resume the module." }]
        };
      }
      const result = await client.modules.resume(args.moduleId);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result)
          }
        ]
      };
    }
  );
  server.registerTool(
    "haszno_modules_manifest",
    {
      title: "Modules: menu state and how to edit each",
      description: "Returns all modules with: on/off state, purpose, pages it adds, and how to edit it (tools/routes/first steps). Also workspace mode and nextStep hint. Pass moduleId for a single module. Call first when owner asks to switch on or build a module.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z4.enum(AGENT_MODULE_IDS).optional().describe("Only this module.")
      }
    },
    async (args) => {
      const view = await client.modules.manifest();
      if (!args.moduleId) return { content: [{ type: "text", text: JSON.stringify(view) }] };
      const found = Array.isArray(view?.modules) ? view.modules.find((m) => m.id === args.moduleId) : void 0;
      if (!found) {
        const error = Array.isArray(view?.modules) ? `Module ${args.moduleId} is not in the manifest the server returned.` : "The server returned a manifest without a modules list.";
        return { content: [{ type: "text", text: JSON.stringify({ error }) }], isError: true };
      }
      return { content: [{ type: "text", text: JSON.stringify(found) }] };
    }
  );
  server.registerTool(
    "haszno_modules_enable",
    {
      title: "Switch a module on",
      description: "Switches a module on (menu appears live). Free/trial modules turn on immediately. Paid modules without trial: result has on=false with a checkout link \u2014 give link to owner. Never report as on when on=false. Requires owner write-scope token.",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        moduleId: z4.enum(AGENT_MODULE_IDS).describe("The module to switch on.")
      }
    },
    async (args) => {
      const result = await client.modules.enable(args.moduleId);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
  );
  server.registerTool(
    "haszno_modules_disable",
    {
      title: "Switch a module off",
      description: "Switches a module off. Free/trial: ends immediately. Paid: cancelled but stays until period ends (on=true in result). Data is kept. Requires confirm: true and owner write-scope token.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z4.enum(AGENT_MODULE_IDS).describe("The module to switch off."),
        confirm: z4.literal(true).describe("Must be exactly true \u2014 only after the owner asked for it.")
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return { content: [{ type: "text", text: "Confirm required: set confirm: true after the owner asked to switch the module off." }] };
      }
      const result = await client.modules.disable(args.moduleId);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
  );
}

// src/tools/booking.ts
import { z as z5 } from "zod";
var DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
var minute = z5.number().int().min(0).max(1440);
var HoursRowsSchema = z5.array(z5.object({
  weekday: z5.number().int().min(0).max(6).describe("0 = Monday \u2026 6 = Sunday."),
  opensMin: minute.describe("Opening time in minutes from midnight (540 = 09:00)."),
  closesMin: minute.describe("Closing time in minutes from midnight (1080 = 18:00)."),
  resourceId: z5.number().int().positive().nullable().optional().describe("null = the whole location.")
}).strict()).max(500);
var HoursMapSchema = z5.record(
  z5.string(),
  z5.union([
    z5.array(z5.object({
      open: z5.string().describe('Opening time (HH:MM), e.g. "09:00".'),
      close: z5.string().describe('Closing time (HH:MM), e.g. "17:00"; "24:00" = midnight.')
    }).strict()),
    z5.null()
  ])
);
var HOURS_MAP_HINT = 'by day (mon, tue, wed, thu, fri, sat, sun), for the whole location: { "mon": [{"open":"09:00","close":"17:00"}], "sat": null }. null or a missing day = closed.';
function minutes(time) {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(time.trim());
  const value = match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  if (!(value <= 1440)) throw new Error(`Wrong time: "${time}". Write it as HH:MM, e.g. "09:00".`);
  return value;
}
function toHoursRows(hours) {
  const rows = Array.isArray(hours) ? hours.map((row) => ({ resourceId: row.resourceId ?? null, weekday: row.weekday, opensMin: row.opensMin, closesMin: row.closesMin })) : Object.entries(hours).flatMap(([day, ranges]) => {
    const weekday = DAYS.indexOf(day.toLowerCase());
    if (weekday < 0) throw new Error(`Unknown day: "${day}". Use ${DAYS.join(", ")}.`);
    return (ranges ?? []).map((range) => ({ resourceId: null, weekday, opensMin: minutes(range.open), closesMin: minutes(range.close) }));
  });
  for (const row of rows) {
    if (row.closesMin <= row.opensMin) {
      const clock = (value) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
      throw new Error(`Closing must be later than opening: ${DAYS[row.weekday]} ${clock(row.opensMin)}\u2013${clock(row.closesMin)}. Split hours after midnight into two days.`);
    }
  }
  return rows;
}
var ServiceBodySchema = z5.object({
  name: z5.string().min(1).max(80).describe('Service name, e.g. "Hajv\xE1g\xE1s". Matches an existing service, whatever the case.'),
  durationMin: z5.number().int().min(5).max(720).optional().describe("Duration in minutes, e.g. 30. A new service without it gets 60."),
  priceHuf: z5.number().int().min(0).max(1e7).optional().describe("Price in HUF (whole forints). 0 = free."),
  bufferMin: z5.number().int().min(0).max(240).optional().describe("Break after the service, in minutes."),
  description: z5.string().max(500).optional().describe("Short description shown to customers."),
  isOnlineBookable: z5.boolean().optional().describe("Whether customers can book it online. Default: true."),
  active: z5.boolean().optional().describe("Default: true.")
});
var ResourceBodySchema = z5.object({
  name: z5.string().min(1).max(80).describe('Name of the staff member, room or equipment, e.g. "Anna". Matches an existing one, whatever the case.'),
  kind: z5.enum(["staff", "asztal", "room", "equipment"]).optional().describe("Default: staff."),
  capacity: z5.number().int().min(1).max(500).optional().describe("Bookings it takes at the same time. Default: 1."),
  active: z5.boolean().optional().describe("Default: true.")
});
var ThemeBodySchema = z5.object({
  accent: z5.string().regex(/^#[0-9a-f]{6}$/i, "Must be #rrggbb").optional().describe('Brand colour as #rrggbb, e.g. "#0ea5e9".'),
  background: z5.enum(["light", "soft", "dark"]).optional().describe("Page background tone."),
  radius: z5.enum(["sharp", "soft", "round"]).optional().describe("Button / card corner radius style."),
  font: z5.enum(["inter", "serif", "rounded"]).optional().describe("Typography preset."),
  logoUrl: z5.string().max(500).optional().describe("https:// URL of the logo, or empty string to clear."),
  coverUrl: z5.string().max(500).optional().describe("https:// URL of the cover image, or empty string to clear."),
  headline: z5.string().max(80).optional().describe("Short headline shown on the booking page (max 80 chars)."),
  buttonLabel: z5.string().max(40).optional().describe('Button label, e.g. "Foglalok" (max 40 chars).')
});
var text = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] });
var refuse = (message2) => ({ ...text(message2), isError: true });
var sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function registerBookingTools(server, client) {
  async function upsert(list, args) {
    const { id, confirm, dryRun, ...input } = args;
    const rows = await (list === "services" ? client.booking.listServices() : client.booking.listResources());
    const matches = rows.filter((row2) => id === void 0 ? sameName(row2.name, input.name) : row2.id === id);
    if (matches.length > 1) return refuse("Ambiguous name. Choose an id from haszno_booking_get_setup.");
    const row = matches[0];
    if (!row) {
      if (id !== void 0) return refuse("Unknown id. Nothing was created.");
      const body = list === "services" ? { durationMin: 60, ...input } : input;
      if (dryRun || confirm === false) return text({ preview: true, dryRun: true, action: "create", after: body });
      return list === "services" ? text({ action: "created", service: await client.booking.createService(body) }) : text({ action: "created", resource: await client.booking.createResource(body) });
    }
    const changes = Object.entries(input).flatMap(([field, after]) => {
      if (field === "name" && id === void 0) return [];
      const before = Reflect.get(row, field) ?? null;
      return before === after ? [] : [{ field, before, after }];
    });
    if (id === void 0 || !confirm || dryRun) {
      return text({
        preview: true,
        dryRun: true,
        id: row.id,
        name: row.name,
        changes,
        message: "Nothing changed. Review the fields and send the id, the exact returned name unless renaming, and confirm:true to request owner approval."
      });
    }
    if (!changes.length) return text({ changed: false, id, message: "Already up to date." });
    return queue("PATCH", `${list}/${id}`, Object.fromEntries(changes.map(({ field, after }) => [field, after])), changes);
  }
  async function queue(method, path3, body, changes) {
    const request2 = await client.booking.requestApproval(method, path3, body);
    if (!Number.isSafeInteger(request2?.id)) return refuse("No approval id returned. Check pending requests before retrying.");
    if (request2.status && request2.status !== "pending") {
      return text({ pending: false, status: request2.status, next: { tool: "haszno_api_call_status", actionId: request2.id } });
    }
    return text({
      pending: true,
      approvalUrl: request2.approvalUrl,
      expiresAt: request2.expiresAt,
      changes,
      message: "Nothing changed. The owner must approve this request.",
      next: { tool: "haszno_api_call_status", actionId: request2.id }
    });
  }
  server.registerTool(
    "haszno_booking_get_setup",
    {
      title: "Get booking setup",
      description: "Returns the full booking configuration for this shop: page settings, services, resources, weekly hours, closures, checklist (what is still missing), and nextStep hint. Call this first before any write operation so you understand the current state. Read-only. Requires a shop Bearer token (haszno_\u2026) with read scope.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {}
    },
    async () => {
      const result = await client.booking.getSetup();
      return {
        content: [{ type: "text", text: JSON.stringify(result) }]
      };
    }
  );
  server.registerTool(
    "haszno_booking_apply_setup",
    {
      title: "Apply booking setup",
      description: "Bulk-apply a booking setup in one call. RECOMMENDED WORKFLOW: (1) call haszno_booking_get_setup to see current state, (2) call this tool with dryRun:true to see what would change, (3) show the diff to the user and ask for confirmation, (4) call again with confirm:true to request owner approval. Either dryRun:true OR confirm:true is required (not both). Omitting both returns guidance without making any change. Requires write scope.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        dryRun: z5.boolean().optional().describe("true = return a list of changes without writing (no confirm needed)."),
        confirm: z5.literal(true).optional().describe("Must be exactly true to apply changes (required unless dryRun is true)."),
        page: z5.object({
          name: z5.string().min(2).max(80).optional().describe("Business name. Required for a new page."),
          slug: z5.string().min(3).max(48).optional().describe('Web address, e.g. "my-salon". Made from the name when omitted.'),
          preset: z5.enum(["salon", "clinic", "other"]).optional().describe("Kind of business. Default: other."),
          headline: z5.string().max(80).optional().describe("Page headline (max 80 chars); same as theme.headline."),
          settings: z5.record(z5.string(), z5.unknown()).optional().describe("Other page settings to change: tagline, address, phone, contactEmail, stepMin, leadTimeMin, \u2026")
        }).strict().optional().describe("The booking page to create or update. Going live is haszno_booking_publish."),
        services: z5.array(ServiceBodySchema.strict()).max(100).optional().describe("Services to create or update (matched by name). Others are left untouched."),
        resources: z5.array(ResourceBodySchema.strict()).max(100).optional().describe("Staff, rooms or equipment to create or update (matched by name). Others are left untouched."),
        hours: z5.union([HoursRowsSchema, HoursMapSchema]).optional().describe("Opening hours; REPLACES all existing hours when given. Rows, or " + HOURS_MAP_HINT),
        theme: ThemeBodySchema.strict().optional().describe("Look of the page; only the given fields change.")
      }
    },
    async (args) => {
      if (!args.dryRun && args.confirm !== true) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  guidance: "Pass dryRun:true to preview changes without writing, or confirm:true to request owner approval. Recommended: preview first (dryRun), show the user, then confirm."
                },
                null,
                2
              )
            }
          ]
        };
      }
      const { dryRun, page: { headline, ...page } = {}, services, resources, hours, theme } = args;
      const newTheme = { ...page.settings?.["theme"], ...headline !== void 0 && { headline }, ...theme };
      if (Object.keys(newTheme).length) page.settings = { ...page.settings, theme: newTheme };
      let rows;
      try {
        rows = hours && toHoursRows(hours);
      } catch (err) {
        return refuse(`Nothing was sent. ${err.message}`);
      }
      const body = {
        dryRun: dryRun ?? false,
        ...Object.keys(page).length && { page },
        ...services && { services },
        ...resources && { resources },
        ...rows && { hours: rows }
      };
      return dryRun ? text(await client.booking.applySetup(body)) : queue("PUT", "setup", body);
    }
  );
  server.registerTool(
    "haszno_booking_set_theme",
    {
      title: "Set booking page theme",
      description: "Partially update the visual theme of the booking page. Only the fields you pass are changed; omitted fields keep their current values. Theme contract: accent (hex), background (light/soft/dark), radius (sharp/soft/round), font (inter/serif/rounded), logoUrl, coverUrl, headline (80 chars), buttonLabel (40 chars). Requires write scope.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: ThemeBodySchema.shape
    },
    async (args) => {
      const result = await client.booking.setTheme(args);
      return {
        content: [{ type: "text", text: JSON.stringify(result) }]
      };
    }
  );
  server.registerTool(
    "haszno_booking_upsert_service",
    {
      title: "Upsert a booking service",
      description: "Create a booking service. A name match only previews. To update, pass the id and confirm:true to request owner approval. Requires write scope.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        dryRun: z5.boolean().optional().describe("Preview only, without writing or queuing."),
        confirm: z5.boolean().optional().describe("Request owner approval of an edit by id."),
        id: z5.number().int().positive().optional().describe("Service id to update or rename. Omit to match by name."),
        ...ServiceBodySchema.shape
      }
    },
    async (args) => upsert("services", args)
  );
  server.registerTool(
    "haszno_booking_delete_service",
    {
      title: "Delete a booking service",
      description: "Soft-delete a service by its id. The service is hidden from the booking page but its appointment history is preserved. Use haszno_booking_get_setup to discover service ids before calling this. Requires write scope. confirm:true requests owner approval.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        id: z5.number().int().positive().describe("Service id (from haszno_booking_get_setup or haszno_booking_upsert_service)."),
        confirm: z5.literal(true).optional().describe("Must be exactly true (safety gate).")
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: "text", text: "Confirm required: set confirm:true to request deletion of the service." }]
        };
      }
      return queue("DELETE", `services/${args.id}`);
    }
  );
  server.registerTool(
    "haszno_booking_upsert_resource",
    {
      title: "Upsert a booking resource",
      description: "Create a booking resource. A name match only previews. To update, pass the id and confirm:true to request owner approval. Requires write scope.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        dryRun: z5.boolean().optional().describe("Preview only, without writing or queuing."),
        confirm: z5.boolean().optional().describe("Request owner approval of an edit by id."),
        id: z5.number().int().positive().optional().describe("Resource id to update or rename. Omit to match by name."),
        ...ResourceBodySchema.shape
      }
    },
    async (args) => upsert("resources", args)
  );
  server.registerTool(
    "haszno_booking_delete_resource",
    {
      title: "Delete a booking resource",
      description: "Soft-delete a bookable resource by its id. The resource is removed from future availability but history is preserved. Use haszno_booking_get_setup to discover resource ids. Requires write scope. confirm:true requests owner approval.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        id: z5.number().int().positive().describe("Resource id (from haszno_booking_get_setup or haszno_booking_upsert_resource)."),
        confirm: z5.literal(true).optional().describe("Must be exactly true (safety gate).")
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: "text", text: "Confirm required: set confirm:true to request deletion of the resource." }]
        };
      }
      return queue("DELETE", `resources/${args.id}`);
    }
  );
  server.registerTool(
    "haszno_booking_set_hours",
    {
      title: "Set booking hours",
      description: "Replace the full weekly opening hours: days and resources that are left out lose their hours. Pass hours or rows. Without confirm:true it only shows the present and the new hours. Requires write scope.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        rows: HoursRowsSchema.optional().describe("All opening hours as rows; the only form that can give one resource its own hours."),
        hours: HoursMapSchema.optional().describe("All opening hours " + HOURS_MAP_HINT),
        confirm: z5.boolean().optional().describe("true = request owner approval. Without it the tool only shows the change.")
      }
    },
    async (args) => {
      if (!args.rows === !args.hours) return refuse("Pass either rows or hours.");
      let rows;
      try {
        rows = toHoursRows(args.rows ?? args.hours);
      } catch (err) {
        return refuse(`Nothing was sent. ${err.message}`);
      }
      if (args.confirm === true) return queue("PUT", "hours", { rows });
      const setup = await client.booking.getSetup();
      return text({ applied: false, before: setup.hours ?? [], after: rows, next: "Show this to the user, then request owner approval with confirm:true." });
    }
  );
  server.registerTool(
    "haszno_booking_add_closure",
    {
      title: "Add a booking closure / exception",
      description: "Add a closure, or a day with different opening hours. Closed: date, and dateTo for several days. Open at other times: closed:false with opensMin and closesMin, the hours it IS open that day. Requires write scope.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        date: z5.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD").describe("Date, or the first day (YYYY-MM-DD)."),
        dateTo: z5.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD").nullable().optional().describe("Last day, inclusive (YYYY-MM-DD)."),
        closed: z5.boolean().optional().describe("Default true. false = open at opensMin\u2013closesMin instead of the usual hours."),
        opensMin: minute.nullable().optional().describe("Only with closed:false. Minutes from midnight (540 = 09:00)."),
        closesMin: minute.nullable().optional().describe("Only with closed:false. Minutes from midnight (720 = 12:00)."),
        note: z5.string().max(200).optional().describe('Note, e.g. "Kar\xE1csonyi sz\xFCnet".'),
        resourceId: z5.number().int().positive().nullable().optional().describe("Only this staff member or room. Omit for the whole location."),
        label: z5.string().max(200).optional().describe("Old name of note."),
        startTime: z5.string().optional().describe("No longer used: see closed:false."),
        endTime: z5.string().optional().describe("No longer used: see closed:false.")
      }
    },
    async ({ label, startTime, endTime, ...args }) => {
      if (startTime !== void 0 || endTime !== void 0) {
        return refuse("Nothing was sent. The API cannot close part of a day by startTime and endTime: pass closed:false with opensMin and closesMin, the hours the place IS open that day.");
      }
      if (label !== void 0) args.note ??= label;
      const hours = args.opensMin != null && args.closesMin != null;
      if (args.closed === false && !hours) return refuse("Nothing was sent. closed:false needs opensMin and closesMin.");
      if (args.closed !== false && (args.opensMin != null || args.closesMin != null)) {
        return refuse("Nothing was sent. opensMin and closesMin are the hours the place is open: pass closed:false with them, or leave them out to close the whole day.");
      }
      return text(await client.booking.addClosure(args));
    }
  );
  server.registerTool(
    "haszno_booking_publish",
    {
      title: "Publish or unpublish the booking page",
      description: "Publish (published:true) or unpublish (published:false) the booking page. Publishing fails with 422 if the checklist is incomplete (no services, no resources, or no hours). Call haszno_booking_get_setup first to verify the checklist before publishing. Requires write scope. confirm:true requests owner approval.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        published: z5.boolean().describe("true = visible to customers; false = hidden draft."),
        confirm: z5.literal(true).optional().describe("Must be exactly true (safety gate).")
      }
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [
            {
              type: "text",
              text: "Confirm required: set confirm:true to request publishing or unpublishing the booking page."
            }
          ]
        };
      }
      return queue("POST", "publish", { published: args.published });
    }
  );
  server.registerTool(
    "haszno_booking_list_appointments",
    {
      title: "List booking appointments",
      description: "List customer appointments for a date range. Both from and to are required (YYYY-MM-DD format, inclusive). Maximum range: 62 days. Returns appointment id, service, resource, customer, date/time, status, and notes. Read-only. Requires read scope.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        from: z5.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD").describe("Start date (YYYY-MM-DD, inclusive)."),
        to: z5.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD").describe("End date (YYYY-MM-DD, inclusive). Maximum 62 days after `from`.")
      }
    },
    async (args) => {
      const result = await client.booking.listAppointments({ from: args.from, to: args.to });
      return {
        content: [{ type: "text", text: JSON.stringify(result) }]
      };
    }
  );
}

// src/tools/repos.ts
import { z as z6 } from "zod";
var REPO_MERGE_POLICY = "A pull requestet kiz\xE1r\xF3lag ember vonhatja \xF6ssze a GitHubon.";
var repoId = z6.number().int().positive().describe("A Haszn\xF3n bek\xF6t\xF6tt k\xF3dt\xE1r azonos\xEDt\xF3ja.");
var changeId = z6.number().int().positive().describe("A Haszno-m\xF3dos\xEDt\xE1s azonos\xEDt\xF3ja.");
var branch = z6.string().trim().regex(/^[A-Za-z0-9._\/-]{1,120}$/).refine((value) => !value.includes(".."), "\xC9rv\xE9nytelen \xE1gn\xE9v");
var path2 = z6.string().min(1).max(400).refine(
  (value) => value === value.trim() && !value.includes("\\") && !value.includes("\0") && value.split("/").every((part) => part !== "" && part !== "." && part !== ".."),
  "\xC9rv\xE9nytelen f\xE1jl\xFAtvonal"
);
var writePath = path2.refine(
  (value) => !/^\.(git|github\/workflows)\//.test(value) && !/(^|\/)\.env[^/]*$/.test(value),
  "Ezt a f\xE1jlt az \xFCgyn\xF6k nem m\xF3dos\xEDthatja"
);
var splitChange = "Bontsd a m\xF3dos\xEDt\xE1st t\xF6bb commitra.";
var files = z6.array(z6.union([
  z6.strictObject({ path: writePath, content: z6.string() }),
  z6.strictObject({ path: writePath, delete: z6.literal(true) })
])).min(1).max(50).refine((items) => new Set(items.map((item) => item.path)).size === items.length, "Egy f\xE1jl csak egyszer szerepelhet").refine(
  (items) => items.every((item) => !("content" in item) || Buffer.byteLength(item.content) <= 1e6),
  `Egy f\xE1jl legfeljebb 1 000 000 b\xE1jt lehet UTF-8 k\xF3dol\xE1ssal. ${splitChange}`
).refine(
  (items) => items.reduce((size, item) => size + ("content" in item ? Buffer.byteLength(item.content) : 0), 0) <= 3e6,
  `A f\xE1jlok \xF6sszesen legfeljebb 3 000 000 b\xE1jtot tehetnek ki UTF-8 k\xF3dol\xE1ssal. ${splitChange}`
).describe("Add meg a teljes \xFAj f\xE1jltartalmat a content mez\u0151ben, t\xF6rl\xE9shez pedig a delete mez\u0151 legyen true.");
var message = z6.string().trim().min(3).max(500);
var readOnly = { readOnlyHint: true, openWorldHint: true };
var write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
var checkBeforeRetry = "Id\u0151t\xFAll\xE9p\xE9s ut\xE1n ellen\u0151rizd a m\xF3dos\xEDt\xE1s \xE1llapot\xE1t a haszno_repo_list_changes eszk\xF6zzel, miel\u0151tt \xFAjrapr\xF3b\xE1lod.";
var description = (text2) => `${text2} ${REPO_MERGE_POLICY}`;
var json4 = (value) => ({
  content: [{ type: "text", text: JSON.stringify(value) }]
});
function validateCommitBody(body) {
  if (Buffer.byteLength(JSON.stringify(body)) > 4e6) {
    throw new Error(`A JSON-k\xE9r\xE9s t\xF6rzse legfeljebb 4 000 000 b\xE1jt lehet. ${splitChange}`);
  }
  return body;
}
function registerRepoTools(server, client) {
  server.registerTool("haszno_repo_list", {
    title: "Bek\xF6t\xF6tt k\xF3dt\xE1rak list\xE1z\xE1sa",
    description: description("Felsorolja a bolthoz kapcsolt GitHub-k\xF3dt\xE1rakat \xE9s a kapcsolat \xE1llapot\xE1t."),
    annotations: readOnly,
    inputSchema: {}
  }, async () => json4(await client.repos.list()));
  server.registerTool("haszno_repo_tree", {
    title: "K\xF3dt\xE1r f\xE1jlf\xE1ja",
    description: description("List\xE1zza a k\xF3dt\xE1r f\xE1jljait \xE9s mapp\xE1it a megadott \xE1gon, illetve mapp\xE1ban, ha megadod."),
    annotations: readOnly,
    inputSchema: { repoId, ref: branch.optional(), path: path2.optional() }
  }, async ({ repoId: repoId2, ...params }) => json4(await client.repos.tree(repoId2, params)));
  server.registerTool("haszno_repo_read_file", {
    title: "F\xE1jl olvas\xE1sa a k\xF3dt\xE1rb\xF3l",
    description: description("Visszaadja a f\xE1jl tartalm\xE1t, \xE9s jelzi, ha a m\xE9retkorl\xE1t miatt csonkolta."),
    annotations: readOnly,
    inputSchema: { repoId, path: path2, ref: branch.optional() }
  }, async ({ repoId: repoId2, ...params }) => json4(await client.repos.readFile(repoId2, params)));
  server.registerTool("haszno_repo_search", {
    title: "Keres\xE9s a k\xF3dban",
    description: description("Keres a megadott k\xF3dt\xE1r k\xF3dj\xE1ban, \xE9s visszaadja a tal\xE1latok el\xE9r\xE9si \xFAtj\xE1t."),
    annotations: readOnly,
    inputSchema: { repoId, q: z6.string().trim().min(2).max(200).describe("Keres\u0151kifejez\xE9s.") }
  }, async ({ repoId: repoId2, q }) => json4(await client.repos.search(repoId2, q)));
  server.registerTool("haszno_repo_list_runs", {
    title: "GitHub Actions-fut\xE1sok list\xE1z\xE1sa",
    description: description("List\xE1zza a k\xF3dt\xE1r GitHub Actions-fut\xE1sait \xE9s az eredm\xE9ny\xFCket."),
    annotations: readOnly,
    inputSchema: { repoId }
  }, async ({ repoId: repoId2 }) => json4(await client.repos.listRuns(repoId2)));
  server.registerTool("haszno_repo_list_changes", {
    title: "V\xE1ltoztat\xE1si javaslatok list\xE1z\xE1sa",
    description: description("List\xE1zza a Haszn\xF3n kereszt\xFCl nyitott pull requesteket \xE9s az \xE1llapotukat."),
    annotations: readOnly,
    inputSchema: { repoId }
  }, async ({ repoId: repoId2 }) => json4(await client.repos.listChanges(repoId2)));
  server.registerTool("haszno_repo_get_change", {
    title: "V\xE1ltoztat\xE1si javaslat r\xE9szletei",
    description: description("Megmutatja a pull request \xE1llapot\xE1t, az ellen\u0151rz\xE9seket, a hozz\xE1sz\xF3l\xE1sokat \xE9s az \xE9rintett f\xE1jlokat."),
    annotations: readOnly,
    inputSchema: { repoId, changeId }
  }, async ({ repoId: repoId2, changeId: changeId2 }) => {
    const change = await client.repos.getChange(repoId2, changeId2);
    const result = json4(change);
    if (change.checksUnavailable) {
      result.content.push({ type: "text", text: "A GitHub-ellen\u0151rz\xE9sek nem \xE9rhet\u0151k el." });
    }
    return result;
  });
  server.registerTool("haszno_repo_propose_change", {
    title: "Pull request nyit\xE1sa",
    description: description(
      "A megadott f\xE1jlokb\xF3l commitot k\xE9sz\xEDt egy \xFAj, haszno/ el\u0151tag\xFA \xE1gon, \xE9s pull requestet nyit. Ha a k\xF3dt\xE1rn\xE1l a mergeDeploys \xE9rt\xE9ke true, a le\xEDr\xE1sban jelezd, hogy az \xF6sszevon\xE1s \xE9les\xEDt\xE9st ind\xEDt. " + checkBeforeRetry
    ),
    annotations: write,
    inputSchema: {
      repoId,
      title: z6.string().trim().min(3).max(200),
      body: z6.string().trim().max(2e4).optional(),
      branch: branch.optional().describe("\xC1gn\xE9v ut\xF3tagja. A Haszno adja hozz\xE1 a haszno/ el\u0151tagot \xE9s az egyedi azonos\xEDt\xF3t."),
      baseBranch: branch.optional().describe("C\xE9l\xE1g. Alap\xE9rtelmez\xE9sben a k\xF3dt\xE1r alap\xE9rtelmezett \xE1ga."),
      commitMessage: message.optional(),
      draft: z6.boolean().optional(),
      files
    }
  }, async ({ repoId: repoId2, ...body }) => json4(await client.repos.proposeChange(repoId2, validateCommitBody(body))));
  server.registerTool("haszno_repo_add_commit", {
    title: "\xDAj commit a v\xE1ltoztat\xE1si javaslathoz",
    description: description(`Commitot ad a nyitott pull request haszno/ el\u0151tag\xFA \xE1g\xE1hoz. ${checkBeforeRetry}`),
    annotations: write,
    inputSchema: { repoId, changeId, message, files }
  }, async ({ repoId: repoId2, changeId: changeId2, ...body }) => json4(await client.repos.addCommit(repoId2, changeId2, validateCommitBody(body))));
  server.registerTool("haszno_repo_comment", {
    title: "Hozz\xE1sz\xF3l\xE1s a pull requesthez",
    description: description("Hozz\xE1sz\xF3l\xE1st k\xFCld a Haszn\xF3n kereszt\xFCl nyitott pull requesthez."),
    annotations: { ...write, destructiveHint: false },
    inputSchema: { repoId, changeId, body: z6.string().trim().min(1).max(2e4) }
  }, async ({ repoId: repoId2, changeId: changeId2, body }) => json4(await client.repos.comment(repoId2, changeId2, { body })));
  server.registerTool("haszno_repo_skill", {
    title: "\xDAtmutat\xF3 a k\xF3dt\xE1rak haszn\xE1lat\xE1hoz",
    description: description("Bemutatja a k\xF3dolvas\xE1st, a v\xE1ltoztat\xE1si javaslat elk\xE9sz\xEDt\xE9s\xE9t \xE9s a pull request \xE1tad\xE1s\xE1t."),
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {}
  }, async () => ({
    content: [{
      type: "text",
      text: [
        "1. A haszno_repo_list megmutatja a bek\xF6t\xF6tt k\xF3dt\xE1rakat. A k\xF3dt\xE1rak API-m\u0171veleteihez Haszno bolt-token kell.",
        "2. A haszno_repo_tree, a haszno_repo_search \xE9s a haszno_repo_read_file seg\xEDts\xE9g\xE9vel n\xE9zd \xE1t a k\xF3dot.",
        "3. A haszno_repo_propose_change seg\xEDts\xE9g\xE9vel nyiss pull requestet haszno/ el\u0151tag\xFA \xE1gon. A .git/, a .github/workflows/ \xE9s a .env* f\xE1jlok m\xF3dos\xEDt\xE1sa tilos. Ha a mergeDeploys \xE9rt\xE9ke true, a PR le\xEDr\xE1s\xE1ban jelezd, hogy az \xF6sszevon\xE1s \xE9les\xEDt\xE9st ind\xEDt.",
        "4. A haszno_repo_get_change \xE9s a haszno_repo_list_runs seg\xEDts\xE9g\xE9vel ellen\u0151rizd az \xE1llapotot. A haszno_repo_add_commit ugyanarra az \xE1gra tesz \xFAj commitot, a haszno_repo_comment hozz\xE1sz\xF3l\xE1st k\xFCld.",
        `5. Add \xE1t a pull request linkj\xE9t \xE9s az ellen\u0151rz\xE9sek eredm\xE9ny\xE9t. ${REPO_MERGE_POLICY}`
      ].join("\n\n")
    }]
  }));
}

// src/client/hosted.ts
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
var REFUSED = [-32600, -32601, -32602];
var TIMEOUT_MS = 12e4;
async function callHostedTool(name, args, opts, { read }) {
  const answer = await request(
    "POST",
    "/api/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    { ...opts, timeoutMs: opts.timeoutMs ?? TIMEOUT_MS },
    { read, accept: "application/json, text/event-stream", rpcId: 1 }
  );
  if (answer && (answer.jsonrpc !== "2.0" || answer.id !== 1 && !(read && answer.id === null && answer.error))) {
    const message3 = "Mismatched hosted MCP response";
    throw read ? new Error(message3) : lostWriteError(message3);
  }
  if (answer && ("method" in answer || "error" in answer && ("result" in answer || typeof answer.error?.message !== "string"))) {
    if (read) throw new Error("Ambiguous hosted MCP response");
    throw lostWriteError("Ambiguous hosted MCP response");
  }
  const result = answer?.result;
  if (!answer?.error && Array.isArray(result?.content) && CallToolResultSchema.safeParse(result).success) return result;
  const message2 = answer?.error?.message ?? "The hosted server gave no result.";
  throw read || REFUSED.includes(answer?.error?.code ?? 0) ? new Error(message2) : lostWriteError(message2);
}
async function readThroughHosted(path3, query, opts) {
  const result = await callHostedTool("haszno_api_read", { path: path3, ...query && { query } }, opts, { read: true });
  const text2 = result.content.find((block) => block.type === "text")?.text ?? "";
  let answer;
  try {
    answer = JSON.parse(text2);
  } catch {
    throw new Error(text2 || "The hosted server gave no result.");
  }
  if (result.isError || answer.ok === false) {
    const error = answer.error ?? answer.data?.error;
    throw new HasznoApiError(answer.status ?? 500, error ?? `HTTP ${answer.status ?? 500}`);
  }
  return answer;
}

// src/client/index.ts
function listOf(answer, key) {
  const list = Array.isArray(answer) ? answer : answer?.[key];
  if (!Array.isArray(list) || !list.every((row) => Number.isSafeInteger(row?.id) && typeof row.name === "string")) {
    throw new Error(`Invalid booking ${key} list. Nothing changed.`);
  }
  return list;
}
var ShopTokenNotSupportedError = class extends Error {
  isShopTokenNotSupported = true;
  operation;
  constructor(operation) {
    super(
      `"${operation}" nem \xE9rhet\u0151 el bolt API-tokennel \u2014 haszn\xE1lja a Haszno webalkalmaz\xE1st (https://haszno.com). Az \xFCgyn\xF6k-token csak olvas\xE1si (GET /api/agent/*) \xE9s javaslat-bek\xFCld\xE9si (POST /api/agent/proposals) m\u0171veletekre jogosult.`
    );
    this.name = "ShopTokenNotSupportedError";
    this.operation = operation;
  }
};
var LegacyKeyNotSupportedError = class extends Error {
  isLegacyKeyNotSupported = true;
  operation;
  constructor(operation) {
    super(
      `"${operation}" csak bolt API-tokennel (haszno_\u2026) \xE9rhet\u0151 el \u2014 a Napi jelent\xE9s \xE9s agent-eszk\xF6z\xF6k nem m\u0171k\xF6dnek sima API-kulccsal. Hozzon l\xE9tre bolt API-tokent itt: /app/api-kulcsok (Haszno webalkalmaz\xE1s). Shop token required: create one at /app/api-kulcsok in the Haszno web app.`
    );
    this.name = "LegacyKeyNotSupportedError";
    this.operation = operation;
  }
};
function detectShopToken(opts) {
  const key = opts.noEnvFallback ? opts.apiKey : opts.apiKey ?? process.env["HASZNO_API_TOKEN"] ?? process.env["HASZNO_API_KEY"] ?? process.env["ARFUTAR_API_KEY"];
  return isShopToken(key) ? key : void 0;
}
function notSupported(op) {
  return (..._args) => {
    return Promise.reject(new ShopTokenNotSupportedError(op));
  };
}
function notSupportedLegacy(op) {
  return (..._args) => {
    return Promise.reject(new LegacyKeyNotSupportedError(op));
  };
}
function segment(value) {
  if (value === "." || value === "..") throw new Error(`Invalid value in a URL path: "${value}"`);
  return encodeURIComponent(value);
}
var RELAY_ROWS = 20;
var LEGACY_ROWS = 200;
var MAX_PRODUCT_REQUESTS = 20;
function proposalPage(found, { skip, limit, before = 0, end, searched }) {
  const rows = found.slice(skip, skip + limit);
  const hasMore = found.length > skip + limit;
  rows.page = {
    hasMore,
    // Past the end nothing tells how many there are.
    ...end && (before === 0 || found.length > 0) && { total: before + found.length },
    ...!end && !hasMore && searched !== void 0 && { note: `Only the newest ${searched} proposals with this status were searched for the product; older ones are on https://haszno.com/app/jovahagyas.` }
  };
  return rows;
}
async function listLegacy({ status, productId, limit, offset = 0 }, opts) {
  const seen = /* @__PURE__ */ new Set();
  const found = [];
  const enough = limit === void 0 ? Infinity : offset + limit;
  const maxRows = productId === void 0 ? Infinity : MAX_PRODUCT_REQUESTS * LEGACY_ROWS;
  let end = false;
  while (!end && found.length <= enough && seen.size < maxRows) {
    const query = new URLSearchParams({ ...status && { status }, limit: String(LEGACY_ROWS), offset: String(seen.size) });
    const rows = await get(`/api/proposals?${query}`, opts);
    const fresh = rows.filter((row) => !seen.has(row.id));
    fresh.forEach((row) => seen.add(row.id));
    found.push(...fresh.filter((row) => productId === void 0 || row.productId === productId));
    end = rows.length < LEGACY_ROWS || !fresh.length;
  }
  if (limit === void 0) return found;
  return proposalPage(found, { skip: offset, limit, end, searched: productId === void 0 ? void 0 : seen.size });
}
async function listDecided({ status, productId, limit = 25, offset = 0 }, opts) {
  const skip = productId === void 0 ? 0 : offset;
  const found = [];
  let position = productId === void 0 ? offset : 0;
  let end = false;
  while (!end && found.length <= skip + limit && (productId === void 0 || position < MAX_PRODUCT_REQUESTS * RELAY_ROWS)) {
    const { data, truncated } = await readThroughHosted(
      "/api/proposals",
      { status, limit: String(RELAY_ROWS), offset: String(position) },
      opts
    );
    if (!Array.isArray(data)) throw new Error("The hosted server gave no list of proposals.");
    found.push(...data.filter((row) => productId === void 0 || row.productId === productId));
    position += data.length;
    end = data.length === 0 || !truncated && data.length < RELAY_ROWS;
  }
  return proposalPage(found, productId === void 0 ? { skip, limit, before: offset, end } : { skip, limit, end, searched: position });
}
function listBlog(params, opts) {
  const qs = new URLSearchParams();
  if (params?.period) qs.set("period", params.period);
  if (params?.page != null) qs.set("page", String(params.page));
  if (params?.perPage != null) qs.set("perPage", String(params.perPage));
  return get(`/api/blog${qs.size ? `?${qs}` : ""}`, opts);
}
function createClient(opts = {}) {
  const shopToken = detectShopToken(opts);
  if (shopToken) {
    return createShopTokenClient({ ...opts, apiKey: shopToken });
  }
  return createLegacyClient(opts);
}
function createShopTokenClient(opts) {
  const o = opts;
  const repos = "/api/agent/repos";
  const repoWriteOpts = { ...o, maxRetries: 1 };
  const repoCommitOpts = { ...repoWriteOpts, timeoutMs: 15e4 };
  return {
    health: {
      check: () => get("/api/health", o)
    },
    auth: {
      me: () => get("/api/v1/auth/me", o),
      revokeCurrentToken: () => post("/api/v1/auth/tokens/revoke-current", null, o)
    },
    // settings.get is not on the agent API — blocked
    settings: {
      get: notSupported("settings.get"),
      update: notSupported("settings.update")
    },
    // /api/agent/products — shop-scoped, no purchase cost
    products: {
      list: (_params) => get("/api/agent/products", o),
      update: notSupported("products.update"),
      setListing: notSupported("products.setListing"),
      generateAiDescription: notSupported("products.generateAiDescription"),
      applyPrices: notSupported("products.applyPrices")
    },
    stats: {
      get: notSupported("stats.get"),
      getImpact: notSupported("stats.getImpact")
    },
    suppliers: {
      list: notSupported("suppliers.list")
    },
    feeds: {
      links: () => get("/api/feeds/token", o),
      importFeed: notSupported("feeds.importFeed"),
      importMarketPrices: notSupported("feeds.importMarketPrices")
    },
    // /api/agent/orders — last 20 orders, shop-scoped
    orders: {
      list: () => get("/api/agent/orders", o),
      receiveOrder: notSupported("orders.receiveOrder"),
      ship: notSupported("orders.ship"),
      createDemo: notSupported("orders.createDemo")
    },
    recommendations: {
      get: notSupported("recommendations.get"),
      getAiShortlist: notSupported("recommendations.getAiShortlist"),
      fillTrendKeywords: notSupported("recommendations.fillTrendKeywords")
    },
    rules: {
      listTemplates: notSupported("rules.listTemplates"),
      list: notSupported("rules.list"),
      create: notSupported("rules.create"),
      update: notSupported("rules.update"),
      delete: notSupported("rules.delete"),
      run: notSupported("rules.run"),
      runAll: notSupported("rules.runAll"),
      trigger: notSupported("rules.trigger"),
      listRuns: notSupported("rules.listRuns"),
      undoUnlists: notSupported("rules.undoUnlists")
    },
    proposals: {
      // /api/agent/proposals knows only the pending ones and ignores a status: the others come from /api/proposals.
      list: async (params = {}) => !params.status || params.status === "pending" ? get("/api/agent/proposals", o) : listDecided(params, o),
      // approve/reject/rollback are human-only — blocked for agent tokens
      approve: notSupported("proposals.approve"),
      reject: notSupported("proposals.reject"),
      rollback: notSupported("proposals.rollback"),
      // POST /api/agent/proposals — submit a price-change proposal for human review
      propose: (body) => post("/api/agent/proposals", body, o)
    },
    automation: {
      get: notSupported("automation.get"),
      set: notSupported("automation.set")
    },
    network: {
      listSuppliers: notSupported("network.listSuppliers"),
      getSupplierProducts: notSupported("network.getSupplierProducts"),
      connect: notSupported("network.connect"),
      disconnect: notSupported("network.disconnect"),
      sync: notSupported("network.sync"),
      getSupplierView: notSupported("network.getSupplierView")
    },
    catalogue: {
      search: notSupported("catalogue.search")
    },
    importList: {
      list: notSupported("importList.list"),
      add: notSupported("importList.add"),
      push: notSupported("importList.push")
    },
    connections: {
      list: notSupported("connections.list"),
      get: notSupported("connections.get")
    },
    peers: {
      createInvite: notSupported("peers.createInvite"),
      listInvites: notSupported("peers.listInvites"),
      revokeInvite: notSupported("peers.revokeInvite"),
      acceptInvite: notSupported("peers.acceptInvite"),
      listLinks: notSupported("peers.listLinks"),
      removeLink: notSupported("peers.removeLink"),
      setVisibility: notSupported("peers.setVisibility")
    },
    blog: {
      list: (params) => listBlog(params, o),
      get: (slug) => get(`/api/blog/${segment(slug)}`, o)
    },
    manager: {
      // The REST route refuses a shop token.
      listReports: async () => {
        const { data, truncated, total } = await readThroughHosted("/api/daily-reports", void 0, o);
        return truncated ? Object.assign(data, { truncated, total }) : data;
      },
      getReport: (day) => day === "latest" ? get("/api/agent/daily-report", o) : get(`/api/agent/daily-report/${segment(day)}`, o),
      getResearchBrief: () => get("/api/agent/research-brief", o),
      postFindings: (day, body) => post(`/api/agent/daily-report/${segment(day)}/findings`, body, o),
      listActions: (params) => {
        const qs = new URLSearchParams();
        if (params?.status) qs.set("status", params.status);
        if (params?.limit != null) qs.set("limit", String(params.limit));
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        return get(`/api/agent/actions${suffix}`, o);
      },
      proposeAction: (body) => post("/api/agent/actions", body, o),
      rejectAction: (id) => post(`/api/agent/actions/${id}/reject`, null, o)
    },
    // /api/shop/modules/* — available in shop token mode (Bearer haszno_…)
    modules: {
      listPrices: () => get("/api/shop/modules/prices", o),
      listMy: () => get("/api/shop/modules/my", o),
      activate: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/activate`, null, o),
      cancel: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/cancel`, null, o),
      resume: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/resume`, null, o),
      manifest: () => get("/api/agent/modules", o),
      enable: (moduleId) => post(`/api/agent/modules/${segment(moduleId)}/enable`, null, o),
      disable: (moduleId) => post(`/api/agent/modules/${segment(moduleId)}/disable`, null, o)
    },
    // /api/agent/booking/* — booking module; Bearer haszno_… required
    booking: {
      getSetup: () => get("/api/agent/booking/setup", o),
      applySetup: (body) => put("/api/agent/booking/setup", body, o),
      setTheme: (body) => put("/api/agent/booking/theme", body, o),
      // The API wraps the list: { services: [...] }.
      listServices: async () => listOf(await get("/api/agent/booking/services", o), "services"),
      requestApproval: (method, path3, body) => post("/api/agent/api-calls", { method, path: `/api/agent/booking/${path3}`, body }, o),
      createService: (body) => post("/api/agent/booking/services", body, o),
      updateService: (id, body) => patch(`/api/agent/booking/services/${id}`, body, o),
      deleteService: (id) => del(`/api/agent/booking/services/${id}`, o),
      // The API wraps the list: { resources: [...] }.
      listResources: async () => listOf(await get("/api/agent/booking/resources", o), "resources"),
      createResource: (body) => post("/api/agent/booking/resources", body, o),
      updateResource: (id, body) => patch(`/api/agent/booking/resources/${id}`, body, o),
      deleteResource: (id) => del(`/api/agent/booking/resources/${id}`, o),
      setHours: (body) => put("/api/agent/booking/hours", body, o),
      addClosure: (body) => post("/api/agent/booking/exceptions", body, o),
      publish: (body) => post("/api/agent/booking/publish", body, o),
      listAppointments: (params) => get(`/api/agent/booking/appointments?${new URLSearchParams({ from: params.from, to: params.to })}`, o)
    },
    repos: {
      list: () => get(repos, o),
      tree: (repoId2, { ref, path: path3 } = {}) => {
        const query = new URLSearchParams();
        if (ref !== void 0) query.set("ref", ref);
        if (path3 !== void 0) query.set("path", path3);
        const suffix = query.size ? `?${query}` : "";
        return get(`${repos}/${repoId2}/tree${suffix}`, o);
      },
      readFile: (repoId2, { path: path3, ref }) => {
        const query = new URLSearchParams({ path: path3 });
        if (ref !== void 0) query.set("ref", ref);
        return get(`${repos}/${repoId2}/file?${query}`, o);
      },
      search: (repoId2, q) => get(`${repos}/${repoId2}/search?${new URLSearchParams({ q })}`, o),
      listRuns: (repoId2) => get(`${repos}/${repoId2}/runs`, o),
      listChanges: (repoId2) => get(`${repos}/${repoId2}/changes`, o),
      getChange: (repoId2, changeId2) => get(`${repos}/${repoId2}/changes/${changeId2}`, o),
      proposeChange: (repoId2, body) => post(`${repos}/${repoId2}/changes`, body, repoCommitOpts),
      addCommit: (repoId2, changeId2, body) => post(`${repos}/${repoId2}/changes/${changeId2}/commits`, body, repoCommitOpts),
      comment: (repoId2, changeId2, body) => post(`${repos}/${repoId2}/changes/${changeId2}/comment`, body, repoWriteOpts)
    }
  };
}
function createLegacyClient(opts) {
  const o = opts;
  return {
    health: {
      check: () => get("/api/health", o)
    },
    auth: {
      me: () => get("/api/v1/auth/me", o),
      revokeCurrentToken: () => post("/api/v1/auth/tokens/revoke-current", null, o)
    },
    settings: {
      get: () => get("/api/settings", o),
      update: (body) => put("/api/settings", body, o)
    },
    products: {
      list: (params) => {
        const qs = params?.all ? "?all=1" : "";
        return get(`/api/products${qs}`, o);
      },
      update: (id, body) => patch(`/api/products/${id}`, body, o),
      setListing: (id, body) => post(`/api/products/${id}/listing`, body, o),
      generateAiDescription: (id) => post(`/api/products/${id}/ai-description`, null, o),
      applyPrices: (body) => post("/api/products/apply-prices", body ?? {}, o)
    },
    stats: {
      get: () => get("/api/stats", o),
      getImpact: (params) => {
        const qs = params?.days != null ? `?days=${params.days}` : "";
        return get(`/api/impact${qs}`, o);
      }
    },
    suppliers: {
      list: () => get("/api/suppliers", o)
    },
    feeds: {
      links: () => get("/api/feeds/token", o),
      importFeed: (body) => post("/api/feeds/import", body, o),
      importMarketPrices: (body) => post("/api/market-prices/import", body, o)
    },
    orders: {
      list: () => get("/api/orders", o),
      receiveOrder: (body) => post("/api/webhooks/order", body, o),
      ship: (id) => post(`/api/orders/${id}/ship`, null, o),
      createDemo: () => post("/api/demo/order", null, o)
    },
    recommendations: {
      get: () => get("/api/recommendations", o),
      getAiShortlist: () => post("/api/recommendations/ai", null, o),
      fillTrendKeywords: () => post("/api/trends/keywords", null, o)
    },
    rules: {
      listTemplates: () => get("/api/rules/templates", o),
      list: () => get("/api/rules", o),
      create: (body) => post("/api/rules", body, o),
      update: (id, body) => patch(`/api/rules/${id}`, body, o),
      delete: (id) => del(`/api/rules/${id}`, o),
      run: (id) => post(`/api/rules/${id}/run`, null, o),
      runAll: () => post("/api/rules/run-all", null, o),
      trigger: (body) => post("/api/rules/trigger", body, o),
      listRuns: (params) => {
        const qs = params?.limit != null ? `?limit=${params.limit}` : "";
        return get(`/api/rule-runs${qs}`, o);
      },
      undoUnlists: (body) => post("/api/rule-runs/undo", body, o)
    },
    proposals: {
      list: (params = {}) => listLegacy(params, o),
      approve: (body) => post("/api/proposals/approve", body ?? {}, o),
      reject: (body) => post("/api/proposals/reject", body, o),
      rollback: (body) => post("/api/proposals/rollback", body, o),
      // Legacy mode: no agent propose endpoint; not applicable outside shop-token mode
      propose: notSupportedLegacy("proposals.propose")
    },
    automation: {
      get: () => get("/api/automation", o),
      set: (body) => put("/api/automation", body, o)
    },
    network: {
      listSuppliers: () => get("/api/network/suppliers", o),
      getSupplierProducts: (id) => get(`/api/network/suppliers/${id}/products`, o),
      connect: (id) => post(`/api/network/suppliers/${id}/connect`, null, o),
      disconnect: (id) => post(`/api/network/suppliers/${id}/disconnect`, null, o),
      sync: (id) => post(`/api/network/suppliers/${id}/sync`, null, o),
      getSupplierView: (supplierId) => get(`/api/network/supplier-view/${supplierId}`, o)
    },
    catalogue: {
      search: (params) => {
        const qs = new URLSearchParams();
        if (params.q) qs.set("q", params.q);
        if (params.cats) qs.set("cats", params.cats);
        if (params.partner != null) qs.set("partner", String(params.partner));
        if (params.minMarginPct != null) qs.set("minMarginPct", String(params.minMarginPct));
        if (params.maxPrice != null) qs.set("maxPrice", String(params.maxPrice));
        if (params.minPrice != null) qs.set("minPrice", String(params.minPrice));
        if (params.inStock) qs.set("inStock", "1");
        if (params.hasImage) qs.set("hasImage", "1");
        if (params.country) qs.set("country", params.country);
        if (params.sort) qs.set("sort", params.sort);
        if (params.page != null) qs.set("page", String(params.page));
        if (params.pageSize != null) qs.set("pageSize", String(params.pageSize));
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        return get(`/api/catalogue/products${suffix}`, o);
      }
    },
    importList: {
      list: (params) => {
        const qs = new URLSearchParams();
        if (params?.status) qs.set("status", params.status);
        if (params?.partner != null) qs.set("partner", String(params.partner));
        if (params?.q) qs.set("q", params.q);
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        return get(`/api/import-list${suffix}`, o);
      },
      add: (body) => post("/api/import-list", body, o),
      // Routes to the correct endpoint depending on whether a target connection is given.
      push: ((body) => {
        if (body.targetConnectionId != null) {
          return post(
            `/api/connect/stores/${body.targetConnectionId}/push`,
            { importListIds: body.ids },
            o
          );
        }
        return post("/api/import-list/push", { ids: body.ids }, o);
      })
    },
    connections: {
      list: () => get("/api/connect/stores", o),
      get: (id) => get(`/api/connect/stores/${id}`, o)
    },
    peers: {
      createInvite: (body) => post("/api/peers/invites", body, o),
      listInvites: () => get("/api/peers/invites", o),
      revokeInvite: (code) => del(`/api/peers/invites/${segment(code)}`, o),
      acceptInvite: (code, body) => post(`/api/peers/invites/${segment(code)}/accept`, body, o),
      listLinks: () => get("/api/peers/links", o),
      removeLink: (id) => del(`/api/peers/links/${id}`, o),
      setVisibility: (id, body) => put(`/api/peers/suppliers/${id}/visibility`, body, o)
    },
    blog: {
      list: (params) => listBlog(params, o),
      get: (slug) => get(`/api/blog/${segment(slug)}`, o)
    },
    // manager.* requires a shop token (haszno_…). In legacy mode these endpoints
    // either return synthetic demo data (GET /api/agent/actions → HTTP 200 with
    // fake rows) or 401. Both outcomes are wrong for a production agent.
    manager: {
      listReports: notSupportedLegacy("manager.listReports"),
      getReport: notSupportedLegacy("manager.getReport"),
      getResearchBrief: notSupportedLegacy("manager.getResearchBrief"),
      postFindings: notSupportedLegacy("manager.postFindings"),
      listActions: notSupportedLegacy("manager.listActions"),
      proposeAction: notSupportedLegacy("manager.proposeAction"),
      rejectAction: notSupportedLegacy("manager.rejectAction")
    },
    // modules.listPrices is public; modules.listMy + write ops require Bearer.
    // In legacy key mode (x-api-key) the shop/modules/* routes require a session
    // or Bearer token, so only listPrices works; write ops and listMy fail with 401.
    modules: {
      listPrices: () => get("/api/shop/modules/prices", o),
      listMy: () => get("/api/shop/modules/my", o),
      activate: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/activate`, null, o),
      cancel: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/cancel`, null, o),
      resume: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/resume`, null, o),
      // /api/agent/* needs a Bearer shop token (requireBearerToken): a legacy key fails fast with a clear hint.
      manifest: notSupportedLegacy("modules.manifest"),
      enable: notSupportedLegacy("modules.enable"),
      disable: notSupportedLegacy("modules.disable")
    },
    // booking.* requires a shop token (haszno_…). All /api/agent/booking/* routes
    // use requireBearerToken and do not accept x-api-key or Basic credentials.
    booking: {
      getSetup: notSupportedLegacy("booking.getSetup"),
      applySetup: notSupportedLegacy("booking.applySetup"),
      setTheme: notSupportedLegacy("booking.setTheme"),
      listServices: notSupportedLegacy("booking.listServices"),
      requestApproval: notSupportedLegacy("booking.requestApproval"),
      createService: notSupportedLegacy("booking.createService"),
      updateService: notSupportedLegacy("booking.updateService"),
      deleteService: notSupportedLegacy("booking.deleteService"),
      listResources: notSupportedLegacy("booking.listResources"),
      createResource: notSupportedLegacy("booking.createResource"),
      updateResource: notSupportedLegacy("booking.updateResource"),
      deleteResource: notSupportedLegacy("booking.deleteResource"),
      setHours: notSupportedLegacy("booking.setHours"),
      addClosure: notSupportedLegacy("booking.addClosure"),
      publish: notSupportedLegacy("booking.publish"),
      listAppointments: notSupportedLegacy("booking.listAppointments")
    },
    repos: {
      list: notSupportedLegacy("repos.list"),
      tree: notSupportedLegacy("repos.tree"),
      readFile: notSupportedLegacy("repos.readFile"),
      search: notSupportedLegacy("repos.search"),
      listRuns: notSupportedLegacy("repos.listRuns"),
      listChanges: notSupportedLegacy("repos.listChanges"),
      getChange: notSupportedLegacy("repos.getChange"),
      proposeChange: notSupportedLegacy("repos.proposeChange"),
      addCommit: notSupportedLegacy("repos.addCommit"),
      comment: notSupportedLegacy("repos.comment")
    }
  };
}
export {
  createClient,
  patchForToolContext,
  registerBookingTools,
  registerExternalJobTools,
  registerJobTools,
  registerModulesTools,
  registerRepoTools,
  registerShopTools
};
//# sourceMappingURL=lib.js.map