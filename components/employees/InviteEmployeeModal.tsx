import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Modal } from '../Modal';
import { Invite, OrgRole } from '../../types';
import { PermissionMatrix } from './PermissionMatrix';
import { defaultPermissionsForRole, ORG_ROLE_LABELS } from '../../services/orgPermissions';
import { sendInvite } from '../../services/orgService';

interface InviteEmployeeModalProps {
  isOpen: boolean;
  organizationId: string;
  onClose: () => void;
  onSent: (invite: Invite, eventId: string) => void;
}

export const InviteEmployeeModal: React.FC<InviteEmployeeModalProps> = ({
  isOpen,
  organizationId,
  onClose,
  onSent,
}) => {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole.LEAD_DESIGNER | OrgRole.EMPLOYEE>(OrgRole.EMPLOYEE);
  const [permissions, setPermissions] = useState<string[]>(defaultPermissionsForRole(OrgRole.EMPLOYEE));
  const [submitting, setSubmitting] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setEmail('');
    setRole(OrgRole.EMPLOYEE);
    setPermissions(defaultPermissionsForRole(OrgRole.EMPLOYEE));
  }, [isOpen]);

  const handleRoleChange = (next: OrgRole.LEAD_DESIGNER | OrgRole.EMPLOYEE) => {
    setRole(next);
    setPermissions(defaultPermissionsForRole(next));
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      toast.error('Укажите рабочий email сотрудника');
      return;
    }

    lock.current = true;
    setSubmitting(true);
    try {
      const issued = await sendInvite({
        organizationId,
        email: trimmed,
        role,
        permissions,
      });
      if (!issued.inviteUrl) {
        throw new Error('Не удалось создать ссылку приглашения');
      }
      try {
        await navigator.clipboard.writeText(issued.inviteUrl);
        toast.success('Приглашение создано. Ссылка скопирована');
      } catch {
        toast.success('Приглашение создано');
      }
      onSent(issued.invite, issued.eventId);
      onClose();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('invites_pending_email_per_org') || msg.includes('duplicate')) {
        toast.error('Этому адресу уже отправлено приглашение');
      } else {
        toast.error(msg || 'Не удалось отправить приглашение');
      }
    } finally {
      setSubmitting(false);
      lock.current = false;
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Пригласить сотрудника" maxWidth="max-w-2xl">
      <form onSubmit={handleSendInvite} className="space-y-5">
        <div>
          <label className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="designer@studio.ru"
            className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">Должность</label>
          <select
            value={role}
            onChange={(e) => handleRoleChange(e.target.value as OrgRole.LEAD_DESIGNER | OrgRole.EMPLOYEE)}
            className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm"
          >
            <option value={OrgRole.EMPLOYEE}>{ORG_ROLE_LABELS[OrgRole.EMPLOYEE]}</option>
            <option value={OrgRole.LEAD_DESIGNER}>{ORG_ROLE_LABELS[OrgRole.LEAD_DESIGNER]}</option>
          </select>
        </div>

        <PermissionMatrix role={role} permissions={permissions} onChange={setPermissions} />

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 bg-brand-900 text-white rounded-md text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
        >
          {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
          Отправить приглашение
        </button>
      </form>
    </Modal>
  );
};
