export type Target = { button?: string; link?: string; field?: string; element?: string; nth?: number };

export type ReadRequest = { text?: string; section?: string; selector?: string };

export type Lookup = {
  status: "found" | "missing" | "ambiguous" | "disabled" | "covered" | "unsupported" | "option-missing";
  candidates?: string[];
  x?: number;
  y?: number;
  assigned?: boolean;
};

export type PageOptions = { nameMatching: "exact" | "contains"; viewMaxLength: number };

export type PageApi = {
  snapshot(): string;
  prepareClick(target: Target): Promise<Lookup>;
  prepareType(target: Target, text: string): Lookup;
  typedValueMismatch(text: string): string | null;
  selectOption(target: Target, option: string): Lookup;
  hasText(text: string): boolean;
  hasElement(target: Target): boolean;
  read(request: ReadRequest): string | string[] | null;
};
