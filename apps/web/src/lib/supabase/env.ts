const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const configuredKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabaseUrl = configuredUrl || "https://aofepbibvmjlyfdrwgjs.supabase.co";
export const supabasePublishableKey = configuredKey || "sb_publishable_ONWwmM-u2JygJD5cK-XHlA_N1Cgsaqc";
