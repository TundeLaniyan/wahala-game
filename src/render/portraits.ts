import {
  ACESFilmicToneMapping,
  AnimationMixer,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { Object3D } from 'three';
import type { CharacterId } from '../sim';
import { createSceneLights } from './lighting';
import { assets, releaseSkeletons } from './assets/library';
import { applyLook } from './assets/outfit';

const CAST = ['streetBaller', 'lekkiBoy', 'campusQueen', 'areaBoss'] as const;

/** A throw-away renderer and lit scene for menu pictures of the cast (the game renderer is never disturbed). */
function createStudio(width: number, height = width) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const lights = createSceneLights(scene, renderer);
  lights.setShadows(false, 256);
  lights.sun.position.set(-3, 4, 5);
  lights.sun.intensity = 3.4;
  lights.hemi.intensity = 1.1;
  return {
    renderer,
    scene,
    dispose(): void {
      lights.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/** The character in its idle stance. */
function posed(id: string): Object3D | null {
  const model = assets.instance(`char_${id}`);
  if (!model) return null;
  const clip = assets.clips(`char_${id}`).find((c) => c.name === 'Idle');
  if (clip) {
    const mixer = new AnimationMixer(model);
    mixer.clipAction(clip).play();
    mixer.setTime(0.6);
  }
  model.rotation.y = -0.32;
  return model;
}

/**
 * A full-figure picture of one hero in a look (null = their own), for the Fighter Builder's preview. A data URL, or null when
 * the model is not loaded or WebGL refuses a second context.
 */
export function renderLookPreview(id: CharacterId, look: string | null, height = 448): string | null {
  const model = posed(id);
  if (!model) return null;
  if (look) applyLook(model, look);
  try {
    // a standing figure's frame, so the fighter card fills with the outfit, not with empty sides
    const width = Math.round(height * 0.5);
    const studio = createStudio(width, height);
    const camera = new PerspectiveCamera(28, width / height, 0.1, 20);
    camera.position.set(0.2, 1.15, 4.1);
    camera.lookAt(0, 0.93, 0);
    studio.scene.add(model);
    studio.renderer.render(studio.scene, camera);
    const url = studio.renderer.domElement.toDataURL('image/png');
    studio.dispose();
    return url;
  } catch {
    return null;
  } finally {
    releaseSkeletons(model);
  }
}

/**
 * Renders a transparent head-and-shoulders portrait of each rigged character (HUD cards, title screen).
 * Uses a throw-away WebGL context so the game renderer is never disturbed. Returns only the characters
 * whose models are loaded.
 */
export function renderCastPortraits(size = 256): Partial<Record<CharacterId | string, HTMLCanvasElement>> {
  const out: Partial<Record<CharacterId | string, HTMLCanvasElement>> = {};
  if (!CAST.some((id) => assets.has(`char_${id}`))) return out;
  const studio = createStudio(size);
  const { renderer, scene } = studio;
  const camera = new PerspectiveCamera(22, 1, 0.1, 20);
  for (const id of CAST) {
    const model = posed(id);
    if (!model) continue;
    scene.add(model);
    camera.position.set(0.16, 1.59, 1.68);
    camera.lookAt(0, 1.48, 0);
    renderer.render(scene, camera);
    const copy = document.createElement('canvas');
    copy.width = copy.height = size;
    copy.getContext('2d')!.drawImage(renderer.domElement, 0, 0, size, size);
    out[id] = copy;
    scene.remove(model);
  }
  studio.dispose();
  return out;
}
