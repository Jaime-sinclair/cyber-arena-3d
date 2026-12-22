/**
 * PHASE 1 — THE GRAND DIGITAL ATRIUM
 *
 * A luminous contemporary international typing championship hall:
 *  - Terrazzo competition court with inlaid champagne-gold & cyan floor ring + RANGE HOT typography
 *  - Monumental fluted marble colonnade (Quaternius CC0) and marble competition pavilions
 *  - 2-story mezzanine galleries, balconies, staircases (Quaternius CC0), and architectural foliage (Poly Haven CC0)
 *  - Soaring vaulted glass skylight trusses & suspended pendant luminaires (Poly Haven CC0)
 *  - Grand north championship arch with live digital telemetry display boards
 *  - Daylight skylight IBL via Poly Haven `rostock_laage_airport` HDRI + warm architectural lighting
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ARENA, OBSTACLES, type GamePhase } from '../../core/constants'
import { isSoftwareRenderer } from '../renderer'
import type { EnvLightingTargets, EnvTelemetry, PhaseEnvironment } from './envTypes'
import {
  applyEnvHdri,
  createCanvasTex,
  createCompetitionBoard,
  DisposalBag,
  extractPrimaryGeometry,
  loadEnvModel,
  loadPbrMaterial,
  unifyModelLook,
} from './shared'

const PAVILION_TITLES = [
  'ATRIUM WEST · DIV I',
  'ATRIUM EAST · DIV II',
  'CONCOURSE · SECTOR 03',
  'CONCOURSE · SECTOR 04',
  'NORTH PODIUM · MAIN',
  'GALLERY BAY · SOUTH',
] as const

export function createPhase1Atrium(
  scene: THREE.Scene,
  renderer?: THREE.WebGLRenderer,
): PhaseEnvironment {
  const sw = isSoftwareRenderer() && new URLSearchParams(location.search).get('hd') !== '1'
  const bag = new DisposalBag()
  const group = new THREE.Group()
  group.name = 'env:phase1Atrium'
  scene.add(group)

  const lighting: EnvLightingTargets = {
    bg: 0xc9d4e0,
    fog: 0xd9dde2,
    fogDensity: 0.00055,
    sunColor: 0xffe9cc,
    sunIntensity: 1.55,
    hemiSky: 0xd5e2f2,
    hemiGround: 0xa89f90,
    hemiIntensity: 0.56,
    beaconColor: 0xc89f54,
    envIntensity: 0.36,
  }

  /* ---------- Core shared architectural PBR palette ---------- */
  const stoneFallbackTex = bag.add(
    createCanvasTex(
      256,
      256,
      (g, s) => {
        g.fillStyle = '#d8dadf'
        g.fillRect(0, 0, s, s)
        for (let i = 0; i < 650; i++) {
          g.fillStyle = i % 3 === 0 ? 'rgba(145,152,164,0.16)' : 'rgba(250,250,248,0.22)'
          g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 4, 2 + Math.random() * 4)
        }
        g.strokeStyle = 'rgba(155, 160, 168, 0.36)'
        g.lineWidth = 3
        g.strokeRect(0, 0, s, s)
        g.lineWidth = 1
        g.strokeRect(s * 0.5, 0, s * 0.5, s * 0.5)
        g.strokeRect(0, s * 0.5, s * 0.5, s * 0.5)
      },
      { repeatX: 18, repeatY: 18 },
    ),
  )

  const terrazzoMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0xd5d8de,
      map: stoneFallbackTex,
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.16,
    }),
  )
  const marbleMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0xdedad0,
      roughness: 0.42,
      metalness: 0.04,
      envMapIntensity: 0.42,
    }),
  )
  const concreteMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0xbfbdb6,
      roughness: 0.76,
      metalness: 0.05,
      envMapIntensity: 0.3,
    }),
  )
  const champagneMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0xbfa163,
      roughness: 0.34,
      metalness: 0.82,
      envMapIntensity: 0.65,
    }),
  )
  const charcoalTrimMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x262c35,
      roughness: 0.48,
      metalness: 0.55,
      envMapIntensity: 0.45,
    }),
  )
  const archGlassMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x6c9ab4,
      roughness: 0.32,
      metalness: 0.1,
      transparent: true,
      opacity: 0.12,
      envMapIntensity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  const skylightGlassMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0xa6cbe0,
      roughness: 0.6,
      metalness: 0.05,
      transparent: true,
      opacity: 0.08,
      envMapIntensity: 0.15,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  const cyanStripMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.35,
      metalness: 0.2,
      emissive: 0x2da8e0,
      emissiveIntensity: 0.38,
    }),
  )
  const beaconMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0xbfa163,
      roughness: 0.35,
      metalness: 0.78,
      emissive: 0xc89f54,
      emissiveIntensity: 0.36,
    }),
  )

  /* ---------- 1. Skylight Atrium Sky Dome ---------- */
  const skyTex = bag.add(
    createCanvasTex(
      1024,
      512,
      (g, w, h) => {
        const grad = g.createLinearGradient(0, 0, 0, h)
        grad.addColorStop(0, '#7e9fc2')
        grad.addColorStop(0.35, '#bdd0e3')
        grad.addColorStop(0.54, '#f0eee8')
        grad.addColorStop(0.7, '#e2e0da')
        grad.addColorStop(1, '#cfcdc6')
        g.fillStyle = grad
        g.fillRect(0, 0, w, h)
        // Soft backlit skylight bloom
        const sun = g.createRadialGradient(w * 0.72, h * 0.42, 10, w * 0.72, h * 0.42, 260)
        sun.addColorStop(0, 'rgba(255, 250, 236, 0.85)')
        sun.addColorStop(0.4, 'rgba(255, 244, 220, 0.3)')
        sun.addColorStop(1, 'rgba(255, 244, 220, 0)')
        g.fillStyle = sun
        g.fillRect(0, 0, w, h)
      },
      { clamp: true },
    ),
  )
  const skyDome = new THREE.Mesh(
    bag.add(new THREE.SphereGeometry(850, 32, 16)),
    bag.add(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })),
  )
  group.add(skyDome)

  /* ---------- 2. Competition Terrazzo Court & Perimeter Plaza ---------- */
  const courtFloor = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(240, 240)), terrazzoMat)
  courtFloor.rotation.x = -Math.PI / 2
  courtFloor.receiveShadow = true
  group.add(courtFloor)

  const outerFloor = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(900, 900)), concreteMat)
  outerFloor.rotation.x = -Math.PI / 2
  outerFloor.position.y = -0.15
  outerFloor.receiveShadow = true
  group.add(outerFloor)

  // Central championship floor medallion + RANGE HOT architectural floor inlay
  const emblemTex = bag.add(
    createCanvasTex(
      1024,
      1024,
      (g, s) => {
        const c = s / 2
        g.clearRect(0, 0, s, s)
        // Outer champagne brass ring
        g.strokeStyle = 'rgba(196, 158, 88, 0.85)'
        g.lineWidth = 14
        g.beginPath()
        g.arc(c, c, 456, 0, Math.PI * 2)
        g.stroke()

        // Inner precision dial ticks
        g.strokeStyle = 'rgba(45, 55, 72, 0.45)'
        for (let i = 0; i < 72; i++) {
          const a = (i / 72) * Math.PI * 2
          const r0 = i % 6 === 0 ? 416 : 430
          const r1 = 446
          g.lineWidth = i % 6 === 0 ? 5 : 2
          g.beginPath()
          g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0)
          g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1)
          g.stroke()
        }

        // Restrained cyan inner competition arc
        g.strokeStyle = 'rgba(38, 156, 214, 0.7)'
        g.lineWidth = 8
        g.beginPath()
        g.arc(c, c, 345, 0, Math.PI * 2)
        g.stroke()

        // Subtle architectural typography ring
        g.fillStyle = 'rgba(42, 50, 62, 0.68)'
        g.font = '800 56px "Barlow Condensed", "Arial Narrow", sans-serif'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.fillText('RANGE HOT', c, c - 44)
        g.fillStyle = 'rgba(170, 132, 66, 0.88)'
        g.font = '700 26px "IBM Plex Mono", monospace'
        g.fillText('GRAND DIGITAL ATRIUM · PHASE I', c, c + 12)
        g.fillStyle = 'rgba(42, 50, 62, 0.42)'
        g.font = '600 20px "IBM Plex Mono", monospace'
        g.fillText('INTERNATIONAL TYPING CHAMPIONSHIP COURT', c, c + 56)
      },
      { clamp: true },
    ),
  )
  const emblem = new THREE.Mesh(
    bag.add(new THREE.PlaneGeometry(58, 58)),
    bag.add(new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true, depthWrite: false, opacity: 0.92 })),
  )
  emblem.rotation.x = -Math.PI / 2
  emblem.position.y = 0.05
  emblem.renderOrder = 1
  group.add(emblem)

  // Court perimeter beacons (brass + subtle glow nodes around the center medallion)
  const beacons = new THREE.InstancedMesh(bag.add(new THREE.CylinderGeometry(0.46, 0.62, 0.24, 12)), beaconMat, 12)
  const bm = new THREE.Matrix4()
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    bm.makeTranslation(Math.cos(a) * 26.2, 0.12, Math.sin(a) * 26.2)
    beacons.setMatrixAt(i, bm)
  }
  group.add(beacons)

  // Competitor Anchor Bay (z = +46): polished stone chamfer frame + cyan directional chevron
  {
    const bayTex = bag.add(
      createCanvasTex(
        512,
        512,
        (g, s) => {
          g.clearRect(0, 0, s, s)
          g.strokeStyle = 'rgba(196, 158, 88, 0.85)'
          g.lineWidth = 10
          g.strokeRect(20, 20, s - 40, s - 40)
          g.strokeStyle = 'rgba(34, 158, 218, 0.85)'
          g.lineWidth = 6
          g.strokeRect(36, 36, s - 72, s - 72)
          g.beginPath()
          g.moveTo(s * 0.34, s * 0.56)
          g.lineTo(s * 0.5, s * 0.34)
          g.lineTo(s * 0.66, s * 0.56)
          g.stroke()
        },
        { clamp: true },
      ),
    )
    const bay = new THREE.Mesh(
      bag.add(new THREE.PlaneGeometry(18, 14)),
      bag.add(new THREE.MeshBasicMaterial({ map: bayTex, transparent: true, depthWrite: false, opacity: 0.9 })),
    )
    bay.rotation.x = -Math.PI / 2
    bay.position.set(0, 0.06, 46)
    bay.renderOrder = 2
    group.add(bay)
  }

  /* ---------- 3. Perimeter Marble Balustrade & Glass Railings (±90) ---------- */
  const perimeterGroup = new THREE.Group()
  const baseGeos: THREE.BufferGeometry[] = []
  const railGeos: THREE.BufferGeometry[] = []
  const glassGeos: THREE.BufferGeometry[] = []
  const sides = [
    [0, -ARENA, 0],
    [0, ARENA, 0],
    [ARENA, 0, Math.PI / 2],
    [-ARENA, 0, Math.PI / 2],
  ] as const
  for (const [sx, sz, ry] of sides) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry)
    const place = (geo: THREE.BufferGeometry, y: number): THREE.BufferGeometry => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(sx, y, sz), q, new THREE.Vector3(1, 1, 1))
      return geo.applyMatrix4(m)
    }
    baseGeos.push(place(new THREE.BoxGeometry(ARENA * 2 + 2, 1.35, 1.6), 0.675))
    railGeos.push(place(new THREE.BoxGeometry(ARENA * 2 + 2, 0.24, 0.45), 3.95))
    glassGeos.push(place(new THREE.BoxGeometry(ARENA * 2 - 2, 2.35, 0.14), 2.55))
  }
  const perimBase = new THREE.Mesh(bag.add(mergeGeometries(baseGeos)!), marbleMat)
  perimBase.receiveShadow = true
  const perimRail = new THREE.Mesh(bag.add(mergeGeometries(railGeos)!), champagneMat)
  perimeterGroup.add(perimBase, perimRail)
  if (!sw) {
    const perimGlass = new THREE.Mesh(bag.add(mergeGeometries(glassGeos)!), archGlassMat)
    perimeterGroup.add(perimGlass)
  }
  for (const g of [...baseGeos, ...railGeos, ...glassGeos]) g.dispose()
  group.add(perimeterGroup)

  /* ---------- 4. 6 Competition Pavilions Matching Exact OBSTACLES AABBs ---------- */
  const pavilionAnchors: Array<{ x: number; y: number; z: number; idx: number }> = []
  OBSTACLES.forEach((o, i) => {
    const pg = new THREE.Group()
    pg.position.set(o.x, 0, o.z)

    // Lower veined marble podium (54% height)
    const baseH = o.h * 0.54
    const base = new THREE.Mesh(bag.add(new THREE.BoxGeometry(o.hw * 2, baseH, o.hd * 2)), marbleMat)
    base.position.y = baseH * 0.5
    base.castShadow = base.receiveShadow = true
    pg.add(base)

    // Champagne brass belt molding
    const collarH = 0.45
    const collar = new THREE.Mesh(
      bag.add(new THREE.BoxGeometry(o.hw * 2 + 0.25, collarH, o.hd * 2 + 0.25)),
      champagneMat,
    )
    collar.position.y = baseH + collarH * 0.5
    pg.add(collar)

    // Subtle cyan competition indicator line along belt
    const strip = new THREE.Mesh(
      bag.add(new THREE.BoxGeometry(o.hw * 2 + 0.3, 0.12, o.hd * 2 + 0.3)),
      cyanStripMat,
    )
    strip.position.y = baseH + collarH + 0.06
    pg.add(strip)

    // Upper stone architectural kiosk core + vitrine glass shroud
    const topH = o.h - baseH - collarH
    const topCore = new THREE.Mesh(
      bag.add(new THREE.BoxGeometry(o.hw * 1.78, topH - 0.3, o.hd * 1.78)),
      concreteMat,
    )
    topCore.position.y = baseH + collarH + topH * 0.5 - 0.15
    topCore.castShadow = topCore.receiveShadow = true
    pg.add(topCore)

    if (!sw) {
      const vitrine = new THREE.Mesh(
        bag.add(new THREE.BoxGeometry(o.hw * 1.98, topH * 0.82, o.hd * 1.98)),
        archGlassMat,
      )
      vitrine.position.y = baseH + collarH + topH * 0.44
      pg.add(vitrine)
    }

    // Architectural cap cornice
    const cap = new THREE.Mesh(
      bag.add(new THREE.BoxGeometry(o.hw * 2 + 0.2, 0.36, o.hd * 2 + 0.2)),
      charcoalTrimMat,
    )
    cap.position.y = o.h - 0.18
    pg.add(cap)

    // Crisp architectural plaque on main player-facing side (+Z)
    const signTex = bag.add(
      createCanvasTex(
        512,
        128,
        (g, w, h) => {
          g.fillStyle = '#1e2530'
          g.fillRect(0, 0, w, h)
          g.fillStyle = '#cfb074'
          g.fillRect(14, 14, w - 28, 4)
          g.fillRect(14, h - 18, w - 28, 4)
          g.fillStyle = '#f1f5f9'
          g.font = '700 32px "Barlow Condensed", "Arial Narrow", sans-serif'
          g.textAlign = 'center'
          g.textBaseline = 'middle'
          g.fillText(PAVILION_TITLES[i % PAVILION_TITLES.length]!, w / 2, h * 0.52)
        },
        { clamp: true },
      ),
    )
    const sign = new THREE.Mesh(
      bag.add(new THREE.PlaneGeometry(Math.min(12, o.hw * 1.35), 2.4)),
      bag.add(new THREE.MeshBasicMaterial({ map: signTex })),
    )
    sign.position.set(0, baseH * 0.55, o.hd + 0.08)
    pg.add(sign)

    group.add(pg)
    pavilionAnchors.push({ x: o.x, y: o.h, z: o.z, idx: i })
  })

  /* ---------- 5. Monumental Atrium Architecture (Mezzanine, Skylight Vault & North Scoreboard Arch) ---------- */
  // Side Mezzanine Decks (x = ±106, y = 16) + North Mezzanine Bridge (z = -108, y = 16)
  {
    const deckGeos: THREE.BufferGeometry[] = []
    const soffitTrimGeos: THREE.BufferGeometry[] = []
    const makeDeck = (x: number, y: number, z: number, w: number, h: number, d: number): void => {
      const b = new THREE.BoxGeometry(w, h, d)
      b.translate(x, y, z)
      deckGeos.push(b)
    }
    const makeTrim = (x: number, y: number, z: number, w: number, h: number, d: number): void => {
      const b = new THREE.BoxGeometry(w, h, d)
      b.translate(x, y, z)
      soffitTrimGeos.push(b)
    }

    // West & East mezzanine galleries
    makeDeck(-108, 15.5, -4, 24, 1.4, 214)
    makeDeck(108, 15.5, -4, 24, 1.4, 214)
    makeTrim(-96, 15.5, -4, 1.1, 1.7, 214)
    makeTrim(96, 15.5, -4, 1.1, 1.7, 214)

    // Upper cornice entablature ring at y = 36 supporting skylight vault
    makeDeck(-104, 36.6, -4, 16, 2.2, 224)
    makeDeck(104, 36.6, -4, 16, 2.2, 224)
    makeDeck(0, 36.6, -104, 216, 2.2, 16)
    makeTrim(-96, 35.6, -4, 1.2, 0.8, 224)
    makeTrim(96, 35.6, -4, 1.2, 0.8, 224)
    makeTrim(0, 35.6, -96, 194, 0.8, 1.2)

    // Outer architectural enclosure walls behind colonnade (warm light daylight interior stone)
    makeDeck(-122, 22, -4, 4, 44, 232)
    makeDeck(122, 22, -4, 4, 44, 232)
    makeDeck(0, 22, -120, 248, 44, 4)

    const deckMesh = new THREE.Mesh(bag.add(mergeGeometries(deckGeos)!), concreteMat)
    deckMesh.receiveShadow = true
    const trimMesh = new THREE.Mesh(bag.add(mergeGeometries(soffitTrimGeos)!), champagneMat)
    for (const g of [...deckGeos, ...soffitTrimGeos]) g.dispose()
    group.add(deckMesh, trimMesh)

    // Mezzanine frosted glass railings along inner edges (skip heavy transparent overdraw on SwiftShader)
    if (!sw) {
      const mezGlassGeos: THREE.BufferGeometry[] = []
      for (const sx of [-96.5, 96.5]) {
        const g = new THREE.BoxGeometry(0.18, 2.6, 206)
        g.translate(sx, 17.5, -4)
        mezGlassGeos.push(g)
      }
      const gNorth = new THREE.BoxGeometry(192, 2.6, 0.18)
      gNorth.translate(0, 17.5, -96.5)
      mezGlassGeos.push(gNorth)
      const mezGlass = new THREE.Mesh(bag.add(mergeGeometries(mezGlassGeos)!), archGlassMat)
      for (const g of mezGlassGeos) g.dispose()
      group.add(mezGlass)
    }
  }

  // Soaring Vaulted Glass Skylight Arches (y = 44..66 — clears OVERVIEW camera y = 42 with >22u headroom!)
  {
    const archSpan = 200
    const archSegs = 14
    const trussGeos: THREE.BufferGeometry[] = []
    for (let zi = -3; zi <= 3; zi++) {
      const zPos = zi * 32
      for (let s = 0; s < archSegs; s++) {
        const u0 = (s / archSegs - 0.5) * archSpan
        const u1 = ((s + 1) / archSegs - 0.5) * archSpan
        const y0 = 44 + 22 * Math.cos((u0 / (archSpan * 0.5)) * (Math.PI * 0.5))
        const y1 = 44 + 22 * Math.cos((u1 / (archSpan * 0.5)) * (Math.PI * 0.5))
        const dx = u1 - u0
        const dy = y1 - y0
        const len = Math.hypot(dx, dy)
        const ang = Math.atan2(dy, dx)
        const seg = new THREE.BoxGeometry(len + 0.4, 1.3, 1.3)
        seg.rotateZ(ang)
        seg.translate((u0 + u1) * 0.5, (y0 + y1) * 0.5, zPos)
        trussGeos.push(seg)
      }
    }
    // Longitudinal champagne skylight spine beam
    const ridge = new THREE.BoxGeometry(2.0, 1.6, 224)
    ridge.translate(0, 66.2, -4)
    trussGeos.push(ridge)
    const trussMesh = new THREE.Mesh(bag.add(mergeGeometries(trussGeos)!), champagneMat)
    for (const g of trussGeos) g.dispose()
    group.add(trussMesh)

    // Open vaulted daylight clerestory skylight overhead (crisp sky & architectural trusses, zero milky veil)
    if (!sw) {
      const skyGlass = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(196, 224)), skylightGlassMat)
      skyGlass.rotation.x = -Math.PI / 2
      skyGlass.position.set(0, 66.4, -4)
      group.add(skyGlass)
    }
  }

  /* ---------- 6. Grand North Championship Focal Arch & Live Digital Scoreboards (z = -102) ---------- */
  const mainBoard = createCompetitionBoard({
    bg: '#101824',
    accent: '#38bdf8',
    gold: '#d4b270',
    title: 'RANGE HOT CHAMPIONSHIP',
    subtitle: 'PHASE I · THE GRAND DIGITAL ATRIUM · PRECISION QUALIFIERS',
    badge: 'ARENA TELEMETRY · LIVE FEED',
  })
  bag.add(mainBoard.texture)
  bag.add(mainBoard.material)

  const sideBoardL = createCompetitionBoard({
    bg: '#141c28',
    accent: '#38bdf8',
    gold: '#d4b270',
    title: 'TIER 01 · ATRIUM',
    subtitle: 'HOME ROW ACCURACY CIRCUIT',
    badge: 'EAST WING DISPLAY',
  })
  bag.add(sideBoardL.texture)
  bag.add(sideBoardL.material)

  {
    const archGroup = new THREE.Group()
    archGroup.position.set(0, 0, -101)

    // Monumental twin marble pylons flanking the main digital leaderboard
    const pGeo = bag.add(new THREE.BoxGeometry(8, 36, 7))
    const leftPylon = new THREE.Mesh(pGeo, marbleMat)
    leftPylon.position.set(-24, 18, 0)
    const rightPylon = new THREE.Mesh(pGeo, marbleMat)
    rightPylon.position.set(24, 18, 0)

    const lintel = new THREE.Mesh(bag.add(new THREE.BoxGeometry(58, 3.6, 8)), champagneMat)
    lintel.position.set(0, 35.5, 0)

    // Frame behind main screen
    const frame = new THREE.Mesh(bag.add(new THREE.BoxGeometry(40, 16, 2.2)), charcoalTrimMat)
    frame.position.set(0, 24.5, 1.2)
    const screen = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(37.5, 13.8)), mainBoard.material)
    screen.position.set(0, 24.5, 2.4)

    // Flanking telemetry wing screens
    const wingFrameGeo = bag.add(new THREE.BoxGeometry(20, 9.5, 1.6))
    const wingScreenGeo = bag.add(new THREE.PlaneGeometry(18.4, 7.6))
    for (const sx of [-48, 48]) {
      const wf = new THREE.Mesh(wingFrameGeo, charcoalTrimMat)
      wf.position.set(sx, 23.5, 2.4)
      wf.rotation.y = sx < 0 ? 0.22 : -0.22
      const ws = new THREE.Mesh(wingScreenGeo, sideBoardL.material)
      ws.position.set(sx, 23.5, 3.35)
      ws.rotation.y = sx < 0 ? 0.22 : -0.22
      archGroup.add(wf, ws)
    }

    archGroup.add(leftPylon, rightPylon, lintel, frame, screen)
    group.add(archGroup)
  }

  /* ---------- 7. Subtle Sunlight Dust Motes ---------- */
  const dustGeo = bag.add(new THREE.BufferGeometry())
  const dustPos = new Float32Array(1200)
  for (let i = 0; i < dustPos.length; i += 3) {
    dustPos[i] = (Math.random() - 0.5) * 190
    dustPos[i + 1] = 2 + Math.random() * 42
    dustPos[i + 2] = (Math.random() - 0.5) * 190
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
  const dustPoints = new THREE.Points(
    dustGeo,
    bag.add(new THREE.PointsMaterial({ color: 0xf6ebd2, size: 0.42, transparent: true, opacity: 0.35, depthWrite: false })),
  )
  group.add(dustPoints)

  /* ---------- 8. Fallback Perimeter Columns (replaced/upgraded seamlessly once CC0 GLBs load) ---------- */
  const columnPositions: Array<[number, number]> = []
  for (let z = -96; z <= 96; z += 32) {
    columnPositions.push([-96, z], [96, z])
  }
  for (const x of [-64, -32, 32, 64]) {
    columnPositions.push([x, -96])
  }
  // Keep center-south camera corridor (-36..+36) completely clear behind player!
  for (const x of [-72, -42, 42, 72]) {
    columnPositions.push([x, 110])
  }

  // Stepped marble column plinths (permanent architectural grounding)
  {
    const plinthInst = new THREE.InstancedMesh(
      bag.add(new THREE.BoxGeometry(7.2, 2.2, 7.2)),
      marbleMat,
      columnPositions.length,
    )
    const capInst = new THREE.InstancedMesh(
      bag.add(new THREE.BoxGeometry(7.4, 1.4, 7.4)),
      champagneMat,
      columnPositions.length,
    )
    const mt = new THREE.Matrix4()
    columnPositions.forEach(([x, z], i) => {
      mt.makeTranslation(x, 1.1, z)
      plinthInst.setMatrixAt(i, mt)
      mt.makeTranslation(x, 34.8, z)
      capInst.setMatrixAt(i, mt)
    })
    group.add(plinthInst, capInst)
  }

  /* ---------- 9. Async Phase-Scoped CC0 GLB, PBR & HDRI Hydration ---------- */
  if (sw) {
    // Software WebGL fast-path: lightweight instanced columns (no CPU HDRI/multi-map stall).
    const shaft = new THREE.InstancedMesh(
      bag.add(new THREE.CylinderGeometry(2.1, 2.35, 32.2, 10)),
      marbleMat,
      columnPositions.length,
    )
    const mt = new THREE.Matrix4()
    columnPositions.forEach(([x, z], i) => {
      mt.makeTranslation(x, 18.3, z)
      shaft.setMatrixAt(i, mt)
    })
    group.add(shaft)
  } else void (async () => {
    // Load Poly Haven natural skylight HDRI on hardware GPUs (skip expensive CPU PMREM compile on SwiftShader).
    if (renderer) {
      void applyEnvHdri('textures/env/p1/atrium.hdr', renderer, scene, bag, lighting.envIntensity)
    }

    // Upgrade floor, marble, and concrete mats with Poly Haven CC0 PBR maps (light neutral stone tint keeps Atrium warm-white/soft-grey without specular glare).
    const [marbleFloorPbr, marblePbr, concretePbr] = await Promise.all([
      loadPbrMaterial({ baseUrl: 'textures/env/p1/marble', repeatX: 14, repeatY: 14, tint: 0xd4d7dc, roughness: 0.88, metalness: 0.02, envMapIntensity: 0.16, normalScale: 0.35 }, bag),
      loadPbrMaterial({ baseUrl: 'textures/env/p1/marble', repeatX: 2, repeatY: 2, tint: 0xdad7cf, roughness: 0.78, metalness: 0.03, envMapIntensity: 0.2, normalScale: 0.45 }, bag),
      loadPbrMaterial({ baseUrl: 'textures/env/p1/concrete', repeatX: 6, repeatY: 2, tint: 0xbac0c8, roughness: 0.96, metalness: 0.03, envMapIntensity: 0.12, normalScale: 0.4 }, bag),
    ])
    if (bag.disposed) return

    const copyPbr = (dst: THREE.MeshStandardMaterial, src: THREE.MeshStandardMaterial | null): void => {
      if (!src) return
      dst.color.copy(src.color)
      dst.map = src.map
      dst.normalMap = src.normalMap
      if (src.normalScale) dst.normalScale.copy(src.normalScale)
      dst.aoMap = src.aoMap
      dst.aoMapIntensity = src.aoMapIntensity
      dst.roughnessMap = src.roughnessMap
      dst.metalnessMap = src.metalnessMap
      dst.roughness = src.roughness
      dst.metalness = src.metalness
      dst.envMapIntensity = src.envMapIntensity
      dst.needsUpdate = true
    }
    copyPbr(terrazzoMat, marbleFloorPbr)
    copyPbr(marbleMat, marblePbr)
    copyPbr(concreteMat, concretePbr)

    // Load CC0 Quaternius & Poly Haven architectural models in parallel.
    const [colRound, balcony, stairs, plant, lamp, bust] = await Promise.all([
      loadEnvModel('models/env/p1/col_round.glb', bag),
      loadEnvModel('models/env/p1/balcony.glb', bag),
      loadEnvModel('models/env/p1/stairs.glb', bag),
      loadEnvModel('models/env/p1/potted_plant.glb', bag),
      loadEnvModel('models/env/p1/ceiling_lamp.glb', bag),
      loadEnvModel('models/env/p1/marble_bust.glb', bag),
    ])
    if (bag.disposed) return

    // A) Instanced Quaternius CC0 fluted marble columns
    const colGeo = colRound ? extractPrimaryGeometry(colRound.scene) : null
    if (colGeo && colRound) {
      bag.add(colGeo)
      const colInst = new THREE.InstancedMesh(colGeo, marbleMat, columnPositions.length)
      colInst.castShadow = true
      colInst.receiveShadow = true
      const mt = new THREE.Matrix4()
      const sx = 4.6 / colRound.sizeX
      const sy = 32.2 / colRound.height
      columnPositions.forEach(([x, z], i) => {
        mt.compose(
          new THREE.Vector3(x, 2.2 - colRound.minY * sy, z),
          new THREE.Quaternion(),
          new THREE.Vector3(sx, sy, sx),
        )
        colInst.setMatrixAt(i, mt)
      })
      group.add(colInst)
    }

    // B) Quaternius CC0 2-story mezzanine balconies & grand staircases unified with Atrium materials
    const unifyQuaternius = (matName: string): THREE.Material | null => {
      const k = matName.toLowerCase()
      if (k.includes('glass')) return archGlassMat
      if (k.includes('light') || k.includes('wood')) return champagneMat
      if (k.includes('dark') || k.includes('black')) return charcoalTrimMat
      if (k.includes('brick') || k.includes('main')) return concreteMat
      return marbleMat
    }

    if (balcony) {
      const bayCountZ = [-64, -20, 24, 68]
      const targetW = 30
      const targetH = 19.5
      const s = targetH / balcony.height
      const sx = targetW / balcony.sizeX
      for (const side of [-1, 1] as const) {
        for (const bz of bayCountZ) {
          const b = balcony.scene.clone(true)
          unifyModelLook(b, { castShadow: false, receiveShadow: true, replaceMaterial: unifyQuaternius })
          b.scale.set(sx, s, sx * 0.8)
          b.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2
          b.position.set(side * 107, 15.8 - balcony.minY * s, bz)
          group.add(b)
        }
      }
    }

    if (stairs) {
      const s = 15.5 / stairs.height
      for (const [sx, sz, ry] of [[-98, -86, Math.PI / 2], [98, -86, -Math.PI / 2]] as const) {
        const st = stairs.scene.clone(true)
        unifyModelLook(st, { castShadow: false, receiveShadow: true, replaceMaterial: unifyQuaternius })
        st.scale.set(s * 1.15, s, s * 1.15)
        st.rotation.y = ry
        st.position.set(sx, 0 - stairs.minY * s, sz)
        group.add(st)
      }
    }

    // C) Poly Haven CC0 potted botanicals framing north mezzanine & pavilion corners
    if (plant) {
      const plantSpots: Array<[number, number, number, number]> = [
        [-84, 0, -84, 22],
        [84, 0, -84, 22],
        [-84, 0, 82, 22],
        [84, 0, 82, 22],
        [-30, 0, -92, 20],
        [30, 0, -92, 20],
      ]
      for (const p of pavilionAnchors) {
        if (p.idx < 4) plantSpots.push([p.x, p.y, p.z, 17])
      }
      for (const [px, py, pz, sc] of plantSpots) {
        const cl = plant.scene.clone(true)
        unifyModelLook(cl, { castShadow: false, receiveShadow: true, envMapIntensity: 0.75 })
        const mult = sc / (plant.height * 4.5)
        cl.scale.setScalar(mult)
        cl.position.set(px, py - plant.minY * mult, pz)
        group.add(cl)
      }
    }

    // D) Poly Haven CC0 marble bust sculptures on north championship pedestals
    if (bust) {
      const sc = 5.4 / bust.height
      for (const [bx, bz, rot] of [[-18, -88, 0.25], [18, -88, -0.25]] as const) {
        const ped = new THREE.Mesh(bag.add(new THREE.BoxGeometry(4.4, 4.2, 4.4)), marbleMat)
        ped.position.set(bx, 2.1, bz)
        ped.castShadow = ped.receiveShadow = true
        const trim = new THREE.Mesh(bag.add(new THREE.BoxGeometry(4.7, 0.35, 4.7)), champagneMat)
        trim.position.set(bx, 4.2, bz)
        const bClone = bust.scene.clone(true)
        unifyModelLook(bClone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.9 })
        bClone.scale.setScalar(sc)
        bClone.rotation.y = rot
        bClone.position.set(bx, 4.38 - bust.minY * sc, bz)
        group.add(ped, trim, bClone)
      }
    }

    // E) Poly Haven CC0 modern ceiling pendant luminaires along gallery side aisles
    if (lamp) {
      const sc = 7.5 / lamp.height
      for (const lx of [-76, 76]) {
        for (const lz of [-64, -22, 20, 62]) {
          const lClone = lamp.scene.clone(true)
          unifyModelLook(lClone, { castShadow: false, receiveShadow: false, envMapIntensity: 1.0 })
          lClone.scale.setScalar(sc)
          lClone.position.set(lx, 31 - lamp.minY * sc, lz)
          group.add(lClone)
        }
      }
    }
  })()

  return {
    id: 1,
    group,
    lighting,
    setState(gamePhase: GamePhase, bossPhase = 1): void {
      if (gamePhase === 'INTERMISSION' || gamePhase === 'ACTIVATING') {
        lighting.bg = 0xd2dce8
        lighting.fog = 0xdde3ea
        lighting.fogDensity = 0.00045
        lighting.sunIntensity = 1.65
        lighting.beaconColor = 0x34d399
        cyanStripMat.emissive.setHex(0x34d399)
      } else {
        lighting.bg = bossPhase >= 3 ? 0xbec9d6 : 0xc9d4e0
        lighting.fog = 0xd9dde2
        lighting.fogDensity = 0.00055
        lighting.sunIntensity = 1.55
        lighting.beaconColor = 0xc89f54
        cyanStripMat.emissive.setHex(0x2da8e0)
      }
    },
    update(dt: number, t: number, telemetry?: Partial<EnvTelemetry>): void {
      beaconMat.emissive.setHex(lighting.beaconColor)
      beaconMat.emissiveIntensity = 0.45 + 0.25 * Math.sin(t * 2.4)
      dustPoints.rotation.y += dt * 0.006
      mainBoard.update(t, telemetry)
      sideBoardL.update(t, telemetry)
    },
    dispose(): void {
      group.removeFromParent()
      bag.dispose()
    },
  }
}
