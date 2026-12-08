import { expect, it } from "vitest";
import { validateHostingEnv } from "./validate-hosting-env.mjs";

const env = {
  VITE_API_BASE_URL: "https://api.example.test",
  VITE_SUPABASE_URL: "https://azfaieuwnhgjbedfeybl.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

it("accepts a configured HTTPS API and a publishable key", () => {
  expect(() => validateHostingEnv(env)).not.toThrow();
});

it.each(["", "http://api.example.test", "https://localhost:8000", "https://127.1", "https://[::1]"])(
  "rejects an unusable Hosting API URL (%s)",
  (VITE_API_BASE_URL) => expect(() => validateHostingEnv({ ...env, VITE_API_BASE_URL })).toThrow("VITE_API_BASE_URL"),
);

it("rejects a server key in the frontend key variable without reporting its value", () => {
  expect(() => validateHostingEnv({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_example" }))
    .toThrow("VITE_SUPABASE_PUBLISHABLE_KEY must contain a Supabase publishable or legacy anon key.");
});
