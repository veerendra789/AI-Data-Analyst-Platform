import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { supabase } from "../lib/supabase";
import { isRecoveryPath } from "../lib/recoveryPath";
import { authErrorCode, isAuthRateLimited, RecoverySessionError, supabaseAuthErrorMessage } from "../services/supabaseAuthErrors";
import { AuthLayout } from "./LoginPage";

const inputStyle = "mt-2 block w-full rounded-lg border border-ink/15 px-3 py-3";
const buttonStyle = "w-full rounded-lg bg-ink px-4 py-3 text-sm font-semibold text-paper disabled:opacity-60";
const linkStyle = "font-semibold text-moss";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      if (!supabase) throw new Error("Password recovery is unavailable.");
      const redirectTo = new URL("/reset-password", window.location.origin).href;
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
      if (error && authErrorCode(error) !== "user_not_found") throw error;
      setSent(true);
    } catch (error) {
      setError(isAuthRateLimited(error)
        ? "Too many requests. Wait a moment, then try again."
        : "We could not send the reset email right now. Please try again shortly.");
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthLayout title="Forgot your password?" subtitle="Request a link to choose a new password.">
      {sent ? <p role="status">If an account exists for that email, you’ll receive a password reset link.</p> : (
        <form className="space-y-5" onSubmit={submit}>
          <label className="block text-sm font-medium">Email
            <input className={inputStyle} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button className={buttonStyle} disabled={pending} type="submit">{pending ? "Sending..." : "Send reset link"}</button>
        </form>
      )}
      <p className="mt-6"><Link className={linkStyle} to="/login">Back to sign in</Link></p>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const { isLoading, recoveryReady, resetPassword } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // The SDK removes a successful callback fragment. Remove failed callback parameters too.
    if (!isLoading && isRecoveryPath()) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
  }, [isLoading]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!recoveryReady || pending) return;
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await resetPassword(password);
      setComplete(true);
    } catch (error) {
      if (error instanceof RecoverySessionError
        || (error instanceof Error && error.name === "AuthSessionMissingError")
        || ["otp_expired", "session_expired", "session_not_found", "bad_jwt", "refresh_token_not_found"].includes(authErrorCode(error))) {
        setInvalid(true);
      } else {
        setError(supabaseAuthErrorMessage(error, "register") ?? "We could not update your password. Please try again.");
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthLayout title="Reset your password" subtitle="Choose a new password for your account.">
      {complete ? (
        <><p role="status">Your password has been updated.</p><p className="mt-6"><Link className={linkStyle} to="/login">Sign in with your new password</Link></p></>
      ) : isLoading ? <p role="status">Checking your recovery link…</p> : (!recoveryReady && !pending) || invalid ? (
        <><p role="alert">This recovery link is missing, expired, or has already been used.</p><p className="mt-6"><Link className={linkStyle} to="/forgot-password">Request a new link</Link></p></>
      ) : (
        <form className="space-y-5" onSubmit={submit}>
          <label className="block text-sm font-medium">New password
            <input className={inputStyle} autoComplete="new-password" type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="block text-sm font-medium">Confirm new password
            <input className={inputStyle} autoComplete="new-password" type="password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button className={buttonStyle} disabled={pending} type="submit">{pending ? "Updating..." : "Update password"}</button>
        </form>
      )}
    </AuthLayout>
  );
}
