export type VideoFrame = { data: Buffer; width: number; height: number; at: number };

const CLUSTER_MS = 20_000;
const NANOSECONDS_PER_MS = 1_000_000;
const APP_NAME = "Tekmil";
const TRACK = 1;
const VIDEO_TRACK = 1;
const KEY_FRAME = 0x80;

const ID = {
  ebml: 0x1a45dfa3, version: 0x4286, readVersion: 0x42f7, maxIdLength: 0x42f2, maxSizeLength: 0x42f3, docType: 0x4282, docTypeVersion: 0x4287, docTypeReadVersion: 0x4285,
  segment: 0x18538067, info: 0x1549a966, timeScale: 0x2ad7b1, duration: 0x4489, muxer: 0x4d80, writer: 0x5741,
  tracks: 0x1654ae6b, track: 0xae, trackNumber: 0xd7, trackUid: 0x73c5, trackType: 0x83, codec: 0x86, video: 0xe0, width: 0xb0, height: 0xba,
  cues: 0x1c53bb6b, cue: 0xbb, cueTime: 0xb3, cuePositions: 0xb7, cueTrack: 0xf7, cuePosition: 0xf1,
  cluster: 0x1f43b675, clusterTime: 0xe7, block: 0xa3,
};

function toBytes(value: number): Buffer {
  const digits = value.toString(16);
  return Buffer.from(digits.length % 2 ? `0${digits}` : digits, "hex");
}

function encodeSize(length: number): Buffer {
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(BigInt(length) | (1n << 56n));
  return size;
}

function element(id: number, ...contents: (Buffer | string | number)[]): Buffer {
  const parts = contents.map((content) => (typeof content === "number" ? toBytes(content) : Buffer.from(content as string)));
  return Buffer.concat([toBytes(id), encodeSize(parts.reduce((sum, { length }) => sum + length, 0)), ...parts]);
}

function toFloat(value: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleBE(value);
  return bytes;
}

function writeBlock({ data, at }: VideoFrame, startsAt: number): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt8(KEY_FRAME | TRACK, 0);
  head.writeInt16BE(at - startsAt, 1);
  head.writeUInt8(KEY_FRAME, 3);
  return element(ID.block, head, data);
}

function groupFrames(frames: VideoFrame[]): VideoFrame[][] {
  const groups: VideoFrame[][] = [];
  for (const frame of frames) {
    const current = groups.at(-1);
    if (current && frame.at - current[0].at < CLUSTER_MS) current.push(frame);
    else groups.push([frame]);
  }
  return groups;
}

function writeCues(times: number[], positions: number[]): Buffer {
  const fixed = (value: number) => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64BE(BigInt(value));
    return bytes;
  };
  return element(ID.cues, ...times.map((time, index) => element(ID.cue, element(ID.cueTime, fixed(time)), element(ID.cuePositions, element(ID.cueTrack, TRACK), element(ID.cuePosition, fixed(positions[index]))))));
}

export function readWebpFrame(image: Buffer): Omit<VideoFrame, "at"> | undefined {
  for (let offset = 12; offset + 8 <= image.length;) {
    const kind = image.toString("latin1", offset, offset + 4);
    const length = image.readUInt32LE(offset + 4);
    const data = image.subarray(offset + 8, offset + 8 + length);
    if (kind === "VP8 " && data.length >= 10) return { data, width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff };
    offset += 8 + length + (length % 2);
  }
  return undefined;
}

export function writeWebm(frames: VideoFrame[], durationMs: number): Buffer {
  const width = Math.max(...frames.map((frame) => frame.width));
  const height = Math.max(...frames.map((frame) => frame.height));
  const header = element(ID.ebml, element(ID.version, 1), element(ID.readVersion, 1), element(ID.maxIdLength, 4), element(ID.maxSizeLength, 8), element(ID.docType, "webm"), element(ID.docTypeVersion, 4), element(ID.docTypeReadVersion, 2));
  const info = element(ID.info, element(ID.timeScale, NANOSECONDS_PER_MS), element(ID.duration, toFloat(durationMs)), element(ID.muxer, APP_NAME), element(ID.writer, APP_NAME));
  const tracks = element(ID.tracks, element(ID.track, element(ID.trackNumber, TRACK), element(ID.trackUid, TRACK), element(ID.trackType, VIDEO_TRACK), element(ID.codec, "V_VP8"), element(ID.video, element(ID.width, width), element(ID.height, height))));
  const groups = groupFrames(frames);
  const times = groups.map(([{ at }]) => at);
  const clusters = groups.map((group, index) => element(ID.cluster, element(ID.clusterTime, times[index]), ...group.map((frame) => writeBlock(frame, times[index]))));
  const firstCluster = info.length + tracks.length + writeCues(times, times).length;
  const positions = clusters.map((_, index) => clusters.slice(0, index).reduce((sum, { length }) => sum + length, firstCluster));
  return Buffer.concat([header, element(ID.segment, info, tracks, writeCues(times, positions), ...clusters)]);
}
