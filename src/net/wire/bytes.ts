/**
 * Byte writer and reader for the wire codec (#157, split out in #348): the
 * repo's only varint code.
 *
 * - Integers are unsigned LEB128 varints; signed ones are zigzagged first.
 * - The writer throws on values it can't encode (a bug at the caller). The
 *   reader throws `Bad` on malformed bytes, which `decodeMsg` turns into null.
 */

// ---- writer -----------------------------------------------------------------

export class Writer {
  private buf = new Uint8Array(64);
  private o = 0;

  private room(n: number): void {
    if (this.o + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.o + n) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.o));
    this.buf = b;
  }

  u8(v: number): void {
    this.room(1);
    this.buf[this.o++] = v;
  }

  /** unsigned varint, any safe integer */
  uv(v: number): void {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error(`codec: not a non-negative integer: ${v}`);
    this.room(8);
    while (v >= 0x80) {
      this.buf[this.o++] = (v % 0x80) | 0x80;
      v = Math.floor(v / 0x80);
    }
    this.buf[this.o++] = v;
  }

  /** signed varint (zigzag) */
  sv(v: number): void {
    if (!Number.isSafeInteger(v) || Math.abs(v) > MAX_ZIG) throw new Error(`codec: not an integer: ${v}`);
    this.uv(v >= 0 ? v * 2 : -v * 2 - 1);
  }

  f64(v: number): void {
    this.room(8);
    new DataView(this.buf.buffer).setFloat64(this.o, v, true);
    this.o += 8;
  }

  bytes(b: Uint8Array): void {
    this.uv(b.length);
    this.room(b.length);
    this.buf.set(b, this.o);
    this.o += b.length;
  }

  str(s: string, max: number): void {
    const b = enc.encode(s);
    if (b.length > max) throw new Error(`codec: string longer than ${max} bytes`);
    this.bytes(b);
  }

  done(): Uint8Array {
    return this.buf.slice(0, this.o);
  }
}

// ---- reader -----------------------------------------------------------------

/** Bytes that aren't a well-formed message: `decodeMsg` turns it into null. */
export class Bad extends Error {}

const MAX_ZIG = Math.floor(Number.MAX_SAFE_INTEGER / 2);

export class Reader {
  o = 0;
  private dv: DataView;

  constructor(private readonly b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }

  u8(): number {
    if (this.o >= this.b.length) throw new Bad();
    return this.b[this.o++];
  }

  uv(): number {
    let v = 0, mul = 1;
    for (let i = 0; i < 8; i++) {
      const byte = this.u8();
      v += (byte & 0x7f) * mul;
      if (!(byte & 0x80)) {
        // no overlong forms: a trailing zero byte would let one value have many encodings
        if (i > 0 && byte === 0) throw new Bad();
        if (!Number.isSafeInteger(v)) throw new Bad();
        return v;
      }
      mul *= 0x80;
    }
    throw new Bad();
  }

  /** an unsigned varint no larger than max */
  upTo(max: number): number {
    const v = this.uv();
    if (v > max) throw new Bad();
    return v;
  }

  sv(): number {
    const z = this.uv();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }

  f64(): number {
    if (this.o + 8 > this.b.length) throw new Bad();
    const v = this.dv.getFloat64(this.o, true);
    this.o += 8;
    return v;
  }

  bytes(max: number): Uint8Array {
    const n = this.upTo(max);
    if (this.o + n > this.b.length) throw new Bad();
    const out = this.b.slice(this.o, this.o + n);
    this.o += n;
    return out;
  }

  str(max: number): string {
    return dec.decode(this.bytes(max));
  }

  bool(): boolean {
    const v = this.u8();
    if (v > 1) throw new Bad();
    return v === 1;
  }

  end(): void {
    if (this.o !== this.b.length) throw new Bad();
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
