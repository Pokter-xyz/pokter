/**
 * Renders the blog's covers: `npx tsx scripts/blog-covers/render.mts [slug…] [--draft] [--out=folder]`.
 *
 * Each post has a scene beside this file, `<slug>.glsl`. It is drawn for the
 * page, in two sizes, and again for the card a shared link shows, with the
 * subject moved right and the post's title set beside it. The title is part of
 * that picture, so a post that is renamed needs its card drawn again.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium, type Page } from '@playwright/test';
import { renderToStaticMarkup } from 'react-dom/server';

import { BUYERS_2026 } from '../../src/lib/blog/buyers-2026';
import { POSTS, type BlogPost } from '../../src/lib/blog/catalogue';
import { TEMPLATE_SIGNS } from '../../src/features/blog/TemplateIcon';
import { INK, Mark, PAPER } from '../../src/lib/og/card';
import { coinFace } from '../../src/ui/Coin';

const HERE = dirname(fileURLToPath(import.meta.url));
const flags = process.argv.slice(2);
const draft = flags.includes('--draft');
const out = flags.find((flag) => flag.startsWith('--out='))?.slice(6) ?? join(HERE, '../../src/features/blog/covers');
const chosen = flags.filter((flag) => !flag.startsWith('--'));

interface Art { svg: string; width: number; height: number; crisp?: boolean }
interface Scene { art?: Art; spots?: number[] }

/** Two, nought and six, seven squares wide and eleven high. */
const NUMERALS: Record<string, string[]> = {
  2: ['.#####.', '#######', '##...##', '.....##', '....###', '..####.', '.####..', '###....', '##.....', '#######', '#######'],
  0: ['.#####.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  6: ['..####.', '.#####.', '###....', '##.....', '######.', '#######', '##...##', '##...##', '##...##', '#######', '.#####.'],
};
function year(): Art {
  const squares = [...'2026'].flatMap((numeral, n) => NUMERALS[numeral].flatMap((row, y) => [...row].flatMap((mark, x) => (mark === '#' ? [`<rect x="${n * 9 + x}" y="${y}" width="1" height="1" fill="#fff"/>`] : []))));
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 16" shape-rendering="crispEdges">${squares.join('')}</svg>`, width: 64, height: 16, crisp: true };
}

/* The colour channels are the coin's face; alpha is how far its mark stands out from it. */
const COINS = ['USDT', 'USDC', '$U', 'BNB', 'USD1'];
function coins(): Art {
  const faces = COINS.map((symbol, i) => `<g transform="translate(${i * 32} 0)">${renderToStaticMarkup(coinFace(symbol, `coin${i}`))}</g>`);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 32">${faces.join('')}</svg>`, width: 3840, height: 768 };
}

function signs(): Art {
  const marks = Object.values(TEMPLATE_SIGNS).map((d, i) => `<path transform="translate(${i * 980} 0)" d="${d}" fill="none" stroke="#000" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>`);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5880 980">${marks.join('')}</svg>`, width: 3072, height: 512 };
}

/** x, z, radius and whether it came back, for each wallet: the ones that did in a ring, the rest strewn about it. */
function marbles(card: boolean): number[] {
  let state = 20261231;
  const next = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  const spots: number[][] = Array.from({ length: BUYERS_2026.cameBack }, (_, i) => {
    const turn = (i / BUYERS_2026.cameBack) * Math.PI * 2 + 0.1;
    return [Math.cos(turn) * 2.95, Math.sin(turn) * 2.95, 0.5, 1];
  });
  while (spots.length < BUYERS_2026.wallets) {
    /* The best of a few places, so the strewn ones spread out without lining up. */
    const places = Array.from({ length: 5 }, () => (card ? [next() * (17 - 3 * next()) - 6.4 + 2.4 * next(), (next() - 0.5) * 19] : [(next() - 0.5) * 23.5, (next() - 0.5) * 16])).filter(([x, z]) => Math.hypot(x, z) > 4.2);
    const room = ([x, z]: number[]) => Math.min(...spots.map(([a, b]) => Math.hypot(a - x, b - z)));
    const best = places.toSorted((a, b) => room(b) - room(a))[0];
    if (best && room(best) > 1.02) spots.push([...best, 0.5, 0]);
  }
  return spots.flat();
}

const SCENES: Record<BlogPost['slug'], (card: boolean) => Scene> = {
  'pokter-in-2026': () => ({ art: year() }),
  'pay-with-the-coin-you-have': () => ({ art: coins() }),
  'do-buyers-come-back': (card) => ({ spots: marbles(card) }),
  'six-agent-templates': () => ({ art: signs() }),
};

/** How a card frames each scene: how far right its middle sits, in half heights, and how close it is. */
const ON_CARD: Record<BlogPost['slug'], { shift: number; zoom: number; dark?: boolean }> = {
  'pokter-in-2026': { shift: 0.86, zoom: 0.68, dark: true },
  'pay-with-the-coin-you-have': { shift: 0.84, zoom: 0.68 },
  'do-buyers-come-back': { shift: 0.86, zoom: 0.84 },
  'six-agent-templates': { shift: 0.9, zoom: 0.86, dark: true },
};

interface Shot { width: number; height: number; shift: number; zoom: number; passes: number; samples: number }

/** Runs in the page: adds up passes of the tracer and returns the picture as an sRGB PNG. */
async function draw(page: Page, fragment: string, scene: Scene, shot: Shot): Promise<Buffer> {
  const url = await page.evaluate(async ({ fragment, scene, shot }) => {
    const { width, height } = shot;
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })!;
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_float_blend');
    const program = (source: string) => {
      const p = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0,1);}'], [gl.FRAGMENT_SHADER, `#version 300 es\n${source}`]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
        gl.attachShader(p, shader);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
      return p;
    };
    const tracer = program(fragment);
    const finish = program(`precision highp float; uniform sampler2D uSum; uniform float uPasses; out vec4 o;
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){ vec3 c=texelFetch(uSum,ivec2(gl_FragCoord.xy),0).rgb/uPasses;
        c=mix(c,0.72+0.28*(1.-exp(-(c-0.72)/0.28)),step(0.72,c));
        c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-0.055,step(0.0031308,c));
        o=vec4(c+(h(gl_FragCoord.xy)-.5)*0.014,1.); }`);

    const art = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, art);
    if (scene.art) {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(scene.art.svg.replace('<svg ', `<svg width="${scene.art.width}" height="${scene.art.height}" `))}`;
      await image.decode();
      const flat = Object.assign(document.createElement('canvas'), { width: scene.art.width, height: scene.art.height });
      const context = flat.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, flat.width, flat.height);
      if (scene.art.width === scene.art.height * 5) {
        const size = flat.height;
        for (let i = 0; i < 5; i++) {
          const rim = ((Math.round(size * 0.03) * flat.width) + i * size + size / 2) * 4;
          const base = [0, 1, 2].map((k) => pixels.data[rim + k]);
          for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const at = (y * flat.width + i * size + x) * 4;
            const apart = Math.hypot(...[0, 1, 2].map((k) => pixels.data[at + k] - base[k]));
            const inside = Math.hypot(x - size / 2, y - size / 2) < size * 0.49;
            if (!inside) for (const k of [0, 1, 2]) pixels.data[at + k] = base[k];
            pixels.data[at + 3] = inside ? Math.min(255, apart * 1.6) : 0;
          }
        }
      }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, flat.width, flat.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.data.buffer));
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    if (scene.art && !scene.art.crisp) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, scene.art && !scene.art.crisp ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, scene.art && !scene.art.crisp ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const sum = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sum);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sum, 0);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(tracer);
    const at = (name: string) => gl.getUniformLocation(tracer, name);
    gl.uniform2f(at('uSize'), width, height);
    gl.uniform2f(at('uTile'), 0, 0);
    gl.uniform1i(at('uSamples'), shot.samples);
    gl.uniform1f(at('uShift'), shot.shift);
    gl.uniform1f(at('uZoom'), shot.zoom);
    gl.uniform1i(at('uArt'), 1);
    if (scene.spots) { gl.uniform4fv(at('uSpots'), scene.spots); gl.uniform1i(at('uSpotCount'), scene.spots.length / 4); }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    /* In tiles, so no single draw holds the graphics chip long enough to be stopped. */
    const tile = 300;
    gl.enable(gl.SCISSOR_TEST);
    for (let pass = 0; pass < shot.passes; pass++) {
      gl.uniform1i(at('uPass'), pass);
      for (let y = 0; y < height; y += tile) for (let x = 0; x < width; x += tile) {
        gl.scissor(x, y, tile, tile);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
      await new Promise((done) => setTimeout(done));
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(finish);
    gl.uniform1i(gl.getUniformLocation(finish, 'uSum'), 0);
    gl.uniform1f(gl.getUniformLocation(finish, 'uPasses'), shot.passes);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas.toDataURL('image/png');
  }, { fragment, scene, shot });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** The card: the scene, with Pokter's mark and the post's title over its empty side. */
async function titled(page: Page, scene: Buffer, { slug, title }: BlogPost): Promise<Buffer> {
  const ink = ON_CARD[slug].dark ? PAPER : INK;
  const tile = slug === 'pay-with-the-coin-you-have' ? INK : undefined;
  const font = readFileSync(join(HERE, '../../src/app/fonts/instrument-sans.woff2')).toString('base64');
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<style>
    @font-face { font-family: Title; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 400 700; font-stretch: 75% 100%; }
    body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; padding: 56px 60px; display: flex; flex-direction: column; justify-content: space-between; color: ${ink}; font-family: Title; background: url(data:image/png;base64,${scene.toString('base64')}) 0 0 / 1200px 630px; }
    div { display: flex; align-items: center; gap: 14px; font-size: 30px; font-weight: 600; letter-spacing: -0.02em; }
    h1 { margin: 0; max-width: 540px; font-size: 68px; line-height: 1; font-weight: 600; font-stretch: 88%; letter-spacing: -0.035em; text-wrap: balance; }
  </style><div>${renderToStaticMarkup(Mark({ size: 40, ink, tile }))}Pokter</div><h1>${title}</h1>`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ type: 'jpeg', quality: 86 });
}

async function webp(page: Page, png: Buffer, width: number): Promise<Buffer> {
  const url = await page.evaluate(async ({ source, width }) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.round((width * image.height) / image.width) });
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.8);
  }, { source: `data:image/png;base64,${png.toString('base64')}`, width });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const tracer = readFileSync(join(HERE, 'tracer.glsl'), 'utf8');
for (const post of POSTS) {
  const { slug } = post;
  if (chosen.length && !chosen.includes(slug)) continue;
  const page = await browser.newPage();
  /* tsx names inner functions with a helper the page does not have. */
  await page.evaluate('globalThis.__name = (f) => f');
  const fragment = tracer.replace('//SCENE', () => readFileSync(join(HERE, `${slug}.glsl`), 'utf8'));
  const shots = { page: { width: 1680, height: 1120, shift: 0, zoom: 1 }, card: { width: 1200, height: 630, ...ON_CARD[slug] } };
  for (const [name, size] of Object.entries(shots)) {
    if (draft && name === 'card' && !flags.includes('--card')) continue;
    const started = Date.now();
    const shot = draft ? { ...size, width: size.width / 2, height: size.height / 2, passes: 60, samples: 4 } : { ...size, passes: 200, samples: 4 };
    const png = await draw(page, fragment, SCENES[slug](name === 'card'), shot);
    if (name === 'card') writeFileSync(join(out, `${slug}-card.jpg`), await titled(page, png, post));
    else {
      writeFileSync(join(out, `${slug}.webp`), await webp(page, png, size.width));
      writeFileSync(join(out, `${slug}-small.webp`), await webp(page, png, size.width / 2));
    }
    console.log(slug, name, `${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
  await page.close();
}
await browser.close();
