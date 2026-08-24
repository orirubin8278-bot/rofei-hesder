/* Pulls the four insurer provider directories into data/.
   Run from the repo root:  node tools/fetch.js
   No dependencies — Node 18+ (global fetch, full-ICU TextDecoder). */
const fs = require('fs');
const path = require('path');

const OUT = path.join(process.cwd(), 'data');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/* A source that quietly starts returning nothing is worse than one that fails loudly:
   build.js would happily emit a half-empty directory. Refuse anything suspiciously small. */
const FLOOR = { harel: 400, clal: 1000, migdal: 700, menora: 1500 };

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);

const BROWSERISH = {
  'User-Agent': UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'he-IL,he;q=0.9,en;q=0.8',
};

async function get(url, extra = {}) {
  const res = await fetch(url, {
    redirect: 'follow',
    ...extra,
    headers: { ...BROWSERISH, ...(extra.headers || {}) },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url.split('?')[0]}`);
  return res;
}

/* Harel's JSP tier returns intermittent 504s under load; one retry pass is usually enough. */
async function withRetry(name, fn, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= tries) throw e;
      log(`\n    attempt ${i} failed (${e.message}) — retrying in ${i * 5}s`);
      await sleep(i * 5000);
      process.stdout.write(`  ${name.padEnd(7)} … `);
    }
  }
}

/* ---------- 1. Harel — JSP endpoints behind a session id + CSRF token ----------
   The search endpoint only answers once initsearch has primed the session, which is
   what the real page does on load; calling dd cold returns an empty body or a 504. */
async function harel() {
  const page = await get('https://apps.harel-group.co.il/LocatingServices/d');
  const html = await page.text();
  const sid  = /sessionid\s*=\s*'([^']+)'/.exec(html);
  const csrf = /csrftoken\s*=\s*'([^']+)'/.exec(html);
  if (!sid || !csrf) throw new Error('could not read sessionid/csrftoken from the page');

  const cookie = (page.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Requested-With': 'XMLHttpRequest',
    'Referer': 'https://apps.harel-group.co.il/LocatingServices/d',
    ...(cookie ? { Cookie: cookie } : {}),
  };
  const base = 'https://apps.harel-group.co.il/LocatingServices/jsp';
  const body = `csrfkey=${encodeURIComponent(csrf[1])}`;

  await get(`${base}/initsearch;jsessionid=${sid[1]}`, { method: 'POST', headers, body });
  const json = await (await get(`${base}/dd;jsessionid=${sid[1]}`, { method: 'POST', headers, body })).json();

  const n = json?.data?.lines?.length || 0;
  return { file: 'harel_dd.json', body: JSON.stringify(json), n };
}

/* ---------- 2. Clal — public CSV, windows-1255; media id changes on re-upload ---------- */
async function clal() {
  const html = await (await get('https://www.clalbit.co.il/doctors/')).text();
  const hit = /href="([^"]*\.csv)"/i.exec(html);
  if (!hit) throw new Error('no .csv link on the doctors page — did the page change?');
  const url = new URL(hit[1], 'https://www.clalbit.co.il/').href;

  const buf = Buffer.from(await (await get(url)).arrayBuffer());
  /* Clal serves Hebrew as windows-1255, not UTF-8. */
  const text = new TextDecoder('windows-1255').decode(buf);
  if (!/שם פרטי/.test(text)) throw new Error('decoded CSV has no recognisable header row');
  const n = text.split(/\r?\n/).filter(l => l.trim()).length - 1;
  return { file: 'clal_utf8.csv', body: text, n };
}

/* ---------- 3. Migdal — Angular front-end API; Area 0 returns the whole country ---------- */
async function migdal() {
  const res = await get('https://front.migdal.co.il/experts/api/medicslookup', {
    method: 'POST',
    /* This endpoint 500s on the default text/html Accept — it wants a JSON client. */
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*',
               Referer: 'https://www.migdal.co.il/' },
    body: JSON.stringify({ Area: 0 }),
  });
  const json = await res.json();
  if (json.StatusCode !== 200) throw new Error(`API said ${json.ErrorMsg || json.StatusCode}`);
  return { file: 'migdal_a0.json', body: JSON.stringify(json), n: json.Data?.length || 0 };
}

/* ---------- 4. Menora — whole dataset ships inside the Next.js page payload ----------
   The site sits behind Radware bot management. It lets plain requests through, but when
   it does challenge, it 302s to validate.perfdrive.com instead of serving the page —
   that redirect is the real signal. (The page also *mentions* the bot-manager script
   when everything is fine, so matching on the vendor name alone gives false positives.) */
async function menora() {
  const res = await get('https://www.menoramivt.co.il/doctors-search/');
  if (/perfdrive\.com/i.test(res.url)) {
    throw new Error('bot-protection challenge instead of the page — try again later');
  }
  const html = await res.text();
  const m = /id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('__NEXT_DATA__ block not found — page structure changed');
  const n = JSON.parse(m[1])?.props?.pageProps?.childProps?.metadata?.entities?.length || 0;
  return { file: 'menora_next.json', body: m[1], n };
}

/* ---------- run ---------- */
(async () => {
  const jobs = [['harel', harel], ['clal', clal], ['migdal', migdal], ['menora', menora]];
  const done = [], failed = [];

  for (const [name, fn] of jobs) {
    process.stdout.write(`  ${name.padEnd(7)} … `);
    try {
      const r = await withRetry(name, fn);
      if (r.n < FLOOR[name]) throw new Error(`only ${r.n} rows, expected at least ${FLOOR[name]}`);
      done.push({ name, ...r });
      log(`${r.n} rows`);
    } catch (e) {
      failed.push(name);
      log('FAILED —', e.message);
    }
    await sleep(1500);                       /* don't hammer the endpoints */
  }

  if (failed.length) {
    log(`\n${failed.join(', ')} failed. Nothing written — data/ is untouched, so the`);
    log('published site keeps its last good snapshot. Re-run to try again.');
    process.exit(1);
  }

  fs.mkdirSync(OUT, { recursive: true });
  for (const r of done) fs.writeFileSync(path.join(OUT, r.file), r.body, 'utf8');
  fs.writeFileSync(path.join(OUT, 'fetched-at.json'), JSON.stringify({
    at: new Date().toISOString(),
    counts: Object.fromEntries(done.map(r => [r.name, r.n])),
  }, null, 2));

  log(`\nWrote ${done.length} files to data/  ·  next: node tools/build.js`);
})();
