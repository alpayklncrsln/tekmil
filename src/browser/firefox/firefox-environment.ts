import type { BidiConnection } from "./bidi-connection.js";
import type { Commands, FirefoxTabs } from "./firefox-tabs.js";

const NO_MEDIA = "Firefox cannot imitate colour scheme, contrast, reduced motion or print yet; use Chrome, Edge or Brave";
const NO_PASSKEYS = "Firefox cannot imitate a passkey; use Chrome, Edge or Brave";

export class FirefoxEnvironment {
  private located = new Set<string>();

  constructor(private connection: BidiConnection, private tabs: FirefoxTabs, private userAgent: string) {
    connection.on("browsingContext.navigationStarted", ({ context, url }) => {
      if (this.located.has(tabs.topOf(context))) void this.allowLocation(context, url).catch(() => {});
    });
  }

  readonly commands: Commands = {
    "Browser.getVersion": () => ({ userAgent: this.userAgent }),
    "Browser.grantPermissions": () => ({}),
    "Browser.resetPermissions": () => ({}),
    "Emulation.setFocusEmulationEnabled": () => ({}),
    "Emulation.setTouchEmulationEnabled": () => ({}),
    "Emulation.setDeviceMetricsOverride": ({ width, height, deviceScaleFactor }, context) => this.resize(context, { width, height }, deviceScaleFactor),
    "Emulation.clearDeviceMetricsOverride": (_, context) => this.resize(context, null, null),
    "Emulation.setUserAgentOverride": ({ userAgent }, context) => this.connection.send("emulation.setUserAgentOverride", { userAgent: userAgent || null, contexts: [context] }),
    "Emulation.setLocaleOverride": ({ locale = null }, context) => this.connection.send("emulation.setLocaleOverride", { locale, contexts: [context] }),
    "Emulation.setTimezoneOverride": ({ timezoneId }, context) => this.connection.send("emulation.setTimezoneOverride", { timezone: timezoneId || null, contexts: [context] }),
    "Emulation.setGeolocationOverride": ({ latitude, longitude, accuracy }, context) => {
      this.located.add(context);
      return this.connection.send("emulation.setGeolocationOverride", { coordinates: { latitude, longitude, accuracy }, contexts: [context] });
    },
    "Emulation.clearGeolocationOverride": (_, context) => {
      this.located.delete(context);
      return this.connection.send("emulation.setGeolocationOverride", { coordinates: null, contexts: [context] });
    },
    "Emulation.setEmulatedMedia": ({ media, features }) => {
      if (media || features.some(({ value }: { value: string }) => value)) throw new Error(NO_MEDIA);
    },
    "WebAuthn.enable": () => { throw new Error(NO_PASSKEYS); },
    "WebAuthn.disable": () => ({}),
  };

  private resize(context: string, viewport: object | null, devicePixelRatio: number | null): Promise<unknown> {
    return this.connection.send("browsingContext.setViewport", { context, viewport, devicePixelRatio });
  }

  private async allowLocation(context: string, url: string): Promise<void> {
    const { origin } = new URL(url);
    await this.connection.send("permissions.setPermission", { descriptor: { name: "geolocation" }, state: "granted", origin, userContext: this.tabs.userContextOf(context) });
  }
}
