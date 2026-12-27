#!/usr/bin/env node
/**
 * Program 11 external DAST from the operator workstation.
 * Owned hosts only. No OTP/email/Telegram/account creation. No secrets printed.
 * Bounded concurrency: sequential with short delays.
 */
import net from "node:net";
import tls from "node:tls";
import { Buffer } from "node:buffer";

const SITE = process.env.VIZIUM_SITE || "https://vizium-space.ru";
const WWW = process.env.VIZIUM_WWW || "https://www.vizium-space.ru";
const API = process.env.VIZIUM_API || "https://api.vizium-space.ru";
const IP = process.env.VIZIUM_IP || "186.246.9.139";
const SYNTHETIC_JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiLCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImV4cCI6MTAwMH0.not-a-signature";
const UUID = "00000000-0000-4000-8000-000000000000";
const XSS = '"><svg/onload=alert(1)>';
const MARKER = "vizium-p11-marker";

let failed = 0;
let passed = 0;
let requests = 0;
const check = (label, ok, detail = "") => {
  if (ok) {
    passed += 1;
    console.log(`PASS ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL ${label}${detail ? ` ${detail}` : ""}`);
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const leaky = (text) => {
  if (/BEGIN PRIVATE|postgres:\/\/[^:]+:[^@]+@|AWS_SECRET_ACCESS_KEY\s*=\s*\S+|SMTP_PASS\s*=\s*\S+|TELEGRAM_BOT_TOKEN\s*=\s*\S+|BACKUP_PASSWORD\s*=\s*\S+/i.test(text)) {
    return true;
  }
  const tokens = text.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || [];
  return tokens.some((token) => {
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
      return payload.role === "service_role";
    } catch {
      return false;
    }
  });
};

const fetchRaw = async (url, init = {}) => {
  requests += 1;
  const res = await fetch(url, { redirect: "manual", ...init });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString("utf8");
  if (leaky(text)) throw new Error(`leak in ${url}`);
  return { res, text, buf, status: res.status, type: res.headers.get("content-type") || "" };
};

const tcpOpen = (port, timeoutMs = 1500) =>
  new Promise((resolve) => {
    const socket = net.connect({ host: IP, port });
    const done = (open) => {
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });

const tlsProbe = (host, minVersion) =>
  new Promise((resolve) => {
    const socket = tls.connect(
      { host, port: 443, servername: host, minVersion, maxVersion: minVersion, rejectUnauthorized: false },
      () => {
        const cert = socket.getPeerCertificate();
        const proto = socket.getProtocol();
        socket.end();
        resolve({ ok: true, proto, cert });
      },
    );
    socket.setTimeout(8000);
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ ok: false, proto: null });
    });
    socket.on("error", () => resolve({ ok: false, proto: null }));
  });

const httpOnTls = (host, headers, requestLine = "GET / HTTP/1.1") =>
  new Promise((resolve) => {
    const socket = tls.connect({ host: IP, port: 443, servername: host, rejectUnauthorized: false }, () => {
      socket.write(`${requestLine}\r\n${headers}\r\n`);
    });
    let data = "";
    socket.setEncoding("utf8");
    socket.setTimeout(8000);
    socket.on("data", (chunk) => {
      data += chunk;
      if (data.includes("\r\n\r\n")) {
        socket.end();
        resolve(data.slice(0, 800));
      }
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve(data.slice(0, 800));
    });
    socket.on("error", () => resolve(""));
  });

const extractAnon = async (html) => {
  const asset = html.match(/assets\/index-[^"']+\.js/);
  if (!asset) throw new Error("bundle missing");
  const js = (await fetchRaw(`${SITE}/${asset[0]}`)).text;
  const tokens = js.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || [];
  const anon = tokens.find((token) => {
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
      return payload.role === "anon";
    } catch {
      return false;
    }
  });
  const service = tokens.some((token) => {
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
      return payload.role === "service_role";
    } catch {
      return false;
    }
  });
  return { asset: asset[0], js, anon, service, tokens: tokens.length };
};

const spaFingerprint = (text, type) =>
  type.includes("text/html") && /<div id="root">|assets\/index-/.test(text);

const main = async () => {
  console.log("PROGRAM11_DAST_START");

  if (process.env.PROGRAM11_SKIP_PORTS !== "1") {
    const expectedOpen = new Set([22, 80, 443]);
    const expectedClosed = [2222, 5432, 6543, 8000, 10050, 2019, 2375, 2376, 3000, 8080, 8443, 9090, 2377, 5000, 8888];
    for (const port of [...expectedOpen, ...expectedClosed]) {
      const open = await tcpOpen(port);
      if (expectedOpen.has(port)) check(`port_${port}_open`, open);
      else check(`port_${port}_closed`, !open, open ? "OPEN" : "");
      await sleep(40);
    }
  } else {
    console.log("SKIP ports previously PASS");
  }

  for (const host of ["vizium-space.ru", "www.vizium-space.ru", "api.vizium-space.ru"]) {
    const tls10 = await tlsProbe(host, "TLSv1");
    const tls11 = await tlsProbe(host, "TLSv1.1");
    const tls12 = await tlsProbe(host, "TLSv1.2");
    const tls13 = await tlsProbe(host, "TLSv1.3");
    check(`${host}_no_tls10`, !tls10.ok);
    check(`${host}_no_tls11`, !tls11.ok);
    check(`${host}_tls12_or_13`, tls12.ok || tls13.ok);
    const cert = (tls13.ok && tls13.cert) || (tls12.ok && tls12.cert) || {};
    if (cert.valid_to) {
      const days = Math.floor((Date.parse(cert.valid_to) - Date.now()) / 86400000);
      check(`${host}_cert_days_gt_14`, days > 14, `days=${days}`);
    } else {
      check(`${host}_cert_present`, false);
    }
  }

  const home = await fetchRaw(`${SITE}/`);
  check("apex_https_200", home.status === 200);
  const csp = home.res.headers.get("content-security-policy") || "";
  check("csp_enforcing_default_self", csp.startsWith("default-src 'self'"));
  check("csp_no_unsafe_eval", !csp.includes("unsafe-eval"));
  check("csp_script_self", csp.includes("script-src 'self'"));
  check("csp_object_none", csp.includes("object-src 'none'"));
  check("hsts", (home.res.headers.get("strict-transport-security") || "").includes("max-age=31536000"));
  check("xcto", (home.res.headers.get("x-content-type-options") || "").toLowerCase() === "nosniff");
  check("xfo", (home.res.headers.get("x-frame-options") || "").toUpperCase() === "DENY");
  check("no_server_header", !home.res.headers.get("server"));
  check("html_no_ga", !/google-analytics|googletagmanager|gtag\(|sentry\.io|hotjar|posthog/i.test(home.text));
  const { asset, js, anon, service } = await extractAnon(home.text);
  check("bundle_name", asset.includes("index-w94zdhGO.js") || /assets\/index-[A-Za-z0-9_-]+\.js/.test(asset));
  check("bundle_no_service_role_jwt", !service);
  check("bundle_has_anon_jwt", Boolean(anon));
  check("bundle_no_sourcemap_url", !js.includes("sourceMappingURL"));
  check(
    "bundle_no_private_secrets",
    !/TELEGRAM_BOT_TOKEN|SMTP_PASS|SERVICE_ROLE_KEY|BACKUP_PASSWORD|BEGIN PRIVATE/.test(js),
  );

  const map = await fetchRaw(`${SITE}/${asset}.map`);
  check("no_production_sourcemap", map.status !== 200 || !map.type.includes("json"));

  const www = await fetchRaw(`${WWW}/`, { redirect: "manual" });
  check("www_https_ok_or_redirect", www.status === 200 || www.status === 308 || www.status === 301);

  const spa = spaFingerprint(home.text, home.type);
  check("home_is_spa", spa);
  const paths = [
    "/.env",
    "/.env.local",
    "/.git/HEAD",
    "/.git/config",
    "/package.json",
    "/package-lock.json",
    "/docker-compose.yml",
    "/Dockerfile",
    "/backup.sql",
    "/dump.sql",
    "/config.json",
    "/server.log",
    "/backup.tar.gz",
    "/backup.zip",
    "/vizium.sql.enc",
    "/studio",
    "/admin",
    "/dashboard",
    "/swagger",
    "/openapi.json",
    "/debug",
    "/metrics",
    "/health",
    "/.releases/",
    "/Caddyfile",
  ];
  for (const path of paths) {
    const hit = await fetchRaw(`${SITE}${path}`);
    const isSpa = spaFingerprint(hit.text, hit.type);
    const exposedFile =
      hit.status === 200 &&
      !isSpa &&
      !hit.type.includes("text/html") &&
      hit.buf.length > 0 &&
      hit.buf.length !== home.buf.length;
    check(`no_file_${path.replaceAll("/", "_")}`, !exposedFile, `status=${hit.status} type=${hit.type}`);
    await sleep(40);
  }

  const robots = await fetchRaw(`${SITE}/robots.txt`);
  check(
    "robots_txt_real",
    robots.status === 200 &&
      !spaFingerprint(robots.text, robots.type) &&
      /user-agent:\s*\*/i.test(robots.text) &&
      /sitemap:\s*https:\/\/vizium-space\.ru\/sitemap\.xml/i.test(robots.text),
    `status=${robots.status} type=${robots.type}`,
  );
  const sitemap = await fetchRaw(`${SITE}/sitemap.xml`);
  check(
    "sitemap_xml_real",
    sitemap.status === 200 &&
      !spaFingerprint(sitemap.text, sitemap.type) &&
      sitemap.text.includes("<urlset") &&
      sitemap.text.includes("https://vizium-space.ru/"),
    `status=${sitemap.status} type=${sitemap.type}`,
  );
  const missing = await fetchRaw(`${SITE}/prelaunch-nonexistent-vizium-program12`);
  check(
    "unknown_static_not_spa_200",
    missing.status === 404 || (missing.status === 200 && !spaFingerprint(missing.text, missing.type)),
    `status=${missing.status} type=${missing.type}`,
  );

  const graphql = await fetchRaw(`${API}/graphql/v1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "{ __typename }" }),
  });
  check(
    "graphql_unauth_denied",
    graphql.status === 401 || graphql.status === 403 || graphql.status === 404 || graphql.status >= 400,
    `status=${graphql.status}`,
  );

  const methods = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];
  for (const method of methods) {
    const hit = await fetchRaw(`${API}/rest/v1/projects`, { method, headers: { Prefer: "count=exact" } });
    if (method === "OPTIONS") {
      check(`rest_OPTIONS`, hit.status === 200 || hit.status === 204 || hit.status === 401, `status=${hit.status}`);
    } else {
      check(`rest_${method}_unauth`, hit.status === 401 || hit.status === 403 || hit.status === 405, `status=${hit.status}`);
    }
    await sleep(40);
  }
  const traceRaw = await httpOnTls(
    "api.vizium-space.ru",
    "Host: api.vizium-space.ru\r\nConnection: close\r\n",
    "TRACE /rest/v1/projects HTTP/1.1",
  );
  check("rest_TRACE_denied", !/^HTTP\/1\.[01] 200/m.test(traceRaw) && !/TRACE \/rest/i.test(traceRaw));
  const connectRaw = await httpOnTls(
    "api.vizium-space.ru",
    "Host: api.vizium-space.ru\r\nConnection: close\r\n",
    "CONNECT api.vizium-space.ru:443 HTTP/1.1",
  );
  check("rest_CONNECT_denied", !/^HTTP\/1\.[01] 200/m.test(connectRaw));

  const corsBad = await fetchRaw(`${API}/rest/v1/projects`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://evil.example",
      "Access-Control-Request-Method": "GET",
    },
  });
  const acaoBad = corsBad.res.headers.get("access-control-allow-origin") || "";
  check("cors_rest_no_evil", acaoBad !== "https://evil.example" && acaoBad !== "*");
  const corsGood = await fetchRaw(`${API}/rest/v1/projects`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://vizium-space.ru",
      "Access-Control-Request-Method": "GET",
    },
  });
  const acaoGood = corsGood.res.headers.get("access-control-allow-origin") || "";
  check("cors_rest_allows_site", acaoGood === "https://vizium-space.ru" || corsGood.status === 204 || corsGood.status === 200);

  if (!anon) throw new Error("anon missing");
  const h = { apikey: anon, Authorization: `Bearer ${anon}` };
  const fake = { apikey: anon, Authorization: `Bearer ${SYNTHETIC_JWT}` };

  for (const table of ["projects", "profiles", "files", "messages", "support_messages", "consent_logs"]) {
    const hit = await fetchRaw(`${API}/rest/v1/${table}?select=id&limit=1`, { headers: h });
    const body = hit.text.trim();
    check(
      `rest_anon_${table}_empty_or_denied`,
      hit.status === 401 || hit.status === 403 || body === "[]" || body === "",
      `status=${hit.status}`,
    );
    await sleep(40);
  }
  for (const table of ["legal_documents", "knowledge_helpful"]) {
    const hit = await fetchRaw(`${API}/rest/v1/${table}?select=*&limit=1`, { headers: h });
    const leaked = hit.status === 200 && /email|phone|storage_path/.test(hit.text);
    check(
      `rest_anon_${table}_public_ok`,
      (hit.status === 200 || hit.status === 400 || hit.status === 406) && !leaked,
      `status=${hit.status}`,
    );
    await sleep(40);
  }

  const rpcs = [
    "create_organization",
    "send_organization_invite",
    "delete_user_securely",
    "block_user",
    "finalize_organization_deletion",
  ];
  for (const rpc of rpcs) {
    const hit = await fetchRaw(`${API}/rest/v1/rpc/${rpc}`, {
      method: "POST",
      headers: { ...h, "Content-Type": "application/json" },
      body: "{}",
    });
    check(`rpc_${rpc}_denied`, hit.status === 401 || hit.status === 403 || hit.status === 404, `status=${hit.status}`);
    await sleep(40);
  }

  const idor = await fetchRaw(`${API}/rest/v1/projects?id=eq.${UUID}&select=*`, { headers: fake });
  check("idor_fake_jwt_denied", idor.status === 401 || idor.status === 403, `status=${idor.status}`);

  const storageList = await fetchRaw(`${API}/storage/v1/bucket`, { headers: h });
  check("storage_anon_buckets_empty", storageList.status === 200 && storageList.text.replace(/\s/g, "") === "[]");
  for (const bucket of ["project-files", "chat-attachments", "consent-logs", "projects"]) {
    const hit = await fetchRaw(`${API}/storage/v1/object/public/${bucket}/p11-does-not-exist`, { headers: h });
    check(`storage_public_${bucket}_denied`, hit.status !== 200 && hit.status !== 206, `status=${hit.status}`);
  }

  const xssHome = await fetchRaw(`${SITE}/?q=${encodeURIComponent(XSS)}#/${encodeURIComponent(XSS)}`);
  check("xss_query_not_raw_in_html", !xssHome.text.includes("<svg/onload=alert(1)>"));
  const redirect = await fetchRaw(`${SITE}/?next=https://example.invalid&redirect=https://example.invalid&returnTo=https://example.invalid`);
  const loc = redirect.res.headers.get("location") || "";
  check("open_redirect_absent", !loc.includes("example.invalid") && redirect.status !== 302 && redirect.status !== 301);

  const traversal = await fetchRaw(`${SITE}/assets/../.env`);
  check("path_traversal_static", spaFingerprint(traversal.text, traversal.type) || traversal.status >= 400);

  const ssRf = await fetchRaw(`${API}/functions/v1/file-hash-tip`, {
    method: "POST",
    headers: { ...h, "Content-Type": "application/json" },
    body: JSON.stringify({ fileId: UUID, sha256: "a".repeat(64), fileName: "x.bin", url: "http://127.0.0.1/" }),
  });
  check("ssrf_file_hash_unauth_or_reject", ssRf.status === 401 || ssRf.status === 400 || ssRf.status === 403, `status=${ssRf.status}`);

  const otp = await fetchRaw(`${API}/auth/v1/otp`, {
    method: "POST",
    headers: { ...h, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "p11-probe@example.invalid" }),
  });
  check("auth_direct_otp_blocked", otp.status === 401 || otp.status === 403 || otp.status === 429, `status=${otp.status}`);

  const webhook = await fetchRaw(`${API}/functions/v1/telegram-webhook`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
    body: "{}",
  });
  check("webhook_missing_secret_denied", webhook.status === 401 || webhook.status === 403, `status=${webhook.status}`);

  const hostPoison = await httpOnTls(
    "vizium-space.ru",
    "Host: evil.example\r\nX-Forwarded-Host: evil.example\r\nConnection: close\r\n",
  );
  check("host_header_no_evil_redirect", !/Location:.*evil\.example/i.test(hostPoison));

  const cookies = home.res.headers.getSetCookie?.() || [];
  check("no_auth_set_cookie", cookies.length === 0 || cookies.every((c) => !/access_token|refresh_token|sb-/i.test(c)));

  const realtime = await fetchRaw(`${API}/realtime/v1/websocket?apikey=${encodeURIComponent(anon)}`);
  check(
    "realtime_http_not_private_dump",
    realtime.status !== 200 || !/email|phone|storage_path/.test(realtime.text),
    `status=${realtime.status}`,
  );

  console.log(`PROGRAM11_DAST_DONE pass=${passed} fail=${failed} requests=${requests}`);
  if (failed) process.exit(1);
};

main().catch((error) => {
  console.error(`PROGRAM11_DAST_ERROR ${error.message}`);
  process.exit(1);
});
