/** Trusted client IP from the Caddy → Envoy hop. Do not trust leftmost X-Forwarded-For. */

const PRIVATE_V4 = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
];

const strip = (value: string) =>
  value.trim().replace(/^\[/, "").replace(/\]$/, "").replace(/:\d+$/, "");

const isPrivate = (ip: string) => {
  if (!ip || ip === "unknown" || ip === "0.0.0.0") return true;
  if (ip === "::1" || ip.toLowerCase().startsWith("fe80:") || ip.toLowerCase().startsWith("fc") || ip.toLowerCase().startsWith("fd")) {
    return true;
  }
  if (ip.includes(":") && (ip.toLowerCase().startsWith("::ffff:127.") || ip.toLowerCase().startsWith("::ffff:10.") || ip.toLowerCase().startsWith("::ffff:192.168."))) {
    return true;
  }
  return PRIVATE_V4.some((re) => re.test(ip));
};

/**
 * Walk X-Forwarded-For from the right, skip private/proxy hops, use the nearest public IP.
 * Caddy overwrites XFF with the TCP client; Envoy may append the Caddy address.
 */
export const trustedClientIp = (req: Request): string => {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const real = req.headers.get("x-real-ip") || "";
  const parts = [...forwarded.split(","), real]
    .map((item) => strip(item))
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (!isPrivate(parts[i])) return parts[i];
  }
  return parts[parts.length - 1] || "0.0.0.0";
};

export const hashIpKey = async (ip: string): Promise<string> => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`ip:${ip}`));
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
};

export const hashTargetKey = async (kind: string, value: string): Promise<string> => {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${kind}:${value.trim().toLowerCase()}`),
  );
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
};
