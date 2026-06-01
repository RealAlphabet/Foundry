import { DomainError } from "../services/errors.js";

export interface PasswordPolicyInput {
  password: string;
  email?: string;
  username?: string;
  displayName?: string;
}

export interface PasswordPolicyIssue {
  code: string;
  message: string;
}

export interface PasswordPolicyResult {
  valid: boolean;
  issues: PasswordPolicyIssue[];
  entropyBits?: number;
}

export interface PasswordPolicy {
  validate(input: PasswordPolicyInput): Promise<PasswordPolicyResult>;
}

export interface SimplePasswordPolicyOptions {
  minLength?: number;
  maxLength?: number;
  minEntropyBits?: number;
  requireLowercase?: boolean;
  requireUppercase?: boolean;
  requireDigit?: boolean;
  requireSymbol?: boolean;
  forbidEmailLocalPart?: boolean;
  forbidUsername?: boolean;
}

export class PasswordPolicyError extends DomainError {
  constructor(readonly issues: PasswordPolicyIssue[]) {
    super("Password does not satisfy the configured policy", "password_policy_failed", 400);
  }
}

export class SimplePasswordPolicy implements PasswordPolicy {
  constructor(private readonly options: SimplePasswordPolicyOptions = {}) {}

  async validate(input: PasswordPolicyInput): Promise<PasswordPolicyResult> {
    const minLength = this.options.minLength ?? 8;
    const maxLength = this.options.maxLength ?? 128;
    const issues: PasswordPolicyIssue[] = [];

    if (input.password.length < minLength) {
      issues.push({
        code: "too_short",
        message: `Password must contain at least ${minLength} characters`
      });
    }

    if (input.password.length > maxLength) {
      issues.push({
        code: "too_long",
        message: `Password must contain at most ${maxLength} characters`
      });
    }

    this.requirePattern(issues, input.password, /[a-z]/, "missing_lowercase", "lowercase letter", this.options.requireLowercase);
    this.requirePattern(issues, input.password, /[A-Z]/, "missing_uppercase", "uppercase letter", this.options.requireUppercase);
    this.requirePattern(issues, input.password, /\d/, "missing_digit", "digit", this.options.requireDigit);
    this.requirePattern(issues, input.password, /[^A-Za-z0-9]/, "missing_symbol", "symbol", this.options.requireSymbol);

    const normalizedPassword = input.password.toLowerCase();
    const emailLocalPart = input.email?.split("@")[0]?.toLowerCase();
    if (this.options.forbidEmailLocalPart && emailLocalPart && normalizedPassword.includes(emailLocalPart)) {
      issues.push({
        code: "contains_email",
        message: "Password must not contain the email local part"
      });
    }

    if (
      this.options.forbidUsername &&
      input.username &&
      normalizedPassword.includes(input.username.toLowerCase())
    ) {
      issues.push({
        code: "contains_username",
        message: "Password must not contain the username"
      });
    }

    const entropyBits = estimatePasswordEntropyBits(input.password);
    if (this.options.minEntropyBits && entropyBits < this.options.minEntropyBits) {
      issues.push({
        code: "low_entropy",
        message: `Password entropy must be at least ${this.options.minEntropyBits} bits`
      });
    }

    return {
      valid: issues.length === 0,
      issues,
      entropyBits
    };
  }

  private requirePattern(
    issues: PasswordPolicyIssue[],
    password: string,
    pattern: RegExp,
    code: string,
    label: string,
    enabled = false
  ): void {
    if (enabled && !pattern.test(password)) {
      issues.push({
        code,
        message: `Password must contain at least one ${label}`
      });
    }
  }
}

export function assertPasswordPolicy(result: PasswordPolicyResult): void {
  if (!result.valid) {
    throw new PasswordPolicyError(result.issues);
  }
}

export function estimatePasswordEntropyBits(password: string): number {
  let poolSize = 0;
  if (/[a-z]/.test(password)) poolSize += 26;
  if (/[A-Z]/.test(password)) poolSize += 26;
  if (/\d/.test(password)) poolSize += 10;
  if (/[^A-Za-z0-9]/.test(password)) poolSize += 33;
  if (poolSize === 0) return 0;

  const rawEntropy = password.length * Math.log2(poolSize);
  const uniqueRatio = new Set(password).size / Math.max(password.length, 1);
  return Math.round(rawEntropy * Math.max(uniqueRatio, 0.35));
}
