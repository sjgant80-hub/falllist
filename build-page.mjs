// build-page.mjs — put the GATED kernels inside the page.
//
// falllist is a single offline file, so each kernel is inlined rather than imported — and inlined
// VERBATIM, or the code that was gated and the code the page runs would be two different programs.
//   consent.mjs      — who may be sent to, and why somebody who left stays left (gated here)
//   vendor/slip.mjs  — the sign-up link carries the list; the sign-up comes back as a sealed slip
//                      (gated in fallform; vendor/SOURCES.json pins the commit and the file's hash)
import { readFileSync, writeFileSync } from 'node:fs';

// Only the export KEYWORD goes. The \r? matters: these files are CRLF and `.` stops at \r.
const strip = (file) => readFileSync(file, 'utf8')
  .replace(/^#!.*\r?\n/, '')
  .replace(/^import[^\n]*\n/gm, '')
  .replace(/^export default[\s\S]*?;\s*$/m, '')
  .replace(/^export (function|const|async function)/gm, '$1')
  .replace(/^export \{[^}]*\};?\s*$/gm, '');

const KERNELS = [
  { file: 'consent.mjs', open: '/* __CONSENT_KERNEL__ */', close: '/* __END_CONSENT_KERNEL__ */', must: ['function canSend', 'function recipientsOf', 'function unsubscribe'] },
  { file: 'vendor/slip.mjs', open: '/* __SLIP_KERNEL__ */', close: '/* __END_SLIP_KERNEL__ */', must: ['function decodeList', 'function readSlip', 'function readSignup'] },
];

let out = readFileSync('index.html', 'utf8');
for (const k of KERNELS) {
  const kernel = strip(k.file);
  const a = out.indexOf(k.open), b = out.indexOf(k.close);
  if (a < 0 || b < 0) throw new Error(`the ${k.file} markers are missing from index.html`);
  out = out.slice(0, a + k.open.length) + '\n' + kernel + '\n' + out.slice(b);
  const inner = out.slice(out.indexOf(k.open), out.indexOf(k.close));
  for (const fn of k.must) if (!inner.includes(fn)) throw new Error(`the page does not contain ${fn} — the inline did not take`);
  if (/^export /m.test(inner)) throw new Error(`module syntax from ${k.file} survived into the page`);
  console.log(`index.html — ${k.file} inlined, ${kernel.split('\n').length} lines`);
}
writeFileSync('index.html', out);
console.log(`page ${(out.length / 1024).toFixed(0)}KB`);
