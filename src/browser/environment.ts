import type { PageTarget } from "./page-target.js";

export type EnvironmentOptions = {
  language?: string;
  timezone?: string;
  location?: { latitude: number; longitude: number };
  colorScheme?: "light" | "dark";
  reducedMotion?: boolean;
  contrast?: "more" | "less";
  forcedColors?: boolean;
  print?: boolean;
  time?: string;
};

function shiftClock(offset: number): void {
  const RealDate = Date;
  const now = () => RealDate.now() + offset;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, values) => (values.length ? Reflect.construct(target, values) : new target(now())),
    apply: () => new RealDate(now()).toString(),
    get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
  });
}

export class Environment {
  private isChanged = false;
  private clockScript?: string;

  constructor(private target: PageTarget, private setLanguage: (language?: string) => Promise<void>) {}

  async apply({ language, timezone, location, time, ...media }: EnvironmentOptions): Promise<void> {
    if (language || timezone || location) this.target.requireOwnProfile("Changing the language, timezone or location");
    this.isChanged = true;
    if (language) {
      await this.setLanguage(language);
      await this.target.send("Emulation.setLocaleOverride", { locale: language });
    }
    if (timezone) await this.target.send("Emulation.setTimezoneOverride", { timezoneId: timezone });
    if (location) {
      await this.target.configureBrowser("Browser.grantPermissions", { permissions: ["geolocation"] });
      await this.target.send("Emulation.setGeolocationOverride", { ...location, accuracy: 10 });
    }
    if (Object.keys(media).length) await this.setMedia(media);
    if (time) await this.setClock(new Date(time).getTime() - Date.now());
  }

  async reset(): Promise<void> {
    if (!this.isChanged) return;
    this.isChanged = false;
    if (!this.target.isInUserProfile) await this.resetPlace();
    await this.setMedia();
    await this.removeClock();
  }

  private async resetPlace(): Promise<void> {
    await this.setLanguage();
    await this.target.send("Emulation.setLocaleOverride");
    await this.target.send("Emulation.setTimezoneOverride", { timezoneId: "" });
    await this.target.send("Emulation.clearGeolocationOverride");
    await this.target.configureBrowser("Browser.resetPermissions", {});
  }

  private async setMedia({ colorScheme, reducedMotion, contrast, forcedColors, print }: EnvironmentOptions = {}): Promise<void> {
    await this.target.send("Emulation.setEmulatedMedia", {
      media: print ? "print" : "",
      features: [
        { name: "prefers-color-scheme", value: colorScheme ?? "" },
        { name: "prefers-reduced-motion", value: reducedMotion ? "reduce" : "" },
        { name: "prefers-contrast", value: contrast ?? "" },
        { name: "forced-colors", value: forcedColors ? "active" : "" },
      ],
    });
  }

  private async setClock(offset: number): Promise<void> {
    await this.removeClock();
    const { identifier } = await this.target.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${shiftClock})(${offset})` });
    this.clockScript = identifier;
  }

  private async removeClock(): Promise<void> {
    if (this.clockScript === undefined) return;
    await this.target.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.clockScript });
    this.clockScript = undefined;
  }
}
