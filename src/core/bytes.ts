// Bytes in messages. Chrome sends messages between a page and the extension as text.

/** Chrome 140 and later do this themselves, many times faster. */
type Native = Uint8ArrayConstructor & { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> };

export function fromText(base64: string): Uint8Array<ArrayBuffer> {
  const native = (Uint8Array as Native).fromBase64;
  if (native) return native.call(Uint8Array, base64);
  const plain = atob(base64);
  const bytes = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) bytes[i] = plain.charCodeAt(i);
  return bytes;
}
