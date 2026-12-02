// Regenerates src/words.json: the outlines of the 3D words, traced from the display fonts.
// Run after changing a word or its font:   npm run words   then   npm run build
// Each word's box ratio is printed: copy it into that word's --ratio in src/body.html.
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');

const F = path.join(__dirname, '..', 'node_modules', '@fontsource');
const fonts = {
  bagel: opentype.loadSync(`${F}/bagel-fat-one/files/bagel-fat-one-latin-400-normal.woff`),
  rye: opentype.loadSync(`${F}/rye/files/rye-latin-400-normal.woff`),
  gluten: opentype.loadSync(`${F}/gluten/files/gluten-latin-900-normal.woff`),
};
// key used in app.js / data-word in body.html  ->  [font, text]
const words = { sweaty: ['gluten', 'sweaty'], expert: ['rye', 'EXPERT'], hate: ['bagel', 'hate'], vs: ['bagel', 'VS'], fun: ['bagel', 'FUN'] };

const out = {};
for (const [key, [f, text]] of Object.entries(words)) {
  const paths = fonts[f].getPaths(text, 0, 0, 100);
  const glyphs = paths.map(p => { const b = p.getBoundingBox(); return { d: p.toPathData(2), b: [b.x1, b.y1, b.x2, b.y2] }; }).filter(g => g.d.length > 2);
  const xs = glyphs.flatMap(g => [g.b[0], g.b[2]]), ys = glyphs.flatMap(g => [g.b[1], g.b[3]]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  out[key] = { text, glyphs, box, ratio: +((box[2] - box[0]) / (box[3] - box[1])).toFixed(3) };
  console.log(`${key.padEnd(7)} "${text}"  ${glyphs.length} glyphs  --ratio:${out[key].ratio}`);
}
fs.writeFileSync(path.join(__dirname, '..', 'src', 'words.json'), JSON.stringify(out));
console.log('wrote src/words.json');
