/**
 * Session: owns one run end-to-end. Wires input → sim (or net client) →
 * view model → renderer/HUD/VFX/audio, runs the fixed-timestep loop with
 * hit-stop, pause, retry and game-over flow.
 */
import * as THREE from 'three'
import {
  CAMPAIGN_WAVES, CHECKPOINT_RADIUS, CHECKPOINT_X, CHECKPOINT_Z, FIXED_DT, KEYS, KILL_MSGS, KINDS, waveConfig,
} from '../core/constants'
import { Sim } from '../core/sim'
import { randomCode } from '../core/rng'
import { accuracy, wpm } from '../core/stats'
import type { EnemyKind, InputState, SimEvent, ViewModel } from '../core/types'
import { emptyInput } from '../core/types'
import type { GameRenderer } from '../render/renderer'
import { World } from '../render/world'
import { createActor, createPlayerActor } from '../render/actorfactory'
import type { ActorView } from '../render/actor'
import { LabelSystem } from '../render/labels'
import { VFX } from '../render/vfx'
import { PropRenderer } from '../render/props'
import { Hud } from '../render/hud'
import type { AudioEngine } from '../render/audio'
import { OverlayScreens } from '../ui/overlay'
import type { Settings } from '../ui/menu'
import type { NetHost } from '../net/host'
import type { NetClient } from '../net/client'
import type { Transport } from '../net/transport'
import { BLAST_LAUNCH, BLAST_POWER, BLAST_RADIUS } from '../core/constants'

export type SessionMode = 'solo' | 'daily' | 'coop-host' | 'coop-guest'

export interface SessionConfig {
  mode: SessionMode
  seed: string
  renderer: GameRenderer
  fxLayer: HTMLElement
  speedlinesEl: HTMLElement
  settings: Settings
  audio: AudioEngine
  net?: { room: Transport; host?: NetHost; client?: NetClient }
  onExitToMenu: () => void
}

interface EnemyView {
  holder: THREE.Group
  actor: ActorView
  kind: EnemyKind
  /** Ragdoll state after the kill event: ballistic tumble + ground bounces. */
  rag?: { dx: number; dz: number; spin: number; vy: number; y: number }
  /** Previous frame position & angle — velocity & turnRate estimates drive animation feel. */
  lastX?: number
  lastZ?: number
  lastAng?: number
}

const BULLET_GEO = new THREE.BoxGeometry(0.5, 0.5, 2.6)
const BULLET_MAT = new THREE.MeshBasicMaterial({ color: 0xd8542a })

export class Session {
  private readonly cfg: SessionConfig
  private readonly world: World
  private readonly vfx: VFX
  private readonly labels: LabelSystem
  private readonly hud: Hud
  private readonly screens: OverlayScreens

  private sim: Sim | null
  private readonly host: NetHost | null
  private readonly client: NetClient | null

  private readonly playerActors: ActorView[] = []
  private readonly playerHolders: THREE.Group[] = []
  private readonly enemies = new Map<number, EnemyView>()
  private readonly dying: { view: EnemyView; t: number }[] = []
  private readonly bulletPool: THREE.Mesh[] = []
  private readonly shockPool: THREE.Mesh[] = []
  private readonly pickupPool: THREE.Group[] = []
  private readonly propFx: PropRenderer
  /** Local player fall tracking for landing thuds. */
  private prevLocalY = 0
  private prevLocalVy = 0

  private raf = 0
  private lastFrame = 0
  private accumulator = 0
  private running = false
  paused = false
  private gameOverShown = false
  private overHandled = false
  private startedAt = 0

  private readonly held = new Set<string>()
  private readonly keyQueue: string[] = []
  private jumpQueued = false
  private dashQueued = false
  private lockFeedbackId = -1
  private manualCandidateId = -1
  private fireFlashT = 0
  private localAng = Math.PI
  private lockLookTarget: { x: number; z: number } | null = null
  private readonly checkpointGroup: THREE.Group
  private readonly checkpointRingMat: THREE.MeshBasicMaterial
  private readonly checkpointBeamMat: THREE.MeshBasicMaterial
  private readonly checkpointRings: THREE.Mesh[] = []

  private frameMsEma = 16
  private qualityChecked = false
  private readonly localId: number
  private readonly keydown = (e: KeyboardEvent): void => this.onKeyDown(e)
  private readonly keyup = (e: KeyboardEvent): void => this.onKeyUp(e)
  private readonly blur = (): void => this.onBlur()

  constructor(cfg: SessionConfig) {
    this.cfg = cfg
    this.host = cfg.net?.host ?? null
    this.client = cfg.net?.client ?? null
    this.sim = this.host ? null : this.client ? null : new Sim({ seed: cfg.seed, playerCount: 1, names: [cfg.settings.name || 'PLAYER 1', 'PLAYER 2'] })
    this.localId = this.client ? 1 : 0

    cfg.renderer.scene.clear()
    this.world = new World(cfg.renderer.scene, cfg.renderer.renderer)
    this.labels = new LabelSystem(cfg.fxLayer.parentElement ?? document.body)
    this.vfx = new VFX(cfg.renderer.scene, {
      fxLayer: cfg.fxLayer,
      speedlinesEl: cfg.speedlinesEl,
      camera: cfg.renderer.camera,
      shakeEnabled: () => cfg.settings.shake,
    })
    this.screens = new OverlayScreens(cfg.fxLayer.parentElement ?? document.body)
    this.hud = new Hud(cfg.fxLayer.parentElement ?? document.body, {
      onPause: () => this.togglePause(),
      onCycleCamera: () => this.cycleCamera(),
    })
    this.propFx = new PropRenderer(cfg.renderer.scene, (x, y, z, color, n, power) =>
      this.vfx.sparkBurst(x, y, z, color, n, power))

    // Futuristic holographic checkpoint terminal (shown only during wave intermission).
    this.checkpointGroup = new THREE.Group()
    this.checkpointGroup.position.set(CHECKPOINT_X, 0, CHECKPOINT_Z)
    this.checkpointGroup.visible = false
    const padBase = new THREE.Mesh(
      new THREE.CylinderGeometry(CHECKPOINT_RADIUS * 0.72, CHECKPOINT_RADIUS * 0.84, 0.35, 16),
      new THREE.MeshStandardMaterial({ color: 0x0e1826, roughness: 0.35, metalness: 0.78 }),
    )
    padBase.position.y = 0.18
    this.checkpointRingMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
    this.checkpointBeamMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    const perimeterRing = new THREE.Mesh(new THREE.RingGeometry(CHECKPOINT_RADIUS - 0.35, CHECKPOINT_RADIUS, 48), this.checkpointRingMat)
    perimeterRing.rotation.x = -Math.PI / 2
    perimeterRing.position.y = 0.12
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.2, 16, 20, 1, true), this.checkpointBeamMat)
    beam.position.y = 8
    const holo1 = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.1, 8, 32), this.checkpointRingMat)
    holo1.position.y = 4.2
    holo1.rotation.x = Math.PI * 0.35
    const holo2 = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.08, 8, 32), this.checkpointRingMat)
    holo2.position.y = 6.2
    holo2.rotation.y = Math.PI * 0.25
    this.checkpointRings.push(holo1, holo2)
    this.checkpointGroup.add(padBase, perimeterRing, beam, holo1, holo2)
    cfg.renderer.scene.add(this.checkpointGroup)

    // Player actors.
    const playerCount = this.host || this.client ? 2 : 1
    for (let i = 0; i < playerCount; i++) {
      const holder = new THREE.Group()
      const actor = createPlayerActor(i === this.localId)
      holder.add(actor.root)
      cfg.renderer.scene.add(holder)
      this.playerHolders.push(holder)
      this.playerActors.push(actor)
    }

    // Co-op wiring.
    if (this.host) {
      this.host.onEvent = e => this.handleEvent(e)
    }
    if (this.client) {
      this.client.onEvent = e => this.handleEvent(e)
      this.client.onKick = reason => {
        this.stop()
        cfg.onExitToMenu()
        this.screens.toast(reason, 'err')
      }
    }

    this.hud.show(true)
    const modeLabel = cfg.mode === 'daily' ? 'DAILY' : cfg.mode === 'solo' ? 'SOLO' : 'CO-OP'
    this.hud.setMode(modeLabel, cfg.mode === 'solo' ? '' : cfg.seed.toUpperCase())
    if (playerCount > 1) {
      const partnerName = this.host ? this.host.guestNameResolved : (this.client?.hostName ?? 'PARTNER')
      this.hud.setPartner(partnerName)
    }

    window.addEventListener('keydown', this.keydown)
    window.addEventListener('keyup', this.keyup)
    window.addEventListener('blur', this.blur)
    document.addEventListener('visibilitychange', this.blur)
  }

  /* ------------------------------------------------ input ------------------------------------------------ */

  private onKeyDown(e: KeyboardEvent): void {
    this.cfg.audio.unlock()
    if (e.repeat) return
    if (this.gameOverShown) {
      if (e.key === 'Enter') {
        e.preventDefault()
        this.retry()
      }
      return
    }
    const k = e.key.toLowerCase()
    if (k in { arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1 }) {
      e.preventDefault()
      if (!this.paused && this.lastVM?.phase === 'INTERMISSION') {
        this.held.add(k)
      } else if (!this.paused) {
        this.screens.toast('HOME ROW ANCHORED — MOVEMENT IS AUTOMATIC', 'info')
      }
      return
    }
    if (k === ' ') {
      e.preventDefault()
      if (this.paused) return
      const cp = this.lastVM?.checkpoint
      if (this.lastVM?.phase === 'INTERMISSION' && cp?.reached && cp.phrase[cp.progress] === ' ') {
        if (this.keyQueue.length < 16) this.keyQueue.push(' ')
      } else {
        this.jumpQueued = true
      }
      return
    }
    if (e.key === 'Shift') {
      if (!this.paused) this.dashQueued = true
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      if (!this.paused) this.cycleCamera()
      return
    }
    if (e.code === 'Backquote' || e.key === 'Enter') {
      e.preventDefault()
      if (!this.paused) this.cycleTarget()
      return
    }
    if (e.key === 'Escape') {
      this.togglePause()
      return
    }
    const ch = e.key.length === 1 ? e.key.toUpperCase() : ''
    if (!ch) return
    if (this.paused || this.lastVM?.phase === 'ACTIVATING') return
    if (this.lastVM?.phase === 'INTERMISSION') {
      if (this.lastVM.checkpoint?.reached && /^[A-Z0-9]$/.test(ch)) {
        if (this.keyQueue.length < 16) this.keyQueue.push(ch)
      }
      return
    }
    if (!KEYS.includes(ch)) return
    if (this.keyQueue.length < 16) this.keyQueue.push(ch)
    this.predictFireFeedback(ch)
  }

  private cycleTarget(): void {
    const vm = this.lastVM
    if (!vm || vm.enemies.length <= 1) return
    // Never switch away from an active typing lock.
    if (vm.lockId >= 0 || this.lockFeedbackId >= 0) return
    if (this.sim) {
      this.manualCandidateId = this.sim.cycleCandidate(this.localId)
    } else if (this.host) {
      this.manualCandidateId = this.host.sim.cycleCandidate(this.localId)
    } else {
      const idx = vm.enemies.findIndex(e => e.id === (this.manualCandidateId >= 0 ? this.manualCandidateId : (vm.candidateId ?? -1)))
      this.manualCandidateId = vm.enemies[(idx + 1) % vm.enemies.length]!.id
    }
    this.cfg.audio.sfx('ui')
  }

  private cycleCamera(): void {
    this.vfx.cycleCameraMode()
    const label = this.vfx.cameraModeLabel()
    this.hud.setCameraMode(label)
    this.cfg.audio.sfx('ui')
    this.screens.toast(`CAMERA: ${label}`, 'info')
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.held.delete(e.key.toLowerCase())
  }

  private onBlur(): void {
    this.held.clear()
    if (this.cfg.mode === 'solo' || this.cfg.mode === 'daily') {
      if (this.running && !this.paused && !this.gameOverShown) this.togglePause()
    }
  }

  private buildInput(): InputState {
    const inp: InputState = {
      mx: (this.held.has('arrowright') ? 1 : 0) - (this.held.has('arrowleft') ? 1 : 0),
      mz: (this.held.has('arrowdown') ? 1 : 0) - (this.held.has('arrowup') ? 1 : 0),
      jump: this.jumpQueued,
      dash: this.dashQueued,
      key: this.keyQueue.shift() ?? null,
    }
    this.jumpQueued = false
    this.dashQueued = false
    return inp
  }

  /** Instant local feedback for typing: lock-preserving beam + sfx before the tick lands. */
  private predictFireFeedback(ch: string): void {
    const vm = this.lastVM
    if (!vm) return
    const activeId = vm.lockId >= 0 ? vm.lockId : this.lockFeedbackId
    const lock = activeId >= 0 ? vm.enemies.find(e => e.id === activeId) : undefined
    let target = null as (typeof vm.enemies)[number] | null
    if (lock) {
      // Strictly never switch mid-sequence while locked onto a live enemy.
      target = lock.seq[lock.ti] === ch ? lock : null
    } else {
      const p0 = vm.players[0]
      if (!p0) return
      const effCand = this.manualCandidateId >= 0 ? this.manualCandidateId : (vm.candidateId ?? -1)
      let bestScore = Infinity
      for (const e of vm.enemies) {
        if (e.seq[e.ti] !== ch) continue
        const d = Math.hypot(e.x - p0.x, e.z - p0.z)
        const danger = d < 16 ? (16 - d) * 1.1 : 0
        const threat = ((e.windup ?? 0) > 0 ? 18 : 0) + (e.kind === 'ELITE' ? 6 : e.kind === 'RUNNER' ? 4 : e.kind === 'FLANKER' ? 3 : 0)
        const prefer = e.id === effCand ? 26 : 0
        const lower = e.z > p0.z + 6 ? 4 : 0
        const s = d - danger - threat - (e.ti > 0 ? 8 : 0) - prefer - lower
        if (s < bestScore) { bestScore = s; target = e }
      }
    }
    if (!target) {
      this.cfg.audio.sfx('miss')
      this.vfx.addShake(0.15)
      this.lockFeedbackId = -1
      return
    }
    this.lockFeedbackId = target.id
    this.fireFlashT = 0.4
    this.cfg.audio.hitKey((vm.players[0]?.combo ?? 0) + 1)
    this.playerActors[this.localId]?.shoot()
    this.enemies.get(target.id)?.actor.hit()
    const from = this.playerActors[this.localId]?.muzzle() ?? new THREE.Vector3()
    const hitY = KINDS[target.kind].scale * 4.5
    this.vfx.showBeam(from, new THREE.Vector3(target.x, hitY, target.z), 0.1)
    this.vfx.impactFlash(from.x, from.y, from.z, 0xffd9a0, 0.75, 0.08)
    this.vfx.impactFlash(target.x, hitY, target.z, 0xffd9a0, 1.25, 0.11)
    this.vfx.sparkBurst(target.x, hitY * 0.75, target.z, 0xffd9a0, 7, 0.85)
    this.vfx.addKick(0.14)
  }

  /* ------------------------------------------------ loop ------------------------------------------------ */

  start(): void {
    this.running = true
    this.startedAt = performance.now()
    this.lastFrame = performance.now()
    this.cfg.audio.startMusic()
    this.raf = requestAnimationFrame(this.frame)
  }

  private frame = (now: number): void => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.frame)
    const raw = Math.min(50, now - this.lastFrame)
    this.lastFrame = now
    const realDt = Math.min(0.05, raw / 1000)
    let dt = Math.min(0.033, raw / 1000)

    // Quality governor: drop bloom if frames are consistently slow.
    this.frameMsEma += (raw - this.frameMsEma) * 0.02
    if (!this.qualityChecked && now - this.startedAt > 4000) {
      this.qualityChecked = true
      if (this.frameMsEma > 26 && this.cfg.renderer.quality === 'high') {
        this.cfg.renderer.setQuality('low')
        this.screens.toast('PERFORMANCE MODE: EFFECTS REDUCED', 'info')
      }
    }

    if (this.vfx.hitStop > 0) {
      this.vfx.hitStop -= dt
      dt *= 0.03
    }
    this.fireFlashT = Math.max(0, this.fireFlashT - dt)

    if (!this.paused) {
      if (this.client) {
        this.client.predict(dt, this.buildInputPredicted())
        this.client.sendInput(this.lastPredictedInput, now)
      } else if (this.host) {
        this.accumulator += dt
        let steps = 0
        while (this.accumulator >= FIXED_DT && steps < 5) {
          this.host.tick(FIXED_DT, this.buildInput())
          this.accumulator -= FIXED_DT
          steps++
        }
      } else if (this.sim) {
        this.accumulator += dt
        let steps = 0
        while (this.accumulator >= FIXED_DT && steps < 5) {
          const events = this.sim.events
          this.sim.step(FIXED_DT, [this.buildInput()])
          for (const e of events) this.handleEvent(e)
          this.sim.events.length = 0
          this.accumulator -= FIXED_DT
          steps++
        }
      }
    }

    const vm = this.buildVM()
    this.lastVM = vm
    this.syncScene(vm, dt)
    const stats = this.localStats()
    this.hud.update(
      vm,
      this.sim ? this.sim.threat() : this.client ? this.guestThreat(vm.kills) : 0.4,
      wpm(stats.correct, performance.now() - this.startedAt),
      accuracy(stats.correct, stats.wrong),
    )
    const combo = vm.players[0]?.combo ?? 0
    this.cfg.audio.setIntensity(Math.min(1, 0.2 + combo / 14))
    this.propFx.update(dt)
    this.vfx.update(dt, vm, vm.players[0] ?? { x: 0, z: 0, y: 0 }, realDt, this.lockLookTarget)
    const hasBoss = vm.bossMax > 0 && vm.enemies.some(e => e.kind === 'BOSS')
    this.labels.commit(this.renderer().camera, window.innerWidth, window.innerHeight, hasBoss)
    this.renderer().render()
  }

  private lastPredictedInput: InputState = emptyInput()

  private buildInputPredicted(): InputState {
    this.lastPredictedInput = this.buildInput()
    return this.lastPredictedInput
  }

  private lastVM: ViewModel | null = null

  private renderer(): GameRenderer {
    return this.cfg.renderer
  }

  private guestThreat(kills: number): number {
    return Math.min(1.5, 0.4 + Math.min(1, kills / 140) * 1.1)
  }

  private localStats(): { correct: number; wrong: number } {
    if (this.sim) {
      const p = this.sim.players[this.localId]!
      return { correct: p.correct, wrong: p.wrong }
    }
    if (this.client) {
      const s = this.client.selfState
      return { correct: s.correct, wrong: s.wrong }
    }
    return { correct: 0, wrong: 0 }
  }

  /* ------------------------------------------------ view model ------------------------------------------------ */

  private buildVM(): ViewModel {
    if (this.client) {
      const vm = this.client.view()
      return vm
    }
    const sim = this.host ? this.host.sim : this.sim!
    const players = sim.players.map(p => ({
      id: p.id,
      x: p.x, z: p.z, y: p.y, ang: p.ang,
      hp: p.hp, maxHp: p.maxHp, armor: p.armor, maxArmor: p.maxArmor,
      inv: p.inv, score: p.score, combo: p.combo,
      alive: p.alive, moving: p.moving, dashing: p.dashT > 0, dashCd: p.dashCd,
      slowed: p.slowed, hurtFlash: 0,
    }))
    if (this.localId === 1 && players.length > 1) players.reverse()
    const enemies = sim.enemies.map(e => ({
      id: e.id, kind: e.kind, x: e.x, z: e.z, y: e.y,
      ang: e.ang, vx: e.vx, vz: e.vz, stag: e.stag, windup: e.windup, recover: e.recover,
      ti: e.ti, seq: e.seq, hp: e.hp, maxhp: e.maxhp,
    }))
    const props = sim.props.filter(p => p.alive).map(p => ({
      id: p.id, kind: p.kind, expl: p.expl,
      x: p.x, z: p.z, y: p.y, rot: p.rot,
    }))
    const localSimPlayer = sim.players[this.localId]
    const acc = localSimPlayer ? accuracy(localSimPlayer.correct, localSimPlayer.wrong) : 100
    const cfg = waveConfig(sim.wave)
    return {
      time: sim.runClock,
      wave: sim.wave,
      kills: sim.kills,
      over: sim.over,
      phase: sim.phase,
      gameState: sim.gameState,
      campaignPhase: sim.campaignPhase,
      phaseName: cfg.phaseName,
      waveTotal: cfg.quota,
      waveRemaining: sim.remainingInWave(),
      totalWaves: CAMPAIGN_WAVES.length,
      bossPhase: sim.bossPhase,
      bossIntroT: sim.bossIntroT,
      mode: sim.mode,
      intermissionT: sim.intermissionT,
      intermissionMax: sim.intermissionMax,
      nextWave: sim.nextWave,
      checkpoint: sim.phase === 'INTERMISSION' || sim.phase === 'ACTIVATING'
        ? {
          x: CHECKPOINT_X,
          z: CHECKPOINT_Z,
          radius: CHECKPOINT_RADIUS,
          reached: sim.atCheckpoint(),
          phrase: sim.activationPhrase(),
          progress: sim.activationProgress,
          dist: sim.checkpointDist(this.localId),
        }
        : undefined,
      players,
      enemies,
      bullets: sim.bullets.map(b => ({ x: b.x, z: b.z, dx: b.dx, dz: b.dz })),
      shocks: sim.shocks.map(s => ({ x: s.x, z: s.z, r: s.r })),
      pickups: sim.pickups.map(p => ({ x: p.x, z: p.z, kind: p.kind })),
      bubbles: sim.bubbles,
      props,
      bossHp: sim.boss ? sim.boss.hp : 0,
      bossMax: sim.boss ? sim.boss.maxhp : 0,
      lockId: localSimPlayer?.lockId ?? -1,
      candidateId: sim.bestTargetId(this.localId),
      curriculum: sim.curriculum.snapshot(sim.wave, acc),
    }
  }

  /* ------------------------------------------------ events ------------------------------------------------ */

  private handleEvent(e: SimEvent): void {
    const vm = this.lastVM
    const local = this.localId
    switch (e.t) {
      case 'kill': {
        const color = KINDS[e.kind].color
        this.vfx.sparkBurst(e.x, 3, e.z, color, 26, 1.1)
        this.vfx.sparkBurst(e.x, 3, e.z, 0xffffff, 10, 1.25)
        this.vfx.impactFlash(e.x, 3.2, e.z, color, e.milestone ? 3.2 : 2.1, e.milestone ? 0.24 : 0.16)
        this.vfx.ring(e.x, e.z, color)
        if (e.combo >= 5) this.vfx.ring(e.x, e.z, 0xffd27a)
        this.world.boom(e.x, e.z, color)
        this.vfx.addTrauma(e.milestone ? 0.42 : 0.3)
        this.vfx.hitStop = e.milestone ? 0.055 : 0.035
        this.vfx.addKick(1)
        this.cfg.audio.sfx('boom')
        if (e.kind === 'BOSS') {
          this.cfg.audio.sfx('milestone')
          this.vfx.milestonePulse()
          this.vfx.ring(e.x, e.z, 0xef4444)
          this.vfx.ring(e.x, e.z, 0xf59e0b)
          this.vfx.ring(e.x, e.z, 0x38bdf8)
          this.vfx.sparkBurst(e.x, 6, e.z, 0xf59e0b, 36, 1.8)
          this.vfx.text('JUGGERNAUT ELIMINATED', e.x, 8.5, e.z)
        } else if (e.milestone) {
          this.cfg.audio.sfx('milestone')
          this.vfx.milestonePulse()
          const kills = this.lastKillCount(e)
          const major = kills > 0 && kills % 20 === 0
          this.vfx.ring(e.x, e.z, major ? 0x34d399 : 0x38bdf8)
          this.vfx.ring(e.x, e.z, 0xf59e0b)
          this.vfx.sparkBurst(e.x, 4, e.z, major ? 0x34d399 : 0x38bdf8, major ? 26 : 18, 1.55)
          this.vfx.text(major ? `OVERDRIVE ELIMINATION · ${kills}` : `ELIMINATION STREAK · ${kills}`, e.x, 6.5, e.z)
        } else if (e.by === local && e.combo > 0 && e.combo % 5 === 0) {
          this.cfg.audio.sfx('combo')
          this.vfx.ring(e.x, e.z, e.combo >= 20 ? 0x34d399 : 0x38bdf8)
          this.vfx.text(e.combo >= 20 ? `MASTERY ${e.combo}x` : `COMBO ${e.combo}x`, e.x, 6, e.z)
        } else if (e.by === local && e.speedKill) {
          this.vfx.text('FAST HANDS +50', e.x, 5.5, e.z)
        } else if (e.by === local) {
          this.vfx.text(KILL_MSGS[(Math.random() * KILL_MSGS.length) | 0], e.x, 5, e.z)
        }
        // Move actor to dying list with its ragdoll launch parameters.
        const view = this.enemies.get(e.id)
        if (view) {
          this.enemies.delete(e.id)
          this.labels.remove(e.id)
          view.actor.die()
          view.rag = {
            dx: e.dx ?? 0,
            dz: e.dz ?? 1,
            spin: e.spin ?? 5,
            vy: e.vy ?? 11,
            y: view.holder.position.y,
          }
          this.dying.push({ view, t: 0 })
        }
        break
      }
      case 'blast': {
        // Large tier (game-feel): heavy trauma, short hit-stop, fireball.
        const focus = vm?.players[0] ?? { x: 0, z: 0 }
        this.cfg.audio.sfx('blast')
        this.vfx.blast(e.x, e.z, e.r, focus)
        this.vfx.hitStop = Math.min(0.12, this.vfx.hitStop > 0 ? this.vfx.hitStop : 0.05)
        this.world.boom(e.x, e.z, 0xd97e2c, 26)
        this.world.boom(e.x + 2, e.z - 1, 0x552211, 14)
        this.vfx.sparkBurst(e.x, 2.5, e.z, 0xe8742c, 34, 2.1)
        this.vfx.sparkBurst(e.x, 2, e.z, 0xfff0d0, 12, 2.6)
        this.vfx.sparkBurst(e.x, 1.5, e.z, 0x3a362e, 18, 0.5)
        this.vfx.ring(e.x, e.z, 0xb9a67e)
        this.vfx.ring(e.x, e.z, 0xd97e2c)
        this.propFx.reapShells(e.x, e.z)
        // Guest: predict the launch locally so it is felt this frame.
        if (this.client) {
          this.client.applyBlast(e.x, e.z, BLAST_RADIUS, BLAST_POWER, BLAST_LAUNCH)
        }
        break
      }
      case 'mortar': {
        this.cfg.audio.sfx('mortar')
        this.propFx.spawnShell(e.x, e.z, e.vx, e.vz, e.vy)
        break
      }
      case 'hurt': {
        if (e.p === local) {
          this.screens.damageFlash()
          this.vfx.addTrauma(0.6)
          this.cfg.audio.sfx('damage')
          this.playerActors[local]?.hit()
        }
        const px = vm?.players.find(p => p.id === e.p)
        this.vfx.sparkBurst(e.x, 3, e.z, 0xff3355, 26, 1)
        if (px) this.vfx.ring(e.x, e.z, 0xff3355)
        break
      }
      case 'death': {
        if (e.p === local) {
          this.playerActors[local]?.die()
          this.screens.toast('YOU ARE OFFLINE — RUN ENDED', 'err')
        } else {
          this.screens.toast('PARTNER DOWN', 'err')
        }
        break
      }
      case 'wave': {
        this.cfg.audio.sfx('wave')
        const p = vm?.players[0]
        const cfg = waveConfig(e.w)
        this.hud.announce(`PHASE ${cfg.campaignPhase} · ${cfg.phaseName}`, cfg.label)
        this.vfx.text(cfg.label, p?.x ?? 0, 9, p?.z ?? 0)
        break
      }
      case 'boss': {
        this.cfg.audio.sfx('boss')
        this.vfx.text('JUGGERNAUT INBOUND', 0, 14, -20)
        break
      }
      case 'bossIntro': {
        this.cfg.audio.sfx('boss')
        this.hud.announce('PHASE 3 · FINAL BOSS ENCOUNTER', 'JUGGERNAUT OVERLORD INBOUND', 'boss')
        this.vfx.addTrauma(0.45)
        break
      }
      case 'bossphase': {
        this.cfg.audio.sfx('boss')
        this.vfx.text(`JUGGERNAUT PHASE ${e.phase}`, 0, 14, -20)
        const boss = vm?.enemies.find(x => x.kind === 'BOSS')
        if (boss) {
          this.vfx.ring(boss.x, boss.z, 0xff4422)
          this.vfx.impactFlash(boss.x, 6, boss.z, 0xff5533, 3.5, 0.25)
        }
        this.vfx.addTrauma(0.5)
        break
      }
      case 'pickup': {
        this.cfg.audio.sfx('pickup')
        const isArmor = e.kind === 'ARMOR'
        this.vfx.text(isArmor ? '+5 ARMOR' : '+6 HP', e.x, 5, e.z)
        this.vfx.sparkBurst(e.x, 2, e.z, isArmor ? 0x38bdf8 : 0x34d399, 18, 0.9)
        break
      }
      case 'phase': {
        if (e.phase === 'INTERMISSION') {
          this.lockFeedbackId = -1
          this.manualCandidateId = -1
          this.cfg.audio.sfx('wave')
          const isPhaseShift = e.gameState === 'PhaseTransition'
          const bonusParts: string[] = []
          if ((e.bonusArmor ?? 0) > 0) bonusParts.push(`+${e.bonusArmor} ARMOR`)
          if ((e.bonusHp ?? 0) > 0) bonusParts.push(`+${e.bonusHp} HP`)
          if ((e.bonusScore ?? 0) > 0) bonusParts.push(`+${e.bonusScore} PTS`)
          const sub = isPhaseShift
            ? `INCOMING PHASE ${e.campaignPhase}: ${e.phaseName ?? ''}${bonusParts.length ? ` · ${bonusParts.join(' ')}` : ''}`
            : `WAVE ${e.nextWave - 1} CLEARED${bonusParts.length ? ` · ${bonusParts.join(' ')}` : ''}`
          this.hud.announce(isPhaseShift ? 'PHASE TRANSITION' : `WAVE ${e.nextWave - 1} COMPLETE`, sub, 'ok')
          this.screens.toast(isPhaseShift
            ? `PHASE ${e.campaignPhase} NEXT (${e.phaseName ?? ''}) — RECOVERY UNLOCKED`
            : 'WAVE CLEAR — ARROW KEYS UNLOCKED FOR RECOVERY', 'ok')
        } else if (e.phase === 'ACTIVATING') {
          this.held.clear()
          this.keyQueue.length = 0
          this.cfg.audio.sfx('checkpoint')
          this.vfx.ring(CHECKPOINT_X, CHECKPOINT_Z, 0x34d399)
          this.vfx.sparkBurst(CHECKPOINT_X, 3.5, CHECKPOINT_Z, 0x38bdf8, 28, 1.4)
          this.screens.toast(`WAVE ${e.nextWave} ACTIVATED — RETURNING TO COMBAT POSITION`, 'ok')
        } else {
          this.held.clear()
        }
        break
      }
      case 'cp_hit': {
        this.cfg.audio.hitKey(e.progress + 3)
        this.vfx.sparkBurst(CHECKPOINT_X, 4, CHECKPOINT_Z, 0x34d399, 10, 0.7)
        break
      }
      case 'cp_miss': {
        this.cfg.audio.sfx('miss')
        this.hud.flashCheckpointError()
        break
      }
      case 'windup': {
        this.cfg.audio.sfx('windup')
        this.vfx.impactFlash(e.x, 4.4, e.z, 0xff4422, 1.1, 0.25)
        this.vfx.ring(e.x, e.z, 0xff4422)
        break
      }
      case 'shot': {
        this.cfg.audio.sfx('shoot')
        if (e.id !== undefined) this.enemies.get(e.id)?.actor.shoot()
        break
      }
      case 'shock': {
        this.cfg.audio.sfx('shock')
        this.vfx.addTrauma(0.4)
        const p = vm?.players[0]
        if (p) this.vfx.text('JUMP!', p.x, 9, p.z)
        break
      }
      case 'over': {
        this.handleGameOver(e.win)
        break
      }
    }
  }

  private lastKillCount(_e: SimEvent): number {
    const vm = this.lastVM
    return (vm?.kills ?? 0) + 1
  }

  private handleGameOver(win: boolean): void {
    if (this.overHandled) return
    this.overHandled = true
    this.cfg.audio.sfx(win ? 'win' : 'lose')
    this.cfg.audio.setIntensity(0)
    window.setTimeout(() => {
      if (!this.running || !this.overHandled) return
      const over: 1 | 2 = win ? 1 : 2
      const vm = this.lastVM ? { ...this.lastVM, over } : this.buildVM()
      this.gameOverShown = true
      const playersForStats = this.statsPlayers()
      this.screens.showGameOver(vm, playersForStats, performance.now() - this.startedAt, this.cfg.mode.toUpperCase(), this.cfg.seed, {
        onRetry: () => this.retry(),
        onMenu: () => {
          this.stop()
          this.cfg.onExitToMenu()
        },
        onShare: () => {
          const text = this.screens.getShareText()
          const url = `${location.origin}${location.pathname}?seed=${encodeURIComponent(this.cfg.seed)}`
          void navigator.clipboard?.writeText(`${text}\n${url}`)
            .then(() => this.screens.toast('RESULT COPIED — SEND IT TO A FRIEND', 'ok'))
            .catch(() => this.screens.toast('CLIPBOARD BLOCKED — SELECT & COPY MANUALLY', 'err'))
        },
      })
    }, win ? 2300 : 1100)
  }

  private statsPlayers(): import('../core/types').PlayerState[] {
    if (this.sim) return this.sim.players
    if (this.host) return this.host.sim.players
    if (this.client) {
      const s = this.client.selfState
      return [s as import('../core/types').PlayerState]
    }
    return []
  }

  /* ------------------------------------------------ scene sync ------------------------------------------------ */

  private syncScene(vm: ViewModel, dt: number): void {
    // Reconcile client lock prediction cleanly with authoritative sim lock.
    if (vm.lockId >= 0) {
      this.lockFeedbackId = vm.lockId
    } else if (this.lockFeedbackId >= 0 && !vm.enemies.some(e => e.id === this.lockFeedbackId)) {
      this.lockFeedbackId = -1
    }
    const activeLockId = vm.lockId >= 0 ? vm.lockId : this.lockFeedbackId
    const lockedEnemy = activeLockId >= 0 ? vm.enemies.find(e => e.id === activeLockId) : undefined
    if (this.manualCandidateId >= 0 && !vm.enemies.some(e => e.id === this.manualCandidateId)) {
      this.manualCandidateId = -1
    }
    const effCandId = this.manualCandidateId >= 0 ? this.manualCandidateId : (vm.candidateId ?? -1)
    const candidateEnemy = !lockedEnemy && effCandId >= 0
      ? vm.enemies.find(e => e.id === effCandId)
      : undefined
    const reticleTarget = lockedEnemy ?? candidateEnemy
    this.vfx.setLockReticle(
      reticleTarget ? reticleTarget.x : null,
      reticleTarget ? reticleTarget.z : null,
      reticleTarget ? KINDS[reticleTarget.kind].radius : 2,
      !!lockedEnemy,
    )
    this.lockLookTarget = lockedEnemy ? { x: lockedEnemy.x, z: lockedEnemy.z } : null

    // Players.
    vm.players.forEach((p, i) => {
      const holder = this.playerHolders[i]
      const actor = this.playerActors[i]
      if (!holder || !actor) return
      holder.position.set(p.x, p.y, p.z)
      let playerTurn = 0
      if (i === this.localId) {
        const wantAng = lockedEnemy
          ? Math.atan2(lockedEnemy.x - p.x, lockedEnemy.z - p.z)
          : p.ang
        let diff = wantAng - this.localAng
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        const stepAng = diff * Math.min(1, dt * 14)
        this.localAng += stepAng
        playerTurn = stepAng / Math.max(dt, 1e-4)
        holder.rotation.y = this.localAng
      } else {
        holder.rotation.y = p.ang
      }
      holder.visible = p.alive || i === this.localId
      actor.update(dt, {
        moving: p.moving && p.alive,
        aiming: i === this.localId && (this.lockFeedbackId >= 0 || vm.lockId >= 0 || this.fireFlashT > 0),
        speed: 15,
        air: p.y > 0.4,
        turnRate: playerTurn,
      })
    })
    // Landing thud: local player touched down from a real fall.
    {
      const p = vm.players[0]
      if (p) {
        const vy = (p.y - this.prevLocalY) / Math.max(dt, 1e-4)
        if (this.prevLocalY > 0.6 && p.y <= 0.05 && this.prevLocalVy < -18) {
          this.vfx.thud()
          this.vfx.addTrauma(0.22)
          this.cfg.audio.sfx('thud')
        }
        this.prevLocalY = p.y
        this.prevLocalVy = vy
      }
    }
    // Blink during invulnerability.
    const localHolder = this.playerHolders[this.localId]
    const localP = vm.players[0]
    if (localHolder && localP) {
      localHolder.visible = localP.alive && (localP.inv <= 0 || Math.floor(localP.inv * 14) % 2 === 0)
    }

    // Enemies: add/update/remove — height + flinch now physical.
    this.labels.beginFrame()
    const seen = new Set<number>()
    const focusP = vm.players[0] ?? { x: 0, z: 0 }
    for (const e of vm.enemies) {
      seen.add(e.id)
      let view = this.enemies.get(e.id)
      if (!view) {
        const holder = new THREE.Group()
        const actor = createActor(e.kind)
        holder.add(actor.root)
        this.renderer().scene.add(holder)
        view = { holder, actor, kind: e.kind }
        this.enemies.set(e.id, view)
        this.vfx.ring(e.x, e.z, KINDS[e.kind].color)
        this.vfx.sparkBurst(e.x, 0.6, e.z, 0xb9a67e, 6, 0.35)
      }
      view.holder.position.set(e.x, e.y, e.z)
      const nearest = vm.players.reduce((a, b) =>
        Math.hypot(a.x - e.x, a.z - e.z) < Math.hypot(b.x - e.x, b.z - e.z) ? a : b)
      const ang = e.ang ?? Math.atan2(nearest.x - e.x, nearest.z - e.z)
      let angDiff = ang - (view.lastAng ?? ang)
      while (angDiff > Math.PI) angDiff -= Math.PI * 2
      while (angDiff < -Math.PI) angDiff += Math.PI * 2
      const enemyTurn = angDiff / Math.max(dt, 1e-4)
      view.lastAng = ang
      view.holder.rotation.y = ang
      // Flinch when launched hard (knockback velocity estimate).
      const vel = Math.hypot(e.x - (view.lastX ?? e.x), e.z - (view.lastZ ?? e.z)) / Math.max(dt, 1e-4)
      if (e.y > 0.05 && vel > 24) view.actor.hit()
      view.lastX = e.x
      view.lastZ = e.z
      const vx = e.vx ?? 0
      const vz = e.vz ?? 0
      const moveSpeed = Math.hypot(vx, vz)
      // Lateral component in enemy local space for directional strafe lean.
      const rightX = Math.cos(ang)
      const rightZ = -Math.sin(ang)
      const strafe = Math.max(-1, Math.min(1, (vx * rightX + vz * rightZ) / Math.max(1, KINDS[e.kind].speed)))
      view.actor.update(dt, {
        moving: moveSpeed > 0.45 && (e.kind !== 'BOSS' || Math.hypot(nearest.x - e.x, nearest.z - e.z) > 24),
        aiming: KINDS[e.kind].gun,
        speed: moveSpeed,
        air: e.y > 0.5,
        strafe,
        turnRate: enemyTurn,
        stagger: (e.stag ?? 0) > 0.02,
        windup: Math.min(1, (e.windup ?? 0) / 0.55),
        recover: Math.min(1, (e.recover ?? 0) / 0.35),
        onStep: e.kind === 'BOSS' || e.kind === 'GRUNT'
          ? () => this.vfx.sparkBurst(e.x, 0.3, e.z, 0x8a8272, e.kind === 'BOSS' ? 5 : 2, e.kind === 'BOSS' ? 0.38 : 0.2)
          : undefined,
      })
      this.labels.submit({
        id: e.id,
        kind: e.kind,
        seq: e.seq,
        ti: e.ti,
        locked: this.lockFeedbackId === e.id,
        candidate: !lockedEnemy && candidateEnemy?.id === e.id,
        x: e.x,
        y: this.labels.labelY(e.kind) + e.y,
        z: e.z,
        dist: Math.hypot(e.x - focusP.x, e.z - focusP.z),
      })
    }
    for (const [id, view] of this.enemies) {
      if (!seen.has(id)) {
        this.enemies.delete(id)
        this.labels.remove(id)
        view.holder.removeFromParent()
        view.actor.die()
      }
    }

    // Dying actors: physical ragdoll — ballistic tumble with ground bounces.
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i]!
      d.t += dt
      const rag = d.view.rag
      if (rag) {
        rag.vy -= 70 * dt
        rag.y += rag.vy * dt
        if (rag.y <= 0 && rag.vy < 0) {
          if (rag.vy < -13) {
            rag.y = 0
            rag.vy = -rag.vy * 0.35
            rag.dx *= 0.6
            rag.dz *= 0.6
            this.vfx.sparkBurst(d.view.holder.position.x, 0.5, d.view.holder.position.z, 0x8a8272, 4, 0.3)
          } else {
            rag.y = 0
            rag.vy = 0
          }
        }
        d.view.holder.position.y = rag.y
        d.view.holder.position.x += rag.dx * 8 * dt
        d.view.holder.position.z += rag.dz * 8 * dt
        d.view.holder.rotation.x += rag.spin * dt
        d.view.holder.rotation.z += rag.spin * 0.4 * dt
      }
      d.view.actor.update(dt, { moving: false, aiming: false, speed: 0, air: (d.view.rag?.y ?? 0) > 0.5 })
      d.view.holder.scale.setScalar(Math.max(0.01, (1.7 - d.t) / 0.35 > 1 ? 1 : (1.7 - d.t) / 0.35))
      if (d.t > 1.7) {
        d.view.holder.removeFromParent()
        this.dying.splice(i, 1)
      }
    }

    // Bullets.
    this.syncBullets(vm)
    // Shockwaves.
    this.syncShocks(vm, dt)
    // Pickups.
    this.syncPickups(vm, dt)
    // Holographic Checkpoint Terminal (visible during intermission/activation).
    this.syncCheckpoint(vm, dt)
    // Dynamic combat-physics props (barrels, crates).
    this.propFx.sync(vm.props, dt)

    // Focus + world + vfx.
    const focus = vm.players[0] ?? { x: 0, z: 0, y: 0 }
    const bossActive = vm.bossMax > 0 && vm.enemies.some(e => e.kind === 'BOSS')
    const bossPhase = vm.bossMax > 0 ? (vm.bossHp >= 7 ? 1 : vm.bossHp >= 4 ? 2 : 3) : 1
    const cPhase = vm.campaignPhase ?? vm.wave
    this.propFx.setTheme(cPhase <= 1 ? 'atrium' : cPhase === 2 ? 'gallery' : 'chamber')
    this.world.setAtmosphere(cPhase, bossActive, vm.phase, bossPhase)
    const stats = this.localStats()
    this.world.update(dt, focus.x, focus.z, this.renderer().camera.position, {
      phase: cPhase,
      wave: vm.wave,
      kills: vm.kills,
      wpm: wpm(stats.correct, performance.now() - this.startedAt),
      accuracy: accuracy(stats.correct, stats.wrong),
      remaining: vm.waveRemaining ?? vm.enemies.length,
      gamePhase: vm.phase ?? 'COMBAT',
      bossPhase,
    })
    this.world.decayBoom(dt)
  }

  private syncBullets(vm: ViewModel): void {
    while (this.bulletPool.length < vm.bullets.length) {
      const m = new THREE.Mesh(BULLET_GEO, BULLET_MAT)
      this.renderer().scene.add(m)
      this.bulletPool.push(m)
    }
    this.bulletPool.forEach((m, i) => {
      const b = vm.bullets[i]
      if (!b) {
        m.visible = false
        return
      }
      m.visible = true
      m.position.set(b.x, 1.4, b.z)
      m.rotation.y = Math.atan2(b.dx, b.dz)
    })
  }

  private syncShocks(vm: ViewModel, _dt: number): void {
    while (this.shockPool.length < vm.shocks.length) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.94, 1, 64),
        new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
      )
      m.rotation.x = -Math.PI / 2
      this.renderer().scene.add(m)
      this.shockPool.push(m)
    }
    this.shockPool.forEach((m, i) => {
      const s = vm.shocks[i]
      if (!s) {
        m.visible = false
        return
      }
      m.visible = true
      m.position.set(s.x, 0.3, s.z)
      m.scale.setScalar(s.r)
      ;(m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (150 - s.r) / 60)
    })
  }

  private syncPickups(vm: ViewModel, dt: number): void {
    while (this.pickupPool.length < vm.pickups.length) {
      const root = new THREE.Group()

      // Variant 0: Futuristic Med Kit (emerald aura + medical cross).
      const healthGroup = new THREE.Group()
      const boxMat = new THREE.MeshStandardMaterial({ color: 0x0f2520, roughness: 0.35, metalness: 0.5, emissive: 0x10b981, emissiveIntensity: 0.45 })
      const crossMat = new THREE.MeshBasicMaterial({ color: 0x34d399 })
      const a = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 2.1), boxMat)
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.28, 2.2), crossMat)
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.05, 2.2), crossMat)
      const hRing = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.08, 8, 24), crossMat)
      hRing.rotation.x = Math.PI / 2
      healthGroup.add(a, c1, c2, hRing)

      // Variant 1: Futuristic Armor Core (cyan hexagonal shield module + orbiting ring).
      const armorGroup = new THREE.Group()
      const coreMat = new THREE.MeshStandardMaterial({ color: 0x0c1e33, roughness: 0.25, metalness: 0.75, emissive: 0x38bdf8, emissiveIntensity: 0.75 })
      const cyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      const hex = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 1.7, 6), coreMat)
      const aRing = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.09, 8, 24), cyanMat)
      aRing.rotation.x = Math.PI / 2
      armorGroup.add(hex, aRing)

      root.add(healthGroup, armorGroup)
      this.renderer().scene.add(root)
      this.pickupPool.push(root)
    }
    const t = performance.now() / 1000
    this.pickupPool.forEach((g, i) => {
      const p = vm.pickups[i]
      if (!p) {
        g.visible = false
        return
      }
      g.visible = true
      const isArmor = p.kind === 'ARMOR'
      if (g.children[0]) g.children[0].visible = !isArmor
      if (g.children[1]) g.children[1].visible = isArmor
      g.position.set(p.x, 1.9 + Math.sin(t * 3 + i) * 0.35, p.z)
      g.rotation.y += dt * 3
    })
  }

  private syncCheckpoint(vm: ViewModel, dt: number): void {
    const show = vm.phase === 'INTERMISSION' || vm.phase === 'ACTIVATING'
    this.checkpointGroup.visible = show
    if (!show) return
    const ready = !!vm.checkpoint?.reached || vm.phase === 'ACTIVATING'
    const col = ready ? 0x34d399 : 0x38bdf8
    this.checkpointRingMat.color.setHex(col)
    this.checkpointBeamMat.color.setHex(col)
    this.checkpointBeamMat.opacity = ready ? 0.28 : 0.16
    const h0 = this.checkpointRings[0]
    const h1 = this.checkpointRings[1]
    if (h0) {
      h0.rotation.z += dt * (ready ? 2.4 : 1.1)
      h0.rotation.y += dt * 0.7
    }
    if (h1) {
      h1.rotation.x += dt * (ready ? -2.2 : -1.0)
      h1.rotation.z += dt * 0.9
    }
  }

  /* ------------------------------------------------ lifecycle ------------------------------------------------ */

  togglePause(): void {
    if (this.gameOverShown || !this.running) return
    if (this.cfg.mode === 'coop-host' || this.cfg.mode === 'coop-guest') {
      this.screens.toast('CO-OP RUNS STAY LIVE — QUIT VIA MENU', 'info')
      return
    }
    this.paused = !this.paused
    if (this.paused) {
      this.screens.showPause({
        onResume: () => this.togglePause(),
        onRestart: () => {
          this.screens.hidePause()
          this.paused = false
          this.retry()
        },
        onMenu: () => {
          this.stop()
          this.cfg.onExitToMenu()
        },
      })
    } else {
      this.screens.hidePause()
      this.lastFrame = performance.now()
    }
  }

  retry(): void {
    if (this.cfg.mode === 'coop-guest') {
      this.screens.toast('ONLY THE HOST CAN RESTART A SQUAD RUN', 'info')
      return
    }
    this.screens.hideGameOver()
    this.screens.hidePause()
    this.gameOverShown = false
    this.overHandled = false
    this.paused = false
    this.startedAt = performance.now()
    this.accumulator = 0
    this.lockFeedbackId = -1
    this.held.clear()
    this.keyQueue.length = 0
    const seed = this.cfg.mode === 'solo' ? randomCode() : this.cfg.seed
    this.cfg.seed = seed
    const modeLabel = this.cfg.mode === 'daily' ? 'DAILY' : this.cfg.mode === 'solo' ? 'SOLO' : 'CO-OP'
    this.hud.setMode(modeLabel, this.cfg.mode === 'solo' ? '' : seed.toUpperCase())
    if (this.host) {
      this.host.restart(seed)
    } else if (this.sim) {
      this.sim = new Sim({ seed, playerCount: 1, names: [this.cfg.settings.name || 'PLAYER 1', 'PLAYER 2'] })
    }
    // Reset player actors.
    for (const a of this.playerActors) a.reset()
    this.vfx.resetCamera()
    this.propFx.clear()
    this.prevLocalY = 0
    this.prevLocalVy = 0
    this.cfg.audio.setIntensity(0.2)
  }

  stop(): void {
    this.running = false
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.keydown)
    window.removeEventListener('keyup', this.keyup)
    window.removeEventListener('blur', this.blur)
    document.removeEventListener('visibilitychange', this.blur)
    this.cfg.audio.stopMusic()
    this.labels.clear()
    this.hud.show(false)
    this.screens.hideGameOver()
    this.screens.hidePause()
    this.propFx.clear()
    this.world.dispose()
    this.cfg.renderer.scene.clear()
  }
}
