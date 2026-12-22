/**
 * PHASE 3 — THE INFINITE SIMULATION CHAMBER
 *
 * A monumental futuristic circular & symmetrical architectural chamber for the final exam & JUGGERNAUT boss:
 *  - Obsidian-charcoal slate test court (Poly Haven `slate_floor_02` CC0) with concentric angular calibration rings
 *  - Enormous circular outer colonnade & orbital sky-ring (`sim_column.glb` Quaternius CC0, instanced `1` draw call)
 *  - Suspended outer architectural observation platforms (`sim_platform.glb`), terminals (`sim_console.glb`), and spires (`sim_spire.glb` CC0)
 *  - 6 precision simulation monolith obstacles (`OBSTACLES` AABB-aligned, `metal_plate` PBR) topped with harmonic pads (`sim_node.glb` CC0)
 *  - North monumental Tri-Ring Simulation Aperture framing live Omega Examination telemetry displays
 *  - Midnight studio IBL (`blue_photo_studio` HDRI CC0) + responsive Boss Phase lighting escalation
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

const NODE_TITLES = [
  'NODE 01 // LOGIC GATE',
  'NODE 02 // VECTOR BUS',
  'NODE 03 // SYNTAX CORE',
  'NODE 04 // SIGNAL MATRIX',
  'APEX MONOLITH // NORTH',
  'ENTRY NODE // SOUTH BAY',
] as const

interface ChamberTelemetryWall {
  texture: THREE.CanvasTexture
  material: THREE.MeshBasicMaterial
  update(t: number, tel?: Partial<EnvTelemetry>): void
}

function createChamberMatrixPanel(opts: {
  title: string
  accent: string
  mode: 'radial' | 'spectrum'
}): ChamberTelemetryWall {
  const c = document.createElement('canvas')
  c.width = 768
  c.height = 512
  const ctx = c.getContext('2d')!
  const texture = new THREE.CanvasTexture(c)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const material = new THREE.MeshBasicMaterial({ map: texture, color: 0xc2cde0 })

  let lastT = -99
  const update = (t: number, tel?: Partial<EnvTelemetry>): void => {
    if (t - lastT < 0.16 && lastT >= 0) return
    lastT = t
    const w = c.width
    const h = c.height

    const bg = ctx.createLinearGradient(0, 0, 0, h)
    bg.addColorStop(0, '#030712')
    bg.addColorStop(0.55, '#070f24')
    bg.addColorStop(1, '#09091f')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)'
    ctx.lineWidth = 1
    for (let x = 48; x < w; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke()
    }
    for (let y = 48; y < h; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
    }

    ctx.fillStyle = opts.accent
    ctx.fillRect(28, 26, 160, 4)
    ctx.fillStyle = '#cbd5e1'
    ctx.font = '600 18px "IBM Plex Mono", monospace'
    ctx.textAlign = 'left'
    ctx.fillText(opts.title, 28, 56)

    if (opts.mode === 'radial') {
      const cx = w * 0.5
      const cy = h * 0.56
      for (let r = 46; r <= 170; r += 40) {
        ctx.strokeStyle = r === 166 ? opts.accent : 'rgba(139, 92, 246, 0.42)'
        ctx.lineWidth = r === 166 ? 2.5 : 1.5
        ctx.beginPath()
        ctx.arc(cx, cy, r, t * 0.4 + r * 0.02, t * 0.4 + r * 0.02 + Math.PI * 1.45)
        ctx.stroke()
      }
      ctx.fillStyle = '#f8fafc'
      ctx.font = '700 32px "Barlow Condensed", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(`PHASE ${tel?.bossPhase ?? 1} // CALIBRATED`, cx, cy + 10)
    } else {
      const bars = 24
      const bw = (w - 84) / bars
      for (let i = 0; i < bars; i++) {
        const amp = 0.25 + 0.75 * Math.abs(Math.sin(t * 2.1 + i * 0.42))
        const bh = Math.round(amp * 210)
        ctx.fillStyle = i % 4 === 0 ? '#a78bfa' : opts.accent
        ctx.fillRect(42 + i * bw, h - 86 - bh, bw - 8, bh)
      }
      ctx.fillStyle = '#e2e8f0'
      ctx.font = '700 32px "Barlow Condensed", "Arial Narrow", sans-serif'
      ctx.fillText('NEURAL THROUGHPUT // SIMULATION CORE', 32, h - 34)
    }

    ctx.strokeStyle = opts.accent
    ctx.lineWidth = 3
    ctx.strokeRect(18, 18, w - 36, h - 36)
    texture.needsUpdate = true
  }

  update(0)
  return { texture, material, update }
}

export function createPhase3Chamber(
  scene: THREE.Scene,
  renderer?: THREE.WebGLRenderer,
): PhaseEnvironment {
  const sw = isSoftwareRenderer() && new URLSearchParams(location.search).get('hd') !== '1'
  const bag = new DisposalBag()
  const group = new THREE.Group()
  group.name = 'env:phase3Chamber'
  scene.add(group)

  const lighting: EnvLightingTargets = {
    bg: 0x040814,
    fog: 0x050b1c,
    fogDensity: 0.00092,
    sunColor: 0xcbe4ff,
    sunIntensity: 1.46,
    hemiSky: 0x3b82f6,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.65,
    beaconColor: 0x22d3ee,
    envIntensity: 0.38,
  }

  /* ---------- Midnight Simulation Material Palette ---------- */
  const slateFallbackTex = bag.add(
    createCanvasTex(
      256,
      256,
      (g, s) => {
        g.fillStyle = '#121827'
        g.fillRect(0, 0, s, s)
        for (let i = 0; i < 360; i++) {
          g.fillStyle = i % 2 === 0 ? 'rgba(100,116,139,0.07)' : 'rgba(2,6,23,0.28)'
          g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 4, 2 + Math.random() * 4)
        }
        g.strokeStyle = 'rgba(34, 211, 238, 0.22)'
        g.lineWidth = 2
        g.strokeRect(0, 0, s, s)
        g.strokeStyle = 'rgba(139, 92, 246, 0.14)'
        g.lineWidth = 1
        g.strokeRect(s * 0.5, 0, s * 0.5, s * 0.5)
        g.strokeRect(0, s * 0.5, s * 0.5, s * 0.5)
      },
      { repeatX: 22, repeatY: 22 },
    ),
  )

  const chamberFloorMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x1e2536,
      map: slateFallbackTex,
      roughness: 0.72,
      metalness: 0.22,
      envMapIntensity: 0.28,
    }),
  )
  const monolithMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x181f30,
      roughness: 0.48,
      metalness: 0.58,
      envMapIntensity: 0.48,
    }),
  )
  const charcoalSteelMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x141a28,
      roughness: 0.36,
      metalness: 0.78,
      envMapIntensity: 0.62,
    }),
  )
  const midnightAlloyMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x263252,
      roughness: 0.34,
      metalness: 0.74,
      envMapIntensity: 0.66,
    }),
  )
  const cyanTraceMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x0e7490,
      roughness: 0.28,
      metalness: 0.45,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.48,
    }),
  )
  const violetTraceMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x4c1d95,
      roughness: 0.3,
      metalness: 0.45,
      emissive: 0x8b5cf6,
      emissiveIntensity: 0.44,
    }),
  )
  const whiteCoreMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.25,
      metalness: 0.5,
      emissive: 0xdbeafe,
      emissiveIntensity: 0.35,
    }),
  )

  /* ---------- Vast Midnight Void Dome ---------- */
  const skyTex = bag.add(
    createCanvasTex(
      1024,
      512,
      (g, w) => {
        const grad = g.createLinearGradient(0, 0, 0, 512)
        grad.addColorStop(0, '#01030a')
        grad.addColorStop(0.32, '#04091b')
        grad.addColorStop(0.52, '#0a1636')
        grad.addColorStop(0.7, '#060c20')
        grad.addColorStop(1, '#02040d')
        g.fillStyle = grad
        g.fillRect(0, 0, w, 512)
      },
      { clamp: true },
    ),
  )
  group.add(
    new THREE.Mesh(
      bag.add(new THREE.SphereGeometry(780, 28, 16)),
      bag.add(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })),
    ),
  )

  /* ---------- Obsidian Test Court + Precision Calibration Rings ---------- */
  const floor = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(620, 620)), chamberFloorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const floorSealTex = bag.add(
    createCanvasTex(
      1024,
      1024,
      (g, s) => {
        const cx = s / 2
        const cy = s / 2
        g.clearRect(0, 0, s, s)
        g.strokeStyle = 'rgba(34, 211, 238, 0.56)'
        g.lineWidth = 6
        g.beginPath(); g.arc(cx, cy, s * 0.45, 0, Math.PI * 2); g.stroke()
        g.strokeStyle = 'rgba(139, 92, 246, 0.52)'
        g.lineWidth = 4
        g.beginPath(); g.arc(cx, cy, s * 0.34, 0, Math.PI * 2); g.stroke()
        g.strokeStyle = 'rgba(226, 232, 240, 0.24)'
        g.lineWidth = 2
        g.beginPath(); g.arc(cx, cy, s * 0.23, 0, Math.PI * 2); g.stroke()
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * Math.PI * 2
          g.strokeStyle = i % 3 === 0 ? 'rgba(34, 211, 238, 0.55)' : 'rgba(148, 163, 184, 0.22)'
          g.beginPath()
          g.moveTo(cx + Math.cos(a) * s * 0.35, cy + Math.sin(a) * s * 0.35)
          g.lineTo(cx + Math.cos(a) * s * (i % 3 === 0 ? 0.44 : 0.4), cy + Math.sin(a) * s * (i % 3 === 0 ? 0.44 : 0.4))
          g.stroke()
        }
        g.textAlign = 'center'
        g.fillStyle = 'rgba(226, 232, 240, 0.44)'
        g.font = '700 42px "Barlow Condensed", "Arial Narrow", sans-serif'
        g.fillText('RANGE HOT // SIMULATION CHAMBER', cx, cy - 8)
        g.fillStyle = 'rgba(34, 211, 238, 0.52)'
        g.font = '600 18px "IBM Plex Mono", monospace'
        g.fillText('PHASE III · OMEGA EXAMINATION PROTOCOL', cx, cy + 28)
      },
      { clamp: true },
    ),
  )
  const seal = new THREE.Mesh(
    bag.add(new THREE.PlaneGeometry(60, 60)),
    bag.add(new THREE.MeshBasicMaterial({ map: floorSealTex, transparent: true, depthWrite: false })),
  )
  seal.rotation.x = -Math.PI / 2
  seal.position.y = 0.03
  group.add(seal)

  // Competitor Launch Pad (z = 46)
  const padTex = bag.add(
    createCanvasTex(
      512,
      512,
      (g, s) => {
        g.clearRect(0, 0, s, s)
        g.strokeStyle = 'rgba(34, 211, 238, 0.72)'
        g.lineWidth = 10
        g.strokeRect(20, 20, s - 40, s - 40)
        g.strokeStyle = 'rgba(226, 232, 240, 0.45)'
        g.lineWidth = 4
        g.strokeRect(42, 42, s - 84, s - 84)
      },
      { clamp: true },
    ),
  )
  const launchPad = new THREE.Mesh(
    bag.add(new THREE.PlaneGeometry(18, 18)),
    bag.add(new THREE.MeshBasicMaterial({ map: padTex, transparent: true, depthWrite: false })),
  )
  launchPad.rotation.x = -Math.PI / 2
  launchPad.position.set(0, 0.035, 46)
  group.add(launchPad)

  // Concentric court boundary status beacons
  const beaconMat = bag.add(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.85, emissive: 0x22d3ee, emissiveIntensity: 0.75 }),
  )
  const beaconInst = new THREE.InstancedMesh(bag.add(new THREE.CylinderGeometry(0.42, 0.65, 0.34, 8)), beaconMat, 12)
  const mtx = new THREE.Matrix4()
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12
    mtx.makeTranslation(Math.cos(a) * 28.5, 0.17, Math.sin(a) * 28.5)
    beaconInst.setMatrixAt(i, mtx)
  }
  group.add(beaconInst)

  /* ---------- Low Perimeter Containment Curbs along ARENA bounds (clear behind camera z=46) ---------- */
  const curbGeos: THREE.BufferGeometry[] = []
  for (const [cx, cz, cw, cd] of [
    [0, -ARENA, ARENA * 2, 1.2],
    [-ARENA, 0, 1.2, ARENA * 2],
    [ARENA, 0, 1.2, ARENA * 2],
    [-64, ARENA, 52, 1.2],
    [64, ARENA, 52, 1.2],
  ] as const) {
    const g = new THREE.BoxGeometry(cw, 1.3, cd)
    g.translate(cx, 0.65, cz)
    curbGeos.push(g)
  }
  group.add(new THREE.Mesh(bag.add(mergeGeometries(curbGeos)!), charcoalSteelMat))
  for (const g of curbGeos) g.dispose()

  const traceGeos: THREE.BufferGeometry[] = []
  for (const [cx, cz, cw, cd] of [
    [0, -ARENA + 0.6, ARENA * 2 - 2, 0.18],
    [-ARENA + 0.6, 0, 0.18, ARENA * 2 - 2],
    [ARENA - 0.6, 0, 0.18, ARENA * 2 - 2],
  ] as const) {
    const g = new THREE.BoxGeometry(cw, 0.18, cd)
    g.translate(cx, 1.38, cz)
    traceGeos.push(g)
  }
  group.add(new THREE.Mesh(bag.add(mergeGeometries(traceGeos)!), cyanTraceMat))
  for (const g of traceGeos) g.dispose()

  /* ---------- Monumental Circular Outer Chamber Ring & Orbital Sky-Ring (r = 108m) ---------- */
  const chamberRadius = 108
  // Circular open architectural amphitheater surround (keeps south entrance open behind z=46)
  const amphitheaterWall = new THREE.Mesh(
    bag.add(new THREE.CylinderGeometry(chamberRadius + 14, chamberRadius + 14, 18, 48, 1, true, Math.PI * 0.24, Math.PI * 1.52)),
    bag.add(new THREE.MeshStandardMaterial({ color: 0x090e1d, roughness: 0.78, metalness: 0.45, side: THREE.BackSide, envMapIntensity: 0.22 })),
  )
  amphitheaterWall.position.y = 9
  group.add(amphitheaterWall)

  const skyRing = new THREE.Mesh(
    bag.add(new THREE.TorusGeometry(chamberRadius, 1.35, 10, 64)),
    midnightAlloyMat,
  )
  skyRing.rotation.x = Math.PI / 2
  skyRing.position.y = 32
  group.add(skyRing)

  const upperHalo = new THREE.Mesh(
    bag.add(new THREE.TorusGeometry(chamberRadius * 0.72, 0.9, 8, 56)),
    charcoalSteelMat,
  )
  upperHalo.rotation.x = Math.PI / 2
  upperHalo.position.y = 54
  group.add(upperHalo)

  const skyAccentRing = new THREE.Mesh(
    bag.add(new THREE.TorusGeometry(chamberRadius - 1.6, 0.24, 6, 64)),
    cyanTraceMat,
  )
  skyAccentRing.rotation.x = Math.PI / 2
  skyAccentRing.position.y = 31.2
  group.add(skyAccentRing)

  // Zenith open circular sky aperture directly above combat court (open center clears OVERVIEW y=42!)
  const zenithHalo = new THREE.Mesh(
    bag.add(new THREE.TorusGeometry(48, 0.75, 8, 48)),
    violetTraceMat,
  )
  zenithHalo.rotation.x = Math.PI / 2
  zenithHalo.position.set(0, 62, -16)
  group.add(zenithHalo)

  // 24 Monumental Outer Columns (skip behind player south corridor)
  const colPositions: { x: number; z: number; yaw: number }[] = []
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    const x = Math.cos(a) * chamberRadius
    const z = Math.sin(a) * chamberRadius
    if (z > 65 && Math.abs(x) < 46) continue
    colPositions.push({ x, z, yaw: -a + Math.PI * 0.5 })
  }

  const colFallback = bag.add(new THREE.CylinderGeometry(1.6, 2.1, 32, 8))
  const colFallbackInst = new THREE.InstancedMesh(colFallback, charcoalSteelMat, colPositions.length)
  const d = new THREE.Object3D()
  colPositions.forEach((p, idx) => {
    d.position.set(p.x, 16, p.z)
    d.rotation.set(0, p.yaw, 0)
    d.scale.setScalar(1)
    d.updateMatrix()
    colFallbackInst.setMatrixAt(idx, d.matrix)
  })
  group.add(colFallbackInst)

  /* ---------- 6 Simulation Capacitor Monoliths (OBSTACLES AABB-aligned) ---------- */
  const capGeos: THREE.BufferGeometry[] = []
  const nodePadAnchors: { x: number; y: number; z: number; scale: number }[] = []

  OBSTACLES.forEach((o, i) => {
    const w = o.hw * 2
    const dep = o.hd * 2
    const body = new THREE.Mesh(bag.add(new THREE.BoxGeometry(w, o.h, dep)), monolithMat)
    body.position.set(o.x, o.h / 2, o.z)
    body.castShadow = true
    body.receiveShadow = true
    group.add(body)

    const cap = new THREE.BoxGeometry(w + 0.5, 0.28, dep + 0.5)
    cap.translate(o.x, o.h + 0.14, o.z)
    capGeos.push(cap)

    const trace = new THREE.Mesh(
      bag.add(new THREE.BoxGeometry(w + 0.2, 0.18, dep + 0.2)),
      i % 2 === 0 ? cyanTraceMat : violetTraceMat,
    )
    trace.position.set(o.x, o.h - 0.2, o.z)
    group.add(trace)

    const signTex = bag.add(
      createCanvasTex(
        512,
        128,
        (g, s2) => {
          g.fillStyle = '#040814'
          g.fillRect(0, 0, s2, 128)
          g.fillStyle = i % 2 === 0 ? '#22d3ee' : '#a78bfa'
          g.fillRect(0, 0, s2, 6)
          g.fillStyle = '#f8fafc'
          g.font = '700 28px "IBM Plex Mono", monospace'
          g.textAlign = 'center'
          g.textBaseline = 'middle'
          g.fillText(NODE_TITLES[i] ?? `NODE ${i + 1}`, s2 / 2, 68)
        },
        { clamp: true },
      ),
    )
    const sign = new THREE.Mesh(
      bag.add(new THREE.PlaneGeometry(Math.min(w - 0.8, 5.2), 1.05)),
      bag.add(new THREE.MeshBasicMaterial({ map: signTex, color: 0xc2cde0 })),
    )
    sign.position.set(o.x, Math.min(o.h - 0.9, 1.8), o.z + o.hd + 0.06)
    group.add(sign)

    nodePadAnchors.push({ x: o.x, y: o.h + 0.28, z: o.z, scale: Math.min(w, dep) * 0.42 })
  })
  group.add(new THREE.Mesh(bag.add(mergeGeometries(capGeos)!), charcoalSteelMat))
  for (const g of capGeos) g.dispose()

  /* ---------- Central Horizon Focal Point: Tri-Ring Simulation Singularity & Telemetry Triptych ---------- */
  const apertureGroup = new THREE.Group()
  apertureGroup.position.set(0, 32, -88)
  const apRingOuter = new THREE.Mesh(bag.add(new THREE.TorusGeometry(15.5, 0.42, 10, 48)), midnightAlloyMat)
  const apRingMid = new THREE.Mesh(bag.add(new THREE.TorusGeometry(11.6, 0.28, 8, 40)), cyanTraceMat)
  const apRingInner = new THREE.Mesh(bag.add(new THREE.TorusGeometry(8.2, 0.24, 8, 36)), violetTraceMat)
  const apCore = new THREE.Mesh(bag.add(new THREE.OctahedronGeometry(3.1, 0)), whiteCoreMat)
  apertureGroup.add(apRingOuter, apRingMid, apRingInner, apCore)
  group.add(apertureGroup)

  const omegaBoard = createCompetitionBoard({
    bg: '#040814',
    accent: '#22d3ee',
    gold: '#a78bfa',
    title: 'INFINITE CHAMBER',
    subtitle: 'PHASE 3 · OMEGA EXAMINATION PROTOCOL',
    badge: 'FINAL SIMULATION // SECTOR III',
  })
  bag.add(omegaBoard.texture)
  bag.add(omegaBoard.material)

  const radialWall = createChamberMatrixPanel({
    title: 'CALIBRATION // ORBITAL CORE',
    accent: '#22d3ee',
    mode: 'radial',
  })
  bag.add(radialWall.texture)
  bag.add(radialWall.material)

  const specWall = createChamberMatrixPanel({
    title: 'SPECTRUM // FINAL ASSESSMENT',
    accent: '#8b5cf6',
    mode: 'spectrum',
  })
  bag.add(specWall.texture)
  bag.add(specWall.material)

  for (const [bx, by, bz, bw, bh, rotY, mat] of [
    [0, 11.5, -88, 34, 12.2, 0, omegaBoard.material],
    [-46, 13.5, -84, 22, 11, 0.22, radialWall.material],
    [46, 13.5, -84, 22, 11, -0.22, specWall.material],
  ] as const) {
    const frame = new THREE.Group()
    frame.position.set(bx, by, bz)
    frame.rotation.y = rotY
    const bezel = new THREE.Mesh(bag.add(new THREE.BoxGeometry(bw + 1.1, bh + 1.1, 0.55)), charcoalSteelMat)
    const screen = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(bw, bh)), mat)
    screen.position.z = 0.3
    const cap = new THREE.Mesh(bag.add(new THREE.BoxGeometry(bw + 0.4, 0.18, 0.62)), cyanTraceMat)
    cap.position.y = bh * 0.5 + 0.42
    frame.add(bezel, screen, cap)
    group.add(frame)
  }

  /* ---------- Hardware Lighting & Atmospheric Accents ---------- */
  if (!sw) {
    const coreLight = new THREE.PointLight(0x22d3ee, 28, 125, 1.5)
    coreLight.position.set(0, 28, -74)
    const leftLight = new THREE.PointLight(0x8b5cf6, 18, 95, 1.5)
    leftLight.position.set(-54, 20, -40)
    const rightLight = new THREE.PointLight(0x38bdf8, 18, 95, 1.5)
    rightLight.position.set(54, 20, -40)
    group.add(coreLight, leftLight, rightLight)
  }

  /* ---------- Async CC0 PBR Maps, HDRI & Quaternius Sci-Fi Modular Architecture ---------- */
  if (!sw) {
    if (renderer) {
      void applyEnvHdri('textures/env/p3/chamber.hdr', renderer, scene, bag, lighting.envIntensity)
    }

    void loadPbrMaterial(
      { baseUrl: 'textures/env/p3/slate', repeatX: 18, repeatY: 18, tint: 0x9aa8bf, roughness: 0.78, metalness: 0.2, envMapIntensity: 0.3, normalScale: 0.55 },
      bag,
    ).then(mat => {
      if (mat && !bag.disposed) floor.material = mat
    })

    void loadPbrMaterial(
      { baseUrl: 'textures/env/p3/metalplate', repeatX: 3, repeatY: 2, tint: 0x6f7f9e, roughness: 0.46, metalness: 0.68, envMapIntensity: 0.52, normalScale: 0.5 },
      bag,
    ).then(mat => {
      if (mat && !bag.disposed) {
        monolithMat.map = mat.map
        monolithMat.normalMap = mat.normalMap
        monolithMat.normalScale.copy(mat.normalScale)
        monolithMat.needsUpdate = true
      }
    })

    // Replace outer ring proxy pillars with Quaternius CC0 `sim_column.glb` instanced mesh
    void loadEnvModel('models/env/p3/sim_column.glb', bag).then(model => {
      if (!model || bag.disposed) return
      const colGeo = extractPrimaryGeometry(model.scene)
      if (!colGeo) return
      bag.add(colGeo)
      const s = 32 / model.height
      const inst = new THREE.InstancedMesh(colGeo, charcoalSteelMat, colPositions.length)
      colPositions.forEach((p, idx) => {
        d.position.set(p.x, -model.minY * s, p.z)
        d.rotation.set(0, p.yaw, 0)
        d.scale.setScalar(s * 1.1)
        d.updateMatrix()
        inst.setMatrixAt(idx, d.matrix)
      })
      group.add(inst)
      colFallbackInst.visible = false
    })

    // Unified dark slate/alloy harmony for Quaternius modular sci-fi models
    const tintSciFi = (root: THREE.Object3D, hex: number, envScale: number): void => {
      const tint = new THREE.Color(hex)
      unifyModelLook(root, { castShadow: false, receiveShadow: true, envMapIntensity: envScale })
      root.traverse(o => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial
          if (std?.isMeshStandardMaterial && std.color) {
            std.color.multiply(tint)
            std.roughness = Math.max(std.roughness, 0.48)
          }
        }
      })
    }

    // Harmonic emitter pads (`sim_node.glb`) atop the 6 monoliths
    void loadEnvModel('models/env/p3/sim_node.glb', bag).then(model => {
      if (!model || bag.disposed) return
      tintSciFi(model.scene, 0x4b5c82, 0.36)
      for (const a of nodePadAnchors) {
        const inst = model.scene.clone(true)
        const s = a.scale / Math.max(model.sizeX, model.sizeZ)
        inst.scale.setScalar(s)
        inst.position.set(a.x, a.y - model.minY * s, a.z)
        group.add(inst)
      }
    })

    const deckCoords: [number, number, number, number][] = [
      [-86, 15, -54, 0.95],
      [86, 15, -54, -0.95],
      [-94, 19, 8, Math.PI * 0.48],
      [94, 19, 8, -Math.PI * 0.48],
      [-64, 22, -88, 0.4],
      [64, 22, -88, -0.4],
    ]
    void loadEnvModel('models/env/p3/sim_platform.glb', bag).then(model => {
      if (!model || bag.disposed) return
      tintSciFi(model.scene, 0x364362, 0.34)
      const s = 4.6
      for (const [px, py, pz, ry] of deckCoords) {
        const deck = model.scene.clone(true)
        deck.scale.setScalar(s)
        deck.rotation.y = ry
        deck.position.set(px, py, pz)
        group.add(deck)
      }
    })

    void loadEnvModel('models/env/p3/sim_console.glb', bag).then(model => {
      if (!model || bag.disposed) return
      tintSciFi(model.scene, 0x4b5c82, 0.38)
      const s = 3.2
      for (const [px, py, pz, ry] of deckCoords) {
        const consoleMesh = model.scene.clone(true)
        consoleMesh.scale.setScalar(s)
        consoleMesh.rotation.y = ry
        consoleMesh.position.set(px, py + 0.25 - model.minY * s, pz)
        group.add(consoleMesh)
      }
    })

    void loadEnvModel('models/env/p3/sim_spire.glb', bag).then(model => {
      if (!model || bag.disposed) return
      tintSciFi(model.scene, 0x3d4d70, 0.34)
      const s = 9.5
      for (const [sx, sz, ry] of [
        [-78, -86, 0.5],
        [78, -86, -0.5],
        [-98, -28, Math.PI * 0.45],
        [98, -28, -Math.PI * 0.45],
      ] as const) {
        const spire = model.scene.clone(true)
        spire.scale.setScalar(s)
        spire.rotation.y = ry
        spire.position.set(sx, 26 - model.minY * s, sz)
        group.add(spire)
      }
    })
  } else {
    // Fast software-WebGL top emitters on monoliths
    for (const a of nodePadAnchors) {
      const cap = new THREE.Mesh(bag.add(new THREE.CylinderGeometry(1.1, 1.4, 0.5, 10)), midnightAlloyMat)
      cap.position.set(a.x, a.y + 0.25, a.z)
      group.add(cap)
    }
  }

  return {
    id: 3,
    group,
    lighting,
    setState(gamePhase: GamePhase, bossPhase = 1): void {
      if (gamePhase === 'INTERMISSION' || gamePhase === 'ACTIVATING') {
        lighting.bg = 0x061224
        lighting.fog = 0x08182e
        lighting.sunColor = 0xe0f2fe
        lighting.sunIntensity = 1.5
        lighting.beaconColor = 0x2dd4bf
        cyanTraceMat.emissive.setHex(0x2dd4bf)
        violetTraceMat.emissive.setHex(0x38bdf8)
      } else if (bossPhase >= 3) {
        lighting.bg = 0x090517
        lighting.fog = 0x0d0720
        lighting.sunColor = 0xe9d5ff
        lighting.sunIntensity = 1.52
        lighting.beaconColor = 0xf43f5e
        cyanTraceMat.emissive.setHex(0x38bdf8)
        violetTraceMat.emissive.setHex(0xf43f5e)
      } else if (bossPhase === 2) {
        lighting.bg = 0x050718
        lighting.fog = 0x080b24
        lighting.sunColor = 0xdbeafe
        lighting.sunIntensity = 1.48
        lighting.beaconColor = 0xa855f7
        cyanTraceMat.emissive.setHex(0x22d3ee)
        violetTraceMat.emissive.setHex(0xa855f7)
      } else {
        lighting.bg = 0x040814
        lighting.fog = 0x050b1c
        lighting.sunColor = 0xcbe4ff
        lighting.sunIntensity = 1.46
        lighting.beaconColor = 0x22d3ee
        cyanTraceMat.emissive.setHex(0x22d3ee)
        violetTraceMat.emissive.setHex(0x8b5cf6)
      }
    },
    update(_dt: number, t: number, telemetry?: Partial<EnvTelemetry>): void {
      apRingOuter.rotation.set(Math.sin(t * 0.25) * 0.14, t * 0.18, 0)
      apRingMid.rotation.set(t * 0.26, -t * 0.22, 0.28)
      apRingInner.rotation.set(-t * 0.34, t * 0.3, 0.55)
      apCore.rotation.set(t * 0.48, t * 0.62, 0)

      beaconMat.emissive.setHex(lighting.beaconColor)
      beaconMat.emissiveIntensity = 0.55 + 0.28 * Math.sin(t * 2.8)
      omegaBoard.update(t, telemetry)
      radialWall.update(t, telemetry)
      specWall.update(t, telemetry)
    },
    dispose(): void {
      group.removeFromParent()
      bag.dispose()
    },
  }
}
