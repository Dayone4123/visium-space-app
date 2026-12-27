import { jsPDF } from "npm:jspdf@4.2.1";
import { LIBERATION_SANS_REGULAR_BASE64 } from "./fonts/LiberationSans-Regular.base64.ts";
import {
  CONSENT_TYPE_LABELS,
  CONSENT_TYPE_URLS,
  CURRENT_DOCUMENT_VERSION,
  type ConsentType,
} from "./legalConfig.ts";

export type ConsentSource = "registration" | "invite";

export const buildCanonicalPayload = (input: {
  userId: string;
  ipAddress: string;
  documentVersion: string;
  documentSha256?: string;
  timestamp: string;
  fullName: string;
  consentType: ConsentType;
  email?: string;
  userAgent?: string;
}) =>
  [
    "CONSENT_V2",
    `user_id=${input.userId}`,
    `ip_address=${input.ipAddress}`,
    `document_version=${input.documentVersion}`,
    `document_sha256=${input.documentSha256 || ""}`,
    `timestamp=${input.timestamp}`,
    `full_name=${input.fullName}`,
    `consent_type=${input.consentType}`,
    `email=${input.email || ""}`,
    `user_agent=${input.userAgent || ""}`,
  ].join("\n");

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const PRIVATE_NET = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
];

const looksLikeIp = (value: string) => {
  if (!value || value === "unknown" || value === "undefined") return false;
  if (value.includes(":")) return /^[0-9a-f:]+$/i.test(value.replace(/^\[|\]$/g, ""));
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    const n = Number(p);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
};

export function extractClientIp(headers: Headers): string {
  const forwarded = (headers.get("x-forwarded-for") || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const candidates = [
    headers.get("cf-connecting-ip"),
    headers.get("true-client-ip"),
    headers.get("x-real-ip"),
    ...forwarded,
  ]
    .map((value) => (value || "").trim().replace(/^\[|\]$/g, ""))
    .filter(looksLikeIp);

  const publicIp = candidates.find((ip) => !PRIVATE_NET.some((re) => re.test(ip)));
  return publicIp || candidates[0] || "0.0.0.0";
}

export function moscowTimestamp(isoUtc: string): string {
  const formatter = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(isoUtc));
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")} MSK`;
}

/**
 * Сертификат согласия использует встроенный Liberation Sans с поддержкой кириллицы.
 */
export async function createConsentCertificatePdf(input: {
  fullName: string;
  email: string;
  ipAddress: string;
  consentType: ConsentType;
  documentVersion: string;
  documentSha256?: string;
  effectiveFrom?: string | null;
  timestampIso: string;
  sha256Hash: string;
  payload: string;
}): Promise<Uint8Array> {
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  doc.addFileToVFS("LiberationSans-Regular.ttf", LIBERATION_SANS_REGULAR_BASE64);
  doc.addFont("LiberationSans-Regular.ttf", "LiberationSans", "normal");
  doc.setFont("LiberationSans", "normal");
  const black = [31, 31, 31] as const;
  const muted = [89, 89, 89] as const;
  const title = CONSENT_TYPE_LABELS[input.consentType];
  const url = CONSENT_TYPE_URLS[input.consentType];
  const topMargin = 50;
  const bottomMargin = 48;
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = topMargin;

  const draw = (text: string, size = 10, color: readonly [number, number, number] = black) => {
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
    for (const line of doc.splitTextToSize(String(text || ""), 495) as string[]) {
      if (y + size > pageHeight - bottomMargin) {
        doc.addPage();
        y = topMargin;
      }
      doc.text(line, 50, y);
      y += size + 4;
    }
  };

  draw("CONSENT CERTIFICATE", 14);
  draw("Vizium Space registry · 152-FZ / 63-FZ", 9, muted);
  y += 8;
  doc.setDrawColor(...muted);
  doc.setLineWidth(0.6);
  doc.line(50, y, 545, y);
  y += 18;

  draw("1. Subject");
  draw(`Name: ${input.fullName || "-"}`);
  draw(`Email: ${input.email || "-"}`);
  draw(`IP: ${input.ipAddress}`);
  draw(`Server time: ${moscowTimestamp(input.timestampIso)}`);
  draw(`UTC: ${input.timestampIso}`);
  y += 8;

  draw("2. Document");
  draw(`Consent type: ${input.consentType}`);
  draw(`Title: ${title}`);
  draw(`Edition: ${input.documentVersion || CURRENT_DOCUMENT_VERSION}`);
  if (input.effectiveFrom) draw(`Effective from: ${input.effectiveFrom}`);
  draw(`URL: ${url}`);
  if (input.documentSha256) {
    draw("Document SHA-256:", 9, muted);
    draw(input.documentSha256, 8);
  }
  y += 8;

  draw("3. Record SHA-256");
  draw(input.sha256Hash, 8);
  y += 8;

  draw("4. Canonical payload (UTF-8)");
  for (const line of input.payload.split("\n")) {
    draw(line, 8, muted);
  }
  y += 8;

  draw("5. Storage", 10);
  draw(
    "Primary record is stored on servers in the Russian Federation for at least 3 years. Cyrillic FIO is in consent_logs.payload_canonical.",
    8,
    muted
  );

  return new Uint8Array(doc.output("arraybuffer"));
}
