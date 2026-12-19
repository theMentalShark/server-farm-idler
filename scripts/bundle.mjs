// Packs the built game into ONE html file that runs by double-click, with no server and no Node.js.
import fs from 'node:fs';
import path from 'node:path';

const dist = 'dist';
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const read = (url) => fs.readFileSync(path.join(dist, url.replace(/^\.?\//, '')), 'utf8');

html = html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/, (_m, url) => `<style>${read(url)}</style>`);
// An inline module script works from file://, where an external one is blocked by the browser.
html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>\s*/, '');
const jsUrl = fs.readFileSync(path.join(dist, 'index.html'), 'utf8').match(/<script type="module"[^>]*src="([^"]+)"/)[1];
const code = read(jsUrl).replace(/<\/script/gi, '<\\/script');
html = html.replace('</body>', () => `<script type="module">${code}</script>\n  </body>`);

fs.mkdirSync('release', { recursive: true });
fs.writeFileSync('release/ServerFarmIdler.html', html);
fs.writeFileSync('docs/index.html', html); // served by GitHub Pages from the docs folder
console.log(`release/ServerFarmIdler.html  ${(html.length / 1024).toFixed(1)} kB`);
