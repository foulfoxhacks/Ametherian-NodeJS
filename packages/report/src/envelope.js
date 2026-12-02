/**
 * Sentry envelope format (https://develop.sentry.dev/sdk/data-model/envelopes/):
 * a JSON header line, then for each item a JSON item header (with the
 * payload's byte length) and the payload, each on its own line. JSON.stringify
 * never emits a raw newline, so a payload cannot inject extra items.
 */
const encoder = new TextEncoder();

/** UTF-8 byte length of a string. */
export const byteLength = (text) => encoder.encode(text).byteLength;

/**
 * @param {Record<string, unknown>} header
 * @param {Array<{ type: string, payload: unknown }>} items
 */
export function serializeEnvelope(header, items) {
  let out = `${JSON.stringify(header)}\n`;
  for (const item of items) {
    const payload = JSON.stringify(item.payload);
    out += `${JSON.stringify({ type: item.type, length: byteLength(payload) })}\n${payload}\n`;
  }
  return out;
}

/**
 * Parse an envelope back into its parts (used by tests and by callers that
 * relay envelopes). Rejects anything malformed.
 * @param {string} text
 */
export function parseEnvelope(text) {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const header = JSON.parse(lines[0]);
  const items = [];
  for (let i = 1; i < lines.length; i += 2) {
    const itemHeader = JSON.parse(lines[i]);
    if (lines[i + 1] === undefined) throw new SyntaxError('envelope item without payload');
    if (itemHeader.length !== undefined && itemHeader.length !== byteLength(lines[i + 1])) throw new SyntaxError('envelope item length mismatch');
    items.push({ header: itemHeader, payload: JSON.parse(lines[i + 1]) });
  }
  return { header, items };
}
