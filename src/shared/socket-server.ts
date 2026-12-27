import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

export type SocketListener = (event: { data?: unknown }) => void;

export type MessageSocket = {
  send(text: string): void;
  close(): void;
  addEventListener(type: "message" | "close", listener: SocketListener): void;
};

type Frame = { isLast: boolean; kind: number; payload: Buffer; size: number };

const HANDSHAKE_KEY = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const CONTINUATION = 0;
const TEXT = 1;
const CLOSE = 8;
const PING = 9;
const PONG = 10;
const LARGEST_MESSAGE_BYTES = 256 * 1024 * 1024;

function readFrame(data: Buffer): Frame | undefined {
  if (data.length < 2) return undefined;
  const shortLength = data[1]! & 127;
  const maskStart = shortLength === 126 ? 4 : shortLength === 127 ? 10 : 2;
  const start = maskStart + 4;
  if (data.length < start) return undefined;
  const length = shortLength === 126 ? data.readUInt16BE(2) : shortLength === 127 ? Number(data.readBigUInt64BE(2)) : shortLength;
  if (!(data[1]! & 128) || length > LARGEST_MESSAGE_BYTES) throw new Error("Invalid message");
  if (data.length < start + length) return undefined;
  const mask = data.subarray(maskStart, start);
  const payload = Buffer.from(data.subarray(start, start + length));
  for (let index = 0; index < length; index++) payload[index]! ^= mask[index & 3]!;
  return { isLast: Boolean(data[0]! & 128), kind: data[0]! & 15, payload, size: start + length };
}

function writeFrame(kind: number, payload: Buffer): Buffer {
  const { length } = payload;
  const header = Buffer.alloc(length < 126 ? 2 : length < 65_536 ? 4 : 10);
  header[0] = 128 | kind;
  header[1] = length < 126 ? length : length < 65_536 ? 126 : 127;
  if (header.length === 4) header.writeUInt16BE(length, 2);
  if (header.length === 10) header.writeBigUInt64BE(BigInt(length), 2);
  return Buffer.concat([header, payload]);
}

export function acceptSocket(request: IncomingMessage, stream: Duplex, head: Buffer): MessageSocket {
  const listeners = { message: new Set<SocketListener>(), close: new Set<SocketListener>() };
  let chunks: Buffer[] = [head];
  let received = head.length;
  let needed = 0;
  let parts: Buffer[] = [];

  const handle = ({ isLast, kind, payload }: Frame): void => {
    if (kind === CLOSE) return void stream.end(writeFrame(CLOSE, payload));
    if (kind === PING) return void stream.write(writeFrame(PONG, payload));
    if (kind !== TEXT && kind !== CONTINUATION) return;
    parts.push(payload);
    if (parts.reduce((total, part) => total + part.length, 0) > LARGEST_MESSAGE_BYTES) throw new Error("Invalid message");
    if (!isLast) return;
    const data = Buffer.concat(parts).toString("utf8");
    parts = [];
    listeners.message.forEach((listener) => listener({ data }));
  };

  const readAll = (): void => {
    if (received < needed) return;
    let data = Buffer.concat(chunks);
    for (let frame = readFrame(data); frame; frame = readFrame(data)) {
      data = data.subarray(frame.size);
      handle(frame);
    }
    chunks = [data];
    received = data.length;
    needed = data.length >= 10 && (data[1]! & 127) === 127 ? Number(data.readBigUInt64BE(2)) + 14 : 0;
  };

  const receive = (chunk: Buffer): void => {
    chunks.push(chunk);
    received += chunk.length;
    try {
      readAll();
    } catch {
      stream.destroy();
    }
  };

  const accepted = createHash("sha1").update(`${request.headers["sec-websocket-key"]}${HANDSHAKE_KEY}`).digest("base64");
  stream.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accepted}\r\n\r\n`);
  stream.on("data", receive);
  stream.on("error", () => stream.destroy());
  stream.on("end", () => stream.end());
  stream.once("close", () => listeners.close.forEach((listener) => listener({})));

  return {
    send: (text) => void (stream.writable && stream.write(writeFrame(TEXT, Buffer.from(text)))),
    close: () => void (stream.writable && stream.end(writeFrame(CLOSE, Buffer.alloc(0)))),
    addEventListener: (type, listener) => void listeners[type].add(listener),
  };
}
