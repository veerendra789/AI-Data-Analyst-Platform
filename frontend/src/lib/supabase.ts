import { createClient, type Session } from "@supabase/supabase-js";
import { isRecoveryPath } from "./recoveryPath";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const expectedProjectHost = "azfaieuwnhgjbedfeybl.supabase.co";

if (supabaseUrl && new URL(supabaseUrl).host !== expectedProjectHost) {
  throw new Error(`Supabase must use project ${expectedProjectHost}.`);
}

export const supabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase = supabaseConfigured && supabaseUrl && supabasePublishableKey
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "implicit",
        persistSession: true,
      },
    })
  : null;

// The SDK can complete a callback before React subscribes.
let pendingRecovery: Session | null = null;
if (supabase && isRecoveryPath()) {
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      pendingRecovery = session;
      subscription.unsubscribe();
    }
  });
}

export function takePendingRecovery(): Session | null {
  const recovery = pendingRecovery;
  pendingRecovery = null;
  return recovery;
}
