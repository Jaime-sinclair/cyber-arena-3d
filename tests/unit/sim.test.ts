import { describe, expect, it } from 'vitest'
import { Sim, pickKind } from '../../src/core/sim'
import { CHECKPOINT_X, CHECKPOINT_Z, COMBAT_ANCHOR_Z, COMBAT_FACING, KEYS, KINDS, OBSTACLES } from '../../src/core/constants'
import { emptyInput } from '../../src/core/types'
import { RNG } from '../../src/core/rng'

function drive(sim: Sim, ticks: number, input = emptyInput()): void {
  for (let i = 0; i < ticks; i++) sim.step(1 / 60, [input])
}

function firstEnemy(sim: Sim) {
  return sim.enemies[0]
}

describe('waves', () => {
  it('spawns enemies on first step, capped', () => {
    const sim = new Sim({ seed: 'w1', playerCount: 1 })
    drive(sim, 5)
    expect(sim.enemies.length).toBeGreaterThan(0)
    expect(sim.enemies.length).toBeLessThanOrEqual(14)
    expect(sim.enemies.every(e => e.seq === e.seq.toUpperCase())).toBe(true)
    expect(sim.enemies.every(e => e.seq.length >= 3)).toBe(true)
  })

  it('accepts uppercase keyboard input for generated training words', () => {
    const sim = new Sim({ seed: 'typing-input', playerCount: 1 })
    drive(sim, 5)
    const target = firstEnemy(sim)
    expect(target.seq.length).toBeGreaterThan(1)
    expect(sim.typeKey(0, target.seq[0]!)).toBe('advance')
  })

  it('transitions to wave 2 after wave 1 quota (12 kills); wave-2 enemies use 4-5 letter words', () => {
    const sim = new Sim({ seed: 'w2', playerCount: 1 })
    expect(sim.gameState).toBe('Ready')
    drive(sim, 5)
    expect(sim.gameState).toBe('WaveActive')
    sim.debugAddKills(12)
    drive(sim, 5)
    expect(sim.wave).toBe(2)
    expect(sim.campaignPhase).toBe(1)
    expect(sim.events.some(e => e.t === 'wave' && e.w === 2)).toBe(true)
    // Clear the wave-1 leftovers.
    for (const e of [...sim.enemies]) {
      while (sim.enemies.includes(e)) sim.debugTypeAt(0, e.seq[e.ti]!, e.id)
    }
    drive(sim, 5)
    expect(sim.enemies.length).toBeGreaterThan(0)
    for (const e of sim.enemies) {
      expect(e.seq.length).toBeGreaterThanOrEqual(4)
      expect(e.seq.length).toBeLessThanOrEqual(5)
    }
  })

  it('assigns dedicated single-type waves 1-3 and balanced 4-type hybrid in wave 4', () => {
    const rng = new RNG('mix')
    expect(Array.from({ length: 100 }, () => pickKind(1, rng)).every(k => k === 'RUNNER')).toBe(true)
    expect(Array.from({ length: 100 }, () => pickKind(2, rng)).every(k => k === 'GRUNT')).toBe(true)
    expect(Array.from({ length: 100 }, () => pickKind(3, rng)).every(k => k === 'FLANKER')).toBe(true)
    const wave4 = Array.from({ length: 2000 }, () => pickKind(4, rng))
    for (const kind of ['RUNNER', 'GRUNT', 'FLANKER', 'ELITE'] as const) {
      const count = wave4.filter(k => k === kind).length
      expect(count).toBeGreaterThan(400)
      expect(count).toBeLessThan(600)
    }
  })

  it('clears the field and summons the final boss in phase 3 (wave 5)', () => {
    const sim = new Sim({ seed: 'w5', playerCount: 1 })
    drive(sim, 5)
    sim.debugAddKills(64)
    drive(sim, 5)
    expect(sim.wave).toBe(5)
    expect(sim.campaignPhase).toBe(3)
    expect(sim.gameState).toBe('BossEncounter')
    expect(sim.boss).not.toBeNull()
    expect(sim.boss!.kind).toBe('BOSS')
    expect(sim.boss!.seq.length).toBe(7)
    expect(sim.enemies.filter(e => e.kind !== 'BOSS').length).toBe(0)
    expect(sim.events.some(e => e.t === 'boss')).toBe(true)
    expect(sim.events.some(e => e.t === 'bossIntro')).toBe(true)
  })

  it('same seed produces identical spawns', () => {
    const a = new Sim({ seed: 'same', playerCount: 1 })
    const b = new Sim({ seed: 'same', playerCount: 1 })
    drive(a, 30)
    drive(b, 30)
    expect(a.hash()).toBe(b.hash())
  })
})

describe('combat', () => {
  it('advances a letter, locks, and kills on completion', () => {
    const sim = new Sim({ seed: 'c1', playerCount: 1 })
    drive(sim, 5)
    const e = firstEnemy(sim)
    const pid = 0
    let guard = 0
    while (sim.enemies.includes(e) && guard++ < 50) {
      const ch = e.seq[e.ti]
      const r = sim.debugTypeAt(pid, ch, e.id)
      expect(r === 'advance' || r === 'complete').toBe(true)
    }
    expect(sim.enemies.includes(e)).toBe(false)
    expect(sim.kills).toBe(1)
    expect(sim.players[0]!.kills).toBe(1)
    expect(sim.players[0]!.score).toBeGreaterThan(0)
    expect(sim.players[0]!.correct).toBe(e.seq.length)
  })

  it('MISS BREAKS THE COMBO (the fix the original README promised)', () => {
    const sim = new Sim({ seed: 'c2', playerCount: 1 })
    drive(sim, 5)
    sim.debugAddKills(12)
    drive(sim, 5)
    // Cull wave-1 leftovers so wave-2 spawns refill the field.
    for (const e of [...sim.enemies]) {
      while (sim.enemies.includes(e)) sim.debugTypeAt(0, e.seq[e.ti]!, e.id)
    }
    drive(sim, 5)
    expect(sim.enemies.length).toBeGreaterThan(0)
    // Grab a wave-2 spawn (multi-letter word).
    const e = sim.enemies[0]!
    expect(e.seq.length).toBeGreaterThanOrEqual(4)
    // Advance one correct letter to build the lock + grow the combo.
    const comboBefore = sim.players[0]!.combo
    expect(sim.debugTypeAt(0, e.seq[0]!, e.id)).toBe('advance')
    expect(sim.players[0]!.combo).toBe(comboBefore + 1)
    expect(sim.players[0]!.lockId).toBe(e.id)
    // Type a wrong letter mid-sequence.
    const wrong = KEYS.find(k => k !== e.seq[1])!
    expect(sim.debugTypeAt(0, wrong, e.id)).toBe('miss')
    expect(sim.players[0]!.combo).toBe(0)
    expect(sim.players[0]!.wrong).toBe(1)
    expect(e.ti).toBe(0) // sequence reset
  })

  it('typing a key matching nothing counts as a miss', () => {
    const sim = new Sim({ seed: 'c3', playerCount: 1 })
    drive(sim, 5)
    // A guaranteed-free key exists outside the currently spawned sequences.
    const candidates = new Set(sim.enemies.map(e => e.seq[e.ti]))
    const dead = KEYS.find(k => !candidates.has(k))
    expect(dead).toBeDefined()
    const p = sim.players[0]!
    p.combo = 5
    expect(sim.typeKey(0, dead!)).toBe('miss')
    expect(p.combo).toBe(0)
    expect(p.wrong).toBe(1)
  })

  it('boss takes 10 sequences, changes phases, and ends the game when down', () => {
    const sim = new Sim({ seed: 'c4', playerCount: 1 })
    drive(sim, 5)
    sim.debugAddKills(100)
    drive(sim, 5)
    const boss = sim.boss!
    expect(boss.hp).toBe(10)
    let rounds = 0
    while (sim.boss && rounds++ < 40) {
      for (const ch of boss.seq) {
        if (!sim.boss) break
        sim.debugTypeAt(0, ch, boss.id)
      }
      drive(sim, 2)
    }
    expect(sim.boss).toBeNull()
    expect(sim.over).toBe(1) // win
    expect(rounds).toBe(10)
    // Phase events fired somewhere along the way.
    const phases = sim.events.filter(e => e.t === 'bossphase').map(e => (e as { phase: number }).phase)
    expect(phases).toContain(3)
  })

  it('combo multiplies kill score by the documented formula', () => {
    const sim = new Sim({ seed: 'c5', playerCount: 1 })
    drive(sim, 3)
    const a = sim.enemies[0]!
    const valA = KINDS[a.kind].value
    const before = sim.players[0]!.score
    for (const ch of a.seq) sim.debugTypeAt(0, ch, a.id)
    const gained = sim.players[0]!.score - before
    // Combo equals sequence length at the moment of the killing blow.
    expect(gained).toBe(Math.round(valA * (1 + a.seq.length * 0.25)))
  })
})

describe('determinism', () => {
  it('identical seeds + scripted inputs = identical hashes over 20 seconds', () => {
    const run = (seed: string) => {
      const sim = new Sim({ seed, playerCount: 2 })
      const rng = new RNG('inputs')
      for (let tick = 0; tick < 1200; tick++) {
        const inputs = [0, 1].map(() => ({
          mx: rng.int(3) - 1,
          mz: rng.int(3) - 1,
          jump: rng.chance(0.02),
          dash: rng.chance(0.01),
          key: rng.chance(0.25) ? KEYS[rng.int(KEYS.length)]! : null,
        }))
        sim.step(1 / 60, inputs)
        if (sim.over !== 0) break
      }
      return sim.hash()
    }
    expect(run('det-1')).toBe(run('det-1'))
    expect(run('det-1')).not.toBe(run('det-2'))
  })
})

describe('ai & steering', () => {
  it('spawns enemies outside obstacles and maintains non-overlapping separation', () => {
    const sim = new Sim({ seed: 'ai-safe', playerCount: 1 })
    drive(sim, 3)
    for (const e of sim.enemies) {
      const r = KINDS[e.kind].radius * 0.6
      const insideObstacle = OBSTACLES.some(
        o => e.x > o.x - o.hw - r && e.x < o.x + o.hw + r && e.z > o.z - o.hd - r && e.z < o.z + o.hd + r,
      )
      expect(insideObstacle).toBe(false)
    }
    drive(sim, 120)
    for (let i = 0; i < sim.enemies.length; i++) {
      for (let j = i + 1; j < sim.enemies.length; j++) {
        const a = sim.enemies[i]!
        const b = sim.enemies[j]!
        const d = Math.hypot(a.x - b.x, a.z - b.z)
        expect(d).toBeGreaterThan((KINDS[a.kind].radius + KINDS[b.kind].radius) * 0.7)
      }
    }
  })

  it('elites telegraph shots with a windup event before firing', () => {
    const sim = new Sim({ seed: 'ai-windup', playerCount: 1 })
    drive(sim, 3)
    sim.debugAddKills(44)
    drive(sim, 2)
    for (const e of [...sim.enemies]) {
      while (sim.enemies.includes(e)) sim.debugTypeAt(0, e.seq[e.ti]!, e.id)
    }
    sim.events.length = 0
    // Keep player alive & invulnerable-checked by stepping 6 seconds so an elite winds up and shoots.
    for (let i = 0; i < 360; i++) {
      sim.players[0]!.hp = 20
      sim.players[0]!.armor = 5
      sim.step(1 / 60, [emptyInput()])
    }
    const windups = sim.events.filter(e => e.t === 'windup')
    const shots = sim.events.filter(e => e.t === 'shot')
    expect(windups.length).toBeGreaterThan(0)
    expect(shots.length).toBeGreaterThan(0)
  })

  it('maintains stable target lock without jumping mid-word and clears invalid locks', () => {
    const sim = new Sim({ seed: 'lock-stable', playerCount: 1 })
    drive(sim, 5)
    expect(sim.enemies.length).toBeGreaterThanOrEqual(2)
    const a = sim.enemies[0]!
    const b = sim.enemies[1]!
    // Lock onto enemy a with its first letter.
    expect(sim.debugTypeAt(0, a.seq[0]!, a.id)).toBe('advance')
    expect(sim.players[0]!.lockId).toBe(a.id)

    // Pressing a different enemy's letter (that doesn't match a.seq[1]) must miss, NOT switch to b.
    const wrongForA = KEYS.find(k => k !== a.seq[1] && k === b.seq[0]) ?? KEYS.find(k => k !== a.seq[1])!
    expect(sim.typeKey(0, wrongForA)).toBe('miss')
    expect(sim.players[0]!.lockId).toBe(-1)
    expect(b.ti).toBe(0)

    // Re-lock onto a, then remove a externally (invalid target) -> lock clears cleanly.
    expect(sim.debugTypeAt(0, a.seq[0]!, a.id)).toBe('advance')
    expect(sim.players[0]!.lockId).toBe(a.id)
    sim.enemies.splice(sim.enemies.indexOf(a), 1)
    expect(sim.bestTargetId(0)).not.toBe(a.id)
    const next = sim.enemies[0]!
    expect(sim.typeKey(0, next.seq[0]!)).toBe('advance')
    expect(sim.players[0]!.lockId).toBe(next.id)
  })

  it('cycles standby candidate only when unlocked', () => {
    const sim = new Sim({ seed: 'cand-cycle', playerCount: 1 })
    drive(sim, 5)
    expect(sim.enemies.length).toBeGreaterThanOrEqual(2)
    const first = sim.bestTargetId(0)
    const second = sim.cycleCandidate(0)
    expect(second).not.toBe(first)
    // Lock onto first enemy, then cycleCandidate must NOT switch away from active lock.
    const e0 = sim.enemies[0]!
    sim.debugTypeAt(0, e0.seq[0]!, e0.id)
    expect(sim.cycleCandidate(0)).toBe(e0.id)
  })

  it('positions players in forward-facing combat stance and spawns enemies ahead', () => {
    const sim = new Sim({ seed: 'forward-stance', playerCount: 1 })
    const p = sim.players[0]!
    expect(p.z).toBe(COMBAT_ANCHOR_Z)
    expect(p.ang).toBeCloseTo(COMBAT_FACING, 5)
    drive(sim, 3)
    expect(sim.enemies.length).toBeGreaterThan(0)
    for (const e of sim.enemies) {
      expect(e.z).toBeLessThan(COMBAT_ANCHOR_Z)
    }
  })

  it('absorbs damage with Armor before Health (HP = 20) and unlocks exploration during intermission', () => {
    const sim = new Sim({ seed: 'hp-armor-phase', playerCount: 1 })
    const p = sim.players[0]!
    expect(p.hp).toBe(20)
    expect(p.maxHp).toBe(20)
    expect(p.armor).toBe(5)
    expect(sim.phase).toBe('COMBAT')

    // Arrow key movement is locked during active combat.
    const startZ = p.z
    sim.step(1 / 60, [{ mx: 0, mz: -1, jump: false, dash: false, key: null }])
    expect(p.z).toBe(startZ)

    // Clear 50 kills minus 1 remaining enemy, then kill the last enemy to enter INTERMISSION.
    drive(sim, 3)
    sim.kills = 49
    for (let i = sim.enemies.length - 1; i > 0; i--) {
      sim.enemies.splice(i, 1)
    }
    const last = sim.enemies[0]!
    sim.pendingWave = 2
    while (sim.enemies.includes(last)) sim.debugTypeAt(0, last.seq[last.ti]!, last.id)
    drive(sim, 1)
    expect(sim.phase).toBe('INTERMISSION')
    expect(sim.pickups.some(pk => pk.kind === 'HEALTH')).toBe(true)
    expect(sim.pickups.some(pk => pk.kind === 'ARMOR')).toBe(true)

    // Arrow keys move the player during INTERMISSION.
    const zBefore = p.z
    for (let i = 0; i < 20; i++) {
      sim.step(1 / 60, [{ mx: 0, mz: -1, jump: false, dash: false, key: null }])
    }
    expect(p.z).toBeLessThan(zBefore - 2)

    // Pickups restore Armor and Health cleanly.
    p.armor = 0
    p.hp = 12
    const hpDrop = sim.pickups.find(pk => pk.kind === 'HEALTH')!
    const armDrop = sim.pickups.find(pk => pk.kind === 'ARMOR')!
    p.x = hpDrop.x
    p.z = hpDrop.z
    drive(sim, 1)
    expect(p.hp).toBe(18)
    p.x = armDrop.x
    p.z = armDrop.z
    drive(sim, 1)
    expect(p.armor).toBe(5)
  })

  it('absorbs incoming damage with Armor before Health', () => {
    const sim = new Sim({ seed: 'armor-absorb', playerCount: 1 })
    const p = sim.players[0]!
    drive(sim, 2)
    // Park an enemy directly in contact with player: hit 1 drains Armor (5 -> 0), HP remains 20.
    const e1 = sim.enemies[0]!
    e1.x = p.x
    e1.z = p.z
    e1.y = 0
    drive(sim, 1)
    expect(p.armor).toBe(0)
    expect(p.hp).toBe(20)
    // Wait out invulnerability, hit 2 reduces HP (20 -> 15).
    p.inv = 0
    const e2 = sim.enemies[0]!
    e2.x = p.x
    e2.z = p.z
    e2.y = 0
    drive(sim, 1)
    expect(p.hp).toBe(15)
  })

  it('activates next wave via checkpoint typing cleanly without polluting combat stats', () => {
    const sim = new Sim({ seed: 'cp-activate', playerCount: 1 })
    const p = sim.players[0]!
    drive(sim, 3)
    const correctBefore = p.correct
    const wrongBefore = p.wrong

    sim.debugEnterIntermission(2)
    expect(sim.phase).toBe('INTERMISSION')
    expect(sim.atCheckpoint()).toBe(false)

    // Typing away from checkpoint must be ignored.
    sim.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: 'W' }])
    expect(sim.activationProgress).toBe(0)

    // Move player to checkpoint terminal.
    p.x = CHECKPOINT_X
    p.z = CHECKPOINT_Z
    expect(sim.atCheckpoint()).toBe(true)

    // Mistyping resets checkpoint sequence ONLY — must never count as a combat miss.
    sim.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: 'Z' }])
    expect(sim.activationProgress).toBe(0)
    expect(p.wrong).toBe(wrongBefore)

    // Type "WAVE2" (auto-skipping space cleanly) -> enters ACTIVATING then returns to COMBAT Wave 2.
    for (const ch of ['W', 'A', 'V', 'E', '2']) {
      sim.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: ch }])
    }
    expect(sim.phase).toBe('ACTIVATING')
    expect(p.correct).toBe(correctBefore)
    expect(p.wrong).toBe(wrongBefore)

    // Finish the cinematic transition (~1.1s).
    drive(sim, 80)
    expect(sim.phase).toBe('COMBAT')
    expect(sim.wave).toBe(2)
    expect(p.z).toBe(COMBAT_ANCHOR_Z)
    expect(p.ang).toBeCloseTo(COMBAT_FACING, 5)
    expect(sim.enemies.length).toBeGreaterThan(0)
  })

  it('fans advancing enemies across lanes and honors manual candidate preference on shared letters', () => {
    const sim = new Sim({ seed: 'stage3-ai', playerCount: 1 })
    drive(sim, 5)
    expect(sim.enemies.length).toBeGreaterThanOrEqual(2)
    // Shared starting letter tie-breaker: selecting eB as candidate prioritizes eB on first key press.
    const eA = sim.enemies[0]!
    const eB = sim.enemies[1]!
    eA.seq = 'ASK'
    eB.seq = 'ART'
    eA.x = -6; eA.z = 26
    eB.x = 6; eB.z = 16
    // Cycle until eB is preferred standby candidate.
    let guard = 0
    while (sim.bestTargetId(0) !== eB.id && guard++ < sim.enemies.length + 2) {
      sim.cycleCandidate(0)
    }
    expect(sim.bestTargetId(0)).toBe(eB.id)
    expect(sim.typeKey(0, 'A')).toBe('advance')
    expect(sim.players[0]!.lockId).toBe(eB.id)
  })

  it('recharges +1 Armor at 10x combo mastery and fires elimination milestones', () => {
    const sim = new Sim({ seed: 'stage7-mastery', playerCount: 1 })
    const p = sim.players[0]!
    drive(sim, 3)
    p.armor = 2
    p.combo = 9
    const e = sim.enemies[0]!
    expect(sim.typeKey(0, e.seq[0]!)).toBe('advance')
    expect(p.combo).toBe(10)
    expect(p.armor).toBe(3)
    // 10th kill sets milestone flag on kill event.
    sim.kills = 9
    while (sim.enemies.includes(e)) sim.debugTypeAt(0, e.seq[e.ti]!, e.id)
    const killEv = sim.events.find(ev => ev.t === 'kill') as { milestone?: boolean } | undefined
    expect(killEv?.milestone).toBe(true)
  })

  it('telegraphs boss shockwaves with windup before release and clears hazards on defeat', () => {
    const sim = new Sim({ seed: 'stage8-boss', playerCount: 1 })
    drive(sim, 3)
    sim.debugAddKills(100)
    sim.events.length = 0
    // Step 4.2 seconds: boss shockwave triggers windup event prior to shockwave release.
    drive(sim, 260)
    const windupIdx = sim.events.findIndex(ev => ev.t === 'windup' && ev.kind === 'BOSS')
    const shockIdx = sim.events.findIndex(ev => ev.t === 'shock')
    expect(windupIdx).toBeGreaterThanOrEqual(0)
    expect(shockIdx).toBeGreaterThan(windupIdx)

    // Defeating the boss clears active hazards cleanly.
    const boss = sim.boss!
    while (sim.boss) {
      for (const ch of boss.seq) {
        if (!sim.boss) break
        sim.debugTypeAt(0, ch, boss.id)
      }
      drive(sim, 1)
    }
    expect(sim.over).toBe(1)
    expect(sim.gameState).toBe('Victory')
    expect(sim.shocks.length).toBe(0)
    expect(sim.bullets.length).toBe(0)
  })

  it('enforces finite wave quotas without endless spawning and progresses through PhaseTransition to Victory and GameOver', () => {
    const sim = new Sim({ seed: 'campaign-flow', playerCount: 1 })
    expect(sim.gameState).toBe('Ready')
    drive(sim, 3)
    expect(sim.gameState).toBe('WaveActive')
    expect(sim.wave).toBe(1)

    const clearCombatWave = (s: Sim): Set<string> => {
      const seenKinds = new Set<string>()
      let g = 0
      while (s.phase === 'COMBAT' && g++ < 200) {
        for (const e of s.enemies) seenKinds.add(e.kind)
        while (s.enemies.length > 0) {
          const e = s.enemies[0]!
          seenKinds.add(e.kind)
          while (s.enemies.includes(e)) s.debugTypeAt(0, e.seq[e.ti]!, e.id)
        }
        drive(s, 2)
      }
      return seenKinds
    }

    // Clear all 12 Wave 1 enemies: RUNNER only.
    const w1Kinds = clearCombatWave(sim)
    expect([...w1Kinds]).toEqual(['RUNNER'])
    expect(sim.waveSpawned).toBe(12)
    expect(sim.phase).toBe('INTERMISSION')
    expect(sim.gameState).toBe('WaveCompleted')
    expect(sim.nextWave).toBe(2)

    const completeCheckpoint = (s: Sim, targetWave: number): void => {
      const p0 = s.players[0]!
      p0.x = CHECKPOINT_X
      p0.z = CHECKPOINT_Z
      for (const ch of `WAVE${targetWave}`) {
        s.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: ch }])
      }
      drive(s, 75)
    }

    // Activate Wave 2 -> GRUNT only -> clear Wave 2 -> PhaseTransition into Phase 2 (Wave 3 Heavy Assault).
    completeCheckpoint(sim, 2)
    expect(sim.wave).toBe(2)
    expect(sim.gameState).toBe('WaveActive')
    const w2Kinds = clearCombatWave(sim)
    expect([...w2Kinds]).toEqual(['GRUNT'])
    expect(sim.gameState).toBe('PhaseTransition')
    expect(sim.nextWave).toBe(3)

    // Activate Wave 3 (Phase 2) -> FLANKER only -> complete -> Wave 4.
    completeCheckpoint(sim, 3)
    expect(sim.wave).toBe(3)
    expect(sim.campaignPhase).toBe(2)
    const w3Kinds = clearCombatWave(sim)
    expect([...w3Kinds]).toEqual(['FLANKER'])
    expect(sim.nextWave).toBe(4)

    // Activate Wave 4 (Phase 2) -> Hybrid (RUNNER + GRUNT(2HP) + FLANKER + ELITE) -> Wave 5.
    completeCheckpoint(sim, 4)
    expect(sim.wave).toBe(4)
    const heavy = sim.enemies.find(e => e.kind === 'GRUNT')
    expect(heavy?.maxhp).toBe(2)
    const w4Kinds = clearCombatWave(sim)
    for (const k of ['RUNNER', 'GRUNT', 'FLANKER', 'ELITE']) expect(w4Kinds.has(k)).toBe(true)
    expect(sim.nextWave).toBe(5)

    // Activate Wave 5 (Final Boss) via checkpoint and defeat Boss -> Victory; separate run verifies GameOver.
    completeCheckpoint(sim, 5)
    expect(sim.wave).toBe(5)
    expect(sim.gameState).toBe('BossEncounter')
    const boss = sim.boss!
    while (sim.boss) {
      for (const ch of boss.seq) {
        if (!sim.boss) break
        sim.debugTypeAt(0, ch, boss.id)
      }
      drive(sim, 1)
    }
    expect(sim.gameState).toBe('Victory')
    expect(sim.over).toBe(1)

    const loseSim = new Sim({ seed: 'lose-state', playerCount: 1 })
    drive(loseSim, 3)
    loseSim.players[0]!.hp = 0
    loseSim.players[0]!.alive = false
    drive(loseSim, 1)
    expect(loseSim.gameState).toBe('GameOver')
    expect(loseSim.over).toBe(2)
  })

  it('never bypasses checkpoint typing on timer expiration, proximity alone, or activateNextWave()', () => {
    const sim = new Sim({ seed: 'cp-no-bypass', playerCount: 1 })
    const p = sim.players[0]!
    drive(sim, 3)

    sim.debugEnterIntermission(2)
    sim.events.length = 0
    expect(sim.phase).toBe('INTERMISSION')
    expect(sim.wave).toBe(1)

    // Move onto checkpoint without typing, then let intermission timer expire past 25s -> still INTERMISSION.
    p.x = CHECKPOINT_X
    p.z = CHECKPOINT_Z
    expect(sim.atCheckpoint()).toBe(true)
    drive(sim, 60 * 30)
    expect(sim.intermissionT).toBe(0)
    expect(sim.phase).toBe('INTERMISSION')
    expect(sim.wave).toBe(1)
    expect(sim.events.some(ev => ev.t === 'phase' || ev.t === 'wave')).toBe(false)

    // Direct activateNextWave() call without completing typing must not advance the wave.
    expect(sim.activateNextWave()).toBe(false)
    expect(sim.phase).toBe('INTERMISSION')
    expect(sim.wave).toBe(1)

    // Partial/mistyped input resets progress and does not advance.
    sim.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: 'W' }])
    sim.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: 'X' }])
    expect(sim.activationProgress).toBe(0)
    expect(sim.phase).toBe('INTERMISSION')

    // Completing the exact activation phrase once authorizes exactly one ACTIVATING -> COMBAT transition.
    sim.events.length = 0
    for (const ch of ['W', 'A', 'V', 'E', '2']) {
      sim.step(1 / 60, [{ mx: 0, mz: 0, jump: false, dash: false, key: ch }])
    }
    expect(sim.phase).toBe('ACTIVATING')
    // Duplicate beginWaveActivation calls during activation must be ignored cleanly.
    sim.beginWaveActivation()
    drive(sim, 80)

    const actEvents = sim.events.filter(ev => ev.t === 'phase' && ev.phase === 'ACTIVATING')
    const combatEvents = sim.events.filter(ev => ev.t === 'phase' && ev.phase === 'COMBAT')
    const waveEvents = sim.events.filter(ev => ev.t === 'wave')
    expect(actEvents.length).toBe(1)
    expect(combatEvents.length).toBe(1)
    expect(waveEvents.length).toBe(1)
    expect(sim.phase).toBe('COMBAT')
    expect(sim.wave).toBe(2)
  })
})
