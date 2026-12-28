export type Target = { button?: string; link?: string; field?: string; element?: string; selector?: string; near?: string; nth?: number; byText?: boolean };

export type ReadRequest = { maxLength?: number; text?: string; section?: string; selector?: string };

export type Lookup = {
  status: "found" | "missing" | "ambiguous" | "disabled" | "read-only" | "covered" | "unsupported" | "option-missing";
  candidates?: string[];
  closer?: Target;
  x?: number;
  y?: number;
  aim?: number;
  assigned?: boolean;
  isSecret?: boolean;
  isCustom?: boolean;
  kind?: "text" | "choice" | "box";
  emptyFields?: string[];
};

export type PictureArea = { x: number; y: number; width: number; height: number };

export type ScrollDestination = "up" | "down" | "top" | "bottom";

export type PixelDifference = { ratio: number; area: string };

export type Row = Record<string, string | null>;

export type ExtractRequest = { like?: string; pattern?: string; table?: number; rows?: string; columns?: Record<string, string> };

export type PaymentSummary = { button: string; site: string; totals: string[]; items: string[] };

export type TargetMark = { kind: string; tag: string; type: string; form: string; id?: string; name?: string; test?: string; address?: string };

export type PageOptions = { nameMatching: "exact" | "contains"; viewMaxLength: number };

export type PageApi = {
  snapshot(): string;
  prepareClick(target: Target): Promise<Lookup>;
  aimClick(target: Target): Promise<Lookup>;
  clickOutcome(aim: number): "missed" | "lost" | "delivered";
  scroll(destination: ScrollDestination): void;
  prepareUpload(target: Target): Lookup;
  auditAccessibility(): string[];
  measureSpeed(): Promise<string[]>;
  hideElements(selectors: string[]): void;
  comparePixels(before: string, after: string): Promise<PixelDifference>;
  prepareType(target: Target, text: string): Lookup;
  typedValueMismatch(text: string): string | null;
  selectOption(target: Target, option: string | string[]): Lookup;
  fieldKind(target: Target): Lookup;
  pictureArea(request: { selector?: string; full?: boolean }): PictureArea | null;
  fieldContent(target: Target): string | null;
  fieldFilling(target: Target): "browser" | "typed" | "empty";
  countVisible(selector: string): number;
  listPattern(like: string): string | null;
  extractRows(request: ExtractRequest): [string, string | null][][] | null;
  describeOtherTables(chosen: number): string | null;
  suggestRows(): string[];
  describeParts(rows: string): string;
  findRest(): string | null;
  markOf(target: Target): TargetMark | null;
  findByMark(mark: TargetMark): Target | null;
  describePayment(target?: Target): PaymentSummary | null;
  hasText(text: string): boolean;
  hasElement(target: Target): boolean;
  targetAreas(targets: Target[]): PictureArea[];
  openWindow(): string | null;
  read(request: ReadRequest): string | string[] | null;
};
