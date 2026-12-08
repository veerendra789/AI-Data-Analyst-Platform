import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

it.each(["/reset-password", "/reset-password/"])("consumes a fresh SDK recovery callback at %s during an API outage", async (path) => {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", "https://azfaieuwnhgjbedfeybl.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test");
  vi.stubGlobal("BroadcastChannel", undefined);
  localStorage.clear();
  const callback = new URLSearchParams({
    type: "recovery", access_token: "fixture-access", refresh_token: "fixture-refresh",
    token_type: "bearer", expires_in: "3600",
  });
  window.history.replaceState(null, "", `${path}#${callback}`);

  const operations: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, options?: RequestInit) => {
    const endpoint = new URL(typeof input === "object" && "url" in input ? input.url : input).pathname;
    const method = options?.method ?? "GET";
    operations.push(`${method} ${endpoint}`);
    if (endpoint === "/auth/v1/user") return Response.json({ id: "recovery-fixture", aud: "authenticated" });
    if (endpoint === "/auth/v1/logout") return new Response(null, { status: 204 });
    return new Response(null, { status: 503 });
  });

  const { supabase } = await import("../lib/supabase");
  try {
    // Let the real SDK consume the callback before the provider mounts.
    await supabase?.auth.initialize();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { default: api } = await import("../services/api");
    const unavailable = vi.fn().mockRejectedValue(new Error("Profile service unavailable"));
    api.defaults.adapter = unavailable;
    const { default: App } = await import("../App");
    const { AuthProvider } = await import("../context/AuthContext");
    render(<StrictMode><BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter></StrictMode>);
    const update = await screen.findByRole("button", { name: "Update password" });
    expect(window.location.pathname).toBe(path);
    expect(window.location.hash).toBe("");
    fireEvent.change(screen.getByLabelText("New password", { exact: true }), { target: { value: "fixture-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "fixture-password" } });
    fireEvent.click(update);
    await screen.findByRole("link", { name: "Sign in with your new password" });
    expect(operations).toContain("GET /auth/v1/user");
    expect(operations).toContain("PUT /auth/v1/user");
    expect(unavailable).not.toHaveBeenCalled();
  } finally {
    cleanup();
    await supabase?.auth.stopAutoRefresh();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
