/**
 * PHASE 2 — THE IMMERSIVE DIGITAL GALLERY
 *
 * A monumental nocturnal exhibition hall & advanced digital typing competition stage:
 *  - Reflective deep charcoal granite floor (Poly Haven `granite_tile_04` CC0) with precision cyan/violet arena inlays
 *  - Ribbed acoustic concrete gallery walls (Poly Haven `ribbed_concrete_wall` CC0) & anodized steel piers (`metal_plate_02` CC0)
 *  - North monumental LED curatorial triptych & interactive animated typography installations
 *  - 6 dark granite exhibition plinths (`OBSTACLES` AABB-aligned) topped with bronze ray sculptures & illuminated art frames (Poly Haven CC0)
 *  - Ceiling spot rig (`security_light` CC0) + open vaulted anodized steel ceiling trusses clearing OVERVIEW camera (`y = 42`)
 *  - Moody exhibition IBL via Poly Haven `neon_photostudio` HDRI + controlled blue/violet/cyan lighting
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
  loadEnvModel,
  loadPbrMaterial,
  unifyModelLook,
} from './shared'

const GALLERY_PLINTH_TITLES = [
  'GALLERY I · KINETIC SYNTAX',
  'GALLERY II · VECTOR MONOLITH',
  'GALLERY III · GLYPH MATRIX',
  'GALLERY IV · SPECTRAL FORM',
  'NORTH APSE · CURATORIAL STAGE',
  'SOUTH PROMENADE · SPECTATOR BAY',
] as const

const GLYPH_WORDS = [
  'SYNTAX', 'CADENCE', 'VECTOR', 'SIGNAL', 'CIPHER', 'PRISM',
  'NEURAL', 'VELOCITY', 'MATRIX', 'PRECISION', 'QUANTUM', 'OPTICS',
] as const

interface TypographyArtPanel {
  texture: THREE.CanvasTexture
  material: THREE.MeshBasicMaterial
  update(t: number, tel?: Partial<EnvTelemetry>): void
}

function createGalleryTypographyPanel(opts: {
  title: string
  accentA: string
  accentB: string
  mode: 'glyphs' | 'waveform'
}): TypographyArtPanel {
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

    const bgGrad = ctx.createLinearGradient(0, 0, w, h)
    bgGrad.addColorStop(0, '#070b18')
    bgGrad.addColorStop(0.55, '#0d132b')
    bgGrad.addColorStop(1, '#120e29')
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, w, h)

    // Fine architectural exhibition grid
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.11)'
    ctx.lineWidth = 1
    for (let x = 48; x < w; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke()
    }
    for (let y = 48; y < h; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
    }

    // Header badge
    ctx.fillStyle = opts.accentA
    ctx.fillRect(28, 26, 140, 4)
    ctx.fillStyle = '#94a3b8'
    ctx.font = '600 18px "IBM Plex Mono", monospace'
    ctx.textAlign = 'left'
    ctx.fillText(opts.title, 28, 56)

    if (opts.mode === 'glyphs') {
      const cols = 4
      const rows = 5
      const stepX = (w - 84) / cols
      const stepY = (h - 140) / rows
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const idx = (r * cols + col + Math.floor(t * 0.65)) % GLYPH_WORDS.length
          const pulse = 0.45 + 0.55 * Math.sin(t * 1.9 + r * 0.9 + col * 1.3)
          ctx.fillStyle = pulse > 0.86 ? opts.accentB : pulse > 0.55 ? opts.accentA : 'rgba(148, 163, 184, 0.42)'
          ctx.font = `${pulse > 0.8 ? 700 : 500} 26px "IBM Plex Mono", monospace`
          ctx.fillText(GLYPH_WORDS[idx]!, 42 + col * stepX, 128 + r * stepY)
        }
      }
    } else {
      // Parametric exhibition typography & acoustic frequency ribbons
      const wpmScale = Math.min(1.6, 0.65 + (tel?.wpm ?? 30) / 80)
      for (let band = 0; band < 4; band++) {
        ctx.beginPath()
        ctx.strokeStyle = band === 0 ? opts.accentA : band === 1 ? opts.accentB : 'rgba(129, 140, 248, 0.48)'
        ctx.lineWidth = band < 2 ? 3 : 1.8
        for (let x = 32; x <= w - 32; x += 12) {
          const nx = (x - 32) / (w - 64)
          const env = Math.sin(nx * Math.PI)
          const y = h * 0.56 + Math.sin(nx * 10 + t * (1.5 + band * 0.35) + band) * 68 * env * wpmScale
          if (x === 32) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.fillStyle = '#e2e8f0'
      ctx.font = '700 44px "Barlow Condensed", "Arial Narrow", sans-serif'
      ctx.fillText('NEURAL CADENCE // EXHIBITION LIVE', 28, h - 42)
    }

    // Precision corner markers
    ctx.strokeStyle = opts.accentA
    ctx.lineWidth = 3
    ctx.strokeRect(18, 18, w - 36, h - 36)
    texture.needsUpdate = true
  }

  update(0)
  return { texture, material, update }
}

export function createPhase2Gallery(
  scene: THREE.Scene,
  renderer?: THREE.WebGLRenderer,
): PhaseEnvironment {
  const sw = isSoftwareRenderer() && new URLSearchParams(location.search).get('hd') !== '1'
  const bag = new DisposalBag()
  const group = new THREE.Group()
  group.name = 'env:phase2Gallery'
  scene.add(group)

  const lighting: EnvLightingTargets = {
    bg: 0x090e1c,
    fog: 0x0b1124,
    fogDensity: 0.00072,
    sunColor: 0xb6d2ff,
    sunIntensity: 1.38,
    hemiSky: 0x5673c4,
    hemiGround: 0x181b2e,
    hemiIntensity: 0.68,
    beaconColor: 0x38bdf8,
    envIntensity: 0.44,
  }

  /* ---------- Dark architectural neutral exhibition palette ---------- */
  const stoneFallbackTex = bag.add(
    createCanvasTex(
      256,
      256,
      (g, s) => {
        g.fillStyle = '#191e2c'
        g.fillRect(0, 0, s, s)
        for (let i = 0; i < 420; i++) {
          g.fillStyle = i % 2 === 0 ? 'rgba(100,116,139,0.08)' : 'rgba(15,23,42,0.22)'
          g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 5, 2 + Math.random() * 5)
        }
        g.strokeStyle = 'rgba(56, 189, 248, 0.22)'
        g.lineWidth = 2
        g.strokeRect(0, 0, s, s)
        g.strokeStyle = 'rgba(148, 163, 184, 0.14)'
        g.lineWidth = 1
        g.strokeRect(s * 0.5, 0, s * 0.5, s * 0.5)
        g.strokeRect(0, s * 0.5, s * 0.5, s * 0.5)
      },
      { repeatX: 20, repeatY: 20 },
    ),
  )

  const galleryFloorMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x202737,
      map: stoneFallbackTex,
      roughness: 0.56,
      metalness: 0.18,
      envMapIntensity: 0.34,
    }),
  )
  const plinthMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x1e2433,
      roughness: 0.48,
      metalness: 0.22,
      envMapIntensity: 0.42,
    }),
  )
  const wallMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x1a2030,
      roughness: 0.72,
      metalness: 0.16,
      envMapIntensity: 0.32,
    }),
  )
  const darkMetalMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x1c2333,
      roughness: 0.34,
      metalness: 0.82,
      envMapIntensity: 0.65,
    }),
  )
  const indigoSteelMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x3b4978,
      roughness: 0.36,
      metalness: 0.72,
      envMapIntensity: 0.68,
    }),
  )
  const cyanAccentMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x164e63,
      roughness: 0.32,
      metalness: 0.45,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.46,
    }),
  )
  const violetAccentMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x312e81,
      roughness: 0.35,
      metalness: 0.45,
      emissive: 0x818cf8,
      emissiveIntensity: 0.44,
    }),
  )
  const magentaAccentMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x581c87,
      roughness: 0.36,
      metalness: 0.45,
      emissive: 0xd946ef,
      emissiveIntensity: 0.36,
    }),
  )
  const plinthGlassMat = bag.add(
    new THREE.MeshStandardMaterial({
      color: 0x1d3557,
      roughness: 0.22,
      metalness: 0.32,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.22,
    }),
  )

  /* ---------- Nocturnal gallery sky dome ---------- */
  const skyTex = bag.add(
    createCanvasTex(
      1024,
      512,
      (g, w) => {
        const grad = g.createLinearGradient(0, 0, 0, 512)
        grad.addColorStop(0, '#040712')
        grad.addColorStop(0.35, '#091026')
        grad.addColorStop(0.54, '#13183b')
        grad.addColorStop(0.68, '#0c1228')
        grad.addColorStop(1, '#050814')
        g.fillStyle = grad
        g.fillRect(0, 0, w, 512)
      },
      { clamp: true },
    ),
  )
  group.add(
    new THREE.Mesh(
      bag.add(new THREE.SphereGeometry(760, 28, 16)),
      bag.add(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })),
    ),
  )

  /* ---------- Exhibition floor + digital court medallion & inlays ---------- */
  const hallFloor = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(600, 600)), galleryFloorMat)
  hallFloor.rotation.x = -Math.PI / 2
  hallFloor.receiveShadow = true
  group.add(hallFloor)

  const medallionTex = bag.add(
    createCanvasTex(
      1024,
      1024,
      (g, s) => {
        const cx = s / 2
        const cy = s / 2
        g.clearRect(0, 0, s, s)
        g.strokeStyle = 'rgba(56, 189, 248, 0.56)'
        g.lineWidth = 6
        g.beginPath(); g.arc(cx, cy, s * 0.44, 0, Math.PI * 2); g.stroke()
        g.strokeStyle = 'rgba(129, 140, 248, 0.52)'
        g.lineWidth = 4
        g.beginPath(); g.arc(cx, cy, s * 0.34, 0, Math.PI * 2); g.stroke()
        g.strokeStyle = 'rgba(217, 70, 239, 0.28)'
        g.lineWidth = 2
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2
          g.beginPath()
          g.moveTo(cx + Math.cos(a) * s * 0.35, cy + Math.sin(a) * s * 0.35)
          g.lineTo(cx + Math.cos(a) * s * 0.43, cy + Math.sin(a) * s * 0.43)
          g.stroke()
        }
        g.textAlign = 'center'
        g.fillStyle = 'rgba(148, 163, 184, 0.42)'
        g.font = '700 44px "Barlow Condensed", "Arial Narrow", sans-serif'
        g.fillText('RANGE HOT', cx, cy - 10)
        g.fillStyle = 'rgba(56, 189, 248, 0.52)'
        g.font = '600 20px "IBM Plex Mono", monospace'
        g.fillText('STAGE II // DIGITAL GALLERY HALL', cx, cy + 28)
      },
      { clamp: true },
    ),
  )
  const medallion = new THREE.Mesh(
    bag.add(new THREE.PlaneGeometry(54, 54)),
    bag.add(new THREE.MeshBasicMaterial({ map: medallionTex, transparent: true, depthWrite: false })),
  )
  medallion.rotation.x = -Math.PI / 2
  medallion.position.y = 0.03
  group.add(medallion)

  // Recessed floor channel inlays leading north
  const laneGeos: THREE.BufferGeometry[] = []
  for (const x of [-15, 15, -ARENA + 4, ARENA - 4]) {
    const g = new THREE.BoxGeometry(0.32, 0.04, 152)
    g.translate(x, 0.02, 0)
    laneGeos.push(g)
  }
  const laneMesh = new THREE.Mesh(bag.add(mergeGeometries(laneGeos)!), violetAccentMat)
  for (const g of laneGeos) g.dispose()
  group.add(laneMesh)

  // Gallery Stage II Competitor Anchor Pad (z = 46)
  const padTex = bag.add(
    createCanvasTex(
      512,
      512,
      (g, s) => {
        g.clearRect(0, 0, s, s)
        g.strokeStyle = 'rgba(56, 189, 248, 0.72)'
        g.lineWidth = 10
        g.strokeRect(20, 20, s - 40, s - 40)
        g.strokeStyle = 'rgba(129, 140, 248, 0.56)'
        g.lineWidth = 4
        g.strokeRect(42, 42, s - 84, s - 84)
      },
      { clamp: true },
    ),
  )
  const anchorPad = new THREE.Mesh(
    bag.add(new THREE.PlaneGeometry(18, 18)),
    bag.add(new THREE.MeshBasicMaterial({ map: padTex, transparent: true, depthWrite: false })),
  )
  anchorPad.rotation.x = -Math.PI / 2
  anchorPad.position.set(0, 0.035, 46)
  group.add(anchorPad)

  // Exhibition court perimeter status beacons
  const beaconMat = bag.add(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.8, emissive: 0x38bdf8, emissiveIntensity: 0.72 }),
  )
  const beaconInst = new THREE.InstancedMesh(bag.add(new THREE.CylinderGeometry(0.45, 0.62, 0.32, 12)), beaconMat, 12)
  const mtx = new THREE.Matrix4()
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12
    mtx.makeTranslation(Math.cos(a) * 26.2, 0.16, Math.sin(a) * 26.2)
    beaconInst.setMatrixAt(i, mtx)
  }
  group.add(beaconInst)

  /* ---------- Perimeter ribbed gallery walls & low safety balustrade ---------- */
  const perimeterLimit = ARENA + 4
  const wallH = 26
  const wallSpecs = [
    [0, -perimeterLimit - 2, perimeterLimit * 2 + 8, 2.4],
    [-perimeterLimit - 2, 0, 2.4, perimeterLimit * 2 + 8],
    [perimeterLimit + 2, 0, 2.4, perimeterLimit * 2 + 8],
    [-66, perimeterLimit + 2, 56, 2.4],
    [66, perimeterLimit + 2, 56, 2.4],
  ] as const
  const wallGeos: THREE.BufferGeometry[] = []
  const corniceGeos: THREE.BufferGeometry[] = []
  for (const [wx, wz, ww, wd] of wallSpecs) {
    const w = new THREE.BoxGeometry(ww, wallH, wd)
    w.translate(wx, wallH * 0.5, wz)
    wallGeos.push(w)
    const c = new THREE.BoxGeometry(ww + 0.8, 0.9, wd + 0.8)
    c.translate(wx, wallH + 0.45, wz)
    corniceGeos.push(c)
  }
  const perimWalls = new THREE.Mesh(bag.add(mergeGeometries(wallGeos)!), wallMat)
  perimWalls.receiveShadow = true
  for (const g of wallGeos) g.dispose()
  group.add(perimWalls)
  const perimCornice = new THREE.Mesh(bag.add(mergeGeometries(corniceGeos)!), darkMetalMat)
  for (const g of corniceGeos) g.dispose()
  group.add(perimCornice)

  // Low exhibition glass-rail parapet around ARENA bounds (clear behind camera x=-36..36, z=ARENA)
  const railGeos: THREE.BufferGeometry[] = []
  for (const [rx, rz, rw, rd] of [
    [0, -ARENA, ARENA * 2, 0.9],
    [-ARENA, 0, 0.9, ARENA * 2],
    [ARENA, 0, 0.9, ARENA * 2],
    [-63, ARENA, 54, 0.9],
    [63, ARENA, 54, 0.9],
  ] as const) {
    const b = new THREE.BoxGeometry(rw, 1.35, rd)
    b.translate(rx, 0.68, rz)
    railGeos.push(b)
  }
  const lowRails = new THREE.Mesh(bag.add(mergeGeometries(railGeos)!), darkMetalMat)
  for (const g of railGeos) g.dispose()
  group.add(lowRails)

  // Illuminated cyan perimeter divider bar
  const coveRailGeos: THREE.BufferGeometry[] = []
  for (const [rx, rz, rw, rd] of [
    [0, -ARENA + 0.5, ARENA * 2 - 2, 0.16],
    [-ARENA + 0.5, 0, 0.16, ARENA * 2 - 2],
    [ARENA - 0.5, 0, 0.16, ARENA * 2 - 2],
  ] as const) {
    const b = new THREE.BoxGeometry(rw, 0.22, rd)
    b.translate(rx, 1.46, rz)
    coveRailGeos.push(b)
  }
  group.add(new THREE.Mesh(bag.add(mergeGeometries(coveRailGeos)!), cyanAccentMat))
  for (const g of coveRailGeos) g.dispose()

  /* ---------- Structural dark anodized gallery colonnade (clearing camera corridor) ---------- */
  const colPositions: [number, number][] = []
  for (let i = -3; i <= 3; i++) {
    const p = i * 28
    colPositions.push([p, -perimeterLimit + 1.5], [-perimeterLimit + 1.5, p], [perimeterLimit - 1.5, p])
    if (Math.abs(p) > 38) colPositions.push([p, perimeterLimit - 1.5])
  }
  const colGeos: THREE.BufferGeometry[] = []
  for (const [cx, cz] of colPositions) {
    const shaft = new THREE.BoxGeometry(1.9, 28, 1.9)
    shaft.translate(cx, 14, cz)
    colGeos.push(shaft)
    const fin = new THREE.BoxGeometry(2.3, 0.45, 2.3)
    fin.translate(cx, 25.5, cz)
    colGeos.push(fin)
  }
  group.add(new THREE.Mesh(bag.add(mergeGeometries(colGeos)!), darkMetalMat))
  for (const g of colGeos) g.dispose()

  /* ---------- Open vaulted anodized overhead gallery trusses (y=46..64, clears OVERVIEW y=42) ---------- */
  const trussGeos: THREE.BufferGeometry[] = []
  const zBays = [-72, -36, 0, 36]
  for (const zBay of zBays) {
    const leftVert = new THREE.BoxGeometry(1.4, 22, 1.4)
    leftVert.translate(-perimeterLimit + 2, 37, zBay)
    trussGeos.push(leftVert)
    const rightVert = new THREE.BoxGeometry(1.4, 22, 1.4)
    rightVert.translate(perimeterLimit - 2, 37, zBay)
    trussGeos.push(rightVert)

    const leftChord = new THREE.BoxGeometry(98, 1.1, 1.2)
    leftChord.rotateZ(0.24)
    leftChord.translate(-46, 54, zBay)
    trussGeos.push(leftChord)
    const rightChord = new THREE.BoxGeometry(98, 1.1, 1.2)
    rightChord.rotateZ(-0.24)
    rightChord.translate(46, 54, zBay)
    trussGeos.push(rightChord)

    const spine = new THREE.BoxGeometry(34, 1.1, 1.4)
    spine.translate(0, 64, zBay)
    trussGeos.push(spine)
  }
  group.add(new THREE.Mesh(bag.add(mergeGeometries(trussGeos)!), indigoSteelMat))
  for (const g of trussGeos) g.dispose()

  /* ---------- 6 OBSTACLES Exhibition Plinths (1:1 collision fidelity) ---------- */
  const plinthCapGeos: THREE.BufferGeometry[] = []
  const plinthTrimGeos: THREE.BufferGeometry[] = []
  const sculptureAnchors: { x: number; y: number; z: number; scale: number; yaw: number }[] = []

  OBSTACLES.forEach((o, i) => {
    const w = o.hw * 2
    const d = o.hd * 2
    const body = new THREE.Mesh(bag.add(new THREE.BoxGeometry(w, o.h, d)), plinthMat)
    body.position.set(o.x, o.h / 2, o.z)
    body.castShadow = true
    body.receiveShadow = true
    group.add(body)

    const cap = new THREE.BoxGeometry(w + 0.55, 0.28, d + 0.55)
    cap.translate(o.x, o.h + 0.14, o.z)
    plinthCapGeos.push(cap)

    const trim = new THREE.BoxGeometry(w + 0.35, 0.22, d + 0.35)
    trim.translate(o.x, 0.5, o.z)
    plinthTrimGeos.push(trim)

    const band = new THREE.Mesh(
      bag.add(new THREE.BoxGeometry(w + 0.16, 0.18, d + 0.16)),
      i % 2 === 0 ? cyanAccentMat : violetAccentMat,
    )
    band.position.set(o.x, o.h - 0.18, o.z)
    group.add(band)

    // Curatorial exhibition plaque facing south (towards competitor view)
    const signTex = bag.add(
      createCanvasTex(
        512,
        128,
        (g, sw2) => {
          g.fillStyle = '#090e1d'
          g.fillRect(0, 0, sw2, 128)
          g.fillStyle = i % 2 === 0 ? '#22d3ee' : '#a78bfa'
          g.fillRect(0, 0, sw2, 6)
          g.fillStyle = '#e2e8f0'
          g.font = '700 28px "IBM Plex Mono", monospace'
          g.textAlign = 'center'
          g.textBaseline = 'middle'
          g.fillText(GALLERY_PLINTH_TITLES[i] ?? `EXHIBIT ${i + 1}`, sw2 / 2, 68)
        },
        { clamp: true },
      ),
    )
    const plaque = new THREE.Mesh(
      bag.add(new THREE.PlaneGeometry(Math.min(w - 0.8, 5.2), 1.05)),
      bag.add(new THREE.MeshBasicMaterial({ map: signTex, color: 0xc2cde0 })),
    )
    plaque.position.set(o.x, Math.min(o.h - 0.9, 1.8), o.z + o.hd + 0.06)
    group.add(plaque)

    if (i < 4) {
      sculptureAnchors.push({
        x: o.x,
        y: o.h + 0.28,
        z: o.z,
        scale: Math.min(w, d) * 0.42,
        yaw: o.x < 0 ? 0.55 : -0.55,
      })
    }
  })

  group.add(new THREE.Mesh(bag.add(mergeGeometries(plinthCapGeos)!), darkMetalMat))
  for (const g of plinthCapGeos) g.dispose()
  group.add(new THREE.Mesh(bag.add(mergeGeometries(plinthTrimGeos)!), plinthGlassMat))
  for (const g of plinthTrimGeos) g.dispose()

  /* ---------- Monumental LED Wall Installations & Animated Typography ---------- */
  const mainBoard = createCompetitionBoard({
    bg: '#080c1c',
    accent: '#22d3ee',
    gold: '#a78bfa',
    title: 'RANGE HOT GALLERY',
    subtitle: 'PHASE 2 · IMMERSIVE DIGITAL EXHIBITION',
    badge: 'SECTOR II // CURATORIAL FEED',
  })
  bag.add(mainBoard.texture)
  bag.add(mainBoard.material)

  const glyphPanelL = createGalleryTypographyPanel({
    title: 'INSTALLATION 01 // SYNTAX FIELD',
    accentA: '#38bdf8',
    accentB: '#d946ef',
    mode: 'glyphs',
  })
  bag.add(glyphPanelL.texture)
  bag.add(glyphPanelL.material)

  const wavePanelR = createGalleryTypographyPanel({
    title: 'INSTALLATION 02 // HARMONIC STREAM',
    accentA: '#818cf8',
    accentB: '#22d3ee',
    mode: 'waveform',
  })
  bag.add(wavePanelR.texture)
  bag.add(wavePanelR.material)

  // North LED curatorial wall backing frame
  const wallDisplays: [number, number, number, number, number, number, THREE.Material][] = [
    [0, 17, -perimeterLimit + 0.8, 34, 12.6, 0, mainBoard.material],
    [-46, 15, -perimeterLimit + 0.8, 22, 11.2, 0.16, glyphPanelL.material],
    [46, 15, -perimeterLimit + 0.8, 22, 11.2, -0.16, wavePanelR.material],
    [-perimeterLimit + 1.2, 14, -22, 24, 11, Math.PI / 2, wavePanelR.material],
    [perimeterLimit - 1.2, 14, -22, 24, 11, -Math.PI / 2, glyphPanelL.material],
  ]
  for (const [bx, by, bz, bw, bh, rotY, mat] of wallDisplays) {
    const holder = new THREE.Group()
    holder.position.set(bx, by, bz)
    holder.rotation.y = rotY
    const bezel = new THREE.Mesh(bag.add(new THREE.BoxGeometry(bw + 1.1, bh + 1.1, 0.5)), darkMetalMat)
    const screen = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(bw, bh)), mat)
    screen.position.z = 0.28
    const accent = new THREE.Mesh(bag.add(new THREE.BoxGeometry(bw + 0.5, 0.18, 0.56)), cyanAccentMat)
    accent.position.y = bh * 0.5 + 0.45
    holder.add(bezel, screen, accent)
    group.add(holder)
  }

  /* ---------- Kinetic geometric art installations (high periphery, never blocking targets) ---------- */
  const kineticRings: THREE.Group[] = []
  const installCoords: [number, number, number, number][] = [
    [-58, 24, -64, 1],
    [58, 24, -64, -1],
    [0, 34, -76, 1.3],
  ]
  for (const [ix, iy, iz, speedDir] of installCoords) {
    const rig = new THREE.Group()
    rig.position.set(ix, iy, iz)
    rig.userData.dir = speedDir
    const rOuter = new THREE.Mesh(bag.add(new THREE.TorusGeometry(6.8, 0.18, 8, 28)), indigoSteelMat)
    const rMid = new THREE.Mesh(bag.add(new THREE.TorusGeometry(4.9, 0.14, 8, 24)), cyanAccentMat)
    const rCore = new THREE.Mesh(bag.add(new THREE.OctahedronGeometry(2.1, 0)), violetAccentMat)
    rig.add(rOuter, rMid, rCore)
    group.add(rig)
    kineticRings.push(rig)
  }

  // Dedicated warm/cool accent fill lighting for the gallery ceiling & north installation (skip shadow cost)
  if (!sw) {
    const northLight = new THREE.PointLight(0x818cf8, 26, 120, 1.5)
    northLight.position.set(0, 26, -68)
    const cyanFill = new THREE.PointLight(0x22d3ee, 18, 95, 1.5)
    cyanFill.position.set(-48, 18, -28)
    const violetFill = new THREE.PointLight(0xa855f7, 16, 95, 1.5)
    violetFill.position.set(48, 18, -28)
    group.add(northLight, cyanFill, violetFill)
  }

  /* ---------- Async CC0 PBR textures, HDRI & Sculptures ---------- */
  if (!sw) {
    if (renderer) {
      void applyEnvHdri('textures/env/p2/gallery.hdr', renderer, scene, bag, lighting.envIntensity)
    }

    void loadPbrMaterial(
      { baseUrl: 'textures/env/p2/granite', repeatX: 16, repeatY: 16, tint: 0xb6c2d6, roughness: 0.72, metalness: 0.18, envMapIntensity: 0.34, normalScale: 0.55 },
      bag,
    ).then(mat => {
      if (mat && !bag.disposed) hallFloor.material = mat
    })

    void loadPbrMaterial(
      { baseUrl: 'textures/env/p2/ribbed', repeatX: 12, repeatY: 2, tint: 0x9aa6bf, roughness: 0.86, metalness: 0.12, envMapIntensity: 0.24, normalScale: 0.7 },
      bag,
    ).then(mat => {
      if (mat && !bag.disposed) perimWalls.material = mat
    })

    void loadPbrMaterial(
      { baseUrl: 'textures/env/p2/metal', repeatX: 4, repeatY: 10, tint: 0x6b7794, roughness: 0.44, metalness: 0.72, envMapIntensity: 0.55, normalScale: 0.45 },
      bag,
    ).then(mat => {
      if (mat && !bag.disposed) perimCornice.material = mat
    })

    // Poly Haven CC0 Bronze Ray Sculptures mounted atop front/side exhibition plinths
    void loadEnvModel('models/env/p2/ray_sculpture.glb', bag).then(model => {
      if (!model || bag.disposed) return
      unifyModelLook(model.scene, { castShadow: false, receiveShadow: true, envMapIntensity: 0.65 })
      for (const a of sculptureAnchors) {
        const inst = model.scene.clone(true)
        const s = a.scale / Math.max(model.sizeX, model.sizeZ)
        inst.scale.setScalar(s)
        inst.rotation.y = a.yaw
        inst.position.set(a.x, a.y - model.minY * s, a.z)
        group.add(inst)
      }
    })

    // Poly Haven CC0 Freestanding Exhibition Display Frames flanking north apse & wings
    void loadEnvModel('models/env/p2/display_frame.glb', bag).then(model => {
      if (!model || bag.disposed) return
      unifyModelLook(model.scene, { castShadow: false, receiveShadow: true, envMapIntensity: 0.52 })
      const spots: [number, number, number][] = [
        [-22, -78, Math.PI * 0.48],
        [22, -78, Math.PI * 0.52],
        [-74, -46, 0.2],
        [74, -46, Math.PI - 0.2],
        [-74, 18, 0.12],
        [74, 18, Math.PI - 0.12],
      ]
      const targetH = 6.2
      const s = targetH / model.height
      for (const [fx, fz, ry] of spots) {
        const pedestal = new THREE.Mesh(bag.add(new THREE.BoxGeometry(5.6, 0.36, 4.2)), darkMetalMat)
        pedestal.position.set(fx, 0.18, fz)
        pedestal.rotation.y = ry - Math.PI * 0.5
        group.add(pedestal)

        const frame = model.scene.clone(true)
        frame.scale.setScalar(s)
        frame.rotation.y = ry
        frame.position.set(fx, 0.36 - model.minY * s, fz)
        group.add(frame)
      }
    })

    // Poly Haven CC0 Track Spotlights mounted along vaulted exhibition trusses
    void loadEnvModel('models/env/p2/gallery_spot.glb', bag).then(model => {
      if (!model || bag.disposed) return
      unifyModelLook(model.scene, { castShadow: false, receiveShadow: false, envMapIntensity: 0.58 })
      const s = 3.8
      for (const [lx, ly, lz, ry, rx] of [
        [-28, 25.5, -86, 0, 0.28],
        [28, 25.5, -86, 0, 0.28],
        [-84, 25.5, -24, Math.PI / 2, 0.26],
        [84, 25.5, -24, -Math.PI / 2, 0.26],
      ] as const) {
        const lamp = model.scene.clone(true)
        lamp.scale.setScalar(s)
        lamp.position.set(lx, ly, lz)
        lamp.rotation.set(rx, ry, 0)
        group.add(lamp)
      }
    })
  } else {
    // Lightweight geometric exhibition stands for fast software WebGL
    for (const a of sculptureAnchors) {
      const geo = new THREE.Mesh(bag.add(new THREE.OctahedronGeometry(1.15, 0)), indigoSteelMat)
      geo.position.set(a.x, a.y + 1.5, a.z)
      group.add(geo)
    }
  }

  return {
    id: 2,
    group,
    lighting,
    setState(gamePhase: GamePhase): void {
      if (gamePhase === 'INTERMISSION' || gamePhase === 'ACTIVATING') {
        lighting.bg = 0x0b1628
        lighting.fog = 0x0d1b30
        lighting.sunColor = 0xdbeafe
        lighting.sunIntensity = 1.48
        lighting.beaconColor = 0x2dd4bf
        cyanAccentMat.emissive.setHex(0x2dd4bf)
        violetAccentMat.emissive.setHex(0x38bdf8)
        magentaAccentMat.emissiveIntensity = 0.22
      } else {
        lighting.bg = 0x090e1c
        lighting.fog = 0x0b1124
        lighting.sunColor = 0xb6d2ff
        lighting.sunIntensity = 1.38
        lighting.beaconColor = 0x38bdf8
        cyanAccentMat.emissive.setHex(0x22d3ee)
        violetAccentMat.emissive.setHex(0x818cf8)
        magentaAccentMat.emissiveIntensity = 0.36
      }
    },
    update(_dt: number, t: number, telemetry?: Partial<EnvTelemetry>): void {
      for (const rig of kineticRings) {
        const dir = (rig.userData.dir as number) || 1
        const [rOuter, rMid, rCore] = rig.children
        if (rOuter) rOuter.rotation.set(t * 0.16 * dir, t * 0.22 * dir, 0)
        if (rMid) rMid.rotation.set(-t * 0.24 * dir, 0, t * 0.19 * dir)
        if (rCore) rCore.rotation.set(t * 0.35, t * 0.42 * dir, 0)
      }
      beaconMat.emissive.setHex(lighting.beaconColor)
      beaconMat.emissiveIntensity = 0.55 + 0.25 * Math.sin(t * 2.3)
      mainBoard.update(t, telemetry)
      glyphPanelL.update(t, telemetry)
      wavePanelR.update(t, telemetry)
    },
    dispose(): void {
      group.removeFromParent()
      bag.dispose()
    },
  }
}
