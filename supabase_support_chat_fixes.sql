-- Add is_read to support_messages if it doesn't exist
ALTER TABLE public.support_messages ADD COLUMN IF NOT EXISTS is_read boolean DEFAULT false;

-- Add read status policy for admins
CREATE POLICY "Admins can update support_messages is_read"
ON public.support_messages
FOR UPDATE
USING (
  EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = auth.uid() AND profiles.role = 'ADMIN'
  )
);
