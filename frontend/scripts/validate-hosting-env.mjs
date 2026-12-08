import { Buffer } from "node:buffer";
import console from "node:console";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

export function validateHostingEnv(env) {
  for (const name of ["VITE_API_BASE_URL", "VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"]) {
    if (!env[name]?.trim()) throw new Error(`Configure ${name} before building the production frontend.`);
  }

  const api = URL.parse(env.VITE_API_BASE_URL);
  const host = api?.hostname.replace(/\.$/, "");
  if (api?.protocol !== "https:" || api.username || api.password || api.search || api.hash
    || host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.")
    || host === "0.0.0.0" || host === "[::1]" || host === "[::]" || host.startsWith("[::ffff:7f")) {
    throw new Error("VITE_API_BASE_URL must be a public HTTPS backend URL.");
  }
  if (env.VITE_SUPABASE_URL.replace(/\/$/, "") !== "https://azfaieuwnhgjbedfeybl.supabase.co") {
    throw new Error("VITE_SUPABASE_URL must point to the same Supabase project as FastAPI.");
  }
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (key.startsWith("sb_publishable_") && key.length > "sb_publishable_".length) return;
  try {
    const segments = key.split(".");
    if (segments.length === 3 && JSON.parse(Buffer.from(segments[1], "base64url").toString()).role === "anon") return;
  } catch {
    // Report only the variable name.
  }
  throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must contain a Supabase publishable or legacy anon key.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    validateHostingEnv(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
