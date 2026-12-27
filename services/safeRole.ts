import { UserRole } from '../types';

/** Only CLIENT | DESIGNER may come from signup metadata / client form. Never ADMIN. */
export const sanitizeSignupRole = (raw: unknown): UserRole.CLIENT | UserRole.DESIGNER => {
  const value = String(raw || '').trim().toUpperCase();
  if (value === UserRole.DESIGNER || value === 'DESIGNER') return UserRole.DESIGNER;
  return UserRole.CLIENT;
};
