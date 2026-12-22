/**
 * Shared Three.js environment utilities: phase-scoped GLB/PBR/HDRI loading,
 * material unification, live competition canvas displays, and deterministic disposal.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { EnvTelemetry } from './envTypes'

export interface Disposable {
  dispose(): void
}

export class DisposalBag {
  private readonly items: Disposable[] = []
  disposed = false

  add<T extends Disposable>(item: T): T {
    if (this.disposed) {
      item.dispose()
      return item
    }
    this.items.push(item)
    return item
  }

  trackObject(obj: THREE.Object3D): void {
    obj.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      if (m.geometry) this.add(m.geometry)
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) {
        if (!mat) continue
        this.add(mat)
        const std = mat as THREE.MeshStandardMaterial
        if (std.map) this.add(std.map)
        if (std.normalMap) this.add(std.normalMap)
        if (std.roughnessMap) this.add(std.roughnessMap)
        if (std.metalnessMap) this.add(std.metalnessMap)
        if (std.aoMap) this.add(std.aoMap)
        if (std.emissiveMap) this.add(std.emissiveMap)
      }
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (let i = this.items.length - 1; i >= 0; i--) {
      try {
        this.items[i]!.dispose()
      } catch {
        // Ignore duplicate disposal on shared resources.
      }
    }
    this.items.length = 0
  }
}

export function createCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: { repeatX?: number; repeatY?: number; srgb?: boolean; clamp?: boolean; anisotropy?: number } = {},
): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  draw(ctx, w, h)
  const tex = new THREE.CanvasTexture(c)
  if (opts.clamp) {
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  } else {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1)
  }
  tex.anisotropy = opts.anisotropy ?? 8
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace
  return tex
}

let sharedGltfLoader: GLTFLoader | null = null
let sharedTexLoader: THREE.TextureLoader | null = null
let sharedHdrLoader: HDRLoader | null = null

function getGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader()
    sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder)
  }
  return sharedGltfLoader
}

function getTexLoader(): THREE.TextureLoader {
  return (sharedTexLoader ??= new THREE.TextureLoader())
}

function getHdrLoader(): HDRLoader {
  return (sharedHdrLoader ??= new HDRLoader())
}

export interface PbrMaterialSpec {
  baseUrl: string
  repeatX: number
  repeatY: number
  tint?: number
  roughness?: number
  metalness?: number
  envMapIntensity?: number
  normalScale?: number
}

export async function loadPbrMaterial(
  spec: PbrMaterialSpec,
  bag: DisposalBag,
): Promise<THREE.MeshStandardMaterial | null> {
  const base = import.meta.env.BASE_URL ?? './'
  const tl = getTexLoader()
  const cfgTex = (t: THREE.Texture, srgb: boolean): THREE.Texture => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(spec.repeatX, spec.repeatY)
    t.anisotropy = 8
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return bag.add(t)
  }
  try {
    const [diff, nor, arm] = await Promise.all([
      tl.loadAsync(`${base}${spec.baseUrl}/Diffuse.webp`).then(t => cfgTex(t, true)),
      tl.loadAsync(`${base}${spec.baseUrl}/nor_gl.webp`).then(t => cfgTex(t, false)).catch(() => null),
      tl.loadAsync(`${base}${spec.baseUrl}/arm.webp`).then(t => cfgTex(t, false)).catch(() => null),
    ])
    if (bag.disposed) return null
    const mat = new THREE.MeshStandardMaterial({
      color: spec.tint ?? 0xffffff,
      map: diff,
      normalMap: nor ?? undefined,
      normalScale: nor ? new THREE.Vector2(spec.normalScale ?? 0.65, spec.normalScale ?? 0.65) : undefined,
      aoMap: arm ?? undefined,
      aoMapIntensity: arm ? 0.65 : 0,
      roughnessMap: arm ?? undefined,
      metalnessMap: arm ?? undefined,
      roughness: spec.roughness ?? 1,
      metalness: spec.metalness ?? 0.15,
      envMapIntensity: spec.envMapIntensity ?? 0.9,
    })
    return bag.add(mat)
  } catch {
    return null
  }
}

export interface LoadedEnvModel {
  scene: THREE.Group
  minY: number
  height: number
  sizeX: number
  sizeZ: number
}

export async function loadEnvModel(relPath: string, bag: DisposalBag): Promise<LoadedEnvModel | null> {
  const base = import.meta.env.BASE_URL ?? './'
  try {
    const gltf = await getGltfLoader().loadAsync(`${base}${relPath}`)
    if (bag.disposed) {
      disposeSceneTree(gltf.scene)
      return null
    }
    const root = new THREE.Group()
    root.add(gltf.scene)
    root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(root)
    bag.trackObject(root)
    return {
      scene: root,
      minY: box.min.y,
      height: Math.max(1e-4, box.max.y - box.min.y),
      sizeX: Math.max(1e-4, box.max.x - box.min.x),
      sizeZ: Math.max(1e-4, box.max.z - box.min.z),
    }
  } catch {
    return null
  }
}

export async function applyEnvHdri(
  relPath: string,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  bag: DisposalBag,
  intensity = 0.72,
): Promise<boolean> {
  const base = import.meta.env.BASE_URL ?? './'
  try {
    const hdrTex = await getHdrLoader().loadAsync(`${base}${relPath}`)
    if (bag.disposed) {
      hdrTex.dispose()
      return false
    }
    const pmrem = new THREE.PMREMGenerator(renderer)
    pmrem.compileEquirectangularShader()
    const envRt = pmrem.fromEquirectangular(hdrTex)
    hdrTex.dispose()
    pmrem.dispose()
    if (bag.disposed) {
      envRt.dispose()
      return false
    }
    scene.environment = envRt.texture
    scene.environmentIntensity = intensity
    bag.add({
      dispose: () => {
        if (scene.environment === envRt.texture) scene.environment = null
        envRt.dispose()
      },
    })
    return true
  } catch {
    return false
  }
}

function disposeSceneTree(root: THREE.Object3D): void {
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.geometry?.dispose()
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      if (!mat) continue
      const std = mat as THREE.MeshStandardMaterial
      std.map?.dispose()
      std.normalMap?.dispose()
      std.roughnessMap?.dispose()
      std.metalnessMap?.dispose()
      std.aoMap?.dispose()
      std.emissiveMap?.dispose()
      mat.dispose()
    }
  })
}

export function unifyModelLook(
  root: THREE.Object3D,
  opts: {
    castShadow?: boolean
    receiveShadow?: boolean
    envMapIntensity?: number
    replaceMaterial?: (matName: string, oldMat: THREE.Material) => THREE.Material | null
  } = {},
): void {
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.castShadow = opts.castShadow ?? false
    m.receiveShadow = opts.receiveShadow ?? true
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    const nextMats = mats.map(old => {
      const replacement = opts.replaceMaterial?.(old?.name ?? '', old)
      if (replacement) return replacement
      const std = old as THREE.MeshStandardMaterial
      if (std?.isMeshStandardMaterial) {
        std.envMapIntensity = opts.envMapIntensity ?? 0.9
      }
      return old
    })
    m.material = Array.isArray(m.material) ? nextMats : nextMats[0]!
  })
}

/**
 * Extract merged world-space geometry from a loaded GLB for zero-draw-call InstancedMesh placement.
 */
export function extractPrimaryGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  let found: THREE.BufferGeometry | null = null
  root.updateMatrixWorld(true)
  root.traverse(o => {
    if (found) return
    const m = o as THREE.Mesh
    if (m.isMesh && m.geometry) {
      found = m.geometry.clone()
      found.applyMatrix4(m.matrixWorld)
    }
  })
  return found
}

export interface CompetitionBoard {
  texture: THREE.CanvasTexture
  material: THREE.MeshBasicMaterial
  update(t: number, tel?: Partial<EnvTelemetry>): void
}

/** Live architectural digital competition board (updates cleanly at ~4 Hz). */
export function createCompetitionBoard(opts: {
  bg: string
  accent: string
  gold: string
  title: string
  subtitle: string
  badge: string
}): CompetitionBoard {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 384
  const ctx = c.getContext('2d')!
  const texture = new THREE.CanvasTexture(c)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  // Calibrated below UnrealBloomPass threshold (0.82) so crisp LED text never halos.
  const material = new THREE.MeshBasicMaterial({ map: texture, color: 0xcad3df })

  let lastDraw = -99
  let lastSig = ''

  const draw = (t: number, tel?: Partial<EnvTelemetry>): void => {
    const wpmVal = Math.round(tel?.wpm ?? 0)
    const accVal = Math.round(tel?.accuracy ?? 100)
    const killsVal = tel?.kills ?? 0
    const waveVal = tel?.wave ?? 1
    const remVal = tel?.remaining ?? 12
    const phaseIdx = Math.floor(t * 2)
    const sig = `${phaseIdx}|${wpmVal}|${accVal}|${killsVal}|${waveVal}|${remVal}`
    if (sig === lastSig && t - lastDraw < 0.25) return
    lastSig = sig
    lastDraw = t

    const w = c.width
    const h = c.height
    ctx.fillStyle = opts.bg
    ctx.fillRect(0, 0, w, h)

    // Subtle architectural grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)'
    ctx.lineWidth = 1
    for (let x = 64; x < w; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke()
    }
    for (let y = 64; y < h; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
    }

    // Framing bars
    ctx.fillStyle = opts.gold
    ctx.fillRect(28, 24, w - 56, 4)
    ctx.fillRect(28, h - 28, w - 56, 4)
    ctx.fillStyle = opts.accent
    ctx.fillRect(28, 24, 180, 5)

    // Competition header
    ctx.fillStyle = opts.gold
    ctx.font = '700 22px "IBM Plex Mono", monospace'
    ctx.textAlign = 'left'
    ctx.fillText(opts.badge, 38, 66)

    ctx.fillStyle = '#f8fafc'
    ctx.font = '800 58px "Barlow Condensed", "Arial Narrow", sans-serif'
    ctx.fillText(opts.title, 36, 134)

    ctx.fillStyle = opts.accent
    ctx.font = '600 26px "Barlow Condensed", "Arial Narrow", sans-serif'
    ctx.fillText(opts.subtitle, 38, 174)

    // Live competition readout strip
    const cols = [
      ['WAVE', `${waveVal}/5`],
      ['TARGETS', `${remVal}`],
      ['SCORE KILLS', `${killsVal}`],
      ['SPEED', `${wpmVal} WPM`],
      ['PRECISION', `${accVal}%`],
    ] as const
    const colW = (w - 76) / cols.length
    for (let i = 0; i < cols.length; i++) {
      const x = 38 + i * colW
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)'
      ctx.fillRect(x, 212, colW - 14, 114)
      ctx.fillStyle = opts.gold
      ctx.font = '600 18px "IBM Plex Mono", monospace'
      ctx.fillText(cols[i][0], x + 16, 246)
      ctx.fillStyle = '#ffffff'
      ctx.font = '700 42px "Barlow Condensed", "Arial Narrow", sans-serif'
      ctx.fillText(cols[i][1], x + 16, 302)
    }

    // Gentle animated cadence bars on right header
    const barCount = 14
    for (let b = 0; b < barCount; b++) {
      const amp = 0.25 + 0.75 * Math.abs(Math.sin(t * 2.2 + b * 0.55))
      const bh = Math.round(18 + amp * 68)
      ctx.fillStyle = b % 3 === 0 ? opts.gold : opts.accent
      ctx.fillRect(w - 42 - (barCount - b) * 18, 152 - bh, 11, bh)
    }

    texture.needsUpdate = true
  }

  draw(0)
  return { texture, material, update: draw }
}
