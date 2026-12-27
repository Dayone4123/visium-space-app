-- First, drop the old function since we might be changing the return table structure
DROP FUNCTION IF EXISTS public.get_designer_chats_summary(uuid);

-- Recreate the get_designer_chats_summary function to include client_id and cast project_id to text
CREATE OR REPLACE FUNCTION public.get_designer_chats_summary(p_designer_id uuid)
 RETURNS TABLE(project_id text, project_name text, client_id uuid, client_name text, client_email text, client_avatar text, unread_count bigint, last_message text, last_message_date timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  RETURN QUERY
  SELECT 
    p.id::text as project_id,
    p.name as project_name,
    p.client_id as client_id,
    c.name as client_name,
    c.email as client_email,
    c.avatar_url as client_avatar,
    COUNT(m.id) FILTER (WHERE m.is_read = false AND m.sender_id != p_designer_id) as unread_count,
    (
      SELECT text 
      FROM messages 
      WHERE project_id = p.id 
      ORDER BY created_at DESC 
      LIMIT 1
    ) as last_message,
    (
      SELECT created_at 
      FROM messages 
      WHERE project_id = p.id 
      ORDER BY created_at DESC 
      LIMIT 1
    ) as last_message_date
  FROM projects p
  JOIN profiles c ON p.client_id = c.id
  LEFT JOIN messages m ON p.id = m.project_id
  WHERE p.designer_id = p_designer_id
  GROUP BY p.id, p.name, p.client_id, c.id, c.name, c.email, c.avatar_url
  
  UNION ALL
  
  -- Support Chat for Designer (Pseudo-project)
  SELECT 
    'support-' || p_designer_id::text as project_id,
    'Чат с поддержкой'::text as project_name,
    p_designer_id as client_id, -- Maps back to the designer themselves for convenience, or null. Wait, Designer chat to support. Notifications would go to admin, not client. We leave client_id as Designer
    'Центр Поддержки'::text as client_name,
    ''::text as client_email,
    'SUPPORT_ICON'::text as client_avatar,
    COUNT(sm.id) FILTER (WHERE sm.is_read = false AND sm.sender_type = 'admin') as unread_count, -- unread from admin
    (
      SELECT payload 
      FROM support_messages 
      WHERE user_id = p_designer_id 
      ORDER BY created_at DESC 
      LIMIT 1
    ) as last_message,
    (
      SELECT created_at 
      FROM support_messages 
      WHERE user_id = p_designer_id 
      ORDER BY created_at DESC 
      LIMIT 1
    ) as last_message_date
  FROM profiles p
  LEFT JOIN support_messages sm ON sm.user_id = p.id
  WHERE p.id = p_designer_id
  GROUP BY p.id;
  
END;
$function$;
