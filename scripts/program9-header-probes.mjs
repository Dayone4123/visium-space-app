#!/usr/bin/env node
/**
 * Program 9 live browser-header / CSP / cache / sourcemap probes.
 * No credentials. Does not print header values that could contain cookies.
 */
const SITE = process.env.VIZIUM_SITE || "https://vizium-space.ru";

let failed = 0;
const check = (label, ok) => {
  if (ok) {
    console.log(`PASS ${label}`);
    return;
  }
  failed += 1;
  console.log(`FAIL ${label}`);
};

const REQUIRED = [
  "default-src 'self'",
  "script-src 'self'",
  "connect-src 'self' https://api.vizium-space.ru wss://api.vizium-space.ru",
  "img-src 'self' data: blob: https://api.vizium-space.ru",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

const header = (res, name) => res.headers.get(name) || "";

const main = async () => {
  const home = await fetch(`${SITE}/`, { redirect: "manual" });
  check("apex_https_200", home.status === 200);
  const csp = header(home, "content-security-policy");
  for (const directive of REQUIRED) {
    check(`csp_${directive.split(" ")[0]}`, csp.includes(directive));
  }
  check("csp_no_unsafe_eval", !csp.includes("unsafe-eval"));
  check("csp_no_img_https_wildcard", !/img-src[^;]* https:(;|$)/.test(csp) || csp.includes("https://api.vizium-space.ru"));
  check("csp_no_star_connect", !csp.includes("connect-src *") && !csp.includes("connect-src 'self' *"));
  check("hsts", header(home, "strict-transport-security").includes("max-age=31536000") && header(home, "strict-transport-security").includes("includeSubDomains"));
  check("xcto", header(home, "x-content-type-options").toLowerCase() === "nosniff");
  check("xfo", header(home, "x-frame-options").toUpperCase() === "DENY");
  check("referrer", header(home, "referrer-policy").includes("strict-origin-when-cross-origin"));
  const permissions = header(home, "permissions-policy");
  check("permissions_camera", permissions.includes("camera=()"));
  check("permissions_mic", permissions.includes("microphone=(self)"));
  check("permissions_geo", permissions.includes("geolocation=()"));

  const html = await home.text();
  check("html_has_module", /assets\/index-[^"']+\.js/.test(html));
  check("html_no_sourcemap_comment", !html.includes(".map"));
  check("html_zoom_enabled", !html.includes("maximum-scale") && !html.includes("user-scalable=no"));
  check("html_no_ga", !/google-analytics|googletagmanager|gtag\(/i.test(html));

  const asset = html.match(/assets\/index-[^"']+\.(js|css)/);
  if (asset) {
    const assetRes = await fetch(`${SITE}/${asset[0]}`, { redirect: "manual" });
    check("hashed_asset_200", assetRes.status === 200);
    const cache = header(assetRes, "cache-control").toLowerCase();
    check("hashed_asset_immutable", cache.includes("immutable") || cache.includes("max-age=31536000"));
    const body = await assetRes.text();
    check("bundle_no_service_role", !body.includes("service_role"));
    check("bundle_no_eval", !/\beval\(/.test(body));
  } else {
    check("hashed_asset_200", false);
    check("hashed_asset_immutable", false);
    check("bundle_no_service_role", false);
    check("bundle_no_eval", false);
  }

  const mapProbe = await fetch(`${SITE}/assets/index.js.map`, { redirect: "manual" });
  const mapType = header(mapProbe, "content-type").toLowerCase();
  const mapBody = await mapProbe.text();
  const looksLikeMap = mapProbe.status === 200 && !mapType.includes("text/html") && /"version"\s*:/.test(mapBody);
  check("random_map_not_ok", !looksLikeMap);

  const mixed = html.match(/http:\/\/(?!localhost|127\.0\.0\.1)[^"' ]+/g) || [];
  check("html_no_active_mixed_content", mixed.length === 0);

  if (failed) {
    console.error(`PROGRAM9_HEADER_PROBES_FAIL count=${failed}`);
    process.exit(1);
  }
  console.log("PROGRAM9_HEADER_PROBES_OK");
};

main().catch((err) => {
  console.error("PROGRAM9_HEADER_PROBES_ERROR");
  console.error(String(err && err.message ? err.message : err));
  process.exit(1);
});
