/**
 * DOM HUD. Elements are built once and updated through dirty-checked
 * setters, so a 60fps update loop costs almost nothing.
 */
import { ARMOR_MAX, HP_MAX } from '../core/constants'
import { formatClock, formatScore, rank } from '../core/stats'
import type { ViewModel } from '../core/types'

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

export interface HudCallbacks {
  onPause(): void
  onCycleCamera?: () => void
}

export class Hud {
  readonly root: HTMLElement
  private readonly hpFill: HTMLElement
  private readonly hpVal: HTMLElement
  private readonly armorFill: HTMLElement
  private readonly armorVal: HTMLElement
  private readonly timeEl: HTMLElement
  private readonly phaseEl: HTMLElement
  private readonly waveEl: HTMLElement
  private readonly phaseBanner: HTMLElement
  private readonly phaseBannerTitle: HTMLElement
  private readonly phaseBannerSub: HTMLElement
  private phaseBannerHideAt = 0
  private readonly scoreEl: HTMLElement
  private readonly comboEl: HTMLElement
  private readonly comboWrap: HTMLElement
  private readonly statusEl: HTMLElement
  private readonly killsEl: HTMLElement
  private readonly threatFill: HTMLElement
  private readonly overclockFill: HTMLElement
  private readonly wpmEl: HTMLElement
  private readonly dashFill: HTMLElement
  private readonly targetEl: HTMLElement
  private readonly tkPlate: HTMLElement
  private readonly bossBar: HTMLElement
  private readonly bossTitleEl: HTMLElement
  private readonly bossHpEl: HTMLElement
  private readonly bossFill: HTMLElement
  private readonly partnerChip: HTMLElement
  private readonly partnerName: HTMLElement
  private readonly partnerScore: HTMLElement
  private readonly partnerLives: HTMLElement
  private readonly modeEl: HTMLElement
  private readonly seedEl: HTMLElement
  private readonly camChip: HTMLButtonElement
  private readonly currLevelEl: HTMLElement
  private readonly currDiffEl: HTMLElement
  private readonly currMasteredEl: HTMLElement
  private readonly currRemainEl: HTMLElement
  private readonly currAccEl: HTMLElement
  private readonly currFill: HTMLElement
  private readonly metersEl: HTMLElement
  private readonly statsEl: HTMLElement
  private readonly currPanel: HTMLElement
  private readonly hintEl: HTMLElement
  private readonly interBanner: HTMLElement
  private readonly interTimerEl: HTMLElement
  private readonly interMetaEl: HTMLElement
  private readonly interArrowEl: HTMLElement
  private readonly interDirText: HTMLElement
  private readonly cpPrompt: HTMLElement
  private readonly cpPhraseEl: HTMLElement
  private readonly cpFill: HTMLElement
  private cpErrTimer = 0
  private cpStateKey = ''
  private cache = new Map<string, string>()
  private partnerVisible = false

  constructor(parent: HTMLElement, cb: HudCallbacks) {
    parent.querySelector('#hud')?.remove()
    this.root = el('div')
    this.root.id = 'hud'
    this.root.style.display = 'none'

    // Top-left: Health & Armor Shield bars + Sprint
    const tl = el('div', 'u p hud-tl')
    const hpRow = el('div', 'vital-row')
    hpRow.append(el('span', 'hud-label', 'HP'))
    this.hpVal = el('span', 'vital-val', `${HP_MAX}/${HP_MAX}`)
    hpRow.append(this.hpVal)
    this.hpFill = el('i')
    const hpBar = el('div', 'vital-bar hp')
    hpBar.append(this.hpFill)
    tl.append(hpRow, hpBar)

    const armRow = el('div', 'vital-row')
    armRow.append(el('span', 'hud-label', 'ARMOR'))
    this.armorVal = el('span', 'vital-val', `5/${ARMOR_MAX}`)
    armRow.append(this.armorVal)
    this.armorFill = el('i')
    const armBar = el('div', 'vital-bar armor')
    armBar.append(this.armorFill)
    tl.append(armRow, armBar)

    const dash = el('div', 'dash-row')
    dash.append(el('span', 'hud-label', 'SPRINT'))
    this.dashFill = el('i')
    const dashBar = el('div', 'dash-bar')
    dashBar.append(this.dashFill)
    dash.append(dashBar)
    tl.append(dash)

    // Top-center: phase badge + clock + wave/remaining
    const tc = el('div', 'u p hud-tc')
    this.phaseEl = el('span', 'hud-phase', 'PHASE 1 · STANDARD COMBAT')
    this.timeEl = el('b', 'hud-time', '00:00')
    this.waveEl = el('span', 'hud-sub', 'WAVE 1/5 · 12 LEFT')
    tc.append(this.phaseEl, this.timeEl, this.waveEl)

    // Top-right: score
    const tr = el('div', 'u p hud-tr')
    tr.append(el('span', 'hud-label', 'SCORE'))
    this.scoreEl = el('b', 'hud-score', '0')
    tr.append(this.scoreEl)

    // Phase / Wave announcement banner (brief non-blocking banner)
    this.phaseBanner = el('div', 'u phase-banner')
    this.phaseBanner.style.display = 'none'
    this.phaseBannerTitle = el('b', 'pb-title', '')
    this.phaseBannerSub = el('span', 'pb-sub', '')
    this.phaseBanner.append(this.phaseBannerTitle, this.phaseBannerSub)

    // Boss bar (hidden until Phase 3 Final Boss)
    this.bossBar = el('div', 'u p boss-bar')
    this.bossBar.style.display = 'none'
    const bossHead = el('div', 'boss-head')
    this.bossTitleEl = el('span', 'boss-title', 'JUGGERNAUT')
    this.bossHpEl = el('span', 'boss-hp', '10/10')
    bossHead.append(this.bossTitleEl, this.bossHpEl)
    this.bossBar.append(bossHead)
    const bar = el('div', 'bar')
    this.bossFill = el('i')
    bar.append(this.bossFill)
    this.bossBar.append(bar)

    // Left rail: streak
    this.comboWrap = el('div', 'u combo-wrap')
    this.comboWrap.append(el('span', 'combo-label', 'STREAK'))
    this.comboEl = el('b', 'combo-val', '0x')
    this.comboWrap.append(this.comboEl)

    // Left rail: meters
    const meters = el('div', 'u meters')
    const threat = el('div', 'meter')
    threat.append(el('span', 'hud-label', 'THREAT'))
    this.threatFill = el('i')
    const tb = el('div', 'meter-bar')
    tb.append(this.threatFill)
    threat.append(tb)
    const oc = el('div', 'meter')
    oc.append(el('span', 'hud-label', 'ADRENALINE'))
    this.overclockFill = el('i')
    const ob = el('div', 'meter-bar oc')
    ob.append(this.overclockFill)
    oc.append(ob)
    meters.append(threat, oc)
    this.metersEl = meters

    // Left rail: run stats
    const st = el('div', 'u runstats')
    this.statsEl = st
    this.killsEl = el('b', '', '0')
    this.wpmEl = el('b', '', '0')
    st.append(el('span', '', 'KILLS '), this.killsEl, el('br'), el('span', '', 'WPM/ACC '), this.wpmEl)

    // Right: partner chip (co-op)
    this.partnerChip = el('div', 'u p partner')
    this.partnerChip.style.display = 'none'
    this.partnerName = el('span', 'partner-name', '')
    this.partnerScore = el('b', 'partner-score', '0')
    this.partnerLives = el('span', 'partner-lives', '')
    this.partnerChip.append(this.partnerName, this.partnerScore, this.partnerLives)

    // Right rail: curriculum progression placard
    const curr = el('div', 'u p curr-panel')
    this.currPanel = curr
    const currHead = el('div', 'curr-head')
    currHead.append(el('span', 'hud-label', 'CURRICULUM'))
    this.currLevelEl = el('b', 'curr-level', 'BEGINNER')
    currHead.append(this.currLevelEl)
    this.currDiffEl = el('div', 'curr-diff', 'HOME ROW · 3–4 CH')
    const currBar = el('div', 'curr-bar')
    this.currFill = el('i')
    currBar.append(this.currFill)
    const currStats = el('div', 'curr-stats')
    this.currMasteredEl = el('b', '', '0')
    this.currRemainEl = el('b', '', '0')
    this.currAccEl = el('b', '', '100%')
    currStats.append(
      el('span', '', 'MASTERED '), this.currMasteredEl,
      el('span', '', ' · LEFT '), this.currRemainEl,
      el('br'),
      el('span', '', 'VOCAB ACC '), this.currAccEl,
    )
    curr.append(currHead, this.currDiffEl, currBar, currStats)

    // Camera mode chip (clickable + Tab)
    this.camChip = document.createElement('button')
    this.camChip.className = 'u p cam-chip'
    this.camChip.type = 'button'
    this.camChip.textContent = 'CAM · STANDARD [TAB]'
    this.camChip.addEventListener('click', () => cb.onCycleCamera?.())

    // Mode / seed chip
    const modeChip = el('div', 'u p mode-chip')
    this.modeEl = el('span', '', '')
    this.seedEl = el('span', 'seed', '')
    modeChip.append(this.modeEl, this.seedEl)

    // Next-key plate
    this.tkPlate = el('div', 'u p tk-plate')
    this.targetEl = el('b', '', '-')
    this.tkPlate.append(this.targetEl, el('small', '', 'NEXT KEY'))

    // Intermission recovery timer + directional checkpoint tracker (hidden during combat)
    this.interBanner = el('div', 'u p inter-banner')
    this.interBanner.style.display = 'none'
    this.interTimerEl = el('b', 'inter-timer', 'RECOVERY 25S')
    this.interMetaEl = el('span', 'inter-meta', 'COLLECT HEALTH & ARMOR')
    const cpNav = el('div', 'inter-nav')
    this.interArrowEl = el('span', 'inter-arrow', '▲')
    this.interDirText = el('span', 'inter-dir', 'CHECKPOINT 80M')
    cpNav.append(this.interArrowEl, this.interDirText)
    this.interBanner.append(this.interTimerEl, this.interMetaEl, cpNav)

    // Checkpoint type-to-activate terminal overlay (hidden until checkpoint reached)
    this.cpPrompt = el('div', 'u p cp-prompt')
    this.cpPrompt.style.display = 'none'
    this.cpPrompt.append(el('span', 'cp-head', 'NEXT WAVE READY'))
    this.cpPhraseEl = el('div', 'cp-phrase')
    const cpBar = el('div', 'cp-bar')
    this.cpFill = el('i')
    cpBar.append(this.cpFill)
    this.cpPrompt.append(this.cpPhraseEl, cpBar, el('small', 'cp-sub', 'ACTIVATE COMBAT SEQUENCE'))

    // Status line + controls hint
    const bottom = el('div', 'u hud-bottom')
    this.statusEl = el('div', 'p status', 'RANGE HOT')
    const hint = el('div', 'p hint', 'HOME ROW ANCHORED · SPACE JUMP · SHIFT SPRINT · TAB CAMERA · ESC PAUSE')
    this.hintEl = hint
    bottom.append(this.statusEl, hint)

    const pauseBtn = el('button', 'u pause-btn', 'II')
    pauseBtn.setAttribute('aria-label', 'Pause')
    pauseBtn.addEventListener('click', cb.onPause)

    this.root.append(tl, tc, tr, this.phaseBanner, this.bossBar, this.interBanner, this.comboWrap, meters, st, this.partnerChip, curr, this.camChip, modeChip, this.tkPlate, this.cpPrompt, bottom, pauseBtn)
    parent.append(this.root)
  }

  announce(title: string, sub = '', tone: 'info' | 'ok' | 'boss' = 'info'): void {
    this.phaseBanner.className = `u phase-banner${tone === 'info' ? '' : ` ${tone}`}`
    this.phaseBannerTitle.textContent = title
    this.phaseBannerSub.textContent = sub
    this.phaseBannerSub.style.display = sub ? 'block' : 'none'
    this.phaseBanner.style.display = 'flex'
    this.phaseBannerHideAt = performance.now() + 2600
  }

  flashCheckpointError(): void {
    this.cpErrTimer = performance.now() + 340
    this.cpPrompt.classList.add('err')
  }

  private set(node: HTMLElement, key: string, value: string): void {
    if (this.cache.get(key) === value) return
    this.cache.set(key, value)
    node.textContent = value
  }

  show(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none'
  }

  setMode(mode: string, seed: string): void {
    this.set(this.modeEl, 'mode', mode)
    this.set(this.seedEl, 'seed', seed ? ` / ${seed}` : '')
  }

  setPartner(name: string): void {
    this.partnerVisible = true
    this.partnerChip.style.display = 'block'
    this.set(this.partnerName, 'pname', name)
  }

  setCameraMode(label: string): void {
    this.set(this.camChip, 'cam', `CAM · ${label} [TAB]`)
  }

  update(vm: ViewModel, threat: number, wpmVal: number, accVal: number): void {
    const p = vm.players[0]
    if (p) {
      const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100))
      const armPct = Math.max(0, Math.min(100, (p.armor / p.maxArmor) * 100))
      this.set(this.hpVal, 'hpv', `${p.hp}/${p.maxHp}`)
      this.hpFill.style.width = `${hpPct}%`
      this.hpFill.classList.toggle('low', p.hp <= 6)
      this.hpFill.classList.toggle('mid', p.hp > 6 && p.hp <= 12)
      this.set(this.armorVal, 'armv', `${p.armor}/${p.maxArmor}`)
      this.armorFill.style.width = `${armPct}%`
      this.set(this.scoreEl, 'score', formatScore(p.score))
      const combo = p.combo
      this.set(this.comboEl, 'combo', `${combo}x`)
      this.comboWrap.classList.toggle('hot', combo >= 7)
      this.comboWrap.classList.toggle('mastery', combo >= 15)
      this.overclockFill.style.width = `${Math.min(100, (combo / 12) * 100)}%`
      this.dashFill.style.width = `${Math.min(100, (1 - p.dashCd / 1.8) * 100)}%`
    }
    const totalW = vm.totalWaves ?? 5
    const cPhase = vm.campaignPhase ?? (vm.wave >= 5 ? 3 : vm.wave >= 3 ? 2 : 1)
    const pName = vm.phaseName ?? (cPhase === 3 ? 'FINAL BOSS' : cPhase === 2 ? 'HEAVY ASSAULT' : 'STANDARD COMBAT')
    this.set(this.phaseEl, 'cph', `PHASE ${cPhase} · ${pName}`)
    this.set(this.timeEl, 'time', formatClock(vm.time))
    const remCount = vm.waveRemaining ?? vm.enemies.length
    const waveText = vm.phase === 'INTERMISSION'
      ? `WAVE ${vm.wave}/${totalW} CLEAR · NEXT WAVE ${vm.nextWave ?? vm.wave + 1}`
      : cPhase === 3
        ? `FINAL BOSS · WAVE ${vm.wave}/${totalW}`
        : `WAVE ${vm.wave}/${totalW} · ${remCount} LEFT`
    this.set(this.waveEl, 'wave', waveText)
    this.set(this.killsEl, 'kills', String(vm.kills))
    this.set(this.wpmEl, 'wpm', `${wpmVal} / ${accVal}%`)
    this.threatFill.style.width = `${Math.min(100, threat * 66)}%`

    if (this.phaseBannerHideAt > 0 && performance.now() >= this.phaseBannerHideAt) {
      this.phaseBannerHideAt = 0
      this.phaseBanner.style.display = 'none'
    }

    const boss = vm.bossMax > 0 && vm.enemies.some(e => e.kind === 'BOSS')
    this.bossBar.style.display = boss ? 'block' : 'none'
    if (boss) {
      const bp = vm.bossPhase ?? (vm.bossHp >= 7 ? 1 : vm.bossHp >= 4 ? 2 : 3)
      const roman = bp === 1 ? 'I' : bp === 2 ? 'II' : 'III'
      this.set(this.bossTitleEl, 'btitle', `JUGGERNAUT · PHASE ${roman}`)
      this.set(this.bossHpEl, 'bhp', `${vm.bossHp}/${vm.bossMax}`)
      this.bossFill.style.width = `${Math.max(0, vm.bossHp / vm.bossMax) * 100}%`
    }

    // Phase-adaptive HUD: combat clutter de-emphasizes during exploration intermission.
    const phase = vm.phase ?? 'COMBAT'
    const intermission = phase === 'INTERMISSION'
    const activating = phase === 'ACTIVATING'
    const cp = vm.checkpoint
    this.tkPlate.style.display = intermission || activating ? 'none' : 'block'
    this.comboWrap.classList.toggle('dim', intermission || activating)
    this.metersEl.classList.toggle('dim', intermission || activating)
    this.statsEl.classList.toggle('dim', intermission || activating)
    this.currPanel.classList.toggle('dim', intermission || activating)

    this.interBanner.style.display = intermission ? 'flex' : 'none'
    if (intermission) {
      const rem = Math.max(0, Math.ceil(vm.intermissionT ?? 0))
      this.set(this.interTimerEl, 'itmr', `RECOVERY WINDOW ${rem}S`)
      this.interBanner.classList.toggle('warn', rem <= 10 && rem > 5)
      this.interBanner.classList.toggle('danger', rem <= 5)
      const hpPk = vm.pickups.filter(x => x.kind === 'HEALTH').length
      const armPk = vm.pickups.filter(x => x.kind === 'ARMOR').length
      this.set(this.interMetaEl, 'imeta', `PICKUPS: ${hpPk} MED · ${armPk} ARMOR`)
      if (cp && p) {
        const dx = cp.x - p.x
        const dz = cp.z - p.z
        const angDeg = Math.round((Math.atan2(dx, -dz) * 180) / Math.PI)
        this.interArrowEl.style.transform = `rotate(${angDeg}deg)`
        this.interBanner.classList.toggle('ready', cp.reached)
        this.set(this.interDirText, 'idir', cp.reached ? 'CHECKPOINT REACHED' : `CHECKPOINT · ${Math.round(cp.dist)}M`)
      }
    }

    const showCpPrompt = intermission && !!cp?.reached
    this.cpPrompt.style.display = showCpPrompt ? 'flex' : 'none'
    if (showCpPrompt && cp) {
      if (this.cpErrTimer > 0 && performance.now() > this.cpErrTimer) {
        this.cpErrTimer = 0
        this.cpPrompt.classList.remove('err')
      }
      const key = `${cp.phrase}|${cp.progress}`
      if (key !== this.cpStateKey) {
        this.cpStateKey = key
        this.cpPhraseEl.textContent = 'TYPE: '
        for (let i = 0; i < cp.phrase.length; i++) {
          const sp = document.createElement('span')
          const ch = cp.phrase[i]!
          sp.textContent = ch === ' ' ? '␣' : ch
          if (i < cp.progress) sp.className = 'ch-done'
          else if (i === cp.progress) sp.className = 'ch-cur'
          else sp.className = 'ch-todo'
          this.cpPhraseEl.appendChild(sp)
        }
        const pct = cp.phrase.length > 0 ? Math.round((cp.progress / cp.phrase.length) * 100) : 0
        this.cpFill.style.width = `${pct}%`
      }
    } else {
      this.cpErrTimer = 0
      this.cpPrompt.classList.remove('err')
    }

    const lock = vm.enemies.find(e => e.id === vm.lockId)
    const cand = vm.candidateId !== undefined && vm.candidateId >= 0 ? vm.enemies.find(e => e.id === vm.candidateId) : undefined
    const target = lock ?? cand ?? vm.enemies[0]
    const ch = target ? (target.seq[target.ti] ?? '-') : '-'
    this.set(this.targetEl, 'tk', ch === ' ' ? '␣' : ch)
    this.tkPlate.classList.toggle('locked', !!lock)

    if (vm.curriculum) {
      const c = vm.curriculum
      this.set(this.currLevelEl, 'clevel', c.level)
      this.set(this.currDiffEl, 'cdiff', c.difficultyLabel)
      this.set(this.currMasteredEl, 'cmast', String(c.masteredCount))
      this.set(this.currRemainEl, 'crem', String(c.remainingInLevel))
      this.set(this.currAccEl, 'cacc', c.reviewCount > 0 ? `${c.accuracy}% · REV ${c.reviewCount}` : `${c.accuracy}%`)
      this.currFill.style.width = `${Math.round(c.levelProgress * 100)}%`
    }

    this.set(this.hintEl, 'hint', intermission
      ? 'ARROW KEYS MOVE · SPACE JUMP · SHIFT SPRINT · REACH CHECKPOINT'
      : 'HOME ROW ANCHORED · SPACE JUMP · SHIFT SPRINT · TAB CAMERA · ESC PAUSE')

    const status = vm.over === 1
      ? 'RANGE CLEAR — CAMPAIGN VICTORY'
      : vm.over === 2
        ? 'OPERATOR DOWN'
        : activating
          ? `DEPLOYING WAVE ${vm.nextWave ?? vm.wave + 1}…`
          : intermission
            ? (cp?.reached ? `TYPE "${cp.phrase}" TO ACTIVATE` : `EXPLORE ARENA · REACH CHECKPOINT (${Math.ceil(vm.intermissionT ?? 0)}S)`)
            : (vm.bossIntroT ?? 0) > 0
              ? 'PHASE 3: JUGGERNAUT ENGAGED'
              : (p?.combo ?? 0) >= 7
                ? `ADRENALINE RUSH ${p!.combo}x`
                : cPhase === 3
                  ? 'FINAL BOSS — JUMP THE BLAST WAVES'
                  : cPhase === 2
                    ? 'PHASE 2: HEAVY ASSAULT — MULTI-HP BRUISERS & GUNNERS'
                    : 'PHASE 1: STANDARD COMBAT'
    this.set(this.statusEl, 'status', status)

    if (this.partnerVisible && vm.players[1]) {
      this.set(this.partnerScore, 'pscore', formatScore(vm.players[1].score))
      this.set(this.partnerLives, 'plives', `${vm.players[1].hp} HP · ${vm.players[1].armor} SHD`)
    }
  }

  updateGameOverRank(score: number): string {
    return rank(score)
  }
}
