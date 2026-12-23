import { useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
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
import { avatarLibrary, type CustomAvatarRecord } from '../stage/avatarLibrary';
import {
  kelvinToRgb,
  strobeLevel,
  type StageDirection,
  type StageShot,
} from '../stage/stageDirector';

export interface StageReaction {
  kind: 'combo' | 'miss';
  tier: number;
  at: number;
}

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
  /** v3.3 — the section-driven shot, light and dance decision. */
  direction: StageDirection;
  /** v3.3 — last play-along judgement, for the VRM reaction. */
  reaction?: StageReaction | null;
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

/**
 * The LED wall and the booth VU bars carry the channel band, so a lane hue means
 * the same thing on the stage as it does in the track mixer.
 */
const LANE_HUES = ['#e0b13a', '#8b7cf6', '#3fc4b0', '#5aa9f0'] as const;

const MOTIONS = {
  idle: { src: '/stage-assets/vrma/idle.vrma', energy: 0 },
  bounce: { src: '/stage-assets/vrma/bounce.vrma', energy: 1 },
  dance: { src: '/stage-assets/vrma/dance.vrma', energy: 2 },
  spin: { src: '/stage-assets/vrma/spin.vrma', energy: 3 },
} as const;

const GESTURES = {
  peace: '/stage-assets/vrma/peace.vrma',
  clap: '/stage-assets/vrma/clap.vrma',
  show: '/stage-assets/vrma/show.vrma',
  wow: '/stage-assets/vrma/wow.vrma',
  wave: '/stage-assets/vrma/wave.vrma',
  think: '/stage-assets/vrma/think.vrma',
} as const;

type MotionKey = keyof typeof MOTIONS;
type GestureKey = keyof typeof GESTURES;

const DANCE_POOLS: Record<1 | 2 | 3, readonly string[]> = {
  1: ['bounce', 'bounceM', 'dance'],
  2: ['dance', 'danceM', 'bounce', 'bounceM'],
  3: ['dance', 'danceM', 'spin', 'spinM'],
};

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

/** Shift root hip XZ mean to origin so mocap offsets don't drift the DJ off-center. */
function centreRoot(
  clip: THREE.AnimationClip,
  nodeOf: { bone: Map<string, VRMHumanBoneName>; node: Map<VRMHumanBoneName, string> },
): THREE.AnimationClip {
  const hipsNode = nodeOf.node.get('hips');
  if (!hipsNode) return clip;
  const track = clip.tracks.find((t) => t.name === `${hipsNode}.position`);
  if (!track || track.times.length === 0) return clip;
  const stride = track.values.length / track.times.length;
  if (stride !== 3) return clip;

  const n = track.times.length;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < n; i += 1) {
    sx += track.values[i * 3] ?? 0;
    sz += track.values[i * 3 + 2] ?? 0;
  }
  const mx = sx / n;
  const mz = sz / n;
  for (let i = 0; i < n; i += 1) {
    track.values[i * 3] = (track.values[i * 3] ?? 0) - mx;
    track.values[i * 3 + 2] = (track.values[i * 3 + 2] ?? 0) - mz;
  }
  return clip;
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

function resolveExpressionNames(vrm: VRM): {
  happy: string | null;
  surprised: string | null;
  relaxed: string | null;
  blink: string | null;
} {
  const manager = vrm.expressionManager;
  const names = (manager?.expressions ?? []).map((e) => e.expressionName);
  const find = (...candidates: string[]): string | null => {
    for (const c of candidates) {
      const exact = names.find((n) => n === c) ?? names.find((n) => n.toLowerCase() === c.toLowerCase());
      if (exact) return exact;
    }
    return null;
  };
  return {
    happy: find('happy', 'joy', 'fun'),
    surprised: find('surprised', 'Surprised'),
    relaxed: find('relaxed', 'fun'),
    blink: find('blink', 'blinkLeft'),
  };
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

/** The four directed shots, mapped onto the camera moves this stage can do. */
const SHOT_FOR_STAGE: Record<StageShot, ShotSpec> = {
  hero: SHOTS[0]!,
  booth: SHOTS[2]!,
  crowdOrbit: SHOTS[3]!,
  dropWide: SHOTS[5]!,
};

function snapLoopBars(clipDuration: number, bpm: number, stepsPerBar: number): { loopBars: number; timeScale: number } {
  const beatsPerBar = Math.max(1, stepsPerBar / 4);
  const barSec = (beatsPerBar * 60) / Math.max(60, bpm);
  let bestBars = 1;
  for (const candidate of [2, 4, 8, 16]) {
    if (
      Math.abs(Math.log(clipDuration / (candidate * barSec))) <
      Math.abs(Math.log(clipDuration / (bestBars * barSec)))
    ) {
      bestBars = candidate;
    }
  }
  return {
    loopBars: bestBars,
    timeScale: clipDuration / (bestBars * barSec),
  };
}

/**
 * Three.js 3D Club Stage & VRM Avatar DJ (adapted from Sudo Sequencer `stage.js`,
 * `fx.js`, and `vrm.js`). Syncs VRM dance loops to BPM/bars when playing and
 * returns smoothly to the relaxed idle hand-swing animation when paused/stopped.
 */
export default function ClubStage3D(props: ClubStage3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [avatarId, setAvatarId] = useState<string>('sudo');
  const [avatarStatus, setAvatarStatus] = useState<string>('Loading 3D DJ...');
  const [customRecords, setCustomRecords] = useState<CustomAvatarRecord[]>([]);
  const [pendingAvatarId, setPendingAvatarId] = useState<string | null>(null);
  const [avatarNote, setAvatarNote] = useState<string | null>(null);
  /** Drawn meshes of the loaded VRM, 0 while the silhouette stands in. */
  const [vrmMeshes, setVrmMeshes] = useState(0);
  /** On-stage height of the loaded VRM, in metres. */
  const [vrmHeight, setVrmHeight] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const avatarOptionsRef = useRef<AvatarOption[]>([...AVATARS]);
  const noteTimerRef = useRef<number | null>(null);

  // A short note about the last upload; it must not mask the loader status.
  const showAvatarNote = (text: string) => {
    setAvatarNote(text);
    if (noteTimerRef.current !== null) window.clearTimeout(noteTimerRef.current);
    noteTimerRef.current = window.setTimeout(() => setAvatarNote(null), 4000);
  };
  const [motionBadge, setMotionBadge] = useState<string>(props.playing ? 'DANCE' : 'IDLE');
  const [webglError, setWebglError] = useState<string | null>(null);

  const liveRef = useRef(props);
  liveRef.current = props;
  const avatarIdRef = useRef(avatarId);
  avatarIdRef.current = avatarId;

  const triggerAvatarChangeRef = useRef<((id: string) => void) | null>(null);
  const triggerEmoteRef = useRef<((name?: GestureKey) => void) | null>(null);

  // Load the stored custom avatars once, then hand each one a blob URL.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const summaries = await avatarLibrary.list();
      const records: CustomAvatarRecord[] = [];
      for (const summary of summaries) {
        const record = await avatarLibrary.get(summary.id);
        if (record) records.push(record);
      }
      if (!cancelled) setCustomRecords(records);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const urls = customRecords.map((record) =>
      URL.createObjectURL(new Blob([record.bytes], { type: 'model/gltf-binary' })),
    );
    avatarOptionsRef.current = [
      ...AVATARS,
      ...customRecords.map((record, index) => ({
        id: record.id,
        label: record.label,
        url: urls[index]!,
      })),
    ];
    // Uploads can be large; do not leak a blob URL per library reload.
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [customRecords]);

  useEffect(
    () => () => {
      if (noteTimerRef.current !== null) window.clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    },
    [],
  );

  // A freshly added avatar loads as soon as its blob URL exists.
  useEffect(() => {
    if (!pendingAvatarId) return;
    if (!avatarOptionsRef.current.some((entry) => entry.id === pendingAvatarId)) return;
    setAvatarId(pendingAvatarId);
    triggerAvatarChangeRef.current?.(pendingAvatarId);
    setPendingAvatarId(null);
  }, [pendingAvatarId, customRecords]);

  const addAvatarFile = async (file: File) => {
    showAvatarNote(`Checking ${file.name}…`);
    try {
      const record = await avatarLibrary.add(file.name, await file.arrayBuffer());
      setCustomRecords((previous) => [
        ...previous.filter((entry) => entry.id !== record.id),
        record,
      ]);
      setPendingAvatarId(record.id);
      showAvatarNote(`${record.label} saved`);
    } catch (error) {
      showAvatarNote(error instanceof Error ? error.message : 'That avatar could not be loaded.');
    }
  };

  const removeAvatar = async (id: string) => {
    await avatarLibrary.remove(id);
    setCustomRecords((previous) => previous.filter((entry) => entry.id !== id));
    if (avatarId === id) {
      setAvatarId(AVATARS[0]!.id);
      triggerAvatarChangeRef.current?.(AVATARS[0]!.id);
    }
  };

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

    const cornerTubes: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>[] = [];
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
      cornerTubes.push(tube);
    });

    // Stage lights
    const ambient = new THREE.AmbientLight(0x2a3a55, 0.9);
    scene.add(ambient);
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
    const platterLabels: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>[] = [];
    const DECK_Y = RISER_Y + 0.62;
    [-0.95, 0.95].forEach((x) => {
      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.33, 0.33, 0.04, 32),
        std(0x1b2434, { roughness: 0.35, metalness: 0.85 }),
      );
      dish.position.set(x, DECK_Y + 0.02, BOOTH_Z);
      const labelMat = new THREE.MeshStandardMaterial({
        color: 0xc9c4e8,
        emissive: new THREE.Color(liveRef.current.accent),
        emissiveIntensity: 0.25,
      });
      const label = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 0.045, 20),
        labelMat,
      );
      label.position.copy(dish.position);
      scene.add(dish, label);
      platters.push(dish, label);
      platterLabels.push(label);
    });

    const vuBars: Array<{ bar: THREE.Mesh; mat: THREE.MeshBasicMaterial; lane: 'drums' | 'bass808' | 'hook' | 'pad' }> = [];
    const vuGeo = new THREE.PlaneGeometry(0.2, 0.42);
    vuGeo.translate(0, 0.25, 0);
    const laneOrder: Array<'drums' | 'bass808' | 'hook' | 'pad'> = ['drums', 'bass808', 'hook', 'pad'];
    for (let i = 0; i < 12; i += 1) {
      const idx = i % 4;
      const mat = glowMat(LANE_HUES[idx]!, 0.55);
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
    let headRawBone: THREE.Object3D | null = null;
    let exprNames = { happy: null as string | null, surprised: null as string | null, relaxed: null as string | null, blink: null as string | null };
    const gazeTarget = new THREE.Object3D();
    gazeTarget.position.set(0, 1.55, 1.8);
    djGroup.add(gazeTarget);

    const actionCache = new Map<string, { clip: THREE.AnimationClip; action: THREE.AnimationAction; isDance: boolean }>();
    const gestureCache = new Map<GestureKey, { clip: THREE.AnimationClip; action: THREE.AnimationAction }>();
    let activeMotionName: string | null = null;
    let activeLoopBars = 4;
    let activeTimeScale = 1;
    let startBar = 0;
    let lastDanceSwitchBar = -1;
    let lastResyncBar = -1;
    let lastSectionName = '';
    let wasPlaying = false;
    let lastAppliedBpm = 0;
    let lastAppliedSteps = 0;
    const recentMoves: string[] = [];

    let activeGesture: {
      name: GestureKey;
      action: THREE.AnimationAction;
      base: THREE.AnimationAction | null;
      w: number;
      t: number;
      done: boolean;
    } | null = null;
    let turnAngle = 0;

    const faceState = {
      happy: 0,
      surprised: 0,
      relaxed: 0,
      blink: 0,
      nextBlink: 1.5,
    };

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

    const applyClipTempo = (name: string, bpm: number, stepsPerBar: number) => {
      const entry = actionCache.get(name);
      if (!entry) return;
      if (!entry.isDance) {
        activeLoopBars = 1;
        activeTimeScale = 1;
        entry.action.setEffectiveTimeScale(1);
        return;
      }
      const { loopBars, timeScale } = snapLoopBars(entry.clip.duration, bpm, stepsPerBar);
      activeLoopBars = loopBars;
      activeTimeScale = timeScale;
      entry.action.setEffectiveTimeScale(timeScale);
      lastAppliedBpm = bpm;
      lastAppliedSteps = stepsPerBar;
    };

    const playMotion = (name: string, fade = 0.45, barNow = 1) => {
      const entry = actionCache.get(name);
      if (!entry || !mixer) return;
      if (activeMotionName === name) return;

      const prev = activeMotionName ? actionCache.get(activeMotionName) : null;
      entry.action.reset();
      entry.action.enabled = true;
      entry.action.setLoop(THREE.LoopRepeat, Infinity);
      entry.action.setEffectiveWeight(activeGesture ? 1 - activeGesture.w : 1);
      entry.action.play();
      if (prev && prev.action !== entry.action) {
        prev.action.crossFadeTo(entry.action, fade, false);
      }
      activeMotionName = name;
      startBar = Math.max(0, barNow - 1);
      const cur = liveRef.current;
      applyClipTempo(name, cur.bpm, cur.stepsPerBar);

      if (entry.isDance) {
        const cleanLabel = name.replace(/M$/, '').toUpperCase();
        setMotionBadge(`${cleanLabel} · ${cur.bpm} BPM`);
      } else {
        setMotionBadge('IDLE · HAND SWAY');
      }
    };

    const resyncDancePhase = (barNow: number, stepNow: number, bpm: number, stepsPerBar: number) => {
      if (!activeMotionName) return;
      const entry = actionCache.get(activeMotionName);
      if (!entry || !entry.isDance || activeGesture) return;

      const beatsPerBar = Math.max(1, stepsPerBar / 4);
      const barSec = (beatsPerBar * 60) / Math.max(60, bpm);
      const barOffset = (((Math.max(0, barNow - 1) - startBar) % activeLoopBars) + activeLoopBars) % activeLoopBars;
      const stepFrac = Math.max(0, stepNow) / Math.max(1, stepsPerBar);
      const targetTime = (barOffset + stepFrac) * barSec * activeTimeScale;
      const diff = Math.abs(entry.action.time - targetTime);
      if (diff > 0.18 && diff < entry.clip.duration - 0.18) {
        entry.action.time = targetTime;
      }
    };

    const playGesture = (gestureName: GestureKey) => {
      const entry = gestureCache.get(gestureName);
      if (!entry || activeGesture || !mixer) return;
      const base = activeMotionName ? actionCache.get(activeMotionName)?.action ?? null : null;
      entry.action.reset();
      entry.action.enabled = true;
      entry.action.setLoop(THREE.LoopOnce, 1);
      entry.action.clampWhenFinished = true;
      entry.action.setEffectiveTimeScale(1.25);
      entry.action.setEffectiveWeight(0);
      entry.action.play();
      activeGesture = {
        name: gestureName,
        action: entry.action,
        base,
        w: 0,
        t: 0,
        done: false,
      };
    };

    const pickDanceMove = (energyBand: 1 | 2 | 3): string => {
      const pool = DANCE_POOLS[energyBand];
      const available = pool.filter((m) => actionCache.has(m));
      const candidates = available.length > 0 ? available : ['dance', 'bounce'].filter((m) => actionCache.has(m));
      if (candidates.length === 0) return 'idle';
      const fresh = candidates.filter((m) => m !== activeMotionName && !recentMoves.includes(m));
      const choices = fresh.length > 0 ? fresh : candidates.filter((m) => m !== activeMotionName);
      const chosen = (choices.length > 0 ? choices : candidates)[0]!;
      recentMoves.push(chosen);
      if (recentMoves.length > 4) recentMoves.shift();
      return chosen;
    };

    const loadAvatar = async (id: string) => {
      const chosen = avatarOptionsRef.current.find((a) => a.id === id) ?? AVATARS[0]!;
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

        vrm.scene.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(vrm.scene);
        const height = Math.max(0.1, box.max.y - box.min.y);
        const scale = 1.72 / height;

        if (vrmWrapper) {
          djGroup.remove(vrmWrapper);
          mixer?.stopAllAction();
          if (currentVrm) VRMUtils.deepDispose(currentVrm.scene);
        }
        silhouette.visible = false;

        const wrap = new THREE.Group();
        wrap.scale.setScalar(scale);
        wrap.position.y = -box.min.y * scale;
        wrap.add(vrm.scene);
        djGroup.add(wrap);

        // Measure the model as the stage now holds it, not as the file declares it.
        wrap.updateWorldMatrix(true, true);
        const staged = new THREE.Box3().setFromObject(wrap);
        setVrmHeight(Number((staged.max.y - staged.min.y).toFixed(2)));

        currentVrm = vrm;
        vrmWrapper = wrap;
        let drawn = 0;
        vrm.scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) drawn += 1;
        });
        setVrmMeshes(drawn);
        headRawBone = vrm.humanoid?.getRawBoneNode('head') ?? null;
        exprNames = resolveExpressionNames(vrm);
        if (vrm.lookAt) vrm.lookAt.target = gazeTarget;

        const nextMixer = new THREE.AnimationMixer(vrm.scene);
        nextMixer.addEventListener('finished', (event: { action: THREE.AnimationAction }) => {
          if (activeGesture && event.action === activeGesture.action) {
            activeGesture.done = true;
          }
        });
        mixer = nextMixer;
        actionCache.clear();
        gestureCache.clear();
        activeMotionName = null;
        activeGesture = null;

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

        // Load core motion loops (idle + dance clips + sagittal mirrors for dances)
        await Promise.all(
          (Object.keys(MOTIONS) as MotionKey[]).map(async (key) => {
            try {
              const animGltf = await loader.loadAsync(MOTIONS[key].src);
              if (disposed || mixer !== nextMixer) return;
              const vrmAnims = (animGltf.userData.vrmAnimations ?? []) as VRMAnimation[];
              const anim = vrmAnims[0];
              if (!anim) return;
              const baseClip = centreRoot(createVRMAnimationClip(anim, vrm), nodeOf);
              const isDance = key !== 'idle';
              actionCache.set(key, { clip: baseClip, action: nextMixer.clipAction(baseClip), isDance });
              if (isDance) {
                const mirrored = mirrorClip(baseClip, nodeOf);
                actionCache.set(`${key}M`, {
                  clip: mirrored,
                  action: nextMixer.clipAction(mirrored),
                  isDance: true,
                });
              }
            } catch {
              // Individual motion file missing — skip cleanly
            }
          }),
        );

        // Preload one-shot gestures asynchronously
        void Promise.all(
          (Object.keys(GESTURES) as GestureKey[]).map(async (gKey) => {
            try {
              const animGltf = await loader.loadAsync(GESTURES[gKey]);
              if (disposed || mixer !== nextMixer) return;
              const vrmAnims = (animGltf.userData.vrmAnimations ?? []) as VRMAnimation[];
              const anim = vrmAnims[0];
              if (!anim) return;
              const clip = centreRoot(createVRMAnimationClip(anim, vrm), nodeOf);
              gestureCache.set(gKey, { clip, action: nextMixer.clipAction(clip) });
            } catch {
              // Skip missing gesture clip
            }
          }),
        );

        const cur = liveRef.current;
        wasPlaying = cur.playing;
        if (cur.playing) {
          const initialDance = pickDanceMove(2);
          playMotion(initialDance, 0.25, cur.bar);
          resyncDancePhase(cur.bar, cur.step, cur.bpm, cur.stepsPerBar);
        } else {
          playMotion('idle', 0.25, 1);
        }
        setAvatarStatus(`${chosen.label} · VRM ready`);
      } catch {
        if (!disposed) {
          silhouette.visible = true;
          setVrmMeshes(0);
          setVrmHeight(0);
          setAvatarStatus('Silhouette DJ (VRM offline)');
        }
      }
    };

    triggerAvatarChangeRef.current = (nextId: string) => {
      void loadAvatar(nextId);
    };
    triggerEmoteRef.current = (name?: GestureKey) => {
      const pool: GestureKey[] = ['peace', 'clap', 'show', 'wave', 'wow'];
      const available = pool.filter((g) => gestureCache.has(g));
      const chosen = name && gestureCache.has(name) ? name : available[Math.floor(Math.random() * available.length)];
      if (chosen) playGesture(chosen);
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
      const keys: Array<'drums' | 'bass808' | 'hook' | 'pad'> = ['drums', 'bass808', 'hook', 'pad'];

      keys.forEach((k, r) => {
        for (let c = 0; c < cols; c += 1) {
          const isCur = c === stepVal;
          const active = isCur && lanes[k];
          ledCtx.globalAlpha = active ? 1 : isCur ? 0.25 : 0.08;
          ledCtx.fillStyle = active || isCur ? LANE_HUES[r]! : '#232a44';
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

      const bands = [bassE, (bassE + midE) * 0.5, midE, highE];
      const by = H - 46;
      bands.forEach((val, i) => {
        const bw = width / 4 - 8;
        const bx = x0 + i * (width / 4);
        const h = Math.max(4, Math.min(1, val * 1.4) * 34);
        ledCtx.globalAlpha = 0.22;
        ledCtx.fillStyle = LANE_HUES[i]!;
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
    let lastRenderAt = 0;
    let isVisible = true;
    let spin = 0;
    let lastStep = -1;
    let prevAccent = liveRef.current.accent;
    let prevAccentAlt = liveRef.current.accentAlt;
    let camShot = SHOTS[0]!;
    let camStage: StageShot | null = null;
    let camTimer = 0;
    let camCut = true;
    let lastReactionAt = 0;
    const camPos = new THREE.Vector3(0, 2, 0.35);
    const camLook = new THREE.Vector3(0, 1.98, DJ_Z);
    // Reused every frame; the camera loop must not allocate.
    const targetPos = new THREE.Vector3(0, 2, 0.35);
    const targetLook = new THREE.Vector3(0, 1.98, DJ_Z);
    let camFov = 44;

    const headEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const headQuat = new THREE.Quaternion();
    const camLocalVec = new THREE.Vector3();

    const easeVal = (curVal: number, target: number, dt: number, rate: number) =>
      curVal + (target - curVal) * Math.min(1, dt * rate);

    const scheduleFrame = () => {
      if (disposed || raf !== 0) return;
      if ((typeof document !== 'undefined' && document.hidden) || !isVisible) return;
      raf = window.requestAnimationFrame(frame);
    };

    const frame = () => {
      raf = 0;
      if (disposed) return;
      if ((typeof document !== 'undefined' && document.hidden) || !isVisible) return;

      const now = performance.now();
      const cur = liveRef.current;

      if (!cur.playing && cur.motion === 'reduced' && now - lastRenderAt < 80) {
        scheduleFrame();
        return;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      lastRenderAt = now;
      const t = now / 1000;

      if (cur.accent !== prevAccent || cur.accentAlt !== prevAccentAlt) {
        prevAccent = cur.accent;
        prevAccentAlt = cur.accentAlt;
        rimLight.color.set(cur.accent);
        (wallGlow.material as THREE.MeshBasicMaterial).color.set(cur.accent);
        for (const tube of cornerTubes) tube.material.color.set(cur.accentAlt);
        for (const label of platterLabels) label.material.emissive.set(cur.accent);
        for (const ring of floorRings) ring.mat.color.set(cur.accent);
        heads.forEach((h, idx) => {
          const col = idx % 2 === 0 ? cur.accent : cur.accentAlt;
          h.baseColor.set(col);
          (h.hazeMat.uniforms.uColor!.value as THREE.Color).set(col);
        });
      }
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
      spin += dt * ((cur.playing ? 3.49 : 0.18) + bassE * 7);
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
        h.hazeMat.uniforms.uStrength!.value =
          cur.motion === 'reduced' ? 0.1 : cur.playing ? 0.06 + bassE * 0.38 + boost * 0.15 : 0.04;
      });

      // Booth VU bars
      vuBars.forEach((v) => {
        const active = cur.playing && cur.laneActivity[v.lane];
        const target = active ? 0.35 + midE * 0.8 : 0.08;
        v.bar.scale.y += (target - v.bar.scale.y) * Math.min(1, dt * 12);
        v.mat.opacity = 0.18 + v.bar.scale.y * 0.52;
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

      // ---- VRM Character Sync (Dance on Play, Idle Hand-Sway when Stopped) ----
      if (mixer && currentVrm) {
        // v3.3 — the director owns the dance intensity, not a name test.
        const isDrop = cur.direction.cue === 'drop';
        const isQuiet = cur.direction.cue === 'none' && cur.direction.energy < 0.3;
        const energyBand: 1 | 2 | 3 = cur.direction.danceIntensity;

        // 1. Immediate transition when Play / Stop toggles
        if (cur.playing !== wasPlaying) {
          wasPlaying = cur.playing;
          if (cur.playing) {
            const firstMove = pickDanceMove(energyBand);
            playMotion(firstMove, 0.35, cur.bar);
            resyncDancePhase(cur.bar, cur.step, cur.bpm, cur.stepsPerBar);
            lastDanceSwitchBar = cur.bar;
            lastSectionName = cur.sectionName;
          } else {
            // Stop any active one-shot emote and smoothly return to idle hand-sway
            if (activeGesture) {
              activeGesture.done = true;
            }
            playMotion('idle', 0.45, 1);
            lastDanceSwitchBar = -1;
            lastResyncBar = -1;
          }
        }

        // 2. While playing: keep BPM tempo locked, sync downbeats, and rotate dances on 4-bar/section lines
        if (cur.playing) {
          if (activeMotionName === 'idle' || !activeMotionName) {
            playMotion(pickDanceMove(energyBand), 0.35, cur.bar);
          }

          if (cur.bpm !== lastAppliedBpm || cur.stepsPerBar !== lastAppliedSteps) {
            if (activeMotionName) {
              applyClipTempo(activeMotionName, cur.bpm, cur.stepsPerBar);
              if (activeMotionName !== 'idle') {
                const cleanLabel = activeMotionName.replace(/M$/, '').toUpperCase();
                setMotionBadge(`${cleanLabel} · ${cur.bpm} BPM`);
              }
            }
          }

          const secChanged = cur.sectionName !== lastSectionName;
          if (secChanged) lastSectionName = cur.sectionName;

          const barChanged = cur.bar !== lastResyncBar;
          if (barChanged) {
            lastResyncBar = cur.bar;
            resyncDancePhase(cur.bar, cur.step, cur.bpm, cur.stepsPerBar);
          }

          const barsHeld = cur.bar - lastDanceSwitchBar;
          if ((secChanged || (barChanged && cur.bar % 4 === 1 && barsHeld >= 4)) && !activeGesture) {
            const nextMove = pickDanceMove(energyBand);
            const fadeSec = Math.min(0.9, Math.max(0.35, (2 * 60) / Math.max(60, cur.bpm)));
            playMotion(nextMove, fadeSec, cur.bar);
            lastDanceSwitchBar = cur.bar;

            if (secChanged && isDrop && gestureCache.has('show')) {
              playGesture('show');
            } else if (secChanged && isQuiet && gestureCache.has('clap')) {
              playGesture('clap');
            }
          }
        } else if (activeMotionName !== 'idle' && actionCache.has('idle')) {
          playMotion('idle', 0.45, 1);
        }

        // 3. Blend one-shot gestures smoothly over the underlying dance/idle
        if (activeGesture) {
          activeGesture.t += dt;
          if (activeGesture.t >= 2.2) activeGesture.done = true;
          activeGesture.w = activeGesture.done
            ? Math.max(0, activeGesture.w - dt / 0.4)
            : Math.min(1, activeGesture.w + dt / 0.22);
          activeGesture.action.setEffectiveWeight(activeGesture.w);
          if (activeGesture.base) {
            activeGesture.base.setEffectiveWeight(1 - activeGesture.w);
          }
          if (activeGesture.done && activeGesture.w <= 0) {
            activeGesture.action.stop();
            activeGesture = null;
          }
        }

        // Turn DJ smoothly toward camera during emotes, back to decks otherwise
        let targetTurn = 0;
        if (activeGesture && djGroup.parent) {
          camLocalVec.copy(camera.position);
          djGroup.parent.worldToLocal(camLocalVec);
          const yaw = Math.atan2(camLocalVec.x - djGroup.position.x, camLocalVec.z - djGroup.position.z);
          targetTurn = Math.max(-1.1, Math.min(1.1, yaw)) * activeGesture.w;
        }
        turnAngle = easeVal(turnAngle, targetTurn, dt, 7);
        djGroup.rotation.y = turnAngle;

        // Play-along reactions: a combo throws a gesture, a miss looks puzzled.
        if (cur.reaction && cur.reaction.at !== lastReactionAt) {
          lastReactionAt = cur.reaction.at;
          if (cur.playing) {
            playGesture(
              cur.reaction.kind === 'combo'
                ? cur.reaction.tier >= 2
                  ? 'show'
                  : 'clap'
                : 'wow',
            );
          }
        }

        // Advance AnimationMixer
        mixer.update(dt);

        // Facial expressions & natural blinking
        const em = currentVrm.expressionManager;
        if (em) {
          faceState.happy = easeVal(faceState.happy, cur.playing ? (isDrop ? 0.45 : cur.kickNow ? 0.25 : 0.1) : 0, dt, 6);
          faceState.surprised = easeVal(faceState.surprised, cur.playing && cur.noteNow ? 0.35 : 0, dt, 8);
          faceState.relaxed = easeVal(faceState.relaxed, cur.playing ? 0.15 : 0.28, dt, 3);
          faceState.nextBlink -= dt;
          if (faceState.nextBlink <= 0) {
            faceState.blink = 1;
            faceState.nextBlink = (cur.playing ? 2.0 : 3.4) + Math.random() * 2.2;
          }
          faceState.blink = Math.max(0, faceState.blink - dt * 7);

          if (exprNames.happy) em.setValue(exprNames.happy, faceState.happy);
          if (exprNames.surprised) em.setValue(exprNames.surprised, faceState.surprised);
          if (exprNames.relaxed) em.setValue(exprNames.relaxed, faceState.relaxed);
          if (exprNames.blink) em.setValue(exprNames.blink, faceState.blink);
        }

        // Gaze: subtle glance toward decks when playing vs relaxed scan when idle
        gazeTarget.position.x = easeVal(gazeTarget.position.x, cur.playing ? 0 : Math.sin(t * 0.45) * 0.35, dt, 2.5);
        gazeTarget.position.y = easeVal(gazeTarget.position.y, cur.playing ? 1.35 : 1.55, dt, 3);
        gazeTarget.position.z = easeVal(gazeTarget.position.z, cur.playing ? 1.6 : 2.1, dt, 3);

        currentVrm.update(dt);

        // Additive subtle beat-locked head nod when playing
        if (headRawBone && cur.playing) {
          const nod = (cur.kickNow ? 0.06 : bassE * 0.045) * (cur.motion === 'reduced' ? 0.2 : 1);
          headEuler.set(nod, Math.sin(t * 0.9) * 0.03, Math.sin(t * 1.7) * 0.02, 'YXZ');
          headQuat.setFromEuler(headEuler);
          headRawBone.quaternion.multiply(headQuat);
        }
      } else {
        // Fallback silhouette animation synced to playback/idle
        if (cur.playing !== wasPlaying) {
          wasPlaying = cur.playing;
          setMotionBadge(cur.playing ? `DANCE · ${cur.bpm} BPM` : 'IDLE');
        }
        if (cur.playing) {
          const beatPhase = t * (cur.bpm / 60) * Math.PI;
          silhouette.position.y = Math.abs(Math.sin(beatPhase)) * 0.065;
          silhouette.rotation.z = Math.sin(beatPhase * 0.5) * 0.035;
        } else {
          silhouette.position.y = Math.sin(t * 1.4) * 0.01;
          silhouette.rotation.z = Math.sin(t * 0.8) * 0.015;
        }
      }

      // Camera director — the section direction cuts the shots.
      if (cur.motion === 'reduced') {
        camera.position.set(0, 2.0, 0.35);
        camera.lookAt(0, 1.98, DJ_Z);
      } else {
        const barSec = (60 / Math.max(60, cur.bpm)) * 4;
        if (camStage !== cur.direction.shot) {
          camStage = cur.direction.shot;
          camShot = SHOT_FOR_STAGE[cur.direction.shot] ?? SHOTS[0]!;
          camTimer = 0;
          camCut = cur.direction.cue === 'drop' || cur.direction.cue === 'impact';
        }
        camTimer += dt;
        const cycle = Math.max(0.01, camShot.bars * barSec);
        const prog = (camTimer % cycle) / cycle;
        const easeProg = prog * prog * (3 - 2 * prog);
        targetPos.set(0, 2, 0.35);
        targetLook.set(0, 1.98, DJ_Z);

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

      // Directed stage light: colour temperature, energy and strobe.
      const warmth = kelvinToRgb(cur.direction.temperatureK);
      keyLight.color.setRGB(warmth.r, warmth.g * 0.99, warmth.b * 0.94);
      ambient.intensity = 0.5 + cur.direction.energy * 0.9;
      const flash =
        cur.playing && cur.motion !== 'reduced'
          ? strobeLevel(t, cur.direction.strobeHz)
          : 0;
      wallGlow.material.opacity = 0.1 + cur.direction.energy * 0.14 + flash * 0.28;
      rimLight.intensity = 3 + cur.direction.energy * 6 + flash * 5;

      bloom.strength = 0.26 + boost * 0.45 + flash * 0.18;
      const still = cur.motion === 'reduced';
      grade.uniforms.uTime!.value = still ? 0 : t;
      grade.uniforms.uBoost!.value = boost;
      grade.uniforms.uGlitch!.value = still ? 0 : boost * 0.4;
      composer.render();
      scheduleFrame();
    };

    const onVisibility = () => {
      if (!document.hidden && isVisible) {
        lastTime = performance.now();
        scheduleFrame();
      }
    };
    document?.addEventListener('visibilitychange', onVisibility);

    const io =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            const visible = entries[0]?.isIntersecting ?? true;
            isVisible = visible;
            if (visible && !document.hidden) {
              lastTime = performance.now();
              scheduleFrame();
            }
          })
        : null;
    io?.observe(canvas);

    scheduleFrame();

    return () => {
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      document?.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
      window.removeEventListener('resize', resize);
      ro?.disconnect();
      mixer?.stopAllAction();
      if (currentVrm) VRMUtils.deepDispose(currentVrm.scene);
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of mats) {
          const typed = mat as THREE.MeshStandardMaterial;
          typed.map?.dispose?.();
          typed.emissiveMap?.dispose?.();
          typed.normalMap?.dispose?.();
          typed.roughnessMap?.dispose?.();
          typed.metalnessMap?.dispose?.();
          typed.alphaMap?.dispose?.();
          typed.aoMap?.dispose?.();
          mat.dispose();
        }
      });
      radialTex.dispose();
      ledTex.dispose();
      composer.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-surface-well px-6 text-center">
        <p className="text-sm text-ink-2">{webglError}</p>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onDragOver={(event) => {
        event.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragActive(false);
        const file = event.dataTransfer.files?.[0];
        if (file) void addAvatarFile(file);
      }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full max-w-full"
        aria-label="3D club stage"
        data-vrm-status={avatarStatus}
        data-vrm-meshes={vrmMeshes}
        data-vrm-height={vrmHeight}
      />
      {/* Stage controls, one tier: who is on stage, an emote, and the scene's own state. */}
      <div className="pointer-events-auto absolute left-3 top-12 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1.5">
        <div
          role="group"
          aria-label="Stage avatar"
          className="flex max-w-full flex-wrap items-center rounded-control border border-hairline bg-surface-panel/85 p-0.5 backdrop-blur-sm"
        >
          {AVATARS.map((av) => (
            <button
              key={av.id}
              type="button"
              onClick={() => {
                setAvatarId(av.id);
                triggerAvatarChangeRef.current?.(av.id);
              }}
              aria-pressed={avatarId === av.id}
              className={`flex h-7 items-center rounded-tag px-2 text-num font-medium uppercase tracking-[0.08em] transition-colors ${
                avatarId === av.id ? 'bg-surface-raised text-ink-1' : 'text-ink-3 hover:text-ink-2'
              }`}
            >
              {av.label}
            </button>
          ))}
          {customRecords.map((record) => (
            <span key={record.id} className="flex items-center">
              <button
                type="button"
                onClick={() => {
                  setAvatarId(record.id);
                  triggerAvatarChangeRef.current?.(record.id);
                }}
                aria-pressed={avatarId === record.id}
                title={`Custom avatar · ${record.label}`}
                className={`flex h-7 items-center rounded-tag px-2 text-num font-medium uppercase tracking-[0.08em] transition-colors ${
                  avatarId === record.id ? 'bg-surface-raised text-ink-1' : 'text-ink-3 hover:text-ink-2'
                }`}
              >
                {record.label}
              </button>
              <button
                type="button"
                onClick={() => void removeAvatar(record.id)}
                aria-label={`Remove ${record.label}`}
                title="Remove this custom avatar"
                className="flex h-7 w-7 items-center justify-center rounded-tag text-ink-3 transition-colors hover:text-danger"
              >
                <X size={12} strokeWidth={1.75} />
              </button>
            </span>
          ))}
        </div>

        <label
          className={`flex h-8 cursor-pointer items-center rounded-control border border-dashed px-2 text-num font-medium uppercase tracking-[0.08em] backdrop-blur-sm transition-colors ${
            dragActive
              ? 'border-accent/70 bg-surface-raised text-ink-1'
              : 'border-ink-1/25 text-ink-2 hover:border-ink-1/45 hover:text-ink-1'
          }`}
          title="Load a .vrm avatar (click or drop a file on the stage)"
        >
          + VRM
          <input
            type="file"
            accept=".vrm,model/gltf-binary"
            aria-label="Add a custom VRM avatar"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void addAvatarFile(file);
              event.currentTarget.value = '';
            }}
          />
        </label>

        <button
          type="button"
          onClick={() => triggerEmoteRef.current?.()}
          aria-label="Trigger a DJ crowd emote"
          title="Trigger a DJ crowd emote"
          className="flex h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-surface-raised hover:text-ink-1"
        >
          <Sparkles size={16} strokeWidth={1.75} style={{ color: props.accent }} />
        </button>

        <span
          data-vrm-motion={motionBadge}
          className="ml-0.5 text-num tabular-nums text-ink-2"
        >
          {motionBadge}
        </span>
        {avatarNote || !/ready/i.test(avatarStatus) ? (
          <span role="status" className="text-sm text-ink-2">
            {avatarNote ?? avatarStatus}
          </span>
        ) : null}
      </div>
    </div>
  );
}
