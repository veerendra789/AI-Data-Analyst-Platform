import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ProtectedRoute from "../components/ProtectedRoute";
import LoginPage from "../pages/LoginPage";
import RegisterPage from "../pages/RegisterPage";
import api from "../services/api";
import { AuthProvider } from "./AuthContext";
import { useAuth } from "./useAuth";

const auth = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth }, takePendingRecovery: () => null }));

const session = { access_token: "test-access-token" };
const profile = { id: "test-user", name: "Analyst", role: "ANALYST" };
const originalAdapter = api.defaults.adapter;
const initial = "INITIAL_SESSION";
let savedSession: typeof session | null;
let emit: (event: string, session: typeof savedSession) => void;
const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => ({
  status: 200, statusText: "OK", headers: {}, config, data: profile,
}));

beforeEach(() => {
  savedSession = null;
  adapter.mockClear();
  auth.signOut.mockClear();
  auth.onAuthStateChange.mockImplementation((callback: typeof emit) => {
    emit = callback;
    emit(initial, savedSession);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  auth.getSession.mockImplementation(async () => ({ data: { session: savedSession } }));
  auth.signInWithPassword.mockImplementation(async () => {
    savedSession = session;
    emit("SIGNED_IN", savedSession);
    return { data: { session }, error: null };
  });
  auth.signOut.mockImplementation(async () => {
    savedSession = null;
    emit("SIGNED_OUT", null);
    return { error: null };
  });
  api.defaults.adapter = adapter;
});

afterEach(() => { api.defaults.adapter = originalAdapter; });

function Dashboard() {
  const { logout } = useAuth();
  return <button onClick={() => void logout()}>Sign out of dashboard</button>;
}

function ActiveProfile() {
  const { user, logout } = useAuth();
  return <>
    <span data-testid="active-profile">{user?.name ?? "Signed out"}</span>
    <button onClick={() => void logout()}>End test session</button>
  </>;
}

function open(path = "/login") {
  return render(<AuthProvider><ActiveProfile /><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route element={<ProtectedRoute />}><Route path="/dashboard" element={<Dashboard />} /></Route>
  </Routes></MemoryRouter></AuthProvider>);
}

function submit() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

it("loads one bearer-authenticated profile on sign-in, restores it on refresh, and protects the dashboard after logout", async () => {
  const page = open();
  submit();
  await screen.findByRole("button", { name: "Sign out of dashboard" });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(adapter).toHaveBeenCalledTimes(1);
  const request = adapter.mock.calls[0][0];
  expect(request.url).toBe("/api/auth/me");
  expect(request.headers.get("Authorization")).toBe("Bearer test-access-token");

  page.unmount();
  open("/dashboard");
  fireEvent.click(await screen.findByRole("button", { name: "Sign out of dashboard" }));
  await screen.findByRole("heading", { name: "Welcome back" });
  expect(adapter).toHaveBeenCalledTimes(2);
  expect(savedSession).toBeNull();
});

it("reports invalid credentials without requesting a profile", async () => {
  auth.signInWithPassword.mockResolvedValueOnce({
    data: { session: null }, error: { code: "invalid_credentials" },
  });
  open();
  submit();
  await screen.findByText("Invalid email or password.");
  expect(adapter).not.toHaveBeenCalled();
});

it.each([
  [{ code: "email_not_confirmed" }, "Confirm your email before signing in."],
  [new TypeError("Failed to fetch"), "Supabase Authentication is unavailable."],
])("reports the authentication error before requesting a profile", async (error, message) => {
  auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error });
  open();
  submit();
  expect(await screen.findByRole("alert")).toHaveTextContent(String(message));
  expect(adapter).not.toHaveBeenCalled();
});

it("retries the profile with the current session without resubmitting the password", async () => {
  auth.signInWithPassword.mockClear();
  adapter.mockRejectedValueOnce(new AxiosError("Test profile outage"));
  open();
  submit();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Retry loading workspace" }));
  await screen.findByRole("button", { name: "Sign out of dashboard" });
  expect(auth.signInWithPassword).toHaveBeenCalledTimes(1);
  expect(adapter).toHaveBeenCalledTimes(2);
});

it("registers an account awaiting email confirmation without opening the workspace", async () => {
  auth.signUp.mockResolvedValueOnce({ data: { session: null }, error: null });
  open("/register");
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Test Analyst" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Check your email to confirm your account");
  expect(auth.signUp).toHaveBeenCalledOnce();
  expect(adapter).not.toHaveBeenCalled();
});

it("offers a profile retry when a protected page is refreshed during an outage", async () => {
  savedSession = session;
  adapter.mockRejectedValueOnce(new AxiosError("Test profile outage"));
  open("/dashboard");
  expect(await screen.findByRole("alert")).toHaveTextContent("could not load your workspace profile");
  fireEvent.click(screen.getByRole("button", { name: "Retry loading workspace" }));
  expect(await screen.findByRole("button", { name: "Sign out of dashboard" })).toBeInTheDocument();
});

it.each([401, 503, undefined])("keeps the session when the profile request fails (%s)", async (status) => {
  api.defaults.adapter = async (config) => {
    throw new AxiosError("Test profile failure", undefined, config, undefined, status
      ? { status, statusText: "", headers: {}, config, data: {} }
      : undefined);
  };
  const page = open();
  submit();
  await screen.findByText(/signed in.*workspace profile/i);
  expect(savedSession).toBe(session);
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(screen.queryByText("Invalid email or password.")).not.toBeInTheDocument();
  page.unmount();
  open("/dashboard");
  await screen.findByRole("heading", { name: "Welcome back" });
  expect(screen.queryByRole("button", { name: "Sign out of dashboard" })).not.toBeInTheDocument();
});

it("ignores a profile that completes after the session ends", async () => {
  let resolveProfile: (value: Awaited<ReturnType<typeof adapter>>) => void = () => {};
  let finishLogout = () => {};
  auth.signOut.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => { finishLogout = resolve; });
    savedSession = null;
    emit("SIGNED_OUT", null);
    return { error: null };
  });
  const pending = vi.fn((config: InternalAxiosRequestConfig) => new Promise<Awaited<ReturnType<typeof adapter>>>((resolve) => {
    resolveProfile = (value) => resolve({ ...value, config });
  }));
  api.defaults.adapter = pending;
  open();
  submit();
  await waitFor(() => expect(pending).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "End test session" }));
  await act(async () => {
    resolveProfile({ status: 200, statusText: "OK", headers: {}, config: {} as InternalAxiosRequestConfig, data: profile });
  });
  await screen.findByRole("heading", { name: "Welcome back" });
  expect(screen.queryByRole("button", { name: "Sign out of dashboard" })).not.toBeInTheDocument();
  expect(screen.getByTestId("active-profile")).toHaveTextContent("Signed out");
  await act(async () => { finishLogout(); });
});

it("does not restart or restore a previous profile when another account signs in", async () => {
  const otherSession = { access_token: "other-test-token" };
  let finishSignIn = () => {};
  let finishProfile = () => {};
  auth.signInWithPassword.mockImplementationOnce(() => {
    emit("SIGNED_IN", session);
    return new Promise((resolve) => {
      finishSignIn = () => resolve({ data: { session }, error: null });
    });
  });
  const request = vi.fn(async (config: InternalAxiosRequestConfig) => {
    const response = await adapter(config);
    if (config.headers.get("Authorization") === "Bearer other-test-token") {
      return { ...response, data: { ...profile, name: "Second analyst" } };
    }
    await new Promise<void>((resolve) => { finishProfile = resolve; });
    return response;
  });
  api.defaults.adapter = request;
  open();
  submit();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  await act(async () => { emit("SIGNED_IN", otherSession); });
  expect(screen.getByTestId("active-profile")).toHaveTextContent("Second analyst");
  await act(async () => { finishProfile(); finishSignIn(); });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("active-profile")).toHaveTextContent("Second analyst");
});
