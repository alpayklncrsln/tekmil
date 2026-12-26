export class Interruption extends Error {}

export class PauseRequest extends Interruption {}

export class StopRequest extends Interruption {}

export class HandoverRequest extends Interruption {
  constructor() {
    super("The user changed the page and handed control back");
  }
}

export class BrowserClosed extends Interruption {
  constructor() {
    super("Browser connection is closed");
  }
}

export type Guard = {
  stopSignal: AbortSignal;
  throwIfStopped(): void;
  throwIfInterrupted(): void;
};
