// Optional isolated Chromium check. Every request is fulfilled locally or aborted.
// BLOG_PLAYWRIGHT_MODULE may point to an external Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import(process.env.BLOG_PLAYWRIGHT_MODULE || 'playwright');
const build = path.resolve(process.argv[2] || 'public');
const token = 'ba6343dfd33a4e5998a37308989dd022';
const origin = 'https://blog.mingon.dev';
const excludedOrigins = [
  'http://blog.mingon.dev', 'https://blog.mingon.dev:1313', 'http://localhost:1313',
  'https://preview.mingon.dev', 'https://kmingon.github.io', 'https://toy.mingon.dev'
];
const localOrigins = new Set([origin, ...excludedOrigins]);
const google = /(^|\.)(google|googletagmanager|google-analytics|googleanalytics|googleapis|gstatic|googleadservices|googlesyndication)\.com$|(^|\.)doubleclick\.net$/i;
const beacon = 'https://static.cloudflareinsights.com/beacon.min.js';
const sentinel = 'PRIVATE_SENTINEL';
const article = fs.readdirSync(build, { recursive: true }).sort().find(name =>
  /^(analysis|note|review)\/[^/]+\/index\.html$/.test(name) &&
  fs.readFileSync(path.join(build, name), 'utf8').includes('property="og:type" content="article"')
);
assert.ok(article, 'Expected a built blog article');
const articlePath = '/' + path.dirname(article) + '/';
const browser = await chromium.launch({ headless: true, executablePath: process.env.BLOG_CHROMIUM_EXECUTABLE || undefined });

async function checkPage(address, { viewport, javaScriptEnabled = true, blocked = false, expected = 1 } = {}) {
  const context = await browser.newContext({ viewport, javaScriptEnabled, serviceWorkers: 'block' });
  if (blocked) await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw Error('Storage blocked'); } });
  });
  const page = await context.newPage();
  const requests = [], errors = [], leaks = [];
  page.on('pageerror', error => {
    // The existing theme switcher also reads storage without a guard.
    if (blocked && error.message === 'Storage blocked' && error.stack?.includes('/js/anatole-theme-switcher.')) return;
    errors.push(error.stack || error.message);
  });

  const target = new URL(address);
  target.searchParams.set('q', sentinel);
  let initialNavigation = true;
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = await request.allHeaders();
    // Only the initial document URL contains the query supplied by this test.
    const initial = initialNavigation && request.isNavigationRequest() && url.href.split('#')[0] === target.href;
    initialNavigation = false;
    if ((!initial && url.href.includes(sentinel)) || JSON.stringify(headers).includes(sentinel) ||
        request.postData()?.includes(sentinel)) {
      leaks.push(url.href);
    }

    if (/(^|\.)cloudflareinsights\.com$/.test(url.hostname) || url.pathname === '/cdn-cgi/rum') {
      requests.push({ kind: 'cf', url: url.href, referer: headers.referer });
      if (url.href !== beacon) return route.abort();
      return route.fulfill({
        contentType: 'text/javascript',
        headers: { 'access-control-allow-origin': '*' },
        body: 'window.__cfStub = JSON.parse(document.querySelector("script[data-cf-beacon]").dataset.cfBeacon);'
      });
    }
    if (google.test(url.hostname)) {
      requests.push({ kind: 'google', url: url.href });
      return route.abort();
    }
    // Serve all tested origins from the local build, including the excluded hosts.
    if (localOrigins.has(url.origin)) {
      const name = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.resolve(build, name.endsWith('/') || !name ? name + 'index.html' : name);
      if (file.startsWith(build + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return route.fulfill({ path: file });
      }
    }
    return route.abort();
  });

  try {
    const response = await page.goto(target.href + '#' + sentinel);
    assert.equal(response.status(), 200, address);
    const script = page.locator('script[data-cf-beacon]');
    assert.equal(await script.count(), expected, address);
    if (expected) {
      assert.equal(await script.getAttribute('type'), 'module', address);
      assert.deepEqual(JSON.parse(await script.getAttribute('data-cf-beacon')), { token }, address);
      await page.waitForFunction(() => window.__cfStub, undefined, { timeout: 5000 });
      assert.deepEqual(await page.evaluate(() => window.__cfStub), { token }, address);
    }
    const ui = '#analytics-consent, .analytics-consent, [data-analytics-settings], [data-analytics-choice], #basic-analytics-toggle, #basic-analytics-status';
    assert.equal(await page.locator(ui).count(), 0, address);
    assert.equal(await page.getByRole('link', { name: /^(개인정보 안내|기본 통계 설정)$/ }).count(), 0, address);
    const cookies = await context.cookies();
    assert.deepEqual(cookies, [], address);
    assert.deepEqual(requests, expected ? [{ kind: 'cf', url: beacon, referer: origin + '/' }] : [], address);
    assert.deepEqual(errors, [], address);
    assert.deepEqual(leaks, [], address);
    return {
      path: target.pathname, cf: requests.filter(r => r.kind === 'cf').length,
      google: requests.filter(r => r.kind === 'google').length, cookies: cookies.length, pageErrors: errors.length
    };
  } finally {
    await context.close();
  }
}

try {
  const results = [];
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }]) {
    const pages = [];
    for (const pathname of ['/', articlePath]) {
      pages.push(await checkPage(origin + pathname, { viewport }));
    }
    results.push({ viewport, pages });
  }
  for (const address of [...excludedOrigins, origin + '/404.html']) {
    await checkPage(address, { expected: 0 });
  }
  await checkPage(origin, { javaScriptEnabled: false, expected: 0 });
  await checkPage(origin, { blocked: true });
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(), build, mode: 'local HTML and stubbed Cloudflare, all network requests intercepted',
    results, excludedOriginsAnd404: true, javascriptDisabled: true, cloudflareWithBlockedStorage: true, realAnalyticsRequests: 0
  }, null, 2));
} finally {
  await browser.close();
}
