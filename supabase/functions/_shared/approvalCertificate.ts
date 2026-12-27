import { jsPDF } from "npm:jspdf@4.2.1";
import { LIBERATION_SANS_REGULAR_BASE64 } from "./fonts/LiberationSans-Regular.base64.ts";

export const approvalCanonicalPayload = (input: {
  eventId: string; fileId: string; projectId: string; actorUserId: string; actorRole: string;
  approvalStatus: string; approvalVersion: number; fileName: string; storagePath?: string | null;
  contentSha256?: string | null; occurredAt: string; clientComment?: string | null;
}) => [
  "VIZIUM_FILE_APPROVAL_V1", `event_id=${input.eventId}`, `file_id=${input.fileId}`,
  `project_id=${input.projectId}`, `actor_user_id=${input.actorUserId}`, `actor_role=${input.actorRole}`,
  `approval_status=${input.approvalStatus}`, `approval_version=${input.approvalVersion}`,
  `file_name=${input.fileName}`, `storage_path=${input.storagePath || ""}`,
  `content_sha256=${input.contentSha256 || ""}`, `occurred_at=${input.occurredAt}`,
  `client_comment=${input.clientComment || ""}`,
].join("\n");

export async function sha256Text(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createApprovalCertificatePdf(input: {
  projectName: string; actorName: string; payload: string; payloadSha256: string;
}): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  doc.addFileToVFS("LiberationSans-Regular.ttf", LIBERATION_SANS_REGULAR_BASE64);
  doc.addFont("LiberationSans-Regular.ttf", "LiberationSans", "normal");
  doc.setFont("LiberationSans", "normal");
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = 52;
  const line = (text: string, size = 10, muted = false) => {
    doc.setFontSize(size);
    if (muted) doc.setTextColor(92, 92, 92);
    else doc.setTextColor(28, 28, 28);
    for (const value of doc.splitTextToSize(String(text || "-"), 495) as string[]) {
      if (y + size > pageHeight - 48) { doc.addPage(); y = 52; }
      doc.text(value, 50, y);
      y += size + 5;
    }
  };
  line("ПОДТВЕРЖДЕНИЕ СОГЛАСОВАНИЯ ФАЙЛА", 14);
  line("Пространство ВИЗИУМ · серверный журнал", 9, true);
  y += 10;
  line(`Проект: ${input.projectName || "-"}`);
  line(`Участник: ${input.actorName || "-"}`);
  y += 8;
  line("Зафиксированные сервером данные", 11);
  for (const payloadLine of input.payload.split("\n")) line(payloadLine, 8, true);
  y += 8;
  line("SHA-256 канонической записи", 10);
  line(input.payloadSha256, 8);
  y += 8;
  line("Документ сформирован из неизменяемой записи file_approval_events. FORMAT_VERIFIED и SCREENED не являются результатом антивирусного сканирования.", 8, true);
  return new Uint8Array(doc.output("arraybuffer"));
}
