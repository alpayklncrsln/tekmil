import type { PageTarget } from "./page-target.js";

export class Passkeys {
  private isEnabled = false;

  constructor(private target: PageTarget) {}

  async set(enabled: boolean): Promise<void> {
    if (enabled === this.isEnabled) return;
    this.isEnabled = enabled;
    if (!enabled) {
      await this.target.send("WebAuthn.disable");
      return;
    }
    await this.target.send("WebAuthn.enable");
    await this.target.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
  }
}
