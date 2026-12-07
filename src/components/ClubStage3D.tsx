import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import {
  VRMAnimationLoaderPlugin,
  createVRMAnimationClip,
  type VRMAnimation,
} from '@pixiv/three-vrm-animation';
import type { AudioEngine } from '../audio/AudioEngine';

export interface ClubStage3DProps {
  engine: AudioEngine;
  playing: boolean;
  bpm: number;
  sectionName: string;
  step: number;
  stepsPerBar: number;
  bar: number;
  laneActivity: Record<'drums' | 'bass808' | 'hook' | 'pad', boolean>;
  kickNow: boolean;
  noteNow: boolean;
  accent: string;
  accentAlt: string;
  hypeBoost?: number;
  motion: 'full' | 'reduced';
}

interface AvatarOption {
  id: string;
  label: string;
  url: string;
}

const AVATARS: readonly AvatarOption[] = [
  { id: 'sudo', label: 'SUDO', url: '/stage-assets/vrm/sudo.vrm' },
  { id: 'optimus', label: 'OPTIMUS', url: '/stage-assets/vrm/optimus.vrm' },
];

const MOTIONS = {
  idle: { src: '/stage-assets/vrma/idle.vrma', energy: 0 },
  bounce: { src: '/stage-assets/vrma/bounce.vrma', energy: 1 },
  dance: { src: '/stage-assets/vrma/dance.vrma', energy: 2 },
  spin: { src: '/stage-assets/vrma/spin.vrma', energy: 3 },
} as const;

type MotionKey = keyof typeof MOTIONS;

const POOLS: readonly (readonly string[])[] = [
  ['idle', 'bounce'],
  ['bounce', 'bounceM', 'dance'],
  ['dance', 'danceM', 'bounce', 'bounceM'],
  ['dance', 'danceM', 'spin', 'spinM'],
];

const HUMAN_BONES: VRMHumanBoneName[] = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftEye',
  'rightEye',
  'jaw',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'leftToes',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'rightToes',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
];

function mirrorBoneName(name: VRMHumanBoneName): VRMHumanBoneName {
  if (name.startsWith('left')) return `right${name.slice(4)}` as VRMHumanBoneName;
  if (name.startsWith('right')) return `left${name.slice(5)}` as VRMHumanBoneName;
  return name;
}

function mirrorClip(
  clip: THREE.AnimationClip,
  nodeOf: { bone: Map<string, VRMHumanBoneName>; node: Map<VRMHumanBoneName, string> },
): THREE.AnimationClip {
  const tracks = clip.tracks.map((track) => {
    const dot = track.name.lastIndexOf('.');
    const prefix = dot > 0 ? track.name.slice(0, dot) : track.name;
    const prop = dot > 0 ? track.name.slice(dot + 1) : '';
    const bone = nodeOf.bone.get(prefix);
    if (!bone) return track.clone();
    const mirroredNode = nodeOf.node.get(mirrorBoneName(bone));
    if (!mirroredNode) return track.clone();

    const stride = track.values.length / Math.max(1, track.times.length);
    const vals = new Float32Array(track.values);
    if (prop === 'quaternion' && stride === 4) {
      for (let i = 0; i < track.times.length; i += 1) {
        vals[i * 4 + 1] *= -1;
        vals[i * 4 + 2] *= -1;
      }
    } else if (prop === 'position' && stride === 3) {
      for (let i = 0; i < track.times.length; i += 1) {
        vals[i * 3] *= -1;
      }
    }

    const Ctor =
      track.ValueTypeName === 'quaternion'
        ? THREE.QuaternionKeyframeTrack
        : track.ValueTypeName === 'vector'
          ? THREE.VectorKeyframeTrack
          : THREE.KeyframeTrack;
    return new Ctor(`${mirroredNode}.${prop}`, track.times.slice(), vals);
  });

  return new THREE.AnimationClip(`${clip.name}-mirror`, clip.duration, tracks);
}

function relightAvatar(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mapped = list.map((mat) => {
      if (!mat) return mat;
      if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
        const basic = mat as THREE.MeshBasicMaterial;
        const std = new THREE.MeshStandardMaterial({
          map: basic.map ?? null,
          color: basic.color ? basic.color.clone().multiplyScalar(0.85) : new THREE.Color(0xd8d8e0),
          transparent: basic.transparent,
          opacity: basic.opacity,
          alphaTest: basic.alphaTest,
          side: basic.side,
          depthWrite: basic.depthWrite,
          roughness: 0.72,
          metalness: 0.04,
        });
        if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
        return std;
      }
      return mat;
    });
    mesh.material = Array.isArray(mesh.material) ? mapped : mapped[0]!;
  });
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uBoost: { value: 0 },
    uGlitch: { value: 0 },
    uAberr: { value: 0.0007 },
    uScan: { value: 0.1 },
    uGrain: { value: 0.025 },
    uVig: { value: 1.05 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime, uBoost, uGlitch, uAberr, uScan, uGrain, uVig;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      uv = 0.5 + c * (1.0 + 0.045 * dot(c, c));
      float band = step(0.995 - uGlitch * 0.06, hash(vec2(floor(uv.y * 90.0), floor(uTime * 18.0))));
      uv.x += band * uGlitch * 0.012;
      float ab = uAberr * (1.0 + uBoost * 1.1);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + vec2(ab, 0.0)).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - vec2(ab, 0.0)).b;
      float s = 0.5 + 0.5 * sin(uv.y * 1200.0);
      col *= 1.0 - uScan * 0.25 * s;
      float g = hash(uv * vec2(1920.0, 1080.0) + uTime);
      col += (g - 0.5) * uGrain;
      vec2 d = uv - 0.5;
      col *= smoothstep(0.95, 0.18, length(d) * uVig);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

function createRadialTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.7)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBeamMaterial(color: string, noise = 0.55): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uStrength: { value: 0.45 },
      uTime: { value: 0 },
      uNoise: { value: noise },
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uStrength, uTime, uNoise;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      void main() {
        float edge = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.7);
        float axial = smoothstep(0.02, 0.6, vUv.y) * mix(0.3, 1.0, vUv.y);
        float flick = 0.86 + 0.14 * sin(uTime * 23.0 + vUv.y * 18.0 + vUv.x * 6.28);
        float n = mix(1.0, 0.65 + 0.7 * hash(vec2(vUv.y * 9.0, floor(uTime * 13.0))), uNoise);
        float a = edge * axial * flick * n * uStrength;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

interface ShotSpec {
  id: string;
  kind: 'fixed' | 'orbit' | 'crane' | 'dolly' | 'sweep';
  fov: number;
  bars: number;
  pos?: readonly [number, number, number];
  look?: readonly [number, number, number];
  r?: number;
  h?: number;
  cz?: number;
  phase?: number;
  arc?: number;
  speed?: number;
  x?: number;
  y0?: number;
  y1?: number;
  z0?: number;
  z1?: number;
  x0?: number;
  x1?: number;
  y?: number;
  z?: number;
}

const DJ_Z = -3.05;
const SHOTS: readonly ShotSpec[] = [
  { id: 'house', kind: 'fixed', pos: [0, 2.0, 0.35], look: [0, 1.98, DJ_Z], fov: 44, bars: 4 },
  { id: 'truckL', kind: 'fixed', pos: [-1.05, 1.95, 0.55], look: [0, 1.98, DJ_Z], fov: 42, bars: 4 },
  { id: 'booth', kind: 'fixed', pos: [0, 2.1, -0.55], look: [0, 2.05, DJ_Z], fov: 38, bars: 4 },
  { id: 'droneOrbit', kind: 'orbit', r: 6.4, h: 3.9, cz: 0.9, phase: 0.6, arc: 0.9, speed: 0.1, fov: 50, bars: 8 },
  { id: 'crane', kind: 'crane', x: 0.2, y0: 1.35, y1: 4.8, z0: 1.0, z1: -0.2, fov: 46, bars: 8 },
  { id: 'sweep', kind: 'sweep', x0: -2.6, x1: 2.6, y: 1.9, z: 0.4, fov: 46, bars: 4 },
];

/**
 * Three.js 3D Club Stage & VRM Avatar DJ (adapted from Sudo Sequencer `stage.js`,
 * `fx.js`, and `vrm.js`). Lazy-loaded inside `VisualStage` when the user toggles 3D CLUB.
 */
export default function ClubStage3D(props: ClubStage3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [avatarId, setAvatarId] = useState<string>('sudo');
  const [avatarStatus, setAvatarStatus] = useState<string>('Loading 3D DJ...');
  const [webglError, setWebglError] = useState<string | null>(null);

  const liveRef = useRef(props);
  liveRef.current = props;
  const avatarIdRef = useRef(avatarId);
  avatarIdRef.current = avatarId;

  const triggerAvatarChangeRef = useRef<((id: string) => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('WebGL is not available in this environment.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04060b);
    scene.fog = new THREE.FogExp2(0x04060b, 0.022);

    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 140);
    camera.position.set(0, 2.0, 0.35);
    camera.lookAt(0, 1.98, DJ_Z);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.35, 0.34, 0.92);
    composer.addPass(bloom);
    const grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
    composer.addPass(new OutputPass());

    const radialTex = createRadialTexture(128);
    const std = (c: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0.35, ...extra });
    const glowMat = (c: string | number, opacity: number) =>
      new THREE.MeshBasicMaterial({
        color: c,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

    // Room floor, grid, walls & neon corner tubes
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      std(0x04060b, { roughness: 0.35, metalness: 0.85 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.GridHelper(80, 80, 0x4fb6d0, 0x17414f);
    (grid.material as THREE.Material).opacity = 0.55;
    (grid.material as THREE.Material).transparent = true;
    grid.position.y = 0.004;
    scene.add(grid);

    const wallMat = std(0x080b12, { roughness: 0.95, metalness: 0.1 });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(36, 14), wallMat);
    backWall.position.set(0, 7, -11);
    scene.add(backWall);

    [-11, 11].forEach((x) => {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(26, 14), wallMat);
      side.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      side.position.set(x, 7, -1);
      scene.add(side);
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 7, 8),
        glowMat(liveRef.current.accentAlt, 0.45),
      );
      tube.position.set(x * 0.86, 3.5, -8.6);
      scene.add(tube);
    });

    // Stage lights
    scene.add(new THREE.AmbientLight(0x2a3a55, 0.9));
    const keyLight = new THREE.SpotLight(0xffe8d4, 7, 20, 0.7, 0.7, 1.5);
    keyLight.position.set(2.6, 5.0, 1.0);
    keyLight.target.position.set(0, 2.1, DJ_Z);
    scene.add(keyLight, keyLight.target);

    const djEdge = new THREE.SpotLight(0x8fe6ff, 6, 10, 0.95, 0.95, 1.6);
    djEdge.position.set(-1.1, 3.4, -5.1);
    djEdge.target.position.set(0, 2.0, DJ_Z);
    const djFill = new THREE.PointLight(0xffd9b8, 2.2, 4.5, 2);
    djFill.position.set(0.25, 2.15, -1.55);
    const rimLight = new THREE.PointLight(liveRef.current.accent, 6, 14, 2);
    rimLight.position.set(0, 2.6, -5.6);
    const frontFill = new THREE.PointLight(0x9fc4ff, 8, 7, 2);
    frontFill.position.set(0, 0.35, -0.9);
    scene.add(djEdge, djEdge.target, djFill, rimLight, frontFill);

    // 640x336 LED Sequencer Wall
    const ledCanvas = document.createElement('canvas');
    ledCanvas.width = 640;
    ledCanvas.height = 336;
    const ledCtx = ledCanvas.getContext('2d');
    const ledTex = new THREE.CanvasTexture(ledCanvas);
    ledTex.colorSpace = THREE.SRGBColorSpace;
    ledTex.minFilter = THREE.LinearFilter;

    const wallMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 5.8),
      new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false }),
    );
    wallMesh.position.set(0, 3.5, -9);
    scene.add(wallMesh);

    const wallGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(15.5, 9.2),
      new THREE.MeshBasicMaterial({
        map: radialTex,
        color: liveRef.current.accent,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    wallGlow.position.set(0, 3.5, -9.05);
    scene.add(wallGlow);

    // Riser, Booth, Turntables & Reactive VU Bars
    const RISER_Y = 0.85;
    const BOOTH_Z = -2.45;
    const riser = new THREE.Mesh(new THREE.BoxGeometry(7, RISER_Y, 3.6), std(0x090d14));
    riser.position.set(0, RISER_Y / 2, -3.3);
    scene.add(riser);

    const boothBody = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.55, 0.62), std(0x0b1019));
    boothBody.position.set(0, RISER_Y + 0.275, BOOTH_Z);
    const boothTop = new THREE.Mesh(
      new THREE.BoxGeometry(3.72, 0.1, 0.8),
      std(0x141b27, { roughness: 0.4, metalness: 0.8 }),
    );
    boothTop.position.set(0, RISER_Y + 0.55, BOOTH_Z);
    scene.add(boothBody, boothTop);

    const platters: THREE.Mesh[] = [];
    const DECK_Y = RISER_Y + 0.62;
    [-0.95, 0.95].forEach((x) => {
      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.33, 0.33, 0.04, 32),
        std(0x1b2434, { roughness: 0.35, metalness: 0.85 }),
      );
      dish.position.set(x, DECK_Y + 0.02, BOOTH_Z);
      const label = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 0.045, 20),
        new THREE.MeshStandardMaterial({
          color: 0xc9c4e8,
          emissive: new THREE.Color(liveRef.current.accent),
          emissiveIntensity: 0.25,
        }),
      );
      label.position.copy(dish.position);
      scene.add(dish, label);
      platters.push(dish, label);
    });

    const vuBars: Array<{ bar: THREE.Mesh; mat: THREE.MeshBasicMaterial; lane: 'drums' | 'bass808' | 'hook' | 'pad' }> = [];
    const vuGeo = new THREE.PlaneGeometry(0.2, 0.42);
    vuGeo.translate(0, 0.25, 0);
    const laneOrder: Array<'drums' | 'bass808' | 'hook' | 'pad'> = ['drums', 'bass808', 'hook', 'pad'];
    const laneColors = ['#ff5470', '#3aa0ff', '#ffe45e', '#b78bff'];
    for (let i = 0; i < 12; i += 1) {
      const idx = i % 4;
      const mat = glowMat(laneColors[idx]!, 0.55);
      const mesh = new THREE.Mesh(vuGeo, mat);
      mesh.position.set((i - 5.5) * 0.27, RISER_Y + 0.04, BOOTH_Z + 0.32);
      scene.add(mesh);
      vuBars.push({ bar: mesh, mat, lane: laneOrder[idx]! });
    }

    // Truss & 6 Moving Heads with volumetric beams
    const TRUSS_Y = 3.95;
    const truss = new THREE.Mesh(new THREE.BoxGeometry(12, 0.18, 0.18), std(0x161e2b, { metalness: 0.85 }));
    truss.position.set(0, TRUSS_Y, -1.6);
    scene.add(truss);

    const heads = [-4.2, -2.5, -0.85, 0.85, 2.5, 4.2].map((x, idx) => {
      const col = idx % 2 === 0 ? liveRef.current.accent : liveRef.current.accentAlt;
      const g = new THREE.Group();
      g.position.set(x, TRUSS_Y - 0.2, -1.6);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.3, 14), std(0x0f151f));
      barrel.rotation.x = Math.PI / 2;
      const aim = new THREE.Group();
      aim.position.copy(g.position);

      const hazeMat = createBeamMaterial(col, 0.65);
      const haze = new THREE.Mesh(new THREE.ConeGeometry(0.75, 12, 24, 1, true), hazeMat);
      haze.rotation.x = -Math.PI / 2;
      haze.position.z = 6;
      aim.add(haze);
      scene.add(g, aim);
      g.add(barrel);
      return { g, aim, hazeMat, baseColor: new THREE.Color(col), phase: (idx * Math.PI * 2) / 6 };
    });

    // Kick floor shockwave rings
    const floorRings = Array.from({ length: 4 }, () => {
      const mat = glowMat(liveRef.current.accent, 0);
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 48), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, 0.012, -1.35);
      scene.add(mesh);
      return { mesh, mat, life: 0 };
    });

    // DJ Group + stylized fallback silhouette + VRM dancer loader
    const djGroup = new THREE.Group();
    djGroup.position.set(0, RISER_Y, DJ_Z);
    scene.add(djGroup);

    const silhouette = new THREE.Group();
    [
      [0.16, 0.2, 0.62, 0x0e141f],
      [0.18, 0.34, 1.14, 0x1c2436],
      [0.14, 0.2, 1.34, 0x1c2436],
    ].forEach(([r, h, y, c], i) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, h, 4, 10), std(c));
      m.position.y = y;
      if (i === 2) m.rotation.z = Math.PI / 2;
      silhouette.add(m);
    });
    const silHead = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), std(0xd79a63));
    silHead.position.y = 1.6;
    silhouette.add(silHead);
    djGroup.add(silhouette);

    let disposed = false;
    let currentVrm: VRM | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    let vrmWrapper: THREE.Group | null = null;
    const actionCache = new Map<string, { clip: THREE.AnimationClip; action: THREE.AnimationAction }>();
    let activeMotionName: string | null = null;
    let currentMotionBar = -1;
    let currentBpm = 120;

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

    const playMotion = (name: string, fade = 0.5) => {
      const entry = actionCache.get(name);
      if (!entry || !mixer || activeMotionName === name) return;
      const prev = activeMotionName ? actionCache.get(activeMotionName) : null;
      entry.action.reset();
      entry.action.enabled = true;
      entry.action.setLoop(THREE.LoopRepeat, Infinity);
      entry.action.setEffectiveWeight(1);
      entry.action.play();
      if (prev && prev.action !== entry.action) {
        prev.action.crossFadeTo(entry.action, fade, false);
      }
      activeMotionName = name;
      // Snap clip duration to nearest 1/2/4/8/16 bar count at active BPM
      const barSec = (4 * 60) / Math.max(60, currentBpm);
      let bars = 1;
      for (const b of [2, 4, 8, 16]) {
        if (
          Math.abs(Math.log(entry.clip.duration / (b * barSec))) <
          Math.abs(Math.log(entry.clip.duration / (bars * barSec)))
        ) {
          bars = b;
        }
      }
      entry.action.setEffectiveTimeScale(entry.clip.duration / (bars * barSec));
    };

    const loadAvatar = async (id: string) => {
      const chosen = AVATARS.find((a) => a.id === id) ?? AVATARS[0]!;
      setAvatarStatus(`Loading ${chosen.label}...`);
      try {
        const gltf = await loader.loadAsync(chosen.url);
        if (disposed) return;
        const vrm = gltf.userData.vrm as VRM | undefined;
        if (!vrm) throw new Error('No VRM in asset');

        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        if (VRMUtils.combineSkeletons) VRMUtils.combineSkeletons(gltf.scene);
        VRMUtils.rotateVRM0(vrm);
        relightAvatar(vrm.scene);

        const box = new THREE.Box3().setFromObject(vrm.scene);
        const height = Math.max(0.1, box.max.y - box.min.y);
        const scale = 1.72 / height;

        if (vrmWrapper) {
          djGroup.remove(vrmWrapper);
          mixer?.stopAllAction();
        }
        silhouette.visible = false;

        const wrap = new THREE.Group();
        wrap.scale.setScalar(scale);
        wrap.position.y = -box.min.y * scale;
        wrap.add(vrm.scene);
        djGroup.add(wrap);

        currentVrm = vrm;
        vrmWrapper = wrap;
        mixer = new THREE.AnimationMixer(vrm.scene);
        actionCache.clear();
        activeMotionName = null;

        const nodeOf = {
          bone: new Map<string, VRMHumanBoneName>(),
          node: new Map<VRMHumanBoneName, string>(),
        };
        for (const b of HUMAN_BONES) {
          const node = vrm.humanoid?.getNormalizedBoneNode(b);
          if (node?.name) {
            nodeOf.bone.set(node.name, b);
            nodeOf.node.set(b, node.name);
          }
        }

        // Load mocap clips + generate sagittal mirrors
        await Promise.all(
          (Object.keys(MOTIONS) as MotionKey[]).map(async (key) => {
            try {
              const animGltf = await loader.loadAsync(MOTIONS[key].src);
              if (disposed || !mixer) return;
              const vrmAnims = (animGltf.userData.vrmAnimations ?? []) as VRMAnimation[];
              const anim = vrmAnims[0];
              if (!anim) return;
              const baseClip = createVRMAnimationClip(anim, vrm);
              actionCache.set(key, { clip: baseClip, action: mixer.clipAction(baseClip) });
              const mirrored = mirrorClip(baseClip, nodeOf);
              actionCache.set(`${key}M`, { clip: mirrored, action: mixer.clipAction(mirrored) });
            } catch {
              // Individual motion file missing — skip cleanly
            }
          }),
        );

        playMotion('bounce', 0.3);
        setAvatarStatus(`${chosen.label} · VRM active`);
      } catch {
        if (!disposed) {
          silhouette.visible = true;
          setAvatarStatus('Silhouette DJ (VRM offline)');
        }
      }
    };

    triggerAvatarChangeRef.current = (nextId: string) => {
      void loadAvatar(nextId);
    };
    void loadAvatar(avatarIdRef.current);

    const drawLedWall = (
      stepVal: number,
      stepsTotal: number,
      barVal: number,
      secName: string,
      bpmVal: number,
      lanes: Record<'drums' | 'bass808' | 'hook' | 'pad', boolean>,
      bassE: number,
      midE: number,
      highE: number,
    ) => {
      if (!ledCtx) return;
      const W = ledCanvas.width;
      const H = ledCanvas.height;
      const grad = ledCtx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#0a1030');
      grad.addColorStop(0.55, '#100a24');
      grad.addColorStop(1, '#05060f');
      ledCtx.fillStyle = grad;
      ledCtx.fillRect(0, 0, W, H);

      ledCtx.strokeStyle = 'rgba(120,150,220,0.12)';
      ledCtx.lineWidth = 2;
      for (let c = 1; c < 16; c += 1) {
        ledCtx.beginPath();
        ledCtx.moveTo((c * W) / 16, 0);
        ledCtx.lineTo((c * W) / 16, H);
        ledCtx.stroke();
      }

      const x0 = W * 0.06;
      const width = W * 0.88;
      const cols = Math.max(1, stepsTotal);
      const cw = width / cols;
      const rh = (H * 0.52) / 4;
      const top = H * 0.26;
      const colors = ['#ff5470', '#3aa0ff', '#ffe45e', '#b78bff'];
      const keys: Array<'drums' | 'bass808' | 'hook' | 'pad'> = ['drums', 'bass808', 'hook', 'pad'];

      keys.forEach((k, r) => {
        for (let c = 0; c < cols; c += 1) {
          const isCur = c === stepVal;
          const active = isCur && lanes[k];
          ledCtx.globalAlpha = active ? 1 : isCur ? 0.25 : 0.08;
          ledCtx.fillStyle = active || isCur ? colors[r]! : '#232a44';
          ledCtx.fillRect(x0 + c * cw + 2, top + r * rh + 3, cw - 4, rh - 6);
        }
      });

      if (stepVal >= 0) {
        ledCtx.globalAlpha = 0.85;
        ledCtx.fillStyle = '#ffffff';
        ledCtx.fillRect(x0 + stepVal * cw, top - 6, cw, 3);
      }

      ledCtx.globalAlpha = 0.92;
      ledCtx.fillStyle = '#9fe8ff';
      ledCtx.font = 'bold 20px monospace';
      ledCtx.textBaseline = 'top';
      ledCtx.textAlign = 'left';
      ledCtx.fillText(`BAR ${String(Math.max(1, barVal)).padStart(2, '0')} · ${bpmVal} BPM`, x0, 12);

      ledCtx.fillStyle = liveRef.current.accent;
      ledCtx.textAlign = 'right';
      ledCtx.fillText((secName || 'LIVE').toUpperCase(), W - x0, 12);

      // Bottom live spectrum bars
      const bands = [bassE, (bassE + midE) * 0.5, midE, highE];
      const by = H - 46;
      bands.forEach((val, i) => {
        const bw = width / 4 - 8;
        const bx = x0 + i * (width / 4);
        const h = Math.max(4, Math.min(1, val * 1.4) * 34);
        ledCtx.globalAlpha = 0.22;
        ledCtx.fillStyle = colors[i]!;
        ledCtx.fillRect(bx, by, bw, 34);
        ledCtx.globalAlpha = 0.9;
        ledCtx.fillRect(bx, by + (34 - h), bw, h);
      });
      ledCtx.globalAlpha = 1;
      ledTex.needsUpdate = true;
    };

    const resize = () => {
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 360;
      renderer.setSize(w, h, false);
      camera.aspect = Math.max(1, w) / Math.max(1, h);
      camera.updateProjectionMatrix();
      composer.setSize(w, h);
      bloom.setSize(w, h);
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    window.addEventListener('resize', resize);
    resize();

    let raf = 0;
    let lastTime = performance.now();
    let spin = 0;
    let lastStep = -1;
    let shotIdx = 0;
    let camShot = SHOTS[0]!;
    let camTimer = 0;
    let camCut = true;
    let camSection = '';
    const camPos = new THREE.Vector3(0, 2, 0.35);
    const camLook = new THREE.Vector3(0, 1.98, DJ_Z);
    let camFov = 44;

    const frame = () => {
      raf = window.requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;

      const cur = liveRef.current;
      currentBpm = cur.bpm;
      const bands = cur.playing ? cur.engine.getBands() : null;
      const bassE = bands?.bass ?? (cur.kickNow ? 0.85 : 0.08);
      const midE = bands?.mid ?? (cur.noteNow ? 0.6 : 0.06);
      const highE = bands?.high ?? 0.05;
      const boost = Math.min(1.2, (cur.playing ? 0.3 : 0.05) + bassE * 0.5 + (cur.hypeBoost ?? 0) * 0.6);

      if (cur.kickNow && cur.step !== lastStep) {
        const ring = floorRings.find((r) => r.life <= 0) ?? floorRings[0]!;
        ring.life = 1;
      }
      if (cur.step !== lastStep || !cur.playing) {
        lastStep = cur.step;
        drawLedWall(
          cur.step,
          cur.stepsPerBar,
          cur.bar,
          cur.sectionName,
          cur.bpm,
          cur.laneActivity,
          bassE,
          midE,
          highE,
        );
      }

      // Spin turntables
      spin += dt * ((cur.playing ? 3.49 : 0.2) + bassE * 7);
      platters.forEach((p, idx) => {
        p.rotation.y = spin * (idx % 2 === 0 ? 1 : -1);
      });

      // Moving head beams
      heads.forEach((h, i) => {
        const s = (i - 2.5) / 2.5;
        const tx = Math.sin(t * 0.6 + h.phase) * 3.8 * (1 - 0.35 * Math.abs(s));
        const ty = 0.25 + (cur.playing ? midE * 1.4 : 0.1);
        const tz = -1.2 + Math.cos(t * 0.8 + h.phase) * 0.7;
        h.aim.lookAt(tx, ty, tz + 2.2);
        h.hazeMat.uniforms.uTime!.value = t;
        h.hazeMat.uniforms.uStrength!.value = cur.motion === 'reduced' ? 0.12 : 0.06 + bassE * 0.38 + boost * 0.15;
      });

      // Booth VU bars
      vuBars.forEach((v) => {
        const active = cur.playing && cur.laneActivity[v.lane];
        const target = active ? 0.35 + midE * 0.8 : 0.12;
        v.bar.scale.y += (target - v.bar.scale.y) * Math.min(1, dt * 12);
        v.mat.opacity = 0.2 + v.bar.scale.y * 0.5;
      });

      // Kick floor rings
      floorRings.forEach((r) => {
        if (r.life > 0) {
          r.life = Math.max(0, r.life - dt * 0.85);
          const k = 1 - r.life;
          r.mesh.scale.setScalar(0.6 + k * 4.2);
          r.mat.opacity = r.life * 0.42;
        } else {
          r.mat.opacity = 0;
        }
      });

      // Update VRM dancer or silhouette bob
      if (mixer && currentVrm) {
        if (cur.bar !== currentMotionBar && cur.bar % 4 === 1) {
          currentMotionBar = cur.bar;
          const band = !cur.playing ? 0 : bassE > 0.55 ? 3 : midE > 0.3 ? 2 : 1;
          const pool = POOLS[band] ?? POOLS[1]!;
          const pick = pool[Math.floor((cur.bar / 4) % pool.length)] ?? 'bounce';
          playMotion(pick, 0.55);
        }
        mixer.update(dt);
        currentVrm.update(dt);
      } else {
        silhouette.position.y = cur.playing ? Math.abs(Math.sin(t * (cur.bpm / 60) * Math.PI)) * 0.06 : 0;
      }

      // Camera director
      if (cur.motion === 'reduced') {
        camera.position.set(0, 2.0, 0.35);
        camera.lookAt(0, 1.98, DJ_Z);
      } else {
        const barSec = (60 / Math.max(60, cur.bpm)) * 4;
        const secChanged = cur.sectionName !== camSection;
        if (secChanged) camSection = cur.sectionName;
        camTimer += dt;
        if (secChanged || camTimer >= camShot.bars * barSec) {
          camShot = SHOTS[shotIdx++ % SHOTS.length] ?? SHOTS[0]!;
          camTimer = 0;
          camCut = secChanged || camShot.kind === 'fixed';
        }
        const prog = Math.min(1, camTimer / Math.max(0.01, camShot.bars * barSec));
        const easeProg = prog * prog * (3 - 2 * prog);
        const targetPos = new THREE.Vector3(0, 2, 0.35);
        const targetLook = new THREE.Vector3(0, 1.98, DJ_Z);

        if (camShot.kind === 'orbit') {
          const a = (camShot.phase ?? 0) + Math.sin(t * (camShot.speed ?? 0.1)) * (camShot.arc ?? 0.8);
          targetPos.set(
            Math.sin(a) * (camShot.r ?? 6),
            (camShot.h ?? 3.8) + Math.sin(t * 0.6) * 0.12,
            Math.cos(a) * (camShot.r ?? 6) + (camShot.cz ?? 0.8),
          );
        } else if (camShot.kind === 'crane') {
          targetPos.set(
            camShot.x ?? 0.2,
            (camShot.y0 ?? 1.4) + ((camShot.y1 ?? 4.6) - (camShot.y0 ?? 1.4)) * easeProg,
            (camShot.z0 ?? 1) + ((camShot.z1 ?? -0.2) - (camShot.z0 ?? 1)) * easeProg,
          );
        } else if (camShot.kind === 'sweep') {
          targetPos.set(
            (camShot.x0 ?? -2.4) + ((camShot.x1 ?? 2.4) - (camShot.x0 ?? -2.4)) * Math.sin(prog * Math.PI),
            camShot.y ?? 1.9,
            camShot.z ?? 0.4,
          );
        } else if (camShot.pos) {
          targetPos.set(camShot.pos[0], camShot.pos[1], camShot.pos[2]);
        }

        if (camCut) {
          camPos.copy(targetPos);
          camLook.copy(targetLook);
          camFov = camShot.fov;
          camCut = false;
        } else {
          camPos.lerp(targetPos, Math.min(1, dt * 2.0));
          camLook.lerp(targetLook, Math.min(1, dt * 2.0));
          camFov += (camShot.fov - camFov) * Math.min(1, dt * 1.6);
        }

        const shakeAmp = cur.playing ? 0.03 * Math.min(1.5, bassE * 1.2) : 0;
        camera.position.set(
          camPos.x + Math.sin(t * 19.3) * shakeAmp,
          camPos.y + Math.sin(t * 15.1) * shakeAmp * 0.6,
          camPos.z,
        );
        camera.lookAt(camLook);
        if (Math.abs(camera.fov - camFov) > 0.01) {
          camera.fov = camFov;
          camera.updateProjectionMatrix();
        }
      }

      bloom.strength = 0.26 + boost * 0.45;
      grade.uniforms.uTime!.value = t;
      grade.uniforms.uBoost!.value = boost;
      grade.uniforms.uGlitch!.value = boost * 0.4;
      composer.render();
    };

    raf = window.requestAnimationFrame(frame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      ro?.disconnect();
      mixer?.stopAllAction();
      radialTex.dispose();
      ledTex.dispose();
      composer.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#06070a] font-mono text-[10px] text-zinc-400">
        {webglError}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <canvas ref={canvasRef} className="block h-full w-full" aria-label="3D club stage" />
      <div className="pointer-events-auto absolute right-11 top-2.5 flex items-center gap-1">
        {AVATARS.map((av) => (
          <button
            key={av.id}
            type="button"
            onClick={() => {
              setAvatarId(av.id);
              triggerAvatarChangeRef.current?.(av.id);
            }}
            aria-pressed={avatarId === av.id}
            className="rounded border px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] backdrop-blur"
            style={{
              borderColor: avatarId === av.id ? `${props.accent}88` : 'rgba(255,255,255,0.12)',
              background: avatarId === av.id ? `${props.accent}22` : 'rgba(0,0,0,0.55)',
              color: avatarId === av.id ? '#ffffff' : '#a1a1aa',
            }}
          >
            {av.label}
          </button>
        ))}
        <span className="hidden rounded border border-white/10 bg-black/55 px-1.5 py-0.5 font-mono text-[6px] uppercase tracking-[0.08em] text-zinc-400 sm:inline">
          {avatarStatus}
        </span>
      </div>
    </div>
  );
}
