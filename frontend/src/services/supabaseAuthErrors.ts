type AuthAction = "login" | "register";

export function authErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
}

export function isAuthRateLimited(error: unknown): boolean {
  return ["over_email_send_rate_limit", "over_request_rate_limit", "email_rate_limit_exceeded"].includes(authErrorCode(error))
    || (typeof error === "object" && error !== null && "status" in error && error.status === 429);
}

export class RecoverySessionError extends Error {}

export const workspaceProfileMessage = "You signed in, but we could not load your workspace profile. Please try again.";

export class WorkspaceProfileError extends Error {
  constructor() {
    super(workspaceProfileMessage);
  }
}

export function supabaseAuthErrorMessage(error: unknown, action: AuthAction): string | null {
  if (error instanceof WorkspaceProfileError) return error.message;
  const code = authErrorCode(error);
  const message = error instanceof Error ? error.message.toLowerCase() : "";

  if (["user_already_exists", "email_exists"].includes(code) || message.includes("already registered")) {
    return "An account with this email already exists.";
  }
  if (["invalid_credentials", "invalid_grant", "user_not_found"].includes(code)) {
    return "Invalid email or password.";
  }
  if (code === "email_not_confirmed") return "Confirm your email before signing in. Check your inbox for the confirmation link.";
  if (code === "weak_password" || message.includes("password should be at least")) {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (["email_address_invalid", "validation_failed"].includes(code)) {
    return action === "register" ? "Enter a valid email address." : "Invalid email or password.";
  }
  if (isAuthRateLimited(error)) {
    return "Too many attempts. Wait a moment, then try again.";
  }
  if (message.includes("fetch") || message.includes("network")
    || (error instanceof Error && error.name === "AuthRetryableFetchError")) {
    return "Supabase Authentication is unavailable. Check your connection and try again.";
  }
  return null;
}
