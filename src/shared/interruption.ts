export class Interruption extends Error {}

export class PauseRequest extends Interruption {}

export class StopRequest extends Interruption {}

export class HandoverRequest extends Interruption {
  constructor() {
    super("The user changed the page and handed control back");
  }
}

export class BrowserClosed extends Interruption {
  constructor(message = "Browser connection is closed") {
    super(message);
  }
}

export class TabClosed extends Interruption {
  constructor() {
    super("The tab or the browser was closed; the next run opens a new tab");
  }
}

export type Guard = {
  stopSignal: AbortSignal;
  throwIfStopped(): void;
  throwIfInterrupted(): void;
  waitUntilResumed(): Promise<void>;
  readonly isCurrentBlocked: boolean;
};

export class NoResponse extends Error {}

export class PopupClosed extends Error {
  constructor() {
    super("The window that the page opened was closed");
  }
}

export class PageCrashed extends Error {
  constructor() {
    super("The page crashed; open it again with goto");
  }
}
