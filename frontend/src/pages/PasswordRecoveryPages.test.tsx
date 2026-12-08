import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import App from "../App";
import { AuthProvider } from "../context/AuthContext";
import api from "../services/api";

const auth = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(), getSession: vi.fn(), resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(), signOut: vi.fn(), takePendingRecovery: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth }, takePendingRecovery: auth.takePendingRecovery }));
vi.mock("../services/api", () => ({ default: { get: vi.fn() } }));

const session = { access_token: "test-recovery", user: { id: "test-user" } } as Session;
let current: Session | null;
let emit: (event: AuthChangeEvent, session: Session | null) => void;

beforeEach(() => {
  vi.resetAllMocks();
  current = null;
  auth.takePendingRecovery.mockReturnValue(null);
  auth.onAuthStateChange.mockImplementation((notify: typeof emit) => {
    emit = notify;
    notify("INITIAL_SESSION", current);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  auth.getSession.mockImplementation(async () => ({ data: { session: current }, error: null }));
  auth.updateUser.mockResolvedValue({ error: null });
  auth.signOut.mockImplementation(async () => {
    current = null;
    emit("SIGNED_OUT", null);
    return { error: null };
  });
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  vi.mocked(api.get).mockRejectedValue(new Error("Profile service unavailable"));
});

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(<BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter>);
}

function requestLink() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
}

function updatePassword() {
  fireEvent.change(screen.getByLabelText("New password", { exact: true }), { target: { value: "test-password" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Update password" }));
}

it.each([null, { code: "user_not_found" }])("acknowledges a recovery email without disclosing account existence (%s)", async (error) => {
  auth.resetPasswordForEmail.mockResolvedValueOnce({ error });
  open("/login");
  fireEvent.click(screen.getByRole("link", { name: "Forgot password?" }));
  requestLink();
  expect(await screen.findByRole("status")).toHaveTextContent("If an account exists for that email");
  expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("test@example.com", {
    redirectTo: `${window.location.origin}/reset-password`,
  });
});

it.each([
  [{ status: 429 }, "Too many requests."],
  [{ status: 503 }, "We could not send the reset email"],
])("handles reset delivery errors without exposing provider details", async (error, message) => {
  auth.resetPasswordForEmail.mockResolvedValueOnce({ error });
  open("/forgot-password");
  requestLink();
  expect(await screen.findByRole("alert")).toHaveTextContent(String(message));
});

it.each([false, true])("updates a valid recovery session during a profile outage (early event: %s)", async (early) => {
  current = session;
  if (early) auth.takePendingRecovery.mockReturnValueOnce(session);
  open("/reset-password");
  if (!early) await act(async () => { emit("PASSWORD_RECOVERY", session); });
  await screen.findByRole("button", { name: "Update password" });
  updatePassword();
  expect(await screen.findByRole("status")).toHaveTextContent("Your password has been updated.");
  expect(auth.updateUser).toHaveBeenCalledWith({ password: "test-password" });
  expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(api.get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Sign in with your new password" }));
  expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
});

it.each(["/reset-password", "/reset-password#error_code=otp_expired"])("rejects a direct visit or expired link even with an ordinary session (%s)", async (path) => {
  current = session;
  open(path);
  expect(await screen.findByRole("alert")).toHaveTextContent(/missing, expired, or has already been used/);
  expect(window.location.hash).toBe("");
  expect(auth.updateUser).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Request a new link" }));
  expect(await screen.findByRole("heading", { name: "Forgot your password?" })).toBeInTheDocument();
});

it("requests a new link when the recovery session expires before submission", async () => {
  current = session;
  auth.takePendingRecovery.mockReturnValueOnce(session);
  open("/reset-password");
  current = null;
  updatePassword();
  expect(await screen.findByRole("link", { name: "Request a new link" })).toBeInTheDocument();
  expect(auth.updateUser).not.toHaveBeenCalled();
});
