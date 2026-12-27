import type { Settings } from "../config/settings.js";
import type { PageTarget } from "./page-target.js";

type ScreenSize = Settings["screens"][string];

const ORDINARY_SCREEN = "desktop";
const MAX_PHONE_WIDTH = 600;
const MOBILE_PLATFORM = "(Linux; Android 14; K)";
const CUSTOM_SIZE = /^(\d{3,4})x(\d{3,4})$/;

export class ScreenEmulator {
  private current?: ScreenSize & { name: string };
  private mobileAgent = "";
  private language?: string;

  constructor(private target: PageTarget, private screens: Settings["screens"]) {}

  async use(name: string): Promise<void> {
    if (name === ORDINARY_SCREEN) return this.reset();
    const size = this.findSize(name);
    const { width, height, touch } = size;
    this.current = { ...size, name };
    await this.target.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: touch });
    await this.target.send("Emulation.setTouchEmulationEnabled", { enabled: touch });
    this.mobileAgent = touch ? await this.createMobileAgent(width) : "";
    await this.applyAgent();
  }

  async reset(): Promise<void> {
    if (!this.current) return;
    this.current = undefined;
    await this.target.send("Emulation.clearDeviceMetricsOverride");
    await this.target.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    this.mobileAgent = "";
    await this.applyAgent();
  }

  async setLanguage(language?: string): Promise<void> {
    this.language = language;
    await this.applyAgent();
  }

  describeOverflow(contentWidth: number, address: string): string | undefined {
    if (!this.current || contentWidth <= this.current.width) return undefined;
    const { name, width } = this.current;
    return `${address} is ${contentWidth} px wide and does not fit the ${name} screen (${width} px)`;
  }

  private findSize(name: string): ScreenSize {
    if (Object.hasOwn(this.screens, name)) return this.screens[name];
    const [, width, height] = CUSTOM_SIZE.exec(name) ?? [];
    if (width) return { width: Number(width), height: Number(height), touch: false };
    throw new Error(`Unknown screen "${name}"; use ${[ORDINARY_SCREEN, ...Object.keys(this.screens)].join(", ")} or a size such as 1440x900`);
  }

  private async applyAgent(): Promise<void> {
    const ordinaryAgent = this.language ? (await this.target.send("Browser.getVersion")).userAgent : "";
    await this.target.send("Emulation.setUserAgentOverride", { userAgent: this.mobileAgent || ordinaryAgent, acceptLanguage: this.language });
  }

  private async createMobileAgent(width: number): Promise<string> {
    const { userAgent } = await this.target.send("Browser.getVersion");
    const mobileAgent = userAgent.replace(/\([^)]*\)/, MOBILE_PLATFORM).replace("HeadlessChrome", "Chrome");
    return width <= MAX_PHONE_WIDTH ? mobileAgent.replace(" Safari/", " Mobile Safari/") : mobileAgent;
  }
}
