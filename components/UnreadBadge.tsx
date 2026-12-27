
import React, { useEffect, useState } from 'react';
import { supabase } from '../services/supabase';
import { isAdminActorRole } from '../services/orgPermissions';

interface UnreadBadgeProps {
  projectId: string;
  currentUserId: string;
}

export const UnreadBadge: React.FC<UnreadBadgeProps> = ({ projectId, currentUserId }) => {
  const [count, setCount] = useState(0);

  const fetchUnreadCount = async () => {
    const { data, error } = await supabase
      .from('messages')
      .select('id, sender:profiles!sender_id(role)')
      .eq('project_id', projectId)
      .eq('is_read', false)
      .neq('sender_id', currentUserId);

    if (error) return;
    const visible = (data || []).filter((row: { sender?: { role?: string } | { role?: string }[] }) => {
      const sender = Array.isArray(row.sender) ? row.sender[0] : row.sender;
      return !isAdminActorRole(sender?.role);
    });
    setCount(visible.length);
  };

  useEffect(() => {
    if (!projectId || !currentUserId) return;

    // 1. Initial fetch
    fetchUnreadCount();

    // 2. Real-time subscription
    const channel = supabase
      .channel(`unread-badge-${projectId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `project_id=eq.${projectId}` },
        () => {
          // Re-fetch on any message change in this project (insert or update read status)
          fetchUnreadCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [projectId, currentUserId]);

  if (count === 0) return null;

  return (
    <span className="flex h-4 min-w-[1rem] px-1 items-center justify-center rounded-full bg-[#ff3b30] text-[9px] font-bold text-white shadow-sm ml-auto animate-pulse">
      {count > 99 ? '99+' : count}
    </span>
  );
};
