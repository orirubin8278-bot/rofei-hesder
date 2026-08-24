/* Emits two builds from one template:
   - rofei-hesder.html  : body fragment for the Claude Artifact host (it supplies the skeleton)
   - site/index.html    : standalone page for GitHub Pages (own doctype/head, noindex) */
const fs = require('fs');
const path = require('path');

const tpl = fs.readFileSync('template.html', 'utf8');
const data = fs.readFileSync('doctors.json', 'utf8');
if (!tpl.includes('/*__DATA__*/')) throw new Error('placeholder missing');

const page = tpl.replace('/*__DATA__*/', data);
fs.writeFileSync('rofei-hesder.html', page);

/* The artifact host injects a CSS reset; GitHub Pages does not. */
const RESET = `<style>
  *,*::before,*::after{box-sizing:border-box}
  html{-webkit-text-size-adjust:100%}
  body{margin:0}
  button,input,select{font:inherit;color:inherit}
  img,svg{max-width:100%}
</style>`;

const FAVICON = 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text y="26" font-size="26">🩺</text></svg>`);

const title = /<title>([\s\S]*?)<\/title>/.exec(page)[1];
const head = page.slice(0, page.indexOf('<div class="wrap">'));
const body = page.slice(page.indexOf('<div class="wrap">'));

const standalone = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive,nosnippet">
<meta name="googlebot" content="noindex,nofollow">
<meta name="description" content="חיפוש והצלבה של רופאי ההסדר של כלל, מנורה, מגדל והראל לפי התמחות ויישוב.">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${FAVICON}">
${RESET}
${head.trim()}
</head>
<body>
${body.trim()}
</body>
</html>
`;

fs.mkdirSync('site', { recursive: true });
fs.writeFileSync(path.join('site', 'index.html'), standalone);
fs.writeFileSync(path.join('site', 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join('site', '.nojekyll'), '');

const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(2) + ' MB';
console.log('artifact   rofei-hesder.html ', mb('rofei-hesder.html'));
console.log('pages      site/index.html   ', mb('site/index.html'));
console.log('title      ', title);
