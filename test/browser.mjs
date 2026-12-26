// Playwright's Chromium for the tests, with every page starting past the welcome page and the notice about statistics.
// test/consent-ui.mjs, which tests those pages, uses playwright-core itself.
import { chromium as real, devices } from 'playwright-core';
export { devices };
const past = () => { window.__agreed = true; };
const ctx = async c => { await c.addInitScript(past); return c; };
const browser = b => { const nc = b.newContext.bind(b); b.newContext = async o => ctx(await nc(o)); b.newPage = async o => { const c = await b.newContext(o), p = await c.newPage(); return p; }; return b; };
export const chromium = {
  launch: async o => browser(await real.launch(o)),
  launchPersistentContext: async (d, o) => ctx(await real.launchPersistentContext(d, o)),
};
