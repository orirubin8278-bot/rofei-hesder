/* Unify the four insurer provider directories into one dataset keyed by medical licence. */
const fs = require('fs');
const path = require('path');
/* Raw source snapshots and the merged output both live in data/ (see tools/fetch.js). */
const D = (f) => path.join(process.cwd(), 'data', f);

/* ---------- helpers ---------- */

const digits = (s) => String(s ?? '').replace(/[^0-9]/g, '').replace(/^0+/, '');

const clalLic = (s) => {
  const m = /-\s*([0-9]+)/.exec(String(s ?? ''));
  return m ? String(parseInt(m[1], 10)) : digits(s);
};

const clean = (s) => String(s ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&quot;/g, '"')
  .replace(/[‎‏]/g, '')
  .replace(/``|''|׳׳|״/g, '"')       /* sources type gershayim as doubled ticks: בי``ח */
  .replace(/\s+/g, ' ')
  .trim();

/* City spellings differ per insurer: "תל אביב - יפו" / "תל אביב-יפו" / "ת"א". */
const CITY_ALIAS = {
  'ת"א': 'תל אביב-יפו', 'תל אביב': 'תל אביב-יפו', 'תל-אביב': 'תל אביב-יפו',
  'תל אביב יפו': 'תל אביב-יפו', 'תל אביב -יפו': 'תל אביב-יפו',
  'ירושלים ': 'ירושלים', 'פתח תקוה': 'פתח תקווה', 'פ"ת': 'פתח תקווה',
  'ראשל"צ': 'ראשון לציון', 'באר-שבע': 'באר שבע', 'ב"ש': 'באר שבע',
  'נהריה': 'נהרייה', 'הרצליה פיתוח': 'הרצליה', 'קרית אונו': 'קריית אונו',
  'קרית ביאליק': 'קריית ביאליק', 'קרית מוצקין': 'קריית מוצקין',
  'קרית ים': 'קריית ים', 'קרית גת': 'קריית גת', 'קרית שמונה': 'קריית שמונה',
  'זכרון יעקב': 'זיכרון יעקב', 'מודיעין-מכבים-ר': 'מודיעין-מכבים-רעות',
  'מודיעין': 'מודיעין-מכבים-רעות', 'בית יצחק-שער חפ': 'בית יצחק-שער חפר',
  'נצרת עילית': 'נוף הגליל', 'ראש העין ': 'ראש העין',
};

const normCity = (s) => {
  let c = clean(s).replace(/\s*-\s*/g, '-').replace(/^ה?עיר\s+/, '');
  if (!c || /^\d+$/.test(c) || /^(אחר|אחרת|לא ידוע|כללי)$/.test(c)) return null;
  return CITY_ALIAS[c] || CITY_ALIAS[c.replace(/-/g, ' ')] || c;
};

/* ---------- canonical specialty taxonomy ----------
   Each insurer publishes its own vocabulary; rules run in order, first match wins
   per token, and a token may land in several categories. */
const RULES = [
  ['שיניים, פה ולסת',      /פה ולסת|פה  ולסת|שיניים|רפואת הפה|אורטודונטיה|יישור שיניים|דנטל/],
  ['אורתופדיה',            /אורתופד|אורטופד|כף יד|כף היד|של היד|ברך|ברכיים|כתף|ירך|מפרק|עמוד שדרה|עמוד השדרה|עקמת|קרסול|כף רגל|ארתוסקופ|טראומה אורטופדית|רפואת ספורט|פגיעות ספורט|השתלות מפרקים|גפיים|מרפק|תיקון עיוותים/],
  ['אורולוגיה',            /אורולוג|ערמונית|אבני כלי|אבנים בדרכי השתן|וריקוצלה|דליפת שתן|ריסוק אבני|אנדואורולוג|פוריות הגבר/],
  ['גינקולוגיה ומיילדות',  /גינקולוג|גניקולוג|מיילדות|יילוד ו|הריון|הפריה|פריון|רחם|קולפוסקופ|אנדומטריוזיס|צוואר הרחם|צואר הרחם|שרירן|מיומה|גרידה|רצפת האגן|לפרסקופיה\/הסטרסקופיה/],
  ['אף אוזן גרון',         /א\.?א\.?ג|אף אוזן גרון|אף וסינוסים|ראש-צוואר|ראש וצוואר|ראש צוואר|אוזניים|נחירות|הפרעות קול|מחלות קול|בליעה|שמיעה/],
  ['עיניים',               /עיניים|קטרקט|קרנית|רשתית|גלאוקומה|גלאקומה|פזילה|אוקולופלסטיק|זגוגית|אובאיטיס|דרכי דמעות|נוירואופלמולוג|מקטע קידמי|פלסטיקה של העיניים/],
  ['עור',                  /דרמטולוג|דרמטופתולוג|^עור|עור ומין|גידולי עור|MOHS|ניתוחי מוהז|רפואה אסתטית|ציפורן חודרנית/],
  ['כירורגיה פלסטית',      /פלסטית|כוויות|מיקרוכירורג|שחזורי שד|שיחזורי שד/],
  ['כירורגיית חזה ולב',    /בית החזה|חזה ולב|חזה וריאות|לב חזה|מסתמ|מומי לב|מעקפים|כלי דם בחזה|ניתוחי חזה/],
  ['כירורגיית כלי דם',     /כלי דם|ורידים|אנדווסקולר|מעקפי כלי דם/],
  ['נוירוכירורגיה',        /נוירוכירורג|מוח|רדיוכירורג|עצבים הקפיים|עצבי פנים/],
  ['נוירולוגיה',           /נוירולוג/],
  ['קרדיולוגיה',           /קרדיולוג|צנתור|צינתור|אלקטרו?קו?פיזיולוג|קוצבי לב|הפרעות קצב|לב ילדים/],
  ['גסטרואנטרולוגיה',      /גסטרואנט|דרכי העיכול|מע עיכול|אנדוסקופיה|כבד|דרכי מרה|לבלב|קרוהן|מעי גס|קולורקטל|פרוקטולוג/],
  ['ריאות',                /ריאה|ריאות/],
  ['כירורגיה כללית',       /כירורגיה כללית|כירורגית כללית|^כירורגיה$|בריאטריה|השמנת יתר|הרניה|בקע|כירורגיה אונקולוג|כירורגית שד|כירורגיית שד|לפרוסקופ|לפרסקופ|אנדוקרינית|השתלת איברים|כירורגיה אנדוסקופית|ניתוחים אנדוסקופיים/],
  ['כירורגיית ילדים',      /כירורגית ילדים|כירורגיה ילדים/],
  ['אונקולוגיה והמטולוגיה',/אונקולוג|המטולוג|הימטו/],
  ['אנדוקרינולוגיה',       /אנדוקרינולוג/],
  ['נפרולוגיה',            /נפרולוג|כליה/],
  ['ראומטולוגיה',          /ראומטולוג/],
  ['אלרגיה ואימונולוגיה',  /אלרג|אימונולוג/],
  ['הרדמה וכאב',           /הרדמה|שיכוך כאב|מרפאת כאב/],
  ['רדיולוגיה והדמיה',     /רדיולוג|רפואה גרעינית/],
  ['רפואת ילדים',          /רפואת ילדים|^ילדים$|ילודים|ניאונטולוג|התפתחות הילד/],
  ['רפואה פנימית',         /רפואה פנימית|^פנימית$|רופא כללי|רפואת המשפחה/],
  ['גריאטריה',             /גריאטר/],
  ['מחלות זיהומיות',       /זיהומיות/],
  ['שיקום',                /שיקום|פיסיקלית/],
  ['גנטיקה',               /גנטיק/],
  ['פתולוגיה',             /פתולוג/],
  ['רפואה דחופה',          /רפואה דחופה|טיפול נמרץ/],
  ['פודיאטריה',            /פודיאטר/],
  ['רפואה פליאטיבית',      /פליאטיב/],
];

const KIDS = /ילדים|ילד\b|ילודים|ניאונטולוג|פדיאטר/;

function categorize(terms) {
  const cats = new Set();
  let kids = false;
  for (const raw of terms) {
    const t = clean(raw);
    if (!t || t === 'התמחות פקטיבית' || t === 'מנהל רפואי') continue;
    if (KIDS.test(t)) kids = true;
    for (const [cat, re] of RULES) if (re.test(t)) cats.add(cat);
  }
  return { cats: [...cats], kids };
}

/* ---------- minimal RFC-4180 CSV parser (Clal quotes fields containing commas) ---------- */
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim()));
}

/* ---------- merge store ---------- */
const byLic = new Map();
const byName = new Map();
let seq = 0;

const nameKey = (n) => clean(n).replace(/["'`׳״]/g, '').replace(/\s+/g, '');

function rec(lic, name) {
  const L = digits(lic);
  if (L && byLic.has(L)) return byLic.get(L);
  const NK = nameKey(name);
  if (!L && NK && byName.has(NK)) return byName.get(NK);
  const r = {
    id: ++seq, lic: L || null, name: clean(name), nameRank: 99,
    cats: new Set(), raw: new Set(), kids: false,
    cities: new Set(), phones: new Set(), addrs: new Set(),
    ins: {},
  };
  if (L) byLic.set(L, r);
  if (NK) byName.set(NK, r);
  return r;
}

/* Name quality differs per source: Clal and Migdal expose separate first/last fields,
   Harel embeds provider-network tags in the same string. Lower rank wins. */
function absorb(r, { name, rank = 99, terms = [], cities = [], phone, addr }) {
  if (name && clean(name) && rank <= r.nameRank) { r.name = clean(name); r.nameRank = rank; }
  const { cats, kids } = categorize(terms);
  cats.forEach(c => r.cats.add(c));
  terms.map(clean).filter(Boolean).forEach(t => r.raw.add(t));
  if (kids) r.kids = true;
  cities.map(normCity).filter(Boolean).forEach(c => r.cities.add(c));
  if (phone && clean(phone)) r.phones.add(clean(phone));
  if (addr && clean(addr)) r.addrs.add(clean(addr));
}

/* ---------- 1. Harel ---------- */
const harel = JSON.parse(fs.readFileSync(D('harel_dd.json'), 'utf8')).data.lines;
for (const row of harel) {
  const licM = /רשיון:\s*([0-9]+)/.exec(row.sname);
  const lic = licM ? licM[1] : '';
  /* sname: `ד"ר  כהן  <nobr…>(דוד(רשת מומחים</nobr><br> רשיון: 35023`
     The nobr wrapper is an RTL display hack, so the parentheses arrive unbalanced —
     drop them rather than trying to pair them up. */
  const head = clean(String(row.sname).split(/<br\s*\/?>/)[0])
    .replace(/רשת מומחים|שע"?צ|שר"?פ|הדסה|רשת/g, ' ')
    .replace(/[()،,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const titleM = /^(ד"ר|דר|פרופ'?|פר'|מר|גב')\s*/.exec(head);
  const title = titleM ? titleM[1] : '';
  const full = head.replace(/^(ד"ר|דר|פרופ'?|פר'|מר|גב')\s*/, '').trim();

  const r = rec(lic, full);
  r.title = r.title || title;
  absorb(r, {
    name: full, rank: 4,
    terms: String(row.sexpertise || '').split(','),
    cities: [row.scity],
    phone: row.sphone,
    addr: clean(row.saddress),
  });
  r.ins.harel = { city: normCity(row.scity), addr: clean(row.saddress), phone: clean(row.sphone) };
}

/* ---------- 2. Clal ---------- */
const clalRows = parseCSV(fs.readFileSync(D('clal_utf8.csv'), 'utf8'));
const CH = clalRows[0];
const ci = (label) => CH.findIndex(h => clean(h).startsWith(label));
const IDX = {
  first: ci('שם פרטי'), last: ci('שם משפחה'), lic: ci('מספר רישיון'), title: ci('תואר'),
  sp1: ci('התמחות'), sp2: CH.findIndex(h => clean(h) === 'התמחות נוספת (1)'),
  sp3: CH.findIndex(h => clean(h) === 'התמחות נוספת (2)'),
  s3y: ci('האם הרופא ביצע ניתוח בהתאם להסדר ב3'),
  s1y: ci('האם הרופא ביצע ניתוח בהתאם להסדר בשנה'),
  city1: CH.findIndex(h => clean(h) === 'עיר קבלת ייעוץ'),
  city2: CH.findIndex(h => clean(h) === 'עיר קבלת ייעוץ (2)'),
  from: ci('תאריך תחילת התקשרות'), to: ci('תאריך סיום התקשרות'),
};
for (const row of clalRows.slice(1)) {
  const g = (i) => (i >= 0 ? clean(row[i]) : '');
  const full = [g(IDX.last), g(IDX.first)].filter(Boolean).join(' ');
  if (!full) continue;
  const end = g(IDX.to);
  const r = rec(clalLic(g(IDX.lic)), full);
  r.title = r.title || g(IDX.title);
  absorb(r, {
    name: full, rank: 1,
    terms: [g(IDX.sp1), g(IDX.sp2), g(IDX.sp3)],
    cities: [g(IDX.city1), g(IDX.city2)],
  });
  r.ins.clal = {
    city: normCity(g(IDX.city1)), city2: normCity(g(IDX.city2)),
    s1y: g(IDX.s1y) === 'כן', s3y: g(IDX.s3y) === 'כן',
    from: g(IDX.from) || null, to: end || null, active: !end,
  };
}

/* ---------- 3. Migdal ---------- */
for (const row of JSON.parse(fs.readFileSync(D('migdal_a0.json'), 'utf8')).Data) {
  const full = clean(row.DoctorName || [row.LastName, row.FirstName].join(' '));
  const r = rec(row.License, full);
  r.title = r.title || clean(row.TitleShort);
  const addrs = (row.Addresses || []).map(a => ({
    city: normCity(a.City),
    addr: clean([a.Street, a.HouseNumber].filter(Boolean).join(' ')),
    phone: clean(a.Phone), area: clean(a.Area),
    lat: a.Location && a.Location.Latitude, lng: a.Location && a.Location.Longitude,
  })).filter(a => a.city || a.addr);
  absorb(r, {
    name: full, rank: 2,
    terms: row.Specializations || [],
    cities: addrs.map(a => a.city),
    phone: addrs[0] && addrs[0].phone,
    addr: addrs[0] && addrs[0].addr,
  });
  addrs.slice(1).forEach(a => { if (a.phone) r.phones.add(a.phone); if (a.addr) r.addrs.add(a.addr); });
  const cd = (row.ContractDates || [])[0] || {};
  r.ins.migdal = {
    addrs, s1y: row.HasSurgeriesAtLastYear === 'כן', s3y: row.HasSurgeriesAt3LastYears === 'כן',
    from: cd.ContractStartDate ? cd.ContractStartDate.slice(0, 10) : null,
    to: cd.ContractEndDate ? cd.ContractEndDate.slice(0, 10) : null,
    active: row.IsActive !== false,
  };
}

/* ---------- 4. Menora ---------- */
const mnMeta = JSON.parse(fs.readFileSync(D('menora_next.json'), 'utf8')).props.pageProps.childProps.metadata;
for (const row of mnMeta.entities) {
  const full = clean(row.label);
  if (!full) continue;
  const r = rec(row.licenseNumber, full);
  r.title = r.title || clean(row.title);
  const specs = (row.specializations || []).map(s => s.label).filter(Boolean);
  const occs = (row.specializations || []).flatMap(s =>
    (s.occupations || []).flatMap(o => [].concat(o.label || []))).filter(Boolean);
  absorb(r, { name: full, rank: 3, terms: [...specs, ...occs], cities: [row.city] });
  r.ins.menora = {
    city: normCity(row.city),
    s1y: !!row.operatedLastYear, s3y: !!row.operatedLast3Years,
    gender: clean(row.genderLabel) || null,
    langs: (row.doctorLanguages || []).map(l => clean(l.label)).filter(Boolean),
    hosp: (row.privateHospitals || []).map(h => clean(h.label)).filter(Boolean),
    occs: [...new Set(occs.map(clean))],
    from: row.agreementFromDate ? String(row.agreementFromDate).slice(0, 10) : null,
    active: !(Array.isArray(row.agreementToDate) ? row.agreementToDate.length : row.agreementToDate),
  };
}

/* ---------- second pass: reconcile licence-number variance ----------
   The same doctor can appear under different licence numbers because Menora and Clal
   sometimes prefix a "1" (37085 vs 137285) and some rows carry plain typos. Merge only
   when name, city and specialty all agree AND the two records come from insurers that
   do not overlap — so a genuine namesake, who would share an insurer, is left alone. */
const INS = ['clal', 'menora', 'migdal', 'harel'];
let pass2 = 0;
{
  const nk = (n) => clean(n).replace(/["'`׳״\s]/g, '');
  const groups = new Map();
  for (const r of new Set([...byLic.values(), ...byName.values()])) {
    const k = nk(r.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const insOf = (r) => INS.filter(k => r.ins[k]);
  const fold = (a, b) => {                     /* b is folded into a */
    b.cats.forEach(x => a.cats.add(x));
    b.raw.forEach(x => a.raw.add(x));
    b.cities.forEach(x => a.cities.add(x));
    b.phones.forEach(x => a.phones.add(x));
    b.addrs.forEach(x => a.addrs.add(x));
    if (b.kids) a.kids = true;
    if (b.nameRank < a.nameRank) { a.name = b.name; a.nameRank = b.nameRank; }
    if (!a.title && b.title) a.title = b.title;
    Object.assign(a.ins, b.ins);
    a.licAlt = [...new Set([...(a.licAlt || []), ...(b.licAlt || []), b.lic].filter(Boolean))];
    b.mergedInto = a;
    pass2++;
  };
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const a = g[i], b = g[j];
        if (a.mergedInto || b.mergedInto) continue;
        const ia = insOf(a), ib = insOf(b);
        if (ia.some(x => ib.includes(x))) continue;                       /* namesakes */
        if (![...a.cities].some(c => b.cities.has(c))) continue;          /* same clinic city */
        const ca = [...a.cats], cb = [...b.cats];
        if (ca.length && cb.length && !ca.some(c => cb.includes(c))) continue;
        fold(a, b);
      }
    }
  }
}

/* ---------- emit ---------- */
const all = [...new Set([...byLic.values(), ...byName.values()])].filter(r => !r.mergedInto).map(r => ({
  id: r.id,
  n: r.name,
  t: r.title || '',
  l: r.lic,
  c: [...r.cats].sort(),
  s: [...r.raw].sort(),
  k: r.kids ? 1 : 0,
  ct: [...r.cities].sort(),
  p: [...r.phones],
  a: [...r.addrs],
  i: r.ins,
  m: INS.filter(k => r.ins[k]),
}));

all.sort((a, b) => b.m.length - a.m.length || a.n.localeCompare(b.n, 'he'));

const stats = {
  total: all.length,
  reconciled: pass2,
  perInsurer: Object.fromEntries(INS.map(k => [k, all.filter(d => d.i[k]).length])),
  byCoverageCount: [1, 2, 3, 4].map(n => all.filter(d => d.m.length === n).length),
  cats: [...new Set(all.flatMap(d => d.c))].sort(),
  cities: [...new Set(all.flatMap(d => d.ct))].sort((a, b) => a.localeCompare(b, 'he')),
  noCat: all.filter(d => !d.c.length).length,
  noCity: all.filter(d => !d.ct.length).length,
};

fs.writeFileSync(D('doctors.json'), JSON.stringify({ stats, doctors: all }));
console.log(JSON.stringify({ ...stats, cities: stats.cities.length, cats: stats.cats }, null, 1));
console.log('file size MB', (fs.statSync(D('doctors.json')).size / 1048576).toFixed(2));
