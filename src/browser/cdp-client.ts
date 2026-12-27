import { BrowserClosed, NoResponse } from "../shared/interruption.js";
import type { MessageSocket } from "../shared/socket-server.js";

type Listener = (params: any, sessionId?: string) => void;
type ConnectOptions = { timeoutMs?: number; closedMessage?: string };
type PendingCommand = { resolve: (value: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout; sessionId?: string };

const COMMAND_TIMEOUT_MS = 20_000;

export class CdpClient {
  private nextId = 0;
  private pending = new Map<number, PendingCommand>();
  private listeners = new Map<string, Set<Listener>>();
  closed = false;

  constructor(private socket: MessageSocket, private closedMessage?: string) {
    socket.addEventListener("message", (event) => this.receive(JSON.parse(String(event.data))));
    socket.addEventListener("close", () => this.rejectPending());
  }

  static connect(url: string, { timeoutMs = COMMAND_TIMEOUT_MS, closedMessage }: ConnectOptions = {}): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      const timer = setTimeout(() => socket.close(), timeoutMs);
      socket.addEventListener("open", () => resolve(new CdpClient(socket, closedMessage)), { once: true });
      for (const event of ["open", "error"]) socket.addEventListener(event, () => clearTimeout(timer), { once: true });
      socket.addEventListener("error", () => reject(new Error("Cannot connect to the browser")), { once: true });
    });
  }

  send(method: string, params: object = {}, sessionId?: string, timeoutMs = COMMAND_TIMEOUT_MS): Promise<any> {
    if (this.closed) return Promise.reject(new BrowserClosed(this.closedMessage));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new NoResponse(`${method} did not respond within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, sessionId });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  on(event: string, listener: Listener): () => void {
    const listeners = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, listeners.add(listener));
    return () => listeners.delete(listener);
  }

  close(): void {
    this.socket.close();
  }

  rejectSession(sessionId: string, error: Error): void {
    for (const [id, command] of this.pending) {
      if (command.sessionId !== sessionId) continue;
      clearTimeout(command.timer);
      this.pending.delete(id);
      command.reject(error);
    }
  }

  private receive(message: any): void {
    if (message.id === undefined) {
      this.listeners.get(message.method)?.forEach((listener) => listener(message.params, message.sessionId));
      return;
    }
    const command = this.pending.get(message.id);
    if (!command) return;
    this.pending.delete(message.id);
    clearTimeout(command.timer);
    if (message.error) command.reject(new Error(message.error.message));
    else command.resolve(message.result);
  }

  private rejectPending(): void {
    this.closed = true;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new BrowserClosed(this.closedMessage));
    }
    this.pending.clear();
  }
}
