import { talents as talentConfig } from "../../config";
import { TALENT_IDS, type SaveProgress } from "./MetaProgression";

export type SaveCodeError = "empty" | "too_long" | "format" | "checksum" | "payload";

export type SaveCodeResult =
  | { readonly ok: true; readonly progress: SaveProgress }
  | { readonly ok: false; readonly error: SaveCodeError };

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{8}$/;
// The new talent is appended to the array, so the preceding BR2 format has one fewer level.
const LEGACY_TALENT_COUNT = TALENT_IDS.length - 1;

/** Encodes progress as `PREFIX-<base64url JSON>-<fnv1a32 hex>`. Pure TypeScript; no `btoa` needed. */
export function encodeSaveCode(progress: SaveProgress): string {
  const levels = TALENT_IDS.map((id) => progress.talents[id]);
  if (!levels.every((level, index) =>
    isCounter(level) && level <= getTalentMaxLevel(TALENT_IDS[index]!),
  )) {
    throw new RangeError("Talent level is outside the configured range");
  }
  const payload = encodeBase64Url(JSON.stringify({
    g: progress.gold,
    t: levels,
    b: progress.bestSurvivalSec,
    c: progress.totalClears,
  }));
  return `${talentConfig.saveCode.prefix}-${payload}-${fnv1a32(payload)}`;
}

export function decodeSaveCode(input: string): SaveCodeResult {
  const code = input.replace(/\s+/g, "");
  if (code.length === 0) return { ok: false, error: "empty" };
  if (code.length > talentConfig.saveCode.maxLength) return { ok: false, error: "too_long" };
  const parts = code.split("-");
  // Base64URL may itself contain "-", so the payload is everything between prefix and checksum.
  if (parts.length < 3 || parts[0] !== talentConfig.saveCode.prefix) return { ok: false, error: "format" };
  const checksum = parts[parts.length - 1]!;
  const payload = parts.slice(1, -1).join("-");
  if (!BASE64URL_PATTERN.test(payload) || !CHECKSUM_PATTERN.test(checksum)) {
    return { ok: false, error: "format" };
  }
  if (fnv1a32(payload) !== checksum) return { ok: false, error: "checksum" };

  let data: unknown;
  try {
    data = JSON.parse(decodeBase64Url(payload));
  } catch {
    return { ok: false, error: "payload" };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false, error: "payload" };
  const record = data as Record<string, unknown>;
  const levels = record.t;
  if (!isCounter(record.g) || !isCounter(record.b) || !isCounter(record.c) ||
    !Array.isArray(levels) ||
    (levels.length !== TALENT_IDS.length && levels.length !== LEGACY_TALENT_COUNT) ||
    !levels.every((level, index) => isCounter(level) && level <= getTalentMaxLevel(TALENT_IDS[index]!))) {
    return { ok: false, error: "payload" };
  }
  return {
    ok: true,
    progress: {
      gold: record.g,
      talents: Object.fromEntries(TALENT_IDS.map((id, index) => [id, (levels[index] ?? 0) as number])) as SaveProgress["talents"],
      bestSurvivalSec: record.b,
      totalClears: record.c,
    },
  };
}

export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function isCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function getTalentMaxLevel(talentId: (typeof TALENT_IDS)[number]): number {
  return talentConfig.talents.find(({ id }) => id === talentId)?.maxLevel ?? talentConfig.levelCap;
}

function encodeBase64Url(text: string): string {
  const bytes = utf8Bytes(text);
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]!;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const chunk = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    output += BASE64URL_ALPHABET[(chunk >> 18) & 63]! + BASE64URL_ALPHABET[(chunk >> 12) & 63]!;
    if (second !== undefined) output += BASE64URL_ALPHABET[(chunk >> 6) & 63]!;
    if (third !== undefined) output += BASE64URL_ALPHABET[chunk & 63]!;
  }
  return output;
}

function decodeBase64Url(text: string): string {
  if (text.length % 4 === 1) throw new RangeError("Invalid base64url length");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of text) {
    const value = BASE64URL_ALPHABET.indexOf(character);
    if (value < 0) throw new RangeError("Invalid base64url character");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return utf8Decode(bytes);
}

function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0)!;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

function utf8Decode(bytes: readonly number[]): string {
  let output = "";
  for (let index = 0; index < bytes.length;) {
    const byte = bytes[index]!;
    let code: number;
    let length: number;
    if (byte < 0x80) { code = byte; length = 1; }
    else if (byte >> 5 === 0x6) { code = byte & 0x1f; length = 2; }
    else if (byte >> 4 === 0xe) { code = byte & 0x0f; length = 3; }
    else if (byte >> 3 === 0x1e) { code = byte & 0x07; length = 4; }
    else throw new RangeError("Invalid UTF-8 sequence");
    for (let offset = 1; offset < length; offset += 1) {
      const next = bytes[index + offset];
      if (next === undefined || next >> 6 !== 0x2) throw new RangeError("Invalid UTF-8 continuation");
      code = (code << 6) | (next & 63);
    }
    output += String.fromCodePoint(code);
    index += length;
  }
  return output;
}
