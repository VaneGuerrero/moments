export function createMomentsClient(storageKey, authOptions = {}) {
  return window.supabase.createClient(
    'https://telwoyauxllovckgvvye.supabase.co',
    'sb_publishable_8kj-0vlxEIdwNgdB3KPrVQ_b3oAa-8p',
    { auth: { storageKey, detectSessionInUrl: false, ...authOptions } }
  );
}
