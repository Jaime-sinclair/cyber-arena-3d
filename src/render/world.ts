/**
 * World orchestrator: hosts shared dynamic lighting (camera-follow shadow sun,
 * sky bounce, player fill, blast flash) and mounts/disposes phase-specific
 * competition environments seamlessly across the 3-phase campaign.
 */
import * as THREE from 'three'
import type { GamePhase } from '../core/constants'
import type { EnvTelemetry, PhaseEnvironment } from './envs/envTypes'
import { createPhase1Atrium } from './envs/phase1Atrium'
import { createPhase2Gallery } from './envs/phase2Gallery'
import { createPhase3Chamber } from './envs/phase3Chamber'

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
        : createPhase3Chamber(this.scene, this.renderer)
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
