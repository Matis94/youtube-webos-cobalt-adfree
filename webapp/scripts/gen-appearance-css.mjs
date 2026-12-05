// Writes src/appearance.generated.css from src/appearance.js (staticCss()),
// for adblockMain.css. Run after changing appearance.js; a test checks that
// the file is up to date.
import { writeFileSync } from 'node:fs';

globalThis.window = { localStorage: {}, dispatchEvent() {} };
globalThis.document = {
  documentElement: { classList: { add() {}, remove() {} } },
  addEventListener() {},
  dispatchEvent() {}
};
const { staticCss } = await import('../src/appearance.js');
const out = new URL('../src/appearance.generated.css', import.meta.url);
writeFileSync(out, staticCss());
console.log('wrote', out.pathname);
