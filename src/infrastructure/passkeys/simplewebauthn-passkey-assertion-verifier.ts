import type {
  PasskeyAssertion,
  PasskeyAssertionVerifier
} from "../../core/services/index.js";
import type { Passkey } from "../../core/types/index.js";

type ExpectedValue<T> = T | ((assertion: PasskeyAssertion, passkey: Passkey) => T);

export interface SimpleWebAuthnPasskeyAssertionVerifierOptions {
  expectedOrigin: ExpectedValue<string | string[]>;
  expectedRPID: ExpectedValue<string | string[]>;
  requireUserVerification?: boolean;
}

type SimpleWebAuthnServerModule = {
  verifyAuthenticationResponse(input: {
    response: unknown;
    expectedChallenge: string;
    expectedOrigin: string | string[];
    expectedRPID: string | string[];
    requireUserVerification?: boolean;
    credential: {
      id: string;
      publicKey: Uint8Array;
      counter: number;
      transports?: string[];
    };
  }): Promise<{
    verified: boolean;
    authenticationInfo?: {
      newCounter?: number;
    };
  }>;
};

export class SimpleWebAuthnPasskeyAssertionVerifier implements PasskeyAssertionVerifier {
  constructor(private readonly options: SimpleWebAuthnPasskeyAssertionVerifierOptions) {}

  async verify(
    assertion: PasskeyAssertion,
    passkey: Passkey
  ): Promise<{ verified: boolean; counter?: number }> {
    if (!assertion.expectedChallenge) {
      return { verified: false };
    }

    const { verifyAuthenticationResponse } = await loadSimpleWebAuthnServer();
    const verification = await verifyAuthenticationResponse({
      response: assertion.payload,
      expectedChallenge: assertion.expectedChallenge,
      expectedOrigin: resolveExpected(this.options.expectedOrigin, assertion, passkey),
      expectedRPID: resolveExpected(this.options.expectedRPID, assertion, passkey),
      requireUserVerification: this.options.requireUserVerification ?? true,
      credential: {
        id: passkey.credentialId,
        publicKey: base64UrlToUint8Array(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports
      }
    });

    return {
      verified: verification.verified,
      counter: verification.authenticationInfo?.newCounter
    };
  }
}

async function loadSimpleWebAuthnServer(): Promise<SimpleWebAuthnServerModule> {
  try {
    const packageName = "@simplewebauthn/server";
    return (await import(packageName)) as SimpleWebAuthnServerModule;
  } catch (error) {
    throw new Error(
      "Optional peer dependency @simplewebauthn/server is required to use SimpleWebAuthnPasskeyAssertionVerifier"
    );
  }
}

function resolveExpected<T>(
  value: ExpectedValue<T>,
  assertion: PasskeyAssertion,
  passkey: Passkey
): T {
  return typeof value === "function"
    ? (value as (assertion: PasskeyAssertion, passkey: Passkey) => T)(assertion, passkey)
    : value;
}

function base64UrlToUint8Array(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  return Uint8Array.from(Buffer.from(padded, "base64"));
}
