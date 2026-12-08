export function isRecoveryPath(): boolean {
  return /^\/reset-password\/?$/i.test(window.location.pathname);
}
