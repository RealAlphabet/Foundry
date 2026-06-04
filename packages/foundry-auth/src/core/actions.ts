export const authActionNames = {
  me: "auth.me",
  register: "auth.register",
  loginPassword: "auth.login.password",
  loginPasskey: "auth.login.passkey",
  sessionRevoke: "auth.session.revoke",
  sessionList: "auth.session.list",
  flowComplete: "auth.flow.complete",
  flowCompleteCaptcha: "auth.flow.complete:captcha",
  flowCompleteTotp: "auth.flow.complete:totp",
  flowCompleteBackupCode: "auth.flow.complete:backup_code",
  flowCompletePasskey: "auth.flow.complete:passkey",
  totpStatus: "security.totp.status",
  totpSetup: "security.totp.setup",
  totpVerify: "security.totp.verify",
  totpDisable: "security.totp.disable",
  backupCodesMetadata: "security.backupCodes.metadata",
  backupCodesRegenerate: "security.backupCodes.regenerate",
  passkeysList: "security.passkeys.list",
  passkeysRegister: "security.passkeys.register",
  passkeysDelete: "security.passkeys.delete"
} as const;

export type AuthActionName = (typeof authActionNames)[keyof typeof authActionNames];
