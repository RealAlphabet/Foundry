export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

export interface TokenService {
  issue(bytes?: number): Promise<{ token: string; tokenHash: string }>;
  hash(token: string): Promise<string>;
}

export interface SecretCipher {
  encrypt(plainText: string): Promise<string>;
  decrypt(cipherText: string): Promise<string>;
}

export interface TotpProvider {
  createSecret(label: string): Promise<{ secret: string; otpauthUrl: string }>;
  verify(secret: string, code: string): Promise<boolean>;
}
