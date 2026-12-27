export type MaxNotificationFilterKey =
  | "support"
  | "registration"
  | "deletion"
  | "moderation"
  | "studio"
  | "files"
  | "comments"
  | "decisions"
  | "chat"
  | "project";

type FilterDefinition = {
  key: MaxNotificationFilterKey;
  label: string;
  roles: readonly string[];
};

export const MAX_NOTIFICATION_FILTERS: readonly FilterDefinition[] = [
  { key: "support", label: "Поддержка", roles: ["ADMIN", "DESIGNER", "CLIENT"] },
  { key: "registration", label: "Регистрации", roles: ["ADMIN", "DESIGNER"] },
  { key: "deletion", label: "Заявки на удаление", roles: ["ADMIN", "DESIGNER", "CLIENT"] },
  { key: "moderation", label: "Безопасность", roles: ["ADMIN"] },
  { key: "studio", label: "Студия", roles: ["ADMIN", "DESIGNER"] },
  { key: "files", label: "Новые файлы", roles: ["DESIGNER", "CLIENT"] },
  { key: "comments", label: "Комментарии", roles: ["DESIGNER", "CLIENT"] },
  { key: "decisions", label: "Утверждения и правки", roles: ["DESIGNER", "CLIENT"] },
  { key: "chat", label: "Сообщения проекта", roles: ["DESIGNER", "CLIENT"] },
  { key: "project", label: "Проекты и этапы", roles: ["ADMIN", "DESIGNER", "CLIENT"] },
];

const FILTER_KEYS = new Set(MAX_NOTIFICATION_FILTERS.map(({ key }) => key));

export const filtersForRole = (role: unknown) => {
  const normalizedRole = String(role || "CLIENT").toUpperCase();
  return MAX_NOTIFICATION_FILTERS.filter(({ roles }) => roles.includes(normalizedRole));
};

export const normalizeDisabledMaxFilters = (value: unknown): MaxNotificationFilterKey[] => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).filter((key): key is MaxNotificationFilterKey => FILTER_KEYS.has(key as MaxNotificationFilterKey)))];
};

export const maxFilterForNotification = (
  eventType: unknown,
  category: unknown,
): MaxNotificationFilterKey => {
  const event = String(eventType || "").toUpperCase();
  const group = String(category || "").toUpperCase();

  if (event.includes("SUPPORT") || group === "SUPPORT") return "support";
  if (event === "REGISTRATION" || event === "DESIGNER_CLIENT_JOINED") return "registration";
  if (event.includes("DELETION") || event.includes("DELETE") || group === "DELETION") return "deletion";
  if (event.includes("MODERATION")) return "moderation";
  if (event.includes("STUDIO") || event.includes("INVITE")) return "studio";
  if (event.includes("DECISION")) return "decisions";
  if (event.includes("COMMENT") || group === "COMMENT") return "comments";
  if (event.includes("CHAT_MESSAGE") || group === "CHAT") return "chat";
  if (event.includes("FILE") || group === "FILE") return "files";
  return "project";
};

export const isMaxNotificationEnabled = (
  disabledFilters: unknown,
  eventType: unknown,
  category: unknown,
) => !normalizeDisabledMaxFilters(disabledFilters).includes(maxFilterForNotification(eventType, category));
