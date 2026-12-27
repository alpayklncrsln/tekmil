import type { RecordedEvent } from "../page/action-recorder.js";
import type { PageOptions } from "../page/page-api.js";
import { buildRecorderExpression } from "../page/page-expression.js";
import { SECRET_FIELD_PATTERN } from "../shared/mask.js";
import type { PageTarget } from "./page-target.js";
import type { RemoteControl } from "./remote-control.js";

const BINDING = "tekmilActionRecorded";
const WORLD_NAME = "tekmil-capture";

export type ActionListener = { onEvent: (event: RecordedEvent) => void; onNewPage: () => void };

export class ActionCapture {
  constructor(private target: PageTarget, private remote: RemoteControl, private options: PageOptions) {}

  async record(listener: ActionListener, job: () => Promise<void>): Promise<void> {
    const ignore = this.listen(listener);
    let identifier: string | undefined;
    try {
      await this.target.send("Runtime.addBinding", { name: BINDING, executionContextName: WORLD_NAME });
      const source = buildRecorderExpression({ ...this.options, binding: BINDING, secretField: SECRET_FIELD_PATTERN });
      ({ identifier } = await this.target.send("Page.addScriptToEvaluateOnNewDocument", { source, worldName: WORLD_NAME, runImmediately: true }));
      await job();
    } finally {
      await this.stop(identifier).finally(ignore);
    }
  }

  private listen({ onEvent, onNewPage }: ActionListener): () => void {
    this.remote.onBack = async () => {
      const { currentIndex, entries } = await this.target.send("Page.getNavigationHistory");
      if (currentIndex > 0) onEvent({ step: { goto: entries[currentIndex - 1].url } });
    };
    const subscriptions = [
      this.target.on("Runtime.bindingCalled", ({ name, payload }) => { if (name === BINDING) onEvent(JSON.parse(payload)); }),
      this.target.on("Page.frameNavigated", ({ frame }) => { if (!frame.parentId) onNewPage(); }),
    ];
    return () => {
      this.remote.onBack = undefined;
      subscriptions.forEach((unsubscribe) => unsubscribe());
    };
  }

  private async stop(identifier?: string): Promise<void> {
    if (this.target.isCrashed) return;
    if (identifier !== undefined) await this.target.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    await this.target.send("Runtime.removeBinding", { name: BINDING });
  }
}
