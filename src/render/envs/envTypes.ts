/** Shared interfaces for phase-specific 3D competition environments. */
import type * as THREE from 'three'
import type { GamePhase } from '../../core/constants'

export interface EnvTelemetry {
  phase: number
  wave: number
  kills: number
  wpm: number
  accuracy: number
  remaining: number
  gamePhase: GamePhase
  bossPhase: number
}

export interface EnvLightingTargets {
  bg: number
  fog: number
  fogDensity: number
  sunColor: number
  sunIntensity: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  beaconColor: number
  envIntensity: number
}

export interface PhaseEnvironment {
  readonly id: 1 | 2 | 3
  readonly group: THREE.Group
  readonly lighting: EnvLightingTargets
  update(dt: number, t: number, telemetry?: Partial<EnvTelemetry>): void
  setState(gamePhase: GamePhase, bossPhase?: number): void
  dispose(): void
}
