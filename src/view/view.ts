/** What the pilot sees: the field all around, the bird, its shadow; a large and a small picture. */
import * as THREE from "three";
import type { Bird } from "../model/bird.ts";
import type { Flight } from "../model/flight.ts";
import { clamp, RAD } from "../model/math.ts";
import type { Quality, Zoom } from "../settings/settings.ts";
import { BirdMesh } from "./birdmesh.ts";
import { drawField } from "./drawnfield.ts";
import { treesAt, type Field } from "./field.ts";
import type { Shape } from "./shape.ts";
import { view, WIDE, type Screen } from "./zoom.ts";

const DOTS: Record<Quality, number> = { low: 1, medium: 1.5, high: 3 };
const PHOTO: Record<Quality, number> = { low: 2048, medium: 4096, high: 8192 };

const SKY_VERTEX = `
varying vec3 way;
void main() {
  way = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
}`;
const SKY_FRAGMENT = `
uniform sampler2D photo;
uniform float ahead;
uniform float horizon;
varying vec3 way;
void main() {
  vec3 d = normalize(way);
  vec2 uv = vec2(atan(d.y, -d.x) / 6.283185307 + ahead, 1.0 - horizon + asin(clamp(d.z, -1.0, 1.0)) / 3.141592654);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  gl_FragColor = textureGrad(photo, uv, dx, dy);
  #include <colorspace_fragment>
}`;

export interface Look {
  zoom: Zoom;
  inset: boolean;
  /** large picture wide, small one zoomed */
  swap: boolean;
  screen: Omit<Screen, "dots">;
  /** looks here instead of at the bird */
  at?: Gaze | null;
}
export interface Gaze {
  bearing: number;
  up: number;
  across: number;
}

export class View {
  readonly renderer: THREE.WebGLRenderer;
  /** where the pilot looks: degrees to the right of ahead, degrees up; field of view across */
  readonly gaze = { bearing: 0, up: 5, across: 30 };
  field: Field | null = null;
  private readonly scene = new THREE.Scene();
  private readonly eye = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
  private readonly sky: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly sun = new THREE.DirectionalLight("#fff4e2", 2.6);
  private readonly dome = new THREE.HemisphereLight("#cfe0f5", "#6f6a45", 1.5);
  private readonly shade: THREE.MeshBasicMaterial;
  private mask: THREE.Mesh | null = null;
  private bird: BirdMesh | null = null;
  private span = 1;
  private quality: Quality = "high";
  private photo: THREE.Texture | null = null;
  private fresh = true;
  /** the same while a field is being set up */
  fixed: Gaze | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      stencil: true,
      powerPreference: "high-performance",
    });
    this.renderer.autoClear = false;
    this.eye.up.set(0, 0, 1);
    this.sky = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: { photo: { value: null }, ahead: { value: 0 }, horizon: { value: 0.5 } },
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -2;
    this.shade = new THREE.MeshBasicMaterial({
      color: "#000000",
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilRef: 1,
      stencilZPass: THREE.ReplaceStencilOp,
    });
    this.scene.add(this.sky, this.sun, this.sun.target, this.dome);
  }

  setQuality(q: Quality): void {
    this.quality = q;
  }

  /** Shows a field. `picture`: its photo, or nothing to have it drawn. */
  setField(field: Field, picture: ImageBitmap | HTMLImageElement | null): void {
    this.field = field;
    const most = Math.min(PHOTO[this.quality], this.renderer.capabilities.maxTextureSize);
    let texture: THREE.Texture;
    if (picture) {
      const width = Math.min(picture.width, most);
      if (width < picture.width) {
        const small = document.createElement("canvas");
        small.width = width;
        small.height = Math.round((picture.height * width) / picture.width);
        small.getContext("2d")!.drawImage(picture, 0, 0, small.width, small.height);
        texture = new THREE.CanvasTexture(small);
      } else texture = new THREE.Texture(picture);
    } else {
      const width = Math.min(4096, most);
      texture = new THREE.DataTexture(drawField(field, width), width, width / 2);
      texture.flipY = true;
    }
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    this.photo?.dispose();
    this.photo = texture;
    this.sky.material.uniforms.photo.value = texture;
    this.setPlaces(field);
  }

  /** Horizon, ahead, sun and trees; also while they are being set. */
  setPlaces(field: Field): void {
    this.field = field;
    const u = this.sky.material.uniforms;
    u.ahead.value = field.ahead;
    u.horizon.value = field.horizon;
    const [b, h] = [field.sun[0] * RAD, Math.max(field.sun[1], 3) * RAD];
    this.sun.position.set(-Math.cos(b) * Math.cos(h), Math.sin(b) * Math.cos(h), Math.sin(h)).multiplyScalar(500);
    this.sun.intensity = 2.6 * field.clear;
    this.dome.intensity = 2.3 - 1.0 * field.clear;
    if (this.mask) {
      this.scene.remove(this.mask);
      this.mask.geometry.dispose();
    }
    this.mask = null;
    if (!field.trees.length) return;
    // hides what flies behind the trees: only depth, no colour
    const at: number[] = [];
    const steps = 240;
    for (let i = 0; i <= steps; i++) {
      const bearing = (360 * i) / steps - 180;
      const [away, high] = treesAt(field, bearing);
      const [x, y] = [-Math.cos(bearing * RAD) * away, Math.sin(bearing * RAD) * away];
      at.push(x, y, -5, x, y, field.eyes + away * Math.tan(high * RAD));
    }
    const index: number[] = [];
    for (let i = 0; i < steps; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(index);
    this.mask = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    this.mask.frustumCulled = false;
    this.mask.renderOrder = -1;
    this.scene.add(this.mask);
  }

  setBird(bird: Bird, shape: Shape | null): void {
    if (this.bird) {
      this.scene.remove(this.bird.root);
      this.bird.dispose();
    }
    this.bird = new BirdMesh(bird, shape);
    this.span = bird.span;
    this.scene.add(this.bird.root);
    this.fresh = true;
  }

  /** Looks at the bird at once instead of turning to it. */
  jump(): void {
    this.fresh = true;
  }

  private size(): [number, number] {
    const c = this.renderer.domElement;
    const [w, h] = [c.clientWidth, c.clientHeight];
    const dots = Math.min(window.devicePixelRatio || 1, DOTS[this.quality]);
    if (this.renderer.getPixelRatio() !== dots) this.renderer.setPixelRatio(dots);
    const now = this.renderer.getSize(new THREE.Vector2());
    if (now.x !== w || now.y !== h) this.renderer.setSize(w, h, false);
    return [Math.max(w, 1), Math.max(h, 1)];
  }

  /** Turns the head toward the bird, as fast as a pilot follows it. */
  private follow(f: Flight, look: Look, dt: number, width: number): void {
    const at = this.fixed ?? look.at;
    if (at) {
      Object.assign(this.gaze, at);
      return;
    }
    const eyes = this.field?.eyes ?? 1.7;
    const [x, y, z] = [f.p[0], f.p[1], f.p[2] - eyes];
    const flat = Math.hypot(x, y);
    const far = Math.hypot(flat, z);
    const bearing = Math.atan2(y, -x) / RAD;
    const up = clamp(Math.atan2(z, flat) / RAD, -80, 85);
    const screen: Screen = { ...look.screen, dots: width * this.renderer.getPixelRatio() };
    const across = view(look.zoom, screen, this.span, far);
    const g = this.gaze;
    if (this.fresh) {
      this.fresh = false;
      Object.assign(g, { bearing, up, across });
      return;
    }
    const turn = 1 - Math.exp(-dt / 0.12);
    const off = bearing - g.bearing;
    g.bearing += (off - 360 * Math.round(off / 360)) * turn;
    g.up += (up - g.up) * turn;
    g.across += (across - g.across) * (1 - Math.exp(-dt / 0.5));
  }

  private aim(across: number, wide: number, high: number): void {
    const [b, u] = [this.gaze.bearing * RAD, this.gaze.up * RAD];
    const e = this.eye;
    e.position.set(0, 0, this.field?.eyes ?? 1.7);
    e.lookAt(-Math.cos(b) * Math.cos(u), Math.sin(b) * Math.cos(u), e.position.z + Math.sin(u));
    // `across` counts for the longer side
    const t = Math.tan((across * RAD) / 2);
    e.fov = (2 * Math.atan(wide >= high ? (t * high) / wide : t)) / RAD;
    e.aspect = wide / high;
    e.updateProjectionMatrix();
  }

  private paint(x: number, y: number, w: number, h: number, across: number): void {
    const r = this.renderer;
    r.setViewport(x, y, w, h);
    r.setScissor(x, y, w, h);
    r.setScissorTest(true);
    this.aim(across, w, h);
    r.clear(true, true, true);
    if (this.bird) this.bird.root.visible = true;
    r.render(this.scene, this.eye);
  }

  /** The shadow is the bird, pressed flat on the ground along the light. */
  private paintShadow(f: Flight): void {
    if (!this.bird || !this.field || this.field.sun[1] < 3 || this.field.clear < 0.05) return;
    const s = this.sun.position;
    const root = this.bird.root;
    const keep = root.matrix.clone();
    const flat = new THREE.Matrix4().set(1, 0, -s.x / s.z, 0, 0, 1, -s.y / s.z, 0, 0, 0, 0.0001, 0.01, 0, 0, 0, 1);
    root.matrix.premultiply(flat);
    // the sun is half a degree wide: from high up the shadow is mostly half shade
    const blur = (Math.max(f.p[2], 0) * 0.0093) / (s.z / 500);
    this.shade.opacity = (0.62 * this.field.clear) / (1 + (blur / (0.25 * this.bird.root.scale.x + 0.05)) ** 2);
    this.sky.visible = false;
    if (this.mask) this.mask.visible = false;
    this.scene.overrideMaterial = this.shade;
    this.renderer.render(this.scene, this.eye);
    this.scene.overrideMaterial = null;
    this.sky.visible = true;
    if (this.mask) this.mask.visible = true;
    root.matrix.copy(keep);
  }

  draw(f: Flight | null, look: Look, dt: number): { box: [number, number, number, number]; share: number } | null {
    const [w, h] = this.size();
    if (f && this.bird) {
      this.follow(f, look, dt, Math.max(w, h));
      this.bird.update(f);
    }
    const wide = Math.max(this.gaze.across, WIDE);
    const across = look.swap ? wide : this.gaze.across;
    this.paint(0, 0, w, h, across);
    if (f) this.paintShadow(f);
    if (!look.inset) return null;
    const iw = Math.round(clamp(w * 0.24, 120, 360));
    const ih = Math.round(iw * 0.66);
    const x = 8;
    // under the buttons
    const top = 64;
    const y = h - ih - top;
    this.paint(x, y, iw, ih, look.swap ? this.gaze.across : wide);
    if (f) this.paintShadow(f);
    return { box: [x, top, iw, ih], share: Math.tan((this.gaze.across * RAD) / 2) / Math.tan((wide * RAD) / 2) };
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
