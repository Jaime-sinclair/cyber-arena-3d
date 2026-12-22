/**
 * World orchestrator: hosts shared dynamic lighting (camera-follow shadow sun,
 * sky bounce, player fill, blast flash) and mounts/disposes phase-specific
 * competition environments seamlessly across the 3-phase campaign.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ARENA, OBSTACLES, type GamePhase } from '../core/constants'
import { assets } from './assets'
import type { EnvLightingTargets, EnvTelemetry, PhaseEnvironment } from './envs/envTypes'
import { createPhase1Atrium } from './envs/phase1Atrium'
import { createPhase2Gallery } from './envs/phase2Gallery'
import { DisposalBag } from './envs/shared'

function makeTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  draw(ctx, size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.anisotropy = 8
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const LEGACY_C = {
  asphalt: '#65625a',
  paint: 'rgba(232, 226, 208, 0.8)',
  helipad: '#d8a03c',
  steelPost: '#4c5049',
  olive: '#5c6147',
  rust: '#8a6f4d',
  hazard: '#c9a437',
  hazardDark: '#2a2c22',
  concrete: '#7d7a70',
  barracksWall: '#9a9078',
  windowGlass: '#2e3438',
  roofGray: '#6a6d64',
  tree: '#39442e',
  hill: '#6b705f',
}

/** Fallback environment for Phases 2 & 3 until Milestones 2 and 3 implement their dedicated halls. */
function createLegacyEnvironment(scene: THREE.Scene, phaseId: 2 | 3): PhaseEnvironment {
  const bag = new DisposalBag()
  const group = new THREE.Group()
  group.name = `env:legacyPhase${phaseId}`
  scene.add(group)

  const lighting: EnvLightingTargets = {
    bg: phaseId === 3 ? 0x887b75 : 0xa89d8d,
    fog: phaseId === 3 ? 0x8d7f78 : 0xad9f8c,
    fogDensity: phaseId === 3 ? 0.0024 : 0.0021,
    sunColor: phaseId === 3 ? 0xeba888 : 0xffbc78,
    sunIntensity: phaseId === 3 ? 2.0 : 2.25,
    hemiSky: 0xb9c3cf,
    hemiGround: 0x8a7f6a,
    hemiIntensity: 0.75,
    beaconColor: phaseId === 3 ? 0xe84a2c : 0xe88a2c,
    envIntensity: 0.6,
  }

  const skyTex = bag.add(
    makeTexture(1024, (g, s) => {
      const grad = g.createLinearGradient(0, 0, 0, s)
      for (const [stop, color] of [[0, '#6f7c8b'], [0.34, '#8f99a3'], [0.46, '#c3bda9'], [0.52, '#e3cfa8'], [0.56, '#d9c49e'], [0.62, '#bdb5a2'], [1, '#a9a294']] as const) {
        grad.addColorStop(stop, color)
      }
      g.fillStyle = grad
      g.fillRect(0, 0, s, s)
    }),
  )
  skyTex.wrapS = skyTex.wrapT = THREE.ClampToEdgeWrapping
  const sky = new THREE.Mesh(
    bag.add(new THREE.SphereGeometry(900, 32, 16)),
    bag.add(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })),
  )
  group.add(sky)

  const floorTex = bag.add(
    makeTexture(256, (g, s) => {
      g.fillStyle = LEGACY_C.asphalt
      g.fillRect(0, 0, s, s)
      g.strokeStyle = LEGACY_C.paint
      g.lineWidth = 5
      g.strokeRect(0, 0, s, s)
    }, 70),
  )
  const floor = new THREE.Mesh(
    bag.add(new THREE.PlaneGeometry(1000, 1000)),
    bag.add(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.94, metalness: 0.02 })),
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const padBeaconMat = bag.add(
    new THREE.MeshStandardMaterial({ color: 0x3b3d36, roughness: 0.4, metalness: 0.7, emissive: lighting.beaconColor, emissiveIntensity: 0.7 }),
  )
  const beacons = new THREE.InstancedMesh(bag.add(new THREE.CylinderGeometry(0.45, 0.58, 0.26, 8)), padBeaconMat, 8)
  const bm = new THREE.Matrix4()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8
    bm.makeTranslation(Math.cos(a) * 25.5, 0.13, Math.sin(a) * 25.5)
    beacons.setMatrixAt(i, bm)
  }
  group.add(beacons)

  const trimMat = bag.add(new THREE.MeshStandardMaterial({ color: 0x2c2f28, roughness: 0.55, metalness: 0.65 }))
  OBSTACLES.forEach((o, i) => {
    const mat = bag.add(new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0x5c6147 : 0x8a6f4d, roughness: 0.7, metalness: 0.35 }))
    const body = new THREE.Mesh(bag.add(new THREE.BoxGeometry(o.hw * 2, o.h, o.hd * 2)), mat)
    body.position.set(o.x, o.h / 2, o.z)
    body.castShadow = body.receiveShadow = true
    group.add(body)
  })

  const curbMat = bag.add(new THREE.MeshStandardMaterial({ color: 0x7d7a70, roughness: 0.95 }))
  const curbGeos: THREE.BufferGeometry[] = []
  for (const [cx, cz, w, d] of [[0, -ARENA, ARENA * 2, 1.6], [0, ARENA, ARENA * 2, 1.6], [ARENA, 0, 1.6, ARENA * 2], [-ARENA, 0, 1.6, ARENA * 2]] as const) {
    const g = new THREE.BoxGeometry(w, 1.4, d)
    g.translate(cx, 0.7, cz)
    curbGeos.push(g)
  }
  group.add(new THREE.Mesh(bag.add(mergeGeometries(curbGeos)!), curbMat))
  for (const g of curbGeos) g.dispose()

  const poleMat = trimMat
  const poles = new THREE.InstancedMesh(bag.add(new THREE.BoxGeometry(0.9, 15, 0.9)), poleMat, 28)
  const pm = new THREE.Matrix4()
  let n = 0
  for (let i = -3; i <= 3; i++) {
    const o = i * 30
    for (const [x, z] of [[o, -ARENA], [o, ARENA], [-ARENA, o], [ARENA, o]] as const) {
      pm.makeTranslation(x, 7.5, z)
      poles.setMatrixAt(n++, pm)
    }
  }
  group.add(poles)

  const addHero = (): void => {
    if (bag.disposed) return
    const tpl = assets.get('building')
    if (!tpl) return
    const ring = new THREE.Group()
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      if (Math.abs(Math.cos(a)) > 0.94 || Math.abs(Math.sin(a)) > 0.94) continue
      const b = tpl.scene.clone(true)
      const h = 75 + (i % 3) * 28
      b.scale.set(h, h, h)
      b.position.set(Math.cos(a) * 195, -tpl.minY * h, Math.sin(a) * 195)
      ring.add(b)
    }
    group.add(ring)
  }
  const off = assets.onReady(addHero)
  bag.add({ dispose: off })

  return {
    id: phaseId,
    group,
    lighting,
    setState(gamePhase: GamePhase, bossPhase = 1): void {
      if (gamePhase === 'INTERMISSION' || gamePhase === 'ACTIVATING') {
        lighting.bg = 0xc2bcad
        lighting.fog = 0xc6bfb0
        lighting.fogDensity = 0.0016
        lighting.sunColor = 0xffe0b5
        lighting.sunIntensity = 2.45
        lighting.beaconColor = 0x34d399
      } else if (phaseId === 3) {
        const p3 = bossPhase >= 3
        lighting.bg = p3 ? 0x7b6a64 : 0x887b75
        lighting.fog = p3 ? 0x82716b : 0x8d7f78
        lighting.fogDensity = p3 ? 0.0026 : 0.0024
        lighting.sunColor = 0xeba888
        lighting.sunIntensity = 2.0
        lighting.beaconColor = 0xe84a2c
      } else {
        lighting.bg = 0xa89d8d
        lighting.fog = 0xad9f8c
        lighting.fogDensity = 0.0021
        lighting.sunColor = 0xffbc78
        lighting.sunIntensity = 2.25
        lighting.beaconColor = 0xe88a2c
      }
    },
    update(_dt: number, t: number): void {
      padBeaconMat.emissive.setHex(lighting.beaconColor)
      padBeaconMat.emissiveIntensity = 0.55 + 0.35 * Math.sin(t * 2.6)
    },
    dispose(): void {
      group.removeFromParent()
      bag.dispose()
    },
  }
}

export class World {
  readonly keyLight: THREE.DirectionalLight
  readonly playerLight: THREE.PointLight
  readonly boomLight: THREE.PointLight
  private readonly hemiLight: THREE.HemisphereLight
  private readonly scene: THREE.Scene
  private readonly renderer?: THREE.WebGLRenderer
  private activeEnv: PhaseEnvironment | null = null
  private activePhaseId: 1 | 2 | 3 = 1
  private readonly targetBg = new THREE.Color(0xc9d4e0)
  private readonly targetFog = new THREE.Color(0xd9dde2)
  private readonly targetSun = new THREE.Color(0xffe9cc)
  private readonly targetHemiSky = new THREE.Color(0xd5e2f2)
  private readonly targetHemiGround = new THREE.Color(0xa89f90)
  private targetFogDensity = 0.00055
  private targetSunIntensity = 1.55
  private targetHemiIntensity = 0.56
  private t = 0

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    this.scene = scene
    this.renderer = renderer
    scene.background = new THREE.Color(0xc9d4e0)
    scene.fog = new THREE.FogExp2(0xd9dde2, 0.00055)

    this.hemiLight = new THREE.HemisphereLight(0xd5e2f2, 0xa89f90, 0.56)
    scene.add(this.hemiLight)
    this.keyLight = new THREE.DirectionalLight(0xffe9cc, 1.55)
    this.keyLight.castShadow = true
    this.keyLight.shadow.mapSize.set(1024, 1024)
    Object.assign(this.keyLight.shadow.camera, { near: 10, far: 260, left: -56, right: 56, top: 56, bottom: -56 })
    this.keyLight.shadow.bias = -0.0004
    scene.add(this.keyLight, this.keyLight.target)

    const rim = new THREE.DirectionalLight(0xb8cee8, 0.36)
    rim.position.set(65, 42, -55)
    scene.add(rim)

    this.playerLight = new THREE.PointLight(0xfff0d8, 0.9, 42)
    this.boomLight = new THREE.PointLight(0xffaa55, 0, 50)
    scene.add(this.playerLight, this.boomLight)

    this.mountPhase(1)
  }

  private mountPhase(phaseId: 1 | 2 | 3): void {
    this.activeEnv?.dispose()
    this.activeEnv = null
    this.activePhaseId = phaseId
    this.activeEnv = phaseId === 1
      ? createPhase1Atrium(this.scene, this.renderer)
      : phaseId === 2
        ? createPhase2Gallery(this.scene, this.renderer)
        : createLegacyEnvironment(this.scene, phaseId)
    this.syncTargetsFromEnv(true)
  }

  private syncTargetsFromEnv(snap = false): void {
    if (!this.activeEnv) return
    const l = this.activeEnv.lighting
    this.targetBg.setHex(l.bg)
    this.targetFog.setHex(l.fog)
    this.targetFogDensity = l.fogDensity
    this.targetSun.setHex(l.sunColor)
    this.targetSunIntensity = l.sunIntensity
    this.targetHemiSky.setHex(l.hemiSky)
    this.targetHemiGround.setHex(l.hemiGround)
    this.targetHemiIntensity = l.hemiIntensity
    if (snap) {
      if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.targetBg)
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(this.targetFog)
        this.scene.fog.density = this.targetFogDensity
      }
      this.keyLight.color.copy(this.targetSun)
      this.keyLight.intensity = this.targetSunIntensity
      this.hemiLight.color.copy(this.targetHemiSky)
      this.hemiLight.groundColor.copy(this.targetHemiGround)
      this.hemiLight.intensity = this.targetHemiIntensity
    }
  }

  /** Switch environments smoothly when campaign phase advances, and tune phase lighting states. */
  setAtmosphere(campaignPhase: number, bossActive: boolean, phase: GamePhase = 'COMBAT', bossPhase = 1): void {
    const desired: 1 | 2 | 3 = bossActive || campaignPhase >= 3 ? 3 : campaignPhase === 2 ? 2 : 1
    if (desired !== this.activePhaseId) {
      this.mountPhase(desired)
    }
    this.activeEnv?.setState(phase, bossPhase)
    this.syncTargetsFromEnv(false)
  }

  update(dt: number, px: number, pz: number, _cameraPos: THREE.Vector3, telemetry?: Partial<EnvTelemetry>): void {
    this.t += dt
    const k = Math.min(1, dt * 1.8)
    if (this.scene.background instanceof THREE.Color) this.scene.background.lerp(this.targetBg, k)
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(this.targetFog, k)
      this.scene.fog.density += (this.targetFogDensity - this.scene.fog.density) * k
    }
    this.keyLight.color.lerp(this.targetSun, k)
    this.keyLight.intensity += (this.targetSunIntensity - this.keyLight.intensity) * k
    this.hemiLight.color.lerp(this.targetHemiSky, k)
    this.hemiLight.groundColor.lerp(this.targetHemiGround, k)
    this.hemiLight.intensity += (this.targetHemiIntensity - this.hemiLight.intensity) * k

    this.activeEnv?.update(dt, this.t, telemetry)

    this.keyLight.position.set(px - 68, 72, pz + 38)
    this.keyLight.target.position.set(px, 0, pz)
    this.playerLight.position.set(px, 6, pz)
  }

  boom(x: number, z: number, color: number, intensity = 10): void {
    this.boomLight.position.set(x, 5, z)
    this.boomLight.color.setHex(color)
    this.boomLight.intensity = intensity
  }

  decayBoom(dt: number): void {
    this.boomLight.intensity = Math.max(0, this.boomLight.intensity - dt * 40)
  }

  dispose(): void {
    this.activeEnv?.dispose()
    this.activeEnv = null
  }
}
