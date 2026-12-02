import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { STATIC_WIDTHS, responsiveImage, sizedImage } from '../src/utils/links.ts';

const root = join(import.meta.dirname, '..');
const publicPath = (url: string) => join(root, 'public', url);

/** Pixel width of a WebP file (lossy VP8, lossless VP8L or extended VP8X). */
function webpWidth(file: string) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', `${file} is not a RIFF file`);
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', `${file} is not WebP`);
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return 1 + bytes.readUIntLE(24, 3);
  if (chunk === 'VP8 ') return bytes.readUInt16LE(26) & 0x3fff;
  if (chunk === 'VP8L') return 1 + ((bytes[21]! | (bytes[22]! << 8)) & 0x3fff);
  throw new Error(`${file}: unknown WebP chunk ${chunk}`);
}

test('every built-in picture keeps its original and has each resized WebP copy at the listed width', () => {
  for (const [url, widths] of Object.entries(STATIC_WIDTHS)) {
    assert.ok(existsSync(publicPath(url)), `original ${url} must stay in public/`);
    assert.deepEqual([...widths].sort((a, b) => a - b), [...widths], `${url} widths must be ascending`);
    for (const width of widths) {
      const copy = sizedImage(url, width);
      assert.match(copy, /^\/content\/optimized\/.+\.webp$/);
      assert.ok(existsSync(publicPath(copy)), `missing ${copy}`);
      assert.equal(webpWidth(publicPath(copy)), width, `${copy} is not ${width}px wide`);
    }
  }
});

test('stylesheets only point at WebP copies that exist', () => {
  const css = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? css(join(dir, entry.name)) : entry.name.endsWith('.css') ? [join(dir, entry.name)] : []);
  const referenced = css(join(root, 'src')).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/\/content\/optimized\/[\w.-]+\.webp/g)].map((m) => m[0]));
  assert.ok(referenced.length > 0);
  for (const url of referenced) assert.ok(existsSync(publicPath(url)), `CSS points at missing ${url}`);
});

test('sizedImage picks the smallest copy at least as wide as needed, or the widest there is', () => {
  assert.equal(sizedImage('/content/greenfarm-hero.jpg', 900), '/content/optimized/greenfarm-hero-960.webp');
  assert.equal(sizedImage('/content/greenfarm-hero.jpg', 960), '/content/optimized/greenfarm-hero-960.webp');
  assert.equal(sizedImage('/content/greenfarm-hero.jpg', 4000), '/content/optimized/greenfarm-hero-1727.webp');
  assert.equal(sizedImage('/content/category-bakery.jpg', 80), '/content/optimized/category-bakery-160.webp');
  assert.equal(sizedImage('/content/category-baby-care.jpg', 500), '/content/optimized/category-baby-care-512.webp');
});

test('saved image URLs keep working: legacy WebP copies, Cloudinary and other hosts', () => {
  assert.equal(sizedImage('/content/delivery-van.png', 300), '/content/delivery-van.webp');
  assert.equal(sizedImage('/content/hero-banner.jpg', 1600), '/content/optimized/hero-banner-1600.webp');
  const cloud = 'https://res.cloudinary.com/demo/image/upload/v1/greenfarm/products/carrot.png';
  assert.equal(sizedImage(cloud, 480), 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_480/v1/greenfarm/products/carrot.png');
  const github = 'https://raw.githubusercontent.com/example/images/main/carrot.png';
  assert.equal(sizedImage(github, 480), github);
  assert.equal(sizedImage('/content/unknown.jpg', 480), '/content/unknown.jpg');
  assert.equal(sizedImage('', 480), '');
});

test('responsiveImage lists copies up to the widest needed, and leaves other hosts alone', () => {
  const hero = responsiveImage('/content/hero-orchard-fruits.jpg', 1920, '100vw');
  assert.equal(hero.src, '/content/optimized/hero-orchard-fruits-1376.webp');
  assert.equal(hero.sizes, '100vw');
  assert.deepEqual(hero.srcSet?.split(', ').map((item) => item.split(' ')[1]), ['640w', '960w', '1280w', '1376w']);

  const tile = responsiveImage('/content/category-dairy-eggs.jpg', 300, '6rem');
  assert.equal(tile.src, '/content/optimized/category-dairy-eggs-320.webp');
  assert.equal(tile.srcSet, '/content/optimized/category-dairy-eggs-160.webp 160w, /content/optimized/category-dairy-eggs-320.webp 320w');

  const cloud = responsiveImage('https://res.cloudinary.com/demo/image/upload/banner.jpg', 640, '50vw');
  assert.equal(cloud.srcSet?.split(', ').length, 4);
  assert.match(cloud.srcSet!, /w_640\/banner\.jpg 640w$/);

  const external = 'https://raw.githubusercontent.com/example/images/main/carrot.png';
  assert.deepEqual(responsiveImage(external, 480, '50vw'), { src: external });
});
