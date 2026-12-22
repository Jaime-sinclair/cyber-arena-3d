#!/usr/bin/env node
/**
 * optimize-env.mjs — Phase-scoped environment GLB & PBR texture optimizer.
 * Converts raw CC0 assets in `assets/env/<phase>/` into compact Meshopt + WebP
 * GLBs in `public/models/env/<phase>/` and WebP PBR textures in `public/textures/env/<phase>/`.
 */
import { copyFileSync, mkdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import {
  dedup, flatten, join as joinPrims, prune, quantize, reorder,
  simplify, textureCompress, weld,
} from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const ROOT = resolve(import.meta.dirname, '..')
await MeshoptEncoder.ready
await MeshoptSimplifier.ready

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
  .setLogger(new Logger(Logger.Verbosity.WARN))

async function optGlb(inPath, outPath, { ratio = 0.6, error = 0.002, albedoSize = 512, dataSize = 256, mergePrims = true } = {}) {
  const doc = await io.read(inPath)
  const ops = [dedup(), flatten()]
  if (mergePrims) ops.push(joinPrims({ keepNamed: false }))
  ops.push(
    dedup(),
    weld({ overwrite: true }),
    simplify({ simplifier: MeshoptSimplifier, ratio, error }),
    prune(),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      quality: 80,
      resize: [albedoSize, albedoSize],
      slots: /^(baseColorTexture|emissiveTexture)$/,
    }),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      lossless: true,
      resize: [dataSize, dataSize],
      slots: /^(normalTexture|occlusionTexture|metallicRoughnessTexture)$/,
    }),
    quantize(),
    reorder({ encoder: MeshoptEncoder }),
  )
  await doc.transform(...ops)
  doc.createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  mkdirSync(resolve(outPath, '..'), { recursive: true })
  await io.write(outPath, doc)
  const kb = (statSync(outPath).size / 1024).toFixed(1)
  console.log(`GLB  ${outPath.replace(ROOT + '\\', '')}: ${kb} KB`)
}

async function optTexSet(inDir, outDir, { size = 512, quality = 82 } = {}) {
  mkdirSync(outDir, { recursive: true })
  for (const [slot, lossless] of [['Diffuse', false], ['nor_gl', true], ['arm', true]]) {
    const jpg = join(inDir, `${slot}.jpg`)
    const png = join(inDir, `${slot}.png`)
    const src = statSync(jpg, { throwIfNoEntry: false }) ? jpg : png
    if (!src) continue
    const dst = join(outDir, `${slot}.webp`)
    await sharp(src)
      .resize(size, size, { fit: 'fill' })
      .webp(lossless ? { lossless: true } : { quality })
      .toFile(dst)
    const kb = (statSync(dst).size / 1024).toFixed(1)
    console.log(`TEX  ${dst.replace(ROOT + '\\', '')}: ${kb} KB`)
  }
}

// Phase 1: The Grand Digital Atrium
const p1In = join(ROOT, 'assets', 'env', 'p1')
const p1Mod = join(ROOT, 'public', 'models', 'env', 'p1')
const p1Tex = join(ROOT, 'public', 'textures', 'env', 'p1')

await optGlb(join(p1In, 'potted_plant_04', 'potted_plant_04.gltf'), join(p1Mod, 'potted_plant.glb'), { ratio: 0.45, error: 0.002, albedoSize: 512, dataSize: 256 })
await optGlb(join(p1In, 'modern_ceiling_lamp_01', 'modern_ceiling_lamp_01.gltf'), join(p1Mod, 'ceiling_lamp.glb'), { ratio: 0.48, error: 0.002, albedoSize: 512, dataSize: 256, mergePrims: false })
await optGlb(join(p1In, 'marble_bust_01', 'marble_bust_01.gltf'), join(p1Mod, 'marble_bust.glb'), { ratio: 0.30, error: 0.002, albedoSize: 512, dataSize: 256 })
await optGlb(join(p1In, 'col_round.glb'), join(p1Mod, 'col_round.glb'), { ratio: 1.0, error: 0.001 })
await optGlb(join(p1In, 'col_square.glb'), join(p1Mod, 'col_square.glb'), { ratio: 1.0, error: 0.001 })
await optGlb(join(p1In, 'balcony.glb'), join(p1Mod, 'balcony.glb'), { ratio: 0.75, error: 0.002 })
await optGlb(join(p1In, 'stairs.glb'), join(p1Mod, 'stairs.glb'), { ratio: 0.75, error: 0.002 })

await optTexSet(join(p1In, 'tex_marble_01'), join(p1Tex, 'marble'), { size: 512, quality: 84 })
await optTexSet(join(p1In, 'tex_concrete_panels'), join(p1Tex, 'concrete'), { size: 512, quality: 82 })

mkdirSync(p1Tex, { recursive: true })
copyFileSync(join(p1In, 'rostock_laage_airport_1k.hdr'), join(p1Tex, 'atrium.hdr'))
console.log(`HDRI public/textures/env/p1/atrium.hdr: ${(statSync(join(p1Tex, 'atrium.hdr')).size / 1024).toFixed(1)} KB`)

// Phase 2: The Immersive Digital Gallery
const p2In = join(ROOT, 'assets', 'env', 'p2')
const p2Mod = join(ROOT, 'public', 'models', 'env', 'p2')
const p2Tex = join(ROOT, 'public', 'textures', 'env', 'p2')

await optGlb(join(p2In, 'standing_picture_frame_01', 'standing_picture_frame_01.gltf'), join(p2Mod, 'display_frame.glb'), { ratio: 0.65, error: 0.002, albedoSize: 512, dataSize: 256, mergePrims: false })
await optGlb(join(p2In, 'security_light', 'security_light.gltf'), join(p2Mod, 'gallery_spot.glb'), { ratio: 0.45, error: 0.002, albedoSize: 512, dataSize: 256, mergePrims: false })
await optGlb(join(p2In, 'bronze_ray_statue', 'bronze_ray_statue.gltf'), join(p2Mod, 'ray_sculpture.glb'), { ratio: 0.42, error: 0.002, albedoSize: 512, dataSize: 256 })

await optTexSet(join(p2In, 'tex_granite_tile_04'), join(p2Tex, 'granite'), { size: 512, quality: 82 })
await optTexSet(join(p2In, 'tex_ribbed_concrete_wall'), join(p2Tex, 'ribbed'), { size: 512, quality: 82 })
await optTexSet(join(p2In, 'tex_metal_plate_02'), join(p2Tex, 'metal'), { size: 512, quality: 82 })

mkdirSync(p2Tex, { recursive: true })
copyFileSync(join(p2In, 'neon_photostudio_1k.hdr'), join(p2Tex, 'gallery.hdr'))
console.log(`HDRI public/textures/env/p2/gallery.hdr: ${(statSync(join(p2Tex, 'gallery.hdr')).size / 1024).toFixed(1)} KB`)

// Phase 3: The Infinite Simulation Chamber
const p3In = join(ROOT, 'assets', 'env', 'p3')
const p3Mod = join(ROOT, 'public', 'models', 'env', 'p3')
const p3Tex = join(ROOT, 'public', 'textures', 'env', 'p3')

await optGlb(join(p3In, 'sim_column.glb'), join(p3Mod, 'sim_column.glb'), { ratio: 0.9, error: 0.001, mergePrims: false })
await optGlb(join(p3In, 'sim_console.glb'), join(p3Mod, 'sim_console.glb'), { ratio: 0.85, error: 0.0015, mergePrims: false })
await optGlb(join(p3In, 'sim_node.glb'), join(p3Mod, 'sim_node.glb'), { ratio: 0.85, error: 0.0015, mergePrims: false })
await optGlb(join(p3In, 'sim_platform.glb'), join(p3Mod, 'sim_platform.glb'), { ratio: 0.85, error: 0.0015, mergePrims: false })
await optGlb(join(p3In, 'sim_spire.glb'), join(p3Mod, 'sim_spire.glb'), { ratio: 0.85, error: 0.0015, mergePrims: false })

await optTexSet(join(p3In, 'tex_slate_floor_02'), join(p3Tex, 'slate'), { size: 512, quality: 82 })
await optTexSet(join(p3In, 'tex_metal_plate'), join(p3Tex, 'metalplate'), { size: 512, quality: 82 })

mkdirSync(p3Tex, { recursive: true })
copyFileSync(join(p3In, 'blue_photo_studio_1k.hdr'), join(p3Tex, 'chamber.hdr'))
console.log(`HDRI public/textures/env/p3/chamber.hdr: ${(statSync(join(p3Tex, 'chamber.hdr')).size / 1024).toFixed(1)} KB`)
