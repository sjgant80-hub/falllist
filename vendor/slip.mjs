// slip.mjs — a form that reaches the people it is sent to, and answers that reach the person who sent it.
//
// ⚑ THE SHARE LINK CARRIED A NAME, NOT A FORM. renderShare() made `?f=<id>&mode=fill`. The form itself lived only in
// the owner's own browser storage, so anyone else who opened the link got an empty page: there was no form to fill.
//
// ⚑ AND AN ANSWER NEVER LEFT THE ROOM IT WAS GIVEN IN. submitForm() pushed the response into `state.responses` —
// the RESPONDENT's own storage. The owner's browser never heard of it. A static page with no server cannot collect
// on its own; something has to carry the answer back. falllist's `?signup=1` had the same gap: the subscriber
// landed on the subscriber's own list.
//
// So the form travels inside the link, and each answer travels back as a slip the respondent sends to the owner (an
// email the page writes for them, or a link they copy). The owner opening the slip imports it once. Both carry a
// SHA-256 fingerprint of their contents, so a damaged or edited link is refused. The fingerprint does not say WHO sent
// a slip: anyone with the link can write one. The owner's own rules (formrules, falllist's consent) still decide
// what is accepted, and a signup still has to be confirmed by the person it names.
//
// Pure: no clock, no storage, no network. The caller passes ids and times.

export const FORM_PREFIX = 'f1.';
export const SLIP_PREFIX = 's1.';
export const LIST_PREFIX = 'l1.';
export const KINDS = Object.freeze(['response', 'signup', 'confirm']);
export const MAX_LINK = 60000;   // characters: a link longer than this is refused rather than half-read

// ---- SHA-256 (FIPS 180-4), small and synchronous, so the same code runs in the page and in node ----
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
export function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const n = bytes.length, words = ((n + 9 + 63) >> 6) << 4, w = new Uint32Array(words);
  bytes.forEach((byte, i) => { w[i >> 2] |= byte << (24 - (i % 4) * 8); });
  w[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
  w[words - 1] = n * 8;   // links are capped far below 2^32 bits, so the high word stays 0
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const m = new Uint32Array(64);
  const rot = (x, r) => (x >>> r) | (x << (32 - r));
  for (let b = 0; b < words; b += 16) {
    m.set(w.subarray(b, b + 16));
    for (let t = 16; t !== 64; t++) {
      const s0 = rot(m[t - 15], 7) ^ rot(m[t - 15], 18) ^ (m[t - 15] >>> 3), s1 = rot(m[t - 2], 17) ^ rot(m[t - 2], 19) ^ (m[t - 2] >>> 10);
      m[t] = (m[t - 16] + s0 + m[t - 7] + s1) >>> 0;
    }
    let [a, bb, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + m[t]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}

// ---- canonical JSON and base64url (UTF-8), so a fingerprint means the same thing on every machine ----
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function toB64url(text) {
  const b = new TextEncoder().encode(String(text));
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const x = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0);
    out += B64[(x >> 18) & 63] + B64[(x >> 12) & 63] + (i + 1 < b.length ? B64[(x >> 6) & 63] : '') + (i + 2 < b.length ? B64[x & 63] : '');
  }
  return out;
}
export function fromB64url(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  const bytes = [];
  for (let i = 0; i < s.length; i += 4) {
    const c = [0, 1, 2, 3].map((j) => (i + j < s.length ? B64.indexOf(s[i + j]) : 0));
    const x = (c[0] << 18) | (c[1] << 12) | (c[2] << 6) | c[3];
    bytes.push((x >> 16) & 255);
    if (i + 2 < s.length) bytes.push((x >> 8) & 255);
    if (i + 3 < s.length) bytes.push(x & 255);
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); } catch { return null; }
}

// a sealed block: PREFIX + base64url(canonical JSON) + '.' + the SHA-256 of that base64url text
function seal(prefix, obj) { const body = toB64url(canonical(obj)); return prefix + body + '.' + sha256Hex(prefix + body); }
function open(prefix, text) {
  if (typeof text !== 'string') return { ok: false, why: 'nothing to read' };
  const t = text.trim();
  if (t.length > MAX_LINK) return { ok: false, why: 'the link is too long to be one of ours' };
  if (!t.startsWith(prefix)) return { ok: false, why: 'this is not a ' + (prefix === FORM_PREFIX ? 'form' : prefix === LIST_PREFIX ? 'sign-up' : 'slip') + ' link' };
  const dot = t.lastIndexOf('.');
  if (dot <= prefix.length) return { ok: false, why: 'the link has no fingerprint' };
  const body = t.slice(prefix.length, dot), mark = t.slice(dot + 1);
  if (sha256Hex(prefix + body) !== mark) return { ok: false, why: 'the link was damaged or edited: its fingerprint does not match' };
  const json = fromB64url(body);
  if (json === null) return { ok: false, why: 'the link cannot be read' };
  try { return { ok: true, value: JSON.parse(json) }; } catch { return { ok: false, why: 'the link cannot be read' }; }
}

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
export const FIELD_TYPES = Object.freeze(['text', 'email', 'tel', 'number', 'date', 'textarea', 'radio', 'checkbox']);
/** cleanField(f) → the field as the page may draw it, or null. A form from a link comes from a stranger:
 *  its ids go into the page's markup, so an id is letters, digits, - and _ only, and every type is one we know. */
export function cleanField(f) {
  if (!isObj(f) || typeof f.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(f.id) || !FIELD_TYPES.includes(f.type)) return null;
  const out = { id: f.id, type: f.type, label: str(f.label, 500), required: f.required === true };
  if (typeof f.help === 'string' && f.help) out.help = str(f.help, 1000);
  if (f.type === 'radio' || f.type === 'checkbox') {
    if (!Array.isArray(f.options) || f.options.some((o) => typeof o !== 'string')) return null;
    out.options = f.options.slice(0, 100).map((o) => o.slice(0, 200));
  }
  return out;
}

/** formHash(form) → the fingerprint that ties every slip to the exact form it answers. */
// ⚑ The fingerprint is taken of the CLEANED fields. The builder keeps extra keys (an empty help, say) that the
// link drops, so hashing the raw copy made every answer look like it was for a different form.
export function formHash(form) { return sha256Hex(canonical({ title: str(form && form.title, 500), fields: Array.isArray(form && form.fields) ? form.fields.map(cleanField) : [] })); }

/** encodeForm(form, owner) → a block the share link carries: the title, the fields, and where answers go. */
export function encodeForm(form, owner) {
  if (!isObj(form) || !Array.isArray(form.fields) || form.fields.length === 0) return { ok: false, why: 'a form needs at least one question' };
  const to = str(owner && owner.email, 320).trim();
  const fields = form.fields.map(cleanField);
  if (fields.some((f) => f === null)) return { ok: false, why: 'a question in this form cannot be sent in a link' };
  return { ok: true, block: seal(FORM_PREFIX, { v: 1, title: str(form.title, 500), fields, to }) };
}
/** decodeForm(block) → { ok, form: { title, fields }, to, hash } or { ok: false, why }. */
export function decodeForm(block) {
  const r = open(FORM_PREFIX, block);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v) || v.v !== 1 || !Array.isArray(v.fields) || v.fields.length === 0) return { ok: false, why: 'the link does not hold a form' };
  const fields = v.fields.map(cleanField);
  if (fields.some((f) => f === null) || new Set(fields.map((f) => f.id)).size !== fields.length) return { ok: false, why: 'the link holds a question this page cannot show safely' };
  const form = { title: str(v.title, 500), fields };
  return { ok: true, form, to: str(v.to, 320), hash: formHash(form) };
}

/** makeSlip({ kind, id, at, about, data }) → a sealed slip. about = the form's hash (a response) or the list's id (a signup). */
export function makeSlip(s) {
  if (!isObj(s) || !KINDS.includes(s.kind)) return { ok: false, why: 'a slip is a response, a sign-up or a confirmation' };
  if (typeof s.id !== 'string' || !s.id) return { ok: false, why: 'a slip needs an id, so it is imported only once' };
  if (typeof s.about !== 'string' || !s.about) return { ok: false, why: 'a slip must say which form or list it answers' };
  if (!Number.isFinite(s.at)) return { ok: false, why: 'a slip needs a time' };
  if (!isObj(s.data)) return { ok: false, why: 'a slip carries its answers' };
  return { ok: true, slip: seal(SLIP_PREFIX, { v: 1, kind: s.kind, id: str(s.id, 100), about: str(s.about, 200), at: s.at, data: s.data }) };
}
/** readSlip(text) → { ok, slip } or { ok: false, why }. text may be the slip or a link with #slip=<slip>. */
export function readSlip(text) {
  const t = typeof text === 'string' && text.includes('#slip=') ? decodeURIComponent(text.slice(text.indexOf('#slip=') + 6)) : text;
  const r = open(SLIP_PREFIX, t);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v) || v.v !== 1 || !KINDS.includes(v.kind) || typeof v.id !== 'string' || !v.id || typeof v.about !== 'string' || !Number.isFinite(v.at) || !isObj(v.data)) return { ok: false, why: 'the link does not hold a slip' };
  return { ok: true, slip: { kind: v.kind, id: v.id, about: v.about, at: v.at, data: v.data } };
}

/** links: where a form or a slip is opened. The block goes after # so it never reaches a server's logs. */
export function formLink(base, block) { return String(base).split('#')[0].split('?')[0] + '?mode=fill#form=' + encodeURIComponent(block); }
export function slipLink(base, slip) { return String(base).split('#')[0].split('?')[0] + '#slip=' + encodeURIComponent(slip); }
/** mailto(to, subject, body) → a mailto: link the respondent's own mail program opens; null when there is no address. */
export function mailto(to, subject, body) {
  const t = String(to || '').trim();
  if (!/^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/.test(t)) return null;
  return 'mailto:' + t + '?subject=' + encodeURIComponent(String(subject || '')) + '&body=' + encodeURIComponent(String(body || ''));
}

/** encodeList({ id, name }, owner) → a block a sign-up link carries: which list, its name, and where sign-ups go. */
export function encodeList(list, owner) {
  if (!isObj(list) || typeof list.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(list.id)) return { ok: false, why: 'a list needs an id' };
  return { ok: true, block: seal(LIST_PREFIX, { v: 1, id: list.id, name: str(list.name, 200), to: str(owner && owner.email, 320).trim() }) };
}
/** decodeList(block) → { ok, list: { id, name }, to } or { ok: false, why }. */
export function decodeList(block) {
  const r = open(LIST_PREFIX, block);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v) || v.v !== 1 || typeof v.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v.id)) return { ok: false, why: 'the link does not hold a sign-up' };
  return { ok: true, list: { id: v.id, name: str(v.name, 200) }, to: str(v.to, 320) };
}
/** readSignup(slip, listId) → { ok, id, at, email, name } or { ok: false, why }. Consent rules are the list's own;
 *  this only says the slip is a sign-up for THIS list and carries an address. */
export function readSignup(slip, listId) {
  if (!isObj(slip) || slip.kind !== 'signup') return { ok: false, why: 'this slip is not a sign-up' };
  if (typeof listId !== 'string' || !listId || slip.about !== listId) return { ok: false, why: 'this sign-up is for a different list' };
  const email = isObj(slip.data) && typeof slip.data.email === 'string' ? slip.data.email.trim().toLowerCase().slice(0, 320) : '';
  if (!email) return { ok: false, why: 'this sign-up has no email address' };
  return { ok: true, id: slip.id, at: slip.at, email, name: str(slip.data.name, 200).trim() };
}

/** confirmLink(base, slip) → the link the owner mails to somebody waiting to confirm. Only ?confirm=1 goes in the query. */
export function confirmLink(base, slip) { return String(base).split('#')[0].split('?')[0] + '?confirm=1#confirm=' + encodeURIComponent(slip); }
/** readConfirm(slip, listId) → { ok, nonce, sub, at } or { ok: false, why }. The list decides whether the nonce is the live one. */
export function readConfirm(slip, listId) {
  if (!isObj(slip) || slip.kind !== 'confirm') return { ok: false, why: 'this slip is not a confirmation' };
  if (typeof listId !== 'string' || !listId || slip.about !== listId) return { ok: false, why: 'this confirmation is for a different list' };
  const sub = isObj(slip.data) && typeof slip.data.sub === 'string' ? slip.data.sub : '';
  if (!sub) return { ok: false, why: 'this confirmation does not say who it is for' };
  return { ok: true, nonce: slip.id, sub, at: slip.at };
}

/** importResponse(responses, slip, form, accept) → { ok, responses, response } or { ok: false, why, duplicate? }.
 *  The slip must answer THIS form (same hash), must not have been imported before (same id), and its answers are
 *  checked again by the owner's own rules (accept = formrules' accept), never taken on trust. */
export function importResponse(responses, slip, form, accept) {
  const list = Array.isArray(responses) ? responses : [];
  if (!isObj(slip) || slip.kind !== 'response') return { ok: false, why: 'this slip is not a form response' };
  if (slip.about !== formHash(form)) return { ok: false, why: 'this slip answers a different form, or a different version of it' };
  if (list.some((r) => isObj(r) && r.id === slip.id)) return { ok: false, duplicate: true, why: 'this response is already here' };
  const checked = typeof accept === 'function' ? accept(form.fields, slip.data) : { ok: false, problems: [{ message: 'no rules to check it with' }] };
  if (!checked.ok) return { ok: false, why: 'the answers break the form’s rules: ' + (checked.problems || []).map((p) => p.message).join(' · ') };
  const response = { id: slip.id, ts: slip.at, data: checked.data, via: 'slip' };
  return { ok: true, responses: list.concat([response]), response };
}

export default { confirmLink, readConfirm, LIST_PREFIX, encodeList, decodeList, readSignup, FIELD_TYPES, cleanField, FORM_PREFIX, SLIP_PREFIX, KINDS, MAX_LINK, sha256Hex, canonical, toB64url, fromB64url, formHash, encodeForm, decodeForm, makeSlip, readSlip, formLink, slipLink, mailto, importResponse };
