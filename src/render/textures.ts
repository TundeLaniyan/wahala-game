/**
 * Procedural canvas textures. Everything the game draws is generated at runtime, so the
 * site ships no image files and every asset can be replaced later by loaded textures.
 */
import { CanvasTexture, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Texture } from 'three';

/** Small deterministic PRNG so generated art (and screenshots) are stable. */
export function artRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, opts: { repeat?: boolean; pixel?: boolean } = {}): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat) t.wrapS = t.wrapT = RepeatWrapping;
  if (opts.pixel) t.magFilter = NearestFilter;
  return t;
}

const cache = new Map<string, CanvasTexture>();
function cached(key: string, make: () => CanvasTexture): CanvasTexture {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

/** Is this one of the shared, cached textures (they live until `disposeTextures`, never with one match)? */
export function isSharedTexture(t: Texture): boolean {
  for (const c of cache.values()) if (c === t) return true;
  return false;
}

export function disposeTextures(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}

/** Whole-arena floor: concrete slabs with a readable grid, oil stains, cracks and painted bay lines. */
export function floorTexture(cols: number, rows: number): CanvasTexture {
  return cached(`floor:${cols}x${rows}`, () => {
    const T = 64;
    const [c, g] = canvas(cols * T, rows * T);
    const r = artRng(77);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const light = 164 + ((x + y) % 2) * 10 + Math.floor(r() * 10);
        g.fillStyle = `rgb(${light + 6},${light},${light - 14})`;
        g.fillRect(x * T, y * T, T, T);
        // speckle
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '60,50,40'},${0.04 + r() * 0.06})`;
          g.fillRect(x * T + r() * T, y * T + r() * T, 2 + r() * 3, 2 + r() * 3);
        }
        // slab edge
        g.strokeStyle = 'rgba(70,58,44,0.55)';
        g.lineWidth = 3;
        g.strokeRect(x * T + 1.5, y * T + 1.5, T - 3, T - 3);
        g.strokeStyle = 'rgba(255,245,225,0.18)';
        g.lineWidth = 1.5;
        g.strokeRect(x * T + 4.5, y * T + 4.5, T - 9, T - 9);
      }
    }
    // oil stains and cracks
    for (let i = 0; i < cols * rows * 0.35; i++) {
      const x = r() * cols * T;
      const y = r() * rows * T;
      const grad = g.createRadialGradient(x, y, 2, x, y, 10 + r() * 22);
      grad.addColorStop(0, 'rgba(40,34,30,0.22)');
      grad.addColorStop(1, 'rgba(40,34,30,0)');
      g.fillStyle = grad;
      g.fillRect(x - 40, y - 40, 80, 80);
    }
    g.strokeStyle = 'rgba(50,42,34,0.45)';
    g.lineWidth = 1.5;
    for (let i = 0; i < cols * rows * 0.25; i++) {
      let x = r() * cols * T;
      let y = r() * rows * T;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (r() - 0.5) * 22;
        y += (r() - 0.5) * 22;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    return tex(c);
  });
}

/** Yellow/black diagonal hazard stripes. */
export function hazardStripes(): CanvasTexture {
  return cached('stripes', () => {
    const [c, g] = canvas(64, 64);
    g.fillStyle = '#ffc21a';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#1c1a17';
    for (let i = -2; i < 6; i++) {
      g.beginPath();
      g.moveTo(i * 24, 64);
      g.lineTo(i * 24 + 12, 64);
      g.lineTo(i * 24 + 12 + 64, 0);
      g.lineTo(i * 24 + 64, 0);
      g.fill();
    }
    return tex(c, { repeat: true });
  });
}

/** Rough concrete used for pillars and walls. */
export function concreteTexture(): CanvasTexture {
  return cached('concrete', () => {
    const [c, g] = canvas(128, 128);
    const r = artRng(5);
    g.fillStyle = '#b8b2a6';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '70,60,50'},${0.05 + r() * 0.08})`;
      g.fillRect(r() * 128, r() * 128, 1 + r() * 4, 1 + r() * 4);
    }
    g.strokeStyle = 'rgba(80,70,60,0.4)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 126);
    return tex(c, { repeat: true });
  });
}

export function crateTexture(): CanvasTexture {
  return cached('crate', () => {
    const [c, g] = canvas(128, 128);
    const r = artRng(21);
    g.fillStyle = '#b97a3a';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 5; i++) {
      g.fillStyle = `rgba(${90 + r() * 40},${50 + r() * 25},20,0.35)`;
      g.fillRect(0, i * 25.6 + 1, 128, 22);
      g.strokeStyle = 'rgba(60,32,10,0.8)';
      g.lineWidth = 2;
      g.strokeRect(0, i * 25.6 + 1, 128, 23);
    }
    g.strokeStyle = 'rgba(70,38,12,0.9)';
    g.lineWidth = 10;
    g.strokeRect(5, 5, 118, 118);
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(8, 8);
    g.lineTo(120, 120);
    g.moveTo(120, 8);
    g.lineTo(8, 120);
    g.stroke();
    return tex(c);
  });
}

export function sackTexture(): CanvasTexture {
  return cached('sack', () => {
    const [c, g] = canvas(64, 64);
    const r = artRng(31);
    g.fillStyle = '#9a8a62';
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '60,45,20'},${0.08 + r() * 0.1})`;
      g.fillRect(r() * 64, r() * 64, 2, 1 + r() * 4);
    }
    return tex(c, { repeat: true });
  });
}

/** Soft additive flame blob (fire tongues and the flash on the floor). */
export function flameTexture(): CanvasTexture {
  return cached('flame', () => {
    const [c, g] = canvas(128, 128);
    const r = artRng(31);
    g.globalCompositeOperation = 'lighter';
    // ragged tongues of fire: hot yellow-white at the base, orange body, red translucent tips
    const tongues = 7;
    for (let i = 0; i < tongues; i++) {
      const t = i / (tongues - 1);
      const cx = 64 + (t - 0.5) * 62 + (r() - 0.5) * 8;
      const h = 62 + (1 - Math.abs(t - 0.5) * 1.6) * 54 + r() * 10;
      const w = 15 + r() * 8;
      const baseY = 120;
      const lean = (r() - 0.5) * 26;
      const grad = g.createLinearGradient(cx, baseY, cx + lean, baseY - h);
      grad.addColorStop(0, 'rgba(255,238,170,0.95)');
      grad.addColorStop(0.35, 'rgba(255,150,40,0.85)');
      grad.addColorStop(0.75, 'rgba(230,60,10,0.45)');
      grad.addColorStop(1, 'rgba(160,20,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(cx - w, baseY);
      g.bezierCurveTo(
        cx - w * 1.1,
        baseY - h * 0.45,
        cx + lean * 0.4 - w * 0.4,
        baseY - h * 0.75,
        cx + lean,
        baseY - h,
      );
      g.bezierCurveTo(
        cx + lean * 0.4 + w * 0.5,
        baseY - h * 0.7,
        cx + w * 1.1,
        baseY - h * 0.4,
        cx + w,
        baseY,
      );
      g.closePath();
      g.fill();
    }
    const core = g.createRadialGradient(64, 104, 2, 64, 100, 38);
    core.addColorStop(0, 'rgba(255,255,220,0.9)');
    core.addColorStop(0.5, 'rgba(255,190,70,0.5)');
    core.addColorStop(1, 'rgba(255,100,20,0)');
    g.fillStyle = core;
    g.fillRect(0, 50, 128, 78);
    return tex(c);
  });
}

export function glowTexture(): CanvasTexture {
  return cached('glow', () => {
    const [c, g] = canvas(64, 64);
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return tex(c);
  });
}

export function smokeTexture(): CanvasTexture {
  return cached('smoke', () => {
    const [c, g] = canvas(64, 64);
    const r = artRng(9);
    for (let i = 0; i < 6; i++) {
      const x = 22 + r() * 20;
      const y = 22 + r() * 20;
      const grad = g.createRadialGradient(x, y, 1, x, y, 14 + r() * 8);
      grad.addColorStop(0, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
    return tex(c);
  });
}

export function ringTexture(): CanvasTexture {
  return cached('ring', () => {
    const [c, g] = canvas(128, 128);
    const glow = g.createRadialGradient(64, 64, 28, 64, 64, 62);
    glow.addColorStop(0, 'rgba(255,255,255,0.18)');
    glow.addColorStop(0.7, 'rgba(255,255,255,0.35)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 12;
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 4;
    g.beginPath();
    g.arc(64, 64, 38, 0, Math.PI * 2);
    g.stroke();
    return tex(c);
  });
}

export function starTexture(): CanvasTexture {
  return cached('star', () => {
    const [c, g] = canvas(64, 64);
    g.fillStyle = '#ffe14a';
    g.strokeStyle = '#a86a00';
    g.lineWidth = 3;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 ? 11 : 26;
      g.lineTo(32 + Math.cos(a) * rad, 32 + Math.sin(a) * rad);
    }
    g.closePath();
    g.fill();
    g.stroke();
    return tex(c);
  });
}

/**
 * Team relation marks (docs/TEAM_COMBAT_EXPERIMENT.md, decision TC6): drawn white with a dark outline and tinted by the
 * team colour, so the SHAPE says ally or rival even to a colour-blind player. An ally is a FILLED triangle; a rival a
 * HOLLOW diamond.
 */
export function allyMarkTexture(): CanvasTexture {
  return cached('allyMark', () => {
    const [c, g] = canvas(64, 64);
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(8, 12);
    g.lineTo(56, 12);
    g.lineTo(32, 56);
    g.closePath();
    g.strokeStyle = '#10151c';
    g.lineWidth = 10;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fill();
    return tex(c);
  });
}

export function rivalMarkTexture(): CanvasTexture {
  return cached('rivalMark', () => {
    const [c, g] = canvas(64, 64);
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(32, 5);
    g.lineTo(58, 32);
    g.lineTo(32, 59);
    g.lineTo(6, 32);
    g.closePath();
    g.strokeStyle = '#10151c';
    g.lineWidth = 16;
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 7;
    g.stroke();
    return tex(c);
  });
}

/** A DASHED floor ring (rivals); allies keep the solid ring, so the ring too differs by pattern and not only by colour. */
export function dashedRingTexture(): CanvasTexture {
  return cached('dashedRing', () => {
    const [c, g] = canvas(128, 128);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 12;
    g.setLineDash([22, 14]);
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 4;
    g.beginPath();
    g.arc(64, 64, 38, 0, Math.PI * 2);
    g.stroke();
    return tex(c);
  });
}

/**
 * Hold the Junction's floor mark (decision TC6), white so the holder's colour can tint it: a solid border = held, a dashed
 * border = contested, a dotted border = empty. The state is readable by pattern, not only by colour.
 */
export function zoneTexture(kind: 'solid' | 'dashed' | 'dotted'): CanvasTexture {
  return cached(`zone-${kind}`, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = kind === 'solid' ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.26)';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 26;
    g.lineCap = 'butt';
    g.setLineDash(kind === 'solid' ? [] : kind === 'dashed' ? [34, 22] : [6, 18]);
    g.strokeRect(13, 13, 230, 230);
    g.setLineDash([]);
    // the middle: a cross-hair so the centre of the zone is easy to aim a generator at
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(112, 128);
    g.lineTo(144, 128);
    g.moveTo(128, 112);
    g.lineTo(128, 144);
    g.stroke();
    return tex(c);
  });
}

/** Chevron arrow used for vehicle lanes and entry markers (points up). */
export function chevronTexture(): CanvasTexture {
  return cached('chevron', () => {
    const [c, g] = canvas(128, 128);
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.moveTo(64, 16);
    g.lineTo(112, 72);
    g.lineTo(88, 72);
    g.lineTo(64, 44);
    g.lineTo(40, 72);
    g.lineTo(16, 72);
    g.closePath();
    g.fill();
    return tex(c, { repeat: true });
  });
}

/** Text label (names, countdown numbers). */
export function labelTexture(
  text: string,
  color = '#ffffff',
  font = 'bold 44px system-ui, sans-serif',
  stroke = '#1a1208',
): CanvasTexture {
  return cached(`label:${text}:${color}:${font}`, () => {
    const [c, g] = canvas(256, 96);
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = Math.min(240, Math.max(84, g.measureText(text).width + 34));
    g.fillStyle = 'rgba(14, 10, 6, 0.52)';
    g.beginPath();
    g.roundRect(128 - w / 2, 18, w, 60, 28);
    g.fill();
    g.lineJoin = 'round';
    g.lineWidth = 10;
    g.strokeStyle = stroke;
    g.strokeText(text, 128, 50);
    g.fillStyle = color;
    g.fillText(text, 128, 50);
    return tex(c);
  });
}

/** Rounded tile highlight with a bright edge, used for danger lanes and selections. */
export function tileGlowTexture(): CanvasTexture {
  return cached('tileglow', () => {
    const [c, g] = canvas(128, 128);
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 80);
    grad.addColorStop(0, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0.8)');
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(8, 8, 112, 112, 18);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 8;
    g.beginPath();
    g.roundRect(8, 8, 112, 112, 18);
    g.stroke();
    return tex(c);
  });
}

/**
 * SAFE blast marking (decision TB2): a calm, steady tile with a DASHED outline and a small ring in the middle, drawn
 * over a pale fill. Tinted emerald by the overlay; the dark under-outline keeps it readable on a bright floor. The
 * shape (dashes + ring, no stripes, no pulse) tells it from a dangerous tile without relying on colour.
 */
export function safeBlastTexture(): CanvasTexture {
  return cached('safeblast', () => {
    const [c, g] = canvas(128, 128);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.beginPath();
    g.roundRect(10, 10, 108, 108, 18);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 12;
    g.beginPath();
    g.roundRect(11, 11, 106, 106, 18);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 5;
    g.setLineDash([16, 11]);
    g.beginPath();
    g.roundRect(11, 11, 106, 106, 18);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 11;
    g.beginPath();
    g.arc(64, 64, 15, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(64, 64, 15, 0, Math.PI * 2);
    g.stroke();
    return tex(c);
  });
}

/**
 * DANGEROUS blast hatch (decision TB2): diagonal hazard stripes over a dark tint with a solid heavy border, laid over
 * the red danger glow of a team match. Stripes + solid border against the safe tile's dashes + ring: a different shape,
 * not only a different colour.
 */
export function hazardHatchTexture(): CanvasTexture {
  return cached('hazardhatch', () => {
    const [c, g] = canvas(128, 128);
    g.save();
    g.beginPath();
    g.roundRect(8, 8, 112, 112, 18);
    g.clip();
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(255,255,255,0.62)';
    for (let x = -128; x < 256; x += 32) {
      g.beginPath();
      g.moveTo(x, 128);
      g.lineTo(x + 16, 128);
      g.lineTo(x + 16 + 128, 0);
      g.lineTo(x + 128, 0);
      g.closePath();
      g.fill();
    }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.7)';
    g.lineWidth = 12;
    g.beginPath();
    g.roundRect(9, 9, 110, 110, 18);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(9, 9, 110, 110, 18);
    g.stroke();
    return tex(c);
  });
}

/** Soft square contact shadow (ambient-occlusion stand-in) laid under pillars and props. */
export function contactShadowTexture(): CanvasTexture {
  return cached('contact', () => {
    const [c, g] = canvas(64, 64);
    const img = g.createImageData(64, 64);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        // distance outside an inner square, normalised: dark under the footprint, fading outwards
        const dx = Math.max(0, Math.abs(x - 31.5) - 16) / 16;
        const dy = Math.max(0, Math.abs(y - 31.5) - 16) / 16;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = (1 - d) * (1 - d);
        const i = (y * 64 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 0;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    g.putImageData(img, 0, 0);
    return tex(c);
  });
}

/** Night-time glass tower facade: dark blue curtain wall with a scatter of lit offices (emissive map). */
export function towerWindowsTexture(seed: number): CanvasTexture {
  return cached(`tower:${seed}`, () => {
    const [c, g] = canvas(64, 128);
    const r = artRng(500 + seed);
    g.fillStyle = '#121a2c';
    g.fillRect(0, 0, 64, 128);
    for (let y = 2; y < 128; y += 6) {
      for (let x = 2; x < 64; x += 5) {
        const lit = r();
        g.fillStyle = lit < 0.34 ? (r() < 0.6 ? '#ffd796' : '#cfe6ff') : lit < 0.5 ? '#2c3b5c' : '#18223a';
        g.fillRect(x, y, 3, 4);
      }
    }
    return tex(c, { repeat: true });
  });
}

/**
 * A pothole seen from above (RGBA): a hole punched through the tarmac, not a painted disc. Broken, lifted edge with a lit
 * lip; the inside wall is shaded as the sun does (the sun is to the west and south, so the near-west wall is in shadow and
 * the far wall catches light); a deep, wet floor; spilled gravel; fracture lines into the road; and the loose orange ring a
 * road crew sprays round a hole. NOT a dashed caution ring: those read as road decoration. Drawn unrotated by the view so
 * the lighting stays consistent from tile to tile.
 */
export function potholeTexture(): CanvasTexture {
  return cached('pothole', () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const r = artRng(5150);
    const ring = (radius: number, jag: number, dx = 0, dy = 0, n = 30): [number, number][] => {
      const pts: [number, number][] = [];
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const rr = radius * (1 - jag + r() * jag * 2);
        pts.push([S / 2 + dx + Math.cos(a) * rr, S / 2 + dy + Math.sin(a) * rr * 0.92]);
      }
      return pts;
    };
    const path = (pts: [number, number][]): void => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    };
    const poly = (pts: [number, number][], fill: string | CanvasGradient): void => {
      path(pts);
      g.fillStyle = fill;
      g.fill();
    };
    // the crew's spray-paint ring: a rough, broken orange circle with overspray and a couple of drips
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,122,30,0.9)';
    g.lineWidth = 7;
    for (const [a0, a1] of [
      [0.2, 2.1],
      [2.4, 4.3],
      [4.55, 6.1],
    ] as const) {
      g.beginPath();
      for (let a = a0; a <= a1; a += 0.1) {
        const rr = 118 + (r() - 0.5) * 5;
        const x = S / 2 + Math.cos(a) * rr;
        const y = S / 2 + Math.sin(a) * rr * 0.92;
        if (a === a0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.fillStyle = 'rgba(255,140,50,0.5)';
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2;
      const d = 112 + r() * 14;
      g.fillRect(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d * 0.92, 1 + r() * 2, 1 + r() * 2);
    }
    // a pale, dusty halo of crumbled tarmac round the hole
    poly(ring(110, 0.1), 'rgba(168,158,142,0.5)');
    // the lifted, broken lip: a dark rim under it (shadow on the road) then the lit, chalky edge
    poly(ring(100, 0.12, 3, 4), 'rgba(18,15,12,0.85)');
    poly(ring(97, 0.13), 'rgba(150,140,124,1)');
    // the inner wall: the shadowed west wall is dark, the far (north) wall catches the sun
    poly(ring(86, 0.1), 'rgba(58,50,42,1)');
    const wall = g.createLinearGradient(S / 2 - 70, S / 2 + 60, S / 2 + 30, S / 2 - 80);
    wall.addColorStop(0, 'rgba(24,20,17,1)');
    wall.addColorStop(0.55, 'rgba(84,74,62,1)');
    wall.addColorStop(1, 'rgba(142,128,108,1)');
    poly(ring(84, 0.06), wall);
    // the floor of the hole, deep and wet, pushed toward the shadowed side so the wall shows on the sunlit side
    const deep = g.createRadialGradient(S / 2 - 8, S / 2 + 10, 4, S / 2 - 4, S / 2 + 8, 72);
    deep.addColorStop(0, 'rgba(12,10,9,1)');
    deep.addColorStop(0.65, 'rgba(26,22,19,1)');
    deep.addColorStop(1, 'rgba(48,41,35,1)');
    poly(ring(68, 0.1, -6, 9), deep);
    // standing muddy water with a cold highlight
    g.fillStyle = 'rgba(96,86,66,0.55)';
    g.beginPath();
    g.ellipse(S / 2 - 2, S / 2 + 16, 36, 22, 0.35, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(205,218,228,0.35)';
    g.beginPath();
    g.ellipse(S / 2 - 10, S / 2 + 8, 15, 5, 0.35, 0, Math.PI * 2);
    g.fill();
    // gravel and asphalt crumbs on and just outside the lip
    for (let i = 0; i < 300; i++) {
      const a = r() * Math.PI * 2;
      const d = 78 + r() * 46;
      const v = 52 + Math.floor(r() * 90);
      g.fillStyle = `rgba(${v + 8},${v + 4},${v},${0.6 + r() * 0.4})`;
      g.fillRect(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d * 0.92, 1 + r() * 4, 1 + r() * 4);
    }
    // a few big broken slabs on the lip
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2;
      const d = 90 + r() * 16;
      const x = S / 2 + Math.cos(a) * d;
      const y = S / 2 + Math.sin(a) * d * 0.92;
      g.fillStyle = `rgba(${150 + r() * 40},${142 + r() * 36},${128 + r() * 30},0.95)`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 6 + r() * 7, y + r() * 5);
      g.lineTo(x + 3 + r() * 6, y + 6 + r() * 7);
      g.lineTo(x - 4, y + 4 + r() * 4);
      g.closePath();
      g.fill();
    }
    // alligator cracking: fracture lines out of the lip into the surrounding tarmac
    g.strokeStyle = 'rgba(14,12,10,0.85)';
    g.lineWidth = 2.5;
    for (let i = 0; i < 9; i++) {
      let a = r() * Math.PI * 2;
      let x = S / 2 + Math.cos(a) * 98;
      let y = S / 2 + Math.sin(a) * 90;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        a += (r() - 0.5) * 0.9;
        x += Math.cos(a) * 9;
        y += Math.sin(a) * 9;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    return tex(c);
  });
}

/**
 * A spilled oil / diesel slick seen from above (RGBA): a glossy, lobed puddle that spreads in a run-off tongue, a bright
 * wet meniscus round its edge, a petrol rainbow sheen, white specular streaks, tyre tracks that swerve out of it and a
 * splash crown of droplets. No painted ring: a ring read as a target marker, not as a liquid on the road. Same footprint
 * as before (inside the tile).
 */
export function oilSlickTexture(): CanvasTexture {
  return cached('oilslick', () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const r = artRng(2718);
    /** A lobed, spreading outline: three harmonics plus a run-off tongue toward the lower right. */
    const outline = (cx: number, cy: number, rad: number): [number, number][] => {
      const pts: [number, number][] = [];
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const tongue = Math.exp(-(((a - 0.55) / 0.42) ** 2)) * 0.3;
        const rr = rad * (0.8 + 0.1 * Math.sin(a * 3 + 1.3) + 0.06 * Math.sin(a * 5 + 0.4) + tongue);
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.86]);
      }
      return pts;
    };
    const fillShape = (pts: [number, number][], fill: string | CanvasGradient): void => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    // a dark wet stain that darkens the tarmac round the spill (so the shape lifts off the road at a glance)
    fillShape(outline(S / 2, S / 2, 118), 'rgba(12,9,6,0.42)');
    // the puddle: glossy dark amber-brown at the rim, warm and bright toward the middle
    const body = g.createRadialGradient(S / 2 - 16, S / 2 - 14, 8, S / 2, S / 2, 106);
    body.addColorStop(0, 'rgba(196,128,40,0.97)');
    body.addColorStop(0.5, 'rgba(112,66,18,0.97)');
    body.addColorStop(1, 'rgba(40,22,7,0.97)');
    const edge = outline(S / 2, S / 2, 104);
    fillShape(edge, body);
    // tyre tracks that skid out of the slick (two parallel swerving lines, in the run-off direction)
    g.strokeStyle = 'rgba(18,12,6,0.75)';
    g.lineCap = 'round';
    g.lineWidth = 7;
    for (const off of [-9, 9]) {
      g.beginPath();
      g.moveTo(24, S * 0.74 + off);
      g.bezierCurveTo(S * 0.34, S * 0.5 + off, S * 0.6, S * 0.7 + off, S - 18, S * 0.42 + off);
      g.stroke();
    }
    // the sheen: clear iridescent bands (cyan, magenta, gold, green) so it reads as fuel on water
    const sheen = g.createRadialGradient(S / 2 - 18, S / 2 - 10, 6, S / 2 - 8, S / 2, 92);
    sheen.addColorStop(0, 'rgba(0,0,0,0)');
    sheen.addColorStop(0.3, 'rgba(70,200,230,0.5)');
    sheen.addColorStop(0.5, 'rgba(210,90,200,0.45)');
    sheen.addColorStop(0.7, 'rgba(255,214,70,0.42)');
    sheen.addColorStop(0.88, 'rgba(90,230,150,0.3)');
    sheen.addColorStop(1, 'rgba(0,0,0,0)');
    g.save();
    g.beginPath();
    edge.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.clip();
    g.fillStyle = sheen;
    g.fillRect(0, 0, S, S);
    g.restore();
    // the wet meniscus: a bright rim light along the edge (liquid edges catch light), thin and slightly irregular
    g.strokeStyle = 'rgba(255,226,150,0.92)';
    g.lineWidth = 4;
    g.beginPath();
    edge.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 1.5;
    g.stroke();
    // glossy specular streaks
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(S / 2 - 8, S / 2 - 6, 60, Math.PI * 1.1, Math.PI * 1.5);
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.arc(S / 2 + 6, S / 2 + 4, 78, Math.PI * 0.15, Math.PI * 0.3);
    g.stroke();
    // splash crown: streaks and droplets flung outward from the edge
    for (let i = 0; i < 34; i++) {
      const a = r() * Math.PI * 2;
      const d0 = 108 + r() * 6;
      const d1 = d0 + 4 + r() * 12;
      g.strokeStyle = 'rgba(120,70,20,0.85)';
      g.lineWidth = 1.5 + r() * 2.5;
      g.beginPath();
      g.moveTo(S / 2 + Math.cos(a) * d0, S / 2 + Math.sin(a) * d0 * 0.86);
      g.lineTo(S / 2 + Math.cos(a) * d1, S / 2 + Math.sin(a) * d1 * 0.86);
      g.stroke();
      g.fillStyle = 'rgba(150,92,28,0.9)';
      g.beginPath();
      g.arc(
        S / 2 + Math.cos(a) * (d1 + 3),
        S / 2 + Math.sin(a) * (d1 + 3) * 0.86,
        1 + r() * 2.2,
        0,
        Math.PI * 2,
      );
      g.fill();
    }
    return tex(c);
  });
}

/** Rusted, dented corrugated iron sheet (tile it along the corrugation). Multiply by a paint colour. */
export function corrugatedTexture(): CanvasTexture {
  return cached('corrugated', () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const r = artRng(4242);
    for (let x = 0; x < S; x++) {
      const v = 150 + 70 * Math.sin((x / S) * Math.PI * 2 * 10);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, 0, 1, S);
    }
    // rust blooms and streaks running down the corrugations
    for (let i = 0; i < 90; i++) {
      const x = r() * S;
      const y = r() * S;
      const rad = 6 + r() * 28;
      const grad = g.createRadialGradient(x, y, 1, x, y, rad);
      grad.addColorStop(0, `rgba(${110 + r() * 40},${48 + r() * 20},${20},${0.55 + r() * 0.3})`);
      grad.addColorStop(1, 'rgba(90,40,15,0)');
      g.fillStyle = grad;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 40; i++) {
      const x = r() * S;
      g.fillStyle = `rgba(80,38,14,${0.15 + r() * 0.25})`;
      g.fillRect(x, r() * S * 0.5, 2 + r() * 3, 40 + r() * 140);
    }
    // grime
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(20,16,12,${r() * 0.12})`;
      g.fillRect(r() * S, r() * S, 3 + r() * 10, 2 + r() * 6);
    }
    return tex(c, { repeat: true });
  });
}

/** A blast scorch: a black soot splash with ragged rays and a burnt core (RGBA, used as a decal). */
export function scorchTexture(): CanvasTexture {
  return cached('scorch', () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const r = artRng(6631);
    const core = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, 90);
    core.addColorStop(0, 'rgba(0,0,0,0.95)');
    core.addColorStop(0.55, 'rgba(10,8,6,0.75)');
    core.addColorStop(1, 'rgba(10,8,6,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, S, S);
    g.fillStyle = 'rgba(8,6,5,0.6)';
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2;
      const len = 60 + r() * 62;
      const w = 0.06 + r() * 0.1;
      g.beginPath();
      g.moveTo(S / 2, S / 2);
      g.lineTo(S / 2 + Math.cos(a - w) * len, S / 2 + Math.sin(a - w) * len);
      g.lineTo(S / 2 + Math.cos(a) * (len + 10), S / 2 + Math.sin(a) * (len + 10));
      g.lineTo(S / 2 + Math.cos(a + w) * len, S / 2 + Math.sin(a + w) * len);
      g.closePath();
      g.fill();
    }
    for (let i = 0; i < 120; i++) {
      const a = r() * Math.PI * 2;
      const d = 40 + r() * 80;
      g.fillStyle = `rgba(6,5,4,${0.3 + r() * 0.5})`;
      g.beginPath();
      g.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1 + r() * 4, 0, Math.PI * 2);
      g.fill();
    }
    return tex(c);
  });
}

/** Hairline ground cracks radiating from a point (cosmetic, laid by heavy blasts). */
export function crackTexture(): CanvasTexture {
  return cached('crack', () => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const r = artRng(9127);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const branch = (x: number, y: number, a: number, len: number, w: number, depth: number): void => {
      let px = x;
      let py = y;
      const steps = 6 + Math.floor(r() * 5);
      for (let i = 0; i < steps; i++) {
        a += (r() - 0.5) * 0.9;
        const nx = px + Math.cos(a) * (len / steps);
        const ny = py + Math.sin(a) * (len / steps);
        const ww = w * (1 - i / (steps + 1));
        // dark fissure with a lighter chipped lip
        g.strokeStyle = 'rgba(205,195,180,0.22)';
        g.lineWidth = ww + 2.2;
        g.beginPath();
        g.moveTo(px + 0.8, py + 0.8);
        g.lineTo(nx + 0.8, ny + 0.8);
        g.stroke();
        g.strokeStyle = 'rgba(8,6,5,0.92)';
        g.lineWidth = ww;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(nx, ny);
        g.stroke();
        if (depth > 0 && r() < 0.35) {
          const turn = (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.6);
          branch(nx, ny, a + turn, len * 0.45, ww * 0.7, depth - 1);
        }
        px = nx;
        py = ny;
      }
    };
    const n = 5 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.6;
      branch(S / 2 + Math.cos(a) * 8, S / 2 + Math.sin(a) * 8, a, 70 + r() * 50, 3.2, 2);
    }
    // crushed centre
    const core = g.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, 22);
    core.addColorStop(0, 'rgba(10,8,6,0.8)');
    core.addColorStop(1, 'rgba(10,8,6,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, S, S);
    return tex(c);
  });
}

/** Soot streak along a flame lane (laid on arm tiles: lighter than the blast-centre scorch). */
export function sootStreakTexture(): CanvasTexture {
  return cached('sootstreak', () => {
    const W = 128;
    const H = 64;
    const [c, g] = canvas(W, H);
    const r = artRng(5521);
    for (let i = 0; i < 46; i++) {
      const x = r() * W;
      const y = H / 2 + (r() - 0.5) * H * 0.55;
      const rad = 6 + r() * 16;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, `rgba(10,8,6,${0.25 + r() * 0.3})`);
      grad.addColorStop(1, 'rgba(10,8,6,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }
    // fade the ends so consecutive tiles join without seams
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createLinearGradient(0, 0, W, 0);
    fade.addColorStop(0, 'rgba(0,0,0,0.55)');
    fade.addColorStop(0.2, 'rgba(0,0,0,1)');
    fade.addColorStop(0.8, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = fade;
    g.fillRect(0, 0, W, H);
    return tex(c);
  });
}

/**
 * The local player's overhead "YOU" tag (decision PI1): a dark plate with a warm hairline in the fighter's colour, a
 * small pointer toward the head and a dark outer halo, so it reads on a pale day floor and on a night raid alike.
 * One texture per colour (shared and cached).
 */
export function youTagTexture(color: number): CanvasTexture {
  const hex = `#${color.toString(16).padStart(6, '0')}`;
  return cached(`youtag:${hex}`, () => {
    const [c, g] = canvas(256, 128);
    const x0 = 36;
    const x1 = 220;
    const y0 = 18;
    const y1 = 78;
    g.lineJoin = 'round';
    // dark outer halo (contrast on a bright floor)
    g.strokeStyle = 'rgba(8, 6, 4, 0.55)';
    g.lineWidth = 12;
    g.beginPath();
    g.roundRect(x0, y0, x1 - x0, y1 - y0, 14);
    g.stroke();
    g.beginPath();
    g.moveTo(112, y1);
    g.lineTo(144, y1);
    g.lineTo(128, y1 + 24);
    g.closePath();
    g.stroke();
    // plate + pointer
    g.fillStyle = 'rgba(14, 11, 8, 0.9)';
    g.beginPath();
    g.roundRect(x0, y0, x1 - x0, y1 - y0, 14);
    g.fill();
    g.fillStyle = hex;
    g.beginPath();
    g.moveTo(112, y1 - 1);
    g.lineTo(144, y1 - 1);
    g.lineTo(128, y1 + 22);
    g.closePath();
    g.fill();
    // hairline in the fighter's colour
    g.strokeStyle = hex;
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(x0 + 3, y0 + 3, x1 - x0 - 6, y1 - y0 - 6, 11);
    g.stroke();
    // the word
    g.font = '800 40px "Arial Narrow", system-ui, sans-serif';
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '6px';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f2e9d4';
    g.fillText('YOU', 131, (y0 + y1) / 2 + 2);
    return tex(c);
  });
}

/**
 * Floor-contact emphasis of the experimental `indicatorGround` mode (decision TL8): a soft disc with a crisp ring in the
 * fighter's colour and a dark outline under it (so it reads on a pale and on a dark floor), wider than the fighter's own
 * ring. The first version was a 30 % tint with a one-pixel crescent: at the fixed camera it was invisible.
 */
export function groundMarkTexture(): CanvasTexture {
  return cached('groundmark2', () => {
    const [c, g] = canvas(128, 128);
    const tint = g.createRadialGradient(64, 64, 8, 64, 64, 56);
    tint.addColorStop(0, 'rgba(255,255,255,0)');
    tint.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    tint.addColorStop(1, 'rgba(255,255,255,0.5)');
    g.fillStyle = tint;
    g.beginPath();
    g.arc(64, 64, 56, 0, Math.PI * 2);
    g.fill();
    // dark outline first (black stays black under the colour multiply), then the bright ring on top of it
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 11;
    g.beginPath();
    g.arc(64, 64, 55, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(64, 64, 55, 0, Math.PI * 2);
    g.stroke();
    return tex(c);
  });
}
