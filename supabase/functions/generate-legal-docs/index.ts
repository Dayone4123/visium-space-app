import { createClient } from "npm:@supabase/supabase-js@2.39.7";
import {
  CONSENT_BUCKET,
  CONSENT_TYPES,
  CURRENT_DOCUMENT_VERSION,
  type ConsentType,
} from "../_shared/legalConfig.ts";
import {
  buildCanonicalPayload,
  createConsentCertificatePdf,
  extractClientIp,
  sha256Hex,
  type ConsentSource,
} from "../_shared/consentCertificate.ts";
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";

declare const Deno: any;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEGAL_KEYS = new Set([
  "userId",
  "fullName",
  "consentDataTransfer",
  "consentMarketing",
  "source",
  "documents",
]);
const NAME_MAX = 200;

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "unauthorized" }, 401);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user?.id) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "invalid_payload" }, 400);
    }
    if (Object.keys(body).some((key) => !LEGAL_KEYS.has(key))) {
      return json({ error: "invalid_payload" }, 400);
    }

    const userId = String((body as { userId?: unknown }).userId || "").trim();
    if (!UUID_RE.test(userId) || user.id !== userId) {
      return json({ error: "unauthorized" }, 401);
    }
    const requestedName = String((body as { fullName?: unknown }).fullName || "").trim().slice(0, NAME_MAX);
    const consentDataTransfer = (body as { consentDataTransfer?: unknown }).consentDataTransfer === true;
    const consentMarketing = (body as { consentMarketing?: unknown }).consentMarketing === true;
    const source: ConsentSource = (body as { source?: unknown }).source === "invite" ? "invite" : "registration";
    const requestedDocs = Array.isArray((body as { documents?: unknown }).documents)
      ? (body as { documents: unknown[] }).documents.slice(0, 8)
      : [];

    const { data: profile } = await supabase
      .from("profiles")
      .select("name, email, consent_marketing")
      .eq("id", userId)
      .maybeSingle();

    const fullName = (profile?.name || requestedName || "").trim() || "—";
    const email = profile?.email || user.email || "";
    const ipAddress = extractClientIp(req.headers);
    const userAgent = (req.headers.get("user-agent") || "").slice(0, 1000);
    const createdAt = new Date().toISOString();

    // Редакцию берём из реестра на сервере, а не из тела запроса: клиент не может
    // подписаться под чужой или уже переписанной версией документа.
    const { data: activeDocs, error: docsError } = await supabase
      .from("legal_documents")
      .select("doc_type, version, effective_from, sha256_hash")
      .lte("effective_from", createdAt.slice(0, 10))
      .order("effective_from", { ascending: false })
      .order("created_at", { ascending: false });
    if (docsError || !activeDocs?.length) throw new Error("Реестр редакций временно недоступен. Попробуйте позже.");

    const docFor = (consentType: ConsentType) => {
      const docType = consentType;
      const requested = requestedDocs.find((d: any) => d.type === docType);
      // Accept only the exact published document shown by the requesting client.
      // Old clients without a version request use the deterministic latest entry.
      const row = activeDocs.find((d: any) => d.doc_type === docType
        && (!requested || (d.version === requested.version && d.sha256_hash === requested.sha256)));
      if (!row?.sha256_hash) throw new Error("Показанная редакция документов ещё не опубликована на сервере. Обновите страницу позже.");
      return {
        version: row.version,
        sha256: row.sha256_hash,
        effectiveFrom: row.effective_from,
      };
    };

    if (!consentDataTransfer) throw new Error("Согласие на передачу данных обязательно для совместной работы в проекте.");
    const types: ConsentType[] = [
      CONSENT_TYPES.PERSONAL_DATA_CONSENT,
      CONSENT_TYPES.TERMS_OF_SERVICE,
      CONSENT_TYPES.DATA_TRANSFER,
    ];
    if (consentMarketing) types.push(CONSENT_TYPES.MARKETING_CONSENT);

    const records: Array<Record<string, unknown>> = [];
    types.forEach(docFor);

    for (const consentType of types) {
      const doc = docFor(consentType);
      const documentVersion = doc.version;

      const { data: existing } = await supabase
        .from("consent_logs")
        .select("id, consent_type, document_version, document_sha256, ip_address, pdf_path, sha256_hash, created_at")
        .eq("user_id", userId)
        .eq("consent_type", consentType)
        .eq("document_version", documentVersion)
        .maybeSingle();

      if (existing) {
        if (existing.document_sha256 !== doc.sha256) {
          throw new Error("Сохранённое согласие этой версии не связано с опубликованным документом. Обратитесь в поддержку.");
        }
        if (consentType === CONSENT_TYPES.MARKETING_CONSENT && profile?.consent_marketing !== true) {
          const { error: grantEventError } = await supabase
            .from("consent_status_events")
            .insert({
              user_id: userId,
              consent_type: CONSENT_TYPES.MARKETING_CONSENT,
              event_type: "GRANTED",
              created_at: createdAt,
              source,
            });
          if (grantEventError) throw grantEventError;
        }
        records.push(existing);
        continue;
      }

      const id = crypto.randomUUID();
      const payload = buildCanonicalPayload({
        userId,
        ipAddress,
        documentVersion,
        documentSha256: doc.sha256,
        timestamp: createdAt,
        fullName,
        consentType,
        email,
        userAgent,
      });
      const sha256Hash = await sha256Hex(payload);
      let pdfPath = "";
      try {
        const pdfBytes = await createConsentCertificatePdf({
          fullName,
          email,
          ipAddress,
          consentType,
          documentVersion,
          documentSha256: doc.sha256,
          effectiveFrom: doc.effectiveFrom,
          timestampIso: createdAt,
          sha256Hash,
          payload,
        });
        pdfPath = `${userId}/${consentType}_${id}.pdf`;
        const { error: uploadError } = await supabase.storage
          .from(CONSENT_BUCKET)
          .upload(pdfPath, pdfBytes, {
            contentType: "application/pdf",
            upsert: true,
          });
        if (uploadError) {
          console.error("consent pdf upload failed", uploadError.message);
          pdfPath = "";
        }
      } catch (pdfErr: any) {
        console.error("consent pdf failed", String(pdfErr?.message || pdfErr).slice(0, 180));
        pdfPath = "";
      }

      const row = {
        id,
        user_id: userId,
        consent_type: consentType,
        document_version: documentVersion,
        document_sha256: doc.sha256,
        document_effective_from: doc.effectiveFrom,
        ip_address: ipAddress,
        user_agent: userAgent,
        pdf_path: pdfPath,
        sha256_hash: sha256Hash,
        created_at: createdAt,
        full_name: fullName,
        email,
        payload_canonical: payload,
        source,
      };

      const { data: inserted, error: insertError } = await supabase
        .from("consent_logs")
        .insert(row)
        .select("id, consent_type, document_version, document_sha256, ip_address, pdf_path, sha256_hash, created_at")
        .single();

      if (insertError) {
        if (String(insertError.message || "").includes("consent_logs_user_type_version_uidx")) {
          const { data: raced } = await supabase
            .from("consent_logs")
            .select("id, consent_type, document_version, document_sha256, ip_address, pdf_path, sha256_hash, created_at")
            .eq("user_id", userId)
            .eq("consent_type", consentType)
            .eq("document_version", documentVersion)
            .maybeSingle();
          if (raced) {
            records.push(raced);
            continue;
          }
        }
        throw insertError;
      }

      records.push(inserted);
    }

    await supabase.from("profiles").update({
      consent_privacy: true,
      consent_terms: true,
      consent_data_transfer: consentDataTransfer,
      consent_marketing: consentMarketing,
      consent_at: createdAt,
      consent_ip: ipAddress,
    }).eq("id", userId);

    return json({
      success: true,
      ip: ipAddress,
      accepted_at: createdAt,
      document_version: docFor(CONSENT_TYPES.PERSONAL_DATA_CONSENT).version,
      records,
    });
  } catch (error: any) {
    const message = String(error?.message || "");
    console.error("generate-legal-docs failed", message.slice(0, 180));
    const known = [
      "Согласие на передачу данных обязательно для совместной работы в проекте.",
      "Реестр редакций временно недоступен. Попробуйте позже.",
      "Показанная редакция документов ещё не опубликована на сервере. Обновите страницу позже.",
      "Сохранённое согласие этой версии не связано с опубликованным документом. Обратитесь в поддержку.",
    ];
    if (known.includes(message)) return json({ error: message }, 400);
    return json({ error: "consent_failed" }, 400);
  }
});
