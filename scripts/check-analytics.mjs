// Run after Hugo: bash scripts/run.sh node scripts/check-analytics.mjs public [--excluded]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const source = fs.readFileSync('assets/js/cloudflare-analytics.js', 'utf8');
const cfToken = 'ba6343dfd33a4e5998a37308989dd022';
const beacon = 'https://static.cloudflareinsights.com/beacon.min.js';

// The stub has no browser storage. Also catch guarded reads and silent cookie writes.
assert.doesNotMatch(source, /\blocalStorage\b|\bdocument\s*\.\s*cookie\b/);
function cloudflare({ origin = 'https://blog.mingon.dev', existing = false, token = cfToken } = {}) {
  const scripts = [];
  const config = { dataset: { token } };
  const context = vm.createContext({
    location: { origin },
    document: {
      getElementById: id => id === 'blog-cloudflare' ? config : null,
      querySelector: () => existing || scripts.length ? {} : null,
      createElement: tag => {
        assert.equal(tag, 'script');
        return { dataset: {} };
      },
      head: { appendChild: script => scripts.push(script) }
    }
  });
  const run = () => vm.runInContext(source, context);
  run();
  return { scripts, run };
}

const page = cloudflare();
assert.equal(page.scripts.length, 1, 'Load the beacon on the first run');
assert.equal(page.scripts[0].type, 'module');
assert.equal(page.scripts[0].src, beacon);
assert.deepEqual(JSON.parse(page.scripts[0].dataset.cfBeacon), { token: cfToken });
page.run();
assert.equal(page.scripts.length, 1, 'Load the beacon only once per document');
for (const origin of [
  'http://blog.mingon.dev', 'https://blog.mingon.dev:1313', 'http://localhost:1313',
  'https://preview.mingon.dev', 'https://kmingon.github.io', 'https://toy.mingon.dev'
]) {
  assert.equal(cloudflare({ origin }).scripts.length, 0, origin);
}
assert.equal(cloudflare({ existing: true }).scripts.length, 0, 'Respect an existing beacon');
assert.equal(cloudflare({ token: 'invalid' }).scripts.length, 0, 'Reject an invalid token');

const build = process.argv[2] || 'public';
const excluded = process.argv.includes('--excluded');
const google = /googletagmanager|google-analytics|googletag|\bgtag\s*\(|\bGTM-[A-Z0-9]+|G-GGY59YGHKJ/i;
const consent = /analytics-consent|data-analytics-settings|data-analytics-choice|\sid\s*=\s*["']?blog-analytics(?=[\s"'>/])/i;
const loader = /<script\b[^>]*\sid\s*=\s*["']?blog-cloudflare(?=[\s"'>/])[^>]*>/gi;
const tokenAttribute = new RegExp(`\\sdata-token\\s*=\\s*["']?${cfToken}(?=[\\s"'>])`);
let pages = 0;

for (const name of fs.readdirSync(build, { recursive: true })) {
  if (!/\.(html|js)$/i.test(name)) continue;
  const text = fs.readFileSync(path.join(build, name), 'utf8');
  const reference = text.match(google);
  assert.ok(!reference, `${name}: Google analytics reference ${reference?.[0]}`);
  const residue = text.match(consent);
  assert.ok(!residue, `${name}: consent UI residue ${residue?.[0]}`);
  if (/\.js$/i.test(name)) continue;

  assert.ok(!/cloudflareinsights\.com\/beacon/i.test(text), `${name}: direct Cloudflare beacon`);
  if (!/<meta\b[^>]*\sname\s*=\s*["']?generator(?=[\s"'>/])/i.test(text)) continue;
  if (/<meta\b[^>]*\shttp-equiv\s*=\s*["']?refresh(?=[\s"'>/])/i.test(text)) continue;

  const expected = excluded || name === '404.html' ? 0 : 1;
  const loaders = text.match(loader) || [];
  assert.equal(loaders.length, expected, `${name}: blog-cloudflare script count`);
  assert.equal(text.split(cfToken).length - 1, expected, `${name}: Cloudflare token count`);
  if (expected) assert.match(loaders[0], tokenAttribute, `${name}: loader data-token`);
  pages++;
}
assert.ok(pages > 100, `Expected more than 100 Hugo pages in ${build}, found ${pages}`);
console.log(`Cloudflare analytics checks passed: ${pages} Hugo pages (${excluded ? 'excluded' : 'production'}).`);
