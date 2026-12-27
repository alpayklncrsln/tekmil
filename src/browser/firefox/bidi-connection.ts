import { BrowserClosed } from "../../shared/interruption.js";
import type { MessageSocket } from "../../shared/socket-server.js";

type Listener = (params: any) => void;
type Pending = { resolve: (value: any) => void; reject: (error: Error) => void };

export class BidiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message || code);
  }
}

export class BidiConnection {
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Listener[]>();

  private isClosed = false;

  constructor(private socket: MessageSocket) {
    socket.addEventListener("message", ({ data }) => this.receive(JSON.parse(String(data))));
    socket.addEventListener("close", () => {
      this.isClosed = true;
      this.pending.forEach(({ reject }) => reject(new BrowserClosed()));
      this.pending.clear();
    });
  }

  static open(url: string): Promise<BidiConnection> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.addEventListener("open", () => resolve(new BidiConnection(socket)), { once: true });
      socket.addEventListener("error", () => reject(new Error("Cannot connect to Firefox")), { once: true });
    });
  }

  send(method: string, params: object = {}): Promise<any> {
    if (this.isClosed) return Promise.reject(new BrowserClosed());
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(event: string, listener: Listener): void {
    this.listeners.set(event, [...this.listeners.get(event) ?? [], listener]);
  }

  onClose(listener: () => void): void {
    this.socket.addEventListener("close", listener);
  }

  close(): void {
    this.socket.close();
  }

  private receive({ id, method, params, result, error, message }: any): void {
    if (method) return this.listeners.get(method)?.forEach((listener) => listener(params));
    const command = this.pending.get(id);
    this.pending.delete(id);
    if (error) command?.reject(new BidiError(error, message));
    else command?.resolve(result);
  }
}
