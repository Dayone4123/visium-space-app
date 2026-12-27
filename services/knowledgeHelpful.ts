import { supabase } from './supabase';

export const fetchKnowledgeHelpful = async (articleId: number, userId?: string | null) => {
  const [{ count, error: countError }, mineResult] = await Promise.all([
    supabase
      .from('knowledge_helpful')
      .select('*', { count: 'exact', head: true })
      .eq('article_id', articleId),
    userId
      ? supabase
          .from('knowledge_helpful')
          .select('user_id')
          .eq('article_id', articleId)
          .eq('user_id', userId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (countError) throw countError;
  if (mineResult.error) throw mineResult.error;

  return {
    count: count ?? 0,
    mine: Boolean(mineResult.data),
  };
};

export const setKnowledgeHelpful = async (articleId: number, userId: string, mine: boolean) => {
  if (mine) {
    const { error } = await supabase
      .from('knowledge_helpful')
      .upsert({ article_id: articleId, user_id: userId }, { onConflict: 'article_id,user_id' });
    if (error) throw error;
    return;
  }
  const { error } = await supabase
    .from('knowledge_helpful')
    .delete()
    .eq('article_id', articleId)
    .eq('user_id', userId);
  if (error) throw error;
};
