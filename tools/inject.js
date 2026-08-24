/* Embeds data/doctors.json into tools/template.html and writes the site's index.html.
   Run from the repo root:  node tools/inject.js */
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const tpl = fs.readFileSync(path.join(root, 'tools', 'template.html'), 'utf8');
const data = fs.readFileSync(path.join(root, 'data', 'doctors.json'), 'utf8');
if (!tpl.includes('/*__DATA__*/')) throw new Error('placeholder missing in tools/template.html');

const page = tpl.replace('/*__DATA__*/', data);

/* The template is a body fragment — that is what the Claude Artifact host expects — so a
   standalone page has to supply its own skeleton, reset and head tags. */
const RESET = `<style>
  *,*::before,*::after{box-sizing:border-box}
  html{-webkit-text-size-adjust:100%}
  body{margin:0}
  button,input,select{font:inherit;color:inherit}
  img,svg{max-width:100%}
</style>`;

const FAVICON = 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text y="26" font-size="26">🩺</text></svg>`);

const cut = page.indexOf('<div class="wrap">');
const head = page.slice(0, cut).trim();
const body = page.slice(cut).trim();

const html = `<!doctype html>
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
${head}
</head>
<body>
${body}
</body>
</html>
`;

fs.writeFileSync(path.join(root, 'index.html'), html);
/* Same build, kept as a body fragment so it can also be republished as a Claude Artifact. */
fs.writeFileSync(path.join(root, 'rofei-hesder.artifact.html'), page);

const mb = (f) => (fs.statSync(path.join(root, f)).size / 1048576).toFixed(2) + ' MB';
console.log('index.html                 ', mb('index.html'));
console.log('rofei-hesder.artifact.html ', mb('rofei-hesder.artifact.html'));
