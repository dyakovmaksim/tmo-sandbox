// Bundle the browser and worker entries independently. No HTTP server at runtime.
import { cpSync, copyFileSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = (file) => readFileSync('web/' + file, 'utf8');
const encode = (file) => readFileSync('web/' + file).toString('base64');
const literal = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
function bundle(file) {
  return buildSync({
    entryPoints: ['web/' + file],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    write: false,
    define: { TMO_WORKER_URL: 'offlineWorkerURL' },
  }).outputFiles[0].text;
}
function screen(html) {
  const source = read(html);
  const entry = source.match(/<script type="module" src="\.\/([^"?]+)/)[1];
  const styles = Array.from(source.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)/g), (m) =>
    read(m[1]),
  ).join('\n');
  const body = source
    .match(/<body>([\s\S]*)<\/body>/i)[1]
    .replaceAll('href="./classic.html"', 'href="?view=classic"')
    .replaceAll('href="./network.html"', 'href="?view=network"')
    .replaceAll('href="./"', 'href="?view=classic"');
  const worker = read(entry).match(/simulationWorker\(['"]\.\/([^'"]+)/)[1];
  const css = styles.replace(
    /url\(["']\.\/assets\/Onest-Variable.ttf["']\)/g,
    'url(data:font/ttf;base64,FONT_DATA)',
  );
  const main = bundle(entry);
  if (
    !main.includes('offlineWorkerURL') ||
    /\b(?:src|href)="\.\//.test(body) ||
    !css.includes('FONT_DATA')
  )
    throw Error('Check local references in ' + html);
  return {
    body,
    css,
    main,
    background: bundle(worker),
    title: source.match(/<title>(.*?)<\/title>/)[1],
  };
}
const classic = screen('classic.html'),
  network = screen('index.html');
const render = ({ body, css, main, background, title }) => `
 document.title=${literal(title)};
 document.getElementById('styles').textContent=${literal(css)}.replaceAll('FONT_DATA',font);
 document.body.innerHTML=${literal(body)};
 const offlineWorkerURL=URL.createObjectURL(new Blob([${literal(background)}],{type:'text/javascript'}));
 ${main.replace(/<\/script/gi, '<\\/script')}`;
const output = `<!doctype html>
<html lang="ru" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#101113">
<title>ТМО · Моделирование СМО</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${encode('favicon.svg')}">
<style id="styles"></style>
<script type="text/plain" id="onest-license">${read('assets/OFL.txt')}</script>
</head>
<body>
<noscript>Для моделирования включите JavaScript в браузере.</noscript>
<script>
'use strict';
const font='${encode('assets/Onest-Variable.ttf')}';
if(new URLSearchParams(location.search).get('view')==='network'){
 ${render(network)}
}else{
 ${render(classic)}
}
</script>
</body></html>`;
mkdirSync('dist', { recursive: true });
rmSync('dist/site', { force: true, recursive: true });
cpSync('web', 'dist/site', { recursive: true });
copyFileSync('web/index.html', 'dist/site/network.html');
writeFileSync('dist/TMO.html', output);
console.log('dist/TMO.html · ' + Buffer.byteLength(output) + ' bytes');
