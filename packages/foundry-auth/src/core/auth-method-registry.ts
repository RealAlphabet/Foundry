import type { AuthMethodProvider, AuthMethodStartInput } from "./auth-extensibility-types.js";

export class AuthMethodRegistry {
  private readonly providers = new Map<string, AuthMethodProvider<any>>();

  constructor(providers: AuthMethodProvider<any>[] = []) {
    for (const provider of providers) {
      this.register(provider);
    }
  }

  register<TInput extends AuthMethodStartInput>(provider: AuthMethodProvider<TInput>): void {
    this.providers.set(provider.name, provider);
  }

  get<TInput extends AuthMethodStartInput = AuthMethodStartInput>(name: string): AuthMethodProvider<TInput> | null {
    return (this.providers.get(name) as AuthMethodProvider<TInput> | undefined) ?? null;
  }

  list(): AuthMethodProvider[] {
    return [...this.providers.values()];
  }
}
