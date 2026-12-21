#!/usr/bin/env node
// Packs downloaded Mixamo FBX clips in assets/animations/ into public/models/anims.glb.
// Stores the canonical Mixamo bone hierarchy (rest pose) plus quaternion-only tracks so
// runtime retargeting cleanly adapts every clip to player/runner/grunt/boss GLB rigs.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { resample, prune, dedup } from '@gltf-transform/functions'

const CLIPS = [
  ['idle', 'Idle.fbx'],
  ['rifleAim', 'Rifle_Aiming_Idle.fbx'],
  ['rifleRun', 'Rifle_Run.fbx'],
  ['run', 'Running.fbx'],
  ['hit', 'Hit_Reaction.fbx'],
  ['death', 'Falling_Back_Death.fbx'],
]

const IN_DIR = 'assets/animations'
const OUT_FILE = 'public/models/anims.glb'

const normBone = name => name.replace(/^mixamorig_?/, 'mixamorig_')

const loader = new FBXLoader()
const loaded = CLIPS.map(([name, file]) => {
  const buf = readFileSync(join(IN_DIR, file)).buffer
  const group = loader.parse(buf, '')
  group.updateMatrixWorld(true)
  return { name, file, group }
})

const doc = new Document()
const buf = doc.createBuffer()
const scene = doc.createScene('Anims')
const nodeByName = new Map()

// Build Mixamo rest-skeleton hierarchy from the first clip (canonical source rig).
const buildHierarchy = (src, parentGltfNode) => {
  const isMixamo = src.name.startsWith('mixamorig')
  const name = isMixamo ? normBone(src.name) : src.name
  const gNode = doc.createNode(name)
  gNode.setTranslation(src.position.toArray())
  gNode.setRotation(src.quaternion.toArray())
  gNode.setScale(src.scale.toArray())
  if (parentGltfNode) parentGltfNode.addChild(gNode)
  else scene.addChild(gNode)
  if (isMixamo && !nodeByName.has(name)) nodeByName.set(name, gNode)
  for (const child of src.children) {
    // Only preserve bone/transform hierarchy, skip any empty/camera/light nodes.
    if (child.isBone || child.name.startsWith('mixamorig') || child.children.length > 0) {
      buildHierarchy(child, gNode)
    }
  }
}

for (const child of loaded[0].group.children) {
  buildHierarchy(child, null)
}

// Verify bone world rest quaternions match across all clips (report any variance).
const baseQuats = new Map()
loaded[0].group.traverse(o => {
  if (o.name.startsWith('mixamorig')) {
    const q = new THREE.Quaternion()
    o.getWorldQuaternion(q)
    baseQuats.set(normBone(o.name), q)
  }
})

for (const { file, group } of loaded) {
  let maxDotDiff = 0
  group.traverse(o => {
    if (!o.name.startsWith('mixamorig')) return
    const q0 = baseQuats.get(normBone(o.name))
    if (!q0) return
    const q = new THREE.Quaternion()
    o.getWorldQuaternion(q)
    const diff = 1 - Math.abs(q0.dot(q))
    if (diff > maxDotDiff) maxDotDiff = diff
  })
  if (maxDotDiff > 1e-3) {
    console.warn(`[pack-anims] warning: ${file} rest pose differs from ${CLIPS[0][1]} (dot diff ${maxDotDiff.toFixed(4)})`)
  }
}

for (const { name, file, group } of loaded) {
  const clip = group.animations[0]
  if (!clip) throw new Error(`No animation clip found in ${file}`)
  const anim = doc.createAnimation(name)

  for (const track of clip.tracks) {
    if (!track.name.endsWith('.quaternion')) continue
    const rawBone = track.name.slice(0, -'.quaternion'.length)
    const bName = normBone(rawBone)
    const targetNode = nodeByName.get(bName)
    if (!targetNode) continue

    const times = new Float32Array(track.times)
    if (times.length > 0 && times[0] !== 0) {
      const t0 = times[0]
      for (let i = 0; i < times.length; i++) times[i] -= t0
    }

    const vals = new Float32Array(track.values.length)
    for (let i = 0; i < track.values.length; i += 4) {
      const qx = track.values[i]
      const qy = track.values[i + 1]
      const qz = track.values[i + 2]
      const qw = track.values[i + 3]
      const len = Math.hypot(qx, qy, qz, qw) || 1
      vals[i] = qx / len
      vals[i + 1] = qy / len
      vals[i + 2] = qz / len
      vals[i + 3] = qw / len
    }

    const inAcc = doc.createAccessor(`${name}_${bName}_t`).setType('SCALAR').setArray(times).setBuffer(buf)
    const outAcc = doc.createAccessor(`${name}_${bName}_q`).setType('VEC4').setArray(vals).setBuffer(buf)
    const sampler = doc.createAnimationSampler().setInput(inAcc).setOutput(outAcc).setInterpolation('LINEAR')
    const channel = doc.createAnimationChannel().setTargetNode(targetNode).setTargetPath('rotation').setSampler(sampler)
    anim.addSampler(sampler)
    anim.addChannel(channel)
  }
  console.log(`  packed ${name.padEnd(10)} (${clip.duration.toFixed(2)}s, ${anim.listChannels().length} tracks) <- ${file}`)
}

await doc.transform(resample(), prune(), dedup())

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await io.write(OUT_FILE, doc)
const size = readFileSync(OUT_FILE).length
console.log(`wrote ${OUT_FILE} (${(size / 1024).toFixed(1)} KB, ${doc.getRoot().listAnimations().length} clips)`)
