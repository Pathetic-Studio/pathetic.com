// Build the copier's one-ink contact sheet from the two original pants prints and the site's cutouts.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('next/package.json'))('sharp');
const imageRoot = fileURLToPath(new URL('../public/images/', import.meta.url));
const width = 256, height = 360;
const pants = (index) => sharp(imageRoot + 'jobs-breakout/largest-pants-copies.png')
  .extract({ left: index * width, top: 0, width, height }).png().toBuffer();

// Keep paper margins around the silhouette. A short four-tone curve preserves the
// earbuds, handles, and other pale details after the whole sheet is reduced to tray size.
async function copy(filename, exposure = 1) {
  const { data, info } = await sharp(imageRoot + filename).trim().resize(230, 313, { fit: 'inside' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < pixels.length; i++) {
    const offset = i * 4;
    const luminance = (.2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2]) * exposure;
    const ink = luminance < 63 ? 12 : luminance < 125 ? 52 : luminance < 188 ? 141 : 213;
    pixels[i] = Math.round(255 - (255 - ink) * data[offset + 3] / 255);
  }
  const art = await sharp(pixels, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
  return sharp({ create: { width, height, channels: 3, background: 'white' } })
    .composite([{ input: art, left: Math.floor((width - info.width) / 2), top: Math.floor((height - info.height) / 2) }])
    .png().toBuffer();
}

const assets = await Promise.all([
  pants(0),
  copy('what-we-do/trimmed/adidas-shark.webp'),
  copy('lifecycle/memes/cafe-ipod.webp', .90),
  copy('lifecycle/memes/coffee-moka.webp'),
  pants(1),
  copy('lifecycle/memes/performative-martini.webp', .90),
  copy('lifecycle/memes/performative-cap.webp', 1.3),
  copy('lifecycle/memes/performative-guinness.webp', 1.1),
]);
await sharp({ create: { width: width * assets.length, height, channels: 3, background: 'white' } })
  .composite(assets.map((input, index) => ({ input, left: index * width, top: 0 })))
  .png({ palette: true, colours: 24, dither: 0 }).toFile(imageRoot + 'jobs-breakout/copier-prints.png');
