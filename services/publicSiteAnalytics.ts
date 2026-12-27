import { supabase } from './supabase';

export type PublicSiteEvent = 'landing_view' | 'start_click';

let landingViewRecordedForDocument = false;

const record = async (event: PublicSiteEvent): Promise<boolean> => {
  const { error } = await supabase.rpc('record_public_site_event', { p_event: event });
  return !error;
};

export const recordLandingView = async (): Promise<void> => {
  if (landingViewRecordedForDocument) return;
  landingViewRecordedForDocument = true;
  const saved = await record('landing_view');
  if (!saved) landingViewRecordedForDocument = false;
};

export const recordStartClick = (): void => {
  void record('start_click');
};
