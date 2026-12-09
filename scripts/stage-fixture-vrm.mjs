/**
 * Build `tests/fixtures/stage/fixture.vrm` — a tiny but real VRM 1.0 avatar.
 *
 * The file is a glTF binary (GLB) with one box mesh reused for every body part
 * and a `VRMC_vrm` 1.0 extension that maps a humanoid rig and declares a meta
 * block. three-vrm therefore loads it as a VRM (the DJ is replaced by the
 * model), not as a generic glTF that falls back to the silhouette.
 *
 * Run: node scripts/stage-fixture-vrm.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'stage', 'fixture.vrm');

/* ---------------------------------------------------------------- geometry */

/** Unit box, centred on its node, so a node scale sets the part's size. */
const CORNERS = [
  [-0.5, -0.5, -0.5],
  [0.5, -0.5, -0.5],
  [0.5, 0.5, -0.5],
  [-0.5, 0.5, -0.5],
  [-0.5, -0.5, 0.5],
  [0.5, -0.5, 0.5],
  [0.5, 0.5, 0.5],
  [-0.5, 0.5, 0.5],
];

const POSITIONS = CORNERS.flat();
const NORMALS = CORNERS.flatMap(([x, y, z]) => {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
});
const INDICES = [
  0, 2, 1, 0, 3, 2, // back
  4, 5, 6, 4, 6, 7, // front
  0, 1, 5, 0, 5, 4, // bottom
  3, 7, 6, 3, 6, 2, // top
  0, 4, 7, 0, 7, 3, // left
  1, 2, 6, 1, 6, 5, // right
];

const positionBytes = Buffer.from(Float32Array.from(POSITIONS).buffer);
const normalBytes = Buffer.from(Float32Array.from(NORMALS).buffer);
const indexBytes = Buffer.from(Uint16Array.from(INDICES).buffer);

const pad4 = (bytes) => {
  const remainder = bytes.length % 4;
  return remainder === 0 ? bytes : Buffer.concat([bytes, Buffer.alloc(4 - remainder)]);
};

const positionView = pad4(positionBytes);
const normalView = pad4(normalBytes);
const indexView = pad4(indexBytes);
const binary = Buffer.concat([positionView, normalView, indexView]);

/* ------------------------------------------------------------------ rig */

// Bones carry only the rig; a box child draws each body part. The boxes are
// children of the bone, never the bone itself, so a bone's non-uniform scale
// cannot squash the parts below it.
const RIG = [
  ['hips', [0, 0.98, 0], [1, 11, 14]],
  ['spine', [0, 0.1, 0], [2]],
  ['chest', [0, 0.14, 0], [3, 5, 8]],
  ['neck', [0, 0.16, 0], [4]],
  ['head', [0, 0.12, 0], []],
  ['leftUpperArm', [0.2, 0.1, 0], [6]],
  ['leftLowerArm', [0.24, 0, 0], [7]],
  ['leftHand', [0.2, 0, 0], []],
  ['rightUpperArm', [-0.2, 0.1, 0], [9]],
  ['rightLowerArm', [-0.24, 0, 0], [10]],
  ['rightHand', [-0.2, 0, 0], []],
  ['leftUpperLeg', [0.1, -0.02, 0], [12]],
  ['leftLowerLeg', [0, -0.42, 0], [13]],
  ['leftFoot', [0, -0.44, 0], []],
  ['rightUpperLeg', [-0.1, -0.02, 0], [15]],
  ['rightLowerLeg', [0, -0.42, 0], [16]],
  ['rightFoot', [0, -0.44, 0], []],
];

/** Bone name → size of the box drawn for that bone. */
const PARTS = [
  ['hips', [0.3, 0.22, 0.2]],
  ['chest', [0.34, 0.26, 0.22]],
  ['head', [0.16, 0.18, 0.16]],
  ['leftUpperArm', [0.26, 0.07, 0.07]],
  ['leftLowerArm', [0.22, 0.06, 0.06]],
  ['leftHand', [0.07, 0.07, 0.05]],
  ['rightUpperArm', [0.26, 0.07, 0.07]],
  ['rightLowerArm', [0.22, 0.06, 0.06]],
  ['rightHand', [0.07, 0.07, 0.05]],
  ['leftUpperLeg', [0.13, 0.4, 0.13]],
  ['leftLowerLeg', [0.11, 0.4, 0.11]],
  ['leftFoot', [0.11, 0.06, 0.22]],
  ['rightUpperLeg', [0.13, 0.4, 0.13]],
  ['rightLowerLeg', [0.11, 0.4, 0.11]],
  ['rightFoot', [0.11, 0.06, 0.22]],
];

/** Arms hang down instead of a T-pose: a rotation about Z, as a quaternion. */
const ARM_DROP = 1.05;
const ARM_QUATERNION = [0, 0, Math.sin(ARM_DROP / 2), Math.cos(ARM_DROP / 2)];

const nodes = RIG.map(([name, translation, children]) => ({ name, translation, children }));

for (const [name, quaternion] of [
  ['leftUpperArm', ARM_QUATERNION],
  ['rightUpperArm', [0, 0, -ARM_QUATERNION[2], ARM_QUATERNION[3]]],
]) {
  const index = RIG.findIndex((entry) => entry[0] === name);
  nodes[index].rotation = quaternion;
}

for (const [boneName, size] of PARTS) {
  const boneIndex = RIG.findIndex((entry) => entry[0] === boneName);
  if (boneIndex < 0) throw new Error(`no rig node ${boneName}`);
  nodes.push({ name: `${boneName} mesh`, translation: [0, 0, 0], mesh: 0, scale: size });
  nodes[boneIndex].children.push(nodes.length - 1);
}

const boneOf = (name) => {
  const index = RIG.findIndex((entry) => entry[0] === name);
  if (index < 0) throw new Error(`no rig node ${name}`);
  return { node: index };
};

const humanBones = {
  hips: boneOf('hips'),
  spine: boneOf('spine'),
  chest: boneOf('chest'),
  neck: boneOf('neck'),
  head: boneOf('head'),
  leftUpperArm: boneOf('leftUpperArm'),
  leftLowerArm: boneOf('leftLowerArm'),
  leftHand: boneOf('leftHand'),
  rightUpperArm: boneOf('rightUpperArm'),
  rightLowerArm: boneOf('rightLowerArm'),
  rightHand: boneOf('rightHand'),
  leftUpperLeg: boneOf('leftUpperLeg'),
  leftLowerLeg: boneOf('leftLowerLeg'),
  leftFoot: boneOf('leftFoot'),
  rightUpperLeg: boneOf('rightUpperLeg'),
  rightLowerLeg: boneOf('rightLowerLeg'),
  rightFoot: boneOf('rightFoot'),
};

/* ------------------------------------------------------------------ JSON */

const gltf = {
  asset: { version: '2.0', generator: 'PulseDeck stage fixture' },
  scene: 0,
  scenes: [{ name: 'fixture', nodes: [0] }],
  nodes,
  meshes: [
    {
      name: 'body',
      primitives: [
        {
          attributes: { POSITION: 0, NORMAL: 1 },
          indices: 2,
          material: 0,
          mode: 4,
        },
      ],
    },
  ],
  materials: [
    {
      name: 'fixture matte',
      pbrMetallicRoughness: {
        baseColorFactor: [0.95, 0.33, 0.14, 1],
        metallicFactor: 0.05,
        roughnessFactor: 0.72,
      },
    },
  ],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: CORNERS.length,
      type: 'VEC3',
      min: [-0.5, -0.5, -0.5],
      max: [0.5, 0.5, 0.5],
    },
    { bufferView: 1, componentType: 5126, count: CORNERS.length, type: 'VEC3' },
    { bufferView: 2, componentType: 5123, count: INDICES.length, type: 'SCALAR' },
  ],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
    {
      buffer: 0,
      byteOffset: positionView.length,
      byteLength: normalBytes.length,
      target: 34962,
    },
    {
      buffer: 0,
      byteOffset: positionView.length + normalView.length,
      byteLength: indexBytes.length,
      target: 34963,
    },
  ],
  buffers: [{ byteLength: binary.length }],
  extensionsUsed: ['VRMC_vrm'],
  extensions: {
    VRMC_vrm: {
      specVersion: '1.0',
      meta: {
        name: 'PulseDeck Fixture DJ',
        version: '1.0',
        authors: ['PulseDeck'],
        copyrightInformation: 'PulseDeck test fixture',
        contactInformation: '',
        references: [],
        thirdPartyLicenses: '',
        licenseUrl: 'https://vrm.dev/licenses/1.0/',
        avatarPermission: 'onlyAuthor',
        allowExcessivelyViolentUsage: false,
        allowExcessivelySexualUsage: false,
        commercialUsage: 'personalNonProfit',
        allowPoliticalOrReligiousUsage: false,
        allowAntisocialOrHateUsage: false,
        creditNotation: 'required',
        allowRedistribution: false,
        modification: 'prohibited',
        otherLicenseUrl: '',
      },
      humanoid: { humanBones },
      expressions: { preset: {} },
      lookAt: { type: 'bone' },
      firstPerson: { meshAnnotations: [] },
    },
  },
};

/* ------------------------------------------------------------------ GLB */

const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
const json = Buffer.concat([jsonRaw, Buffer.alloc((4 - (jsonRaw.length % 4)) % 4, 0x20)]);

const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); // "glTF"
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + binary.length, 8);

const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(json.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binary.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4); // "BIN"

const glb = Buffer.concat([header, jsonHeader, json, binHeader, binary]);
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, glb);
console.log(`wrote ${target} · ${glb.length} bytes · ${nodes.length} nodes`);
