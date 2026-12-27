export const registrationIdentity = (input: unknown, nonce: string): Record<string, unknown> => {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_registration");
  const data = input as Record<string, unknown>;
  const name = typeof data.full_name === "string" ? data.full_name.replace(/\s+/g, " ").trim() : "";
  if (name.length > 120 || name.split(" ").length < 2 || !["CLIENT", "DESIGNER"].includes(String(data.role)) || data.consent_privacy !== true || data.consent_terms !== true || data.consent_data_transfer !== true) throw new Error("invalid_registration");
  return { full_name: name, name, first_name: name.split(" ")[0], last_name: name.split(" ").slice(1).join(" "), role: data.role,
    consent_privacy: true, consent_terms: true, consent_data_transfer: true, consent_marketing: data.consent_marketing === true,
    agreed_to_terms: true, agreed_at: new Date().toISOString(), registration_nonce: nonce, password_setup_pending: true };
};
