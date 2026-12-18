// THE SHRINE: an overgrown temple north of spawn. walk in through the door and the whole scene changes
// loaded after pond.js, before main.js. anything of main.js's is only touched once the game is running
// sprites come from tools/make_temple.py, sizes and spots are shared with it
const shrineImg = (name) => Object.assign(new Image(), { src: `sprites/${name}.png` })
const templeBody = shrineImg("temple")              // 160x152, door cut out
const templeDoor = shrineImg("temple_door")         // the dark inside, under the cat
const templeFog = shrineImg("temple_doorfog")       // shade over the cat in the doorway
const templeGlow = shrineImg("temple_glow")
const templeVines = shrineImg("temple_vines")
const templeGround = shrineImg("temple_ground")     // 256x128, at the shrine's (-48, 96)
const templePillars = shrineImg("temple_pillars")   // 2 columns of 24x52, foot at y=49
const templeStatue = shrineImg("temple_statue")     // 36x36, foot at y=33
const roomBase = shrineImg("shrine_room")           // 480x384
const roomVeins = shrineImg("shrine_veins")
const roomFront = shrineImg("shrine_front")
const roomPillar = shrineImg("shrine_pillar")       // 32x96, foot at y=92
const roomAltar = shrineImg("shrine_altar")         // 2 columns of 48x56, foot at y=52. asleep, awake
const roomSconce = shrineImg("shrine_sconce")       // 2 columns of 16x24. dim, lit
const roomShaft = shrineImg("shrine_shaft")         // 120x240 sunbeam
const shrineTitle = shrineImg("shrine_title")       // 131x19 rows: name, "the shrine wakes"

// outside, in world pixels: the sprite's top left. the body meets the ground at FOOT
const TEMPLE = { X: 512, Y: 446, W: 160, H: 152, FOOT: 134, DOOR: 79.5 }
const TEMPLE_PROPS = [
    { kind: "pillar", col: 0, x: 50, y: 176 },
    { kind: "pillar", col: 1, x: 114, y: 178 },
    { kind: "statue", x: -18, y: 166 }
]
// inside, in room pixels
const ROOM = {
    W: 480, H: 384, SIDE: 24, FLOOR_TOP: 112, FLOOR_BOT: 352, DOOR_X0: 216, DOOR_X1: 264,
    POOLS: [[88, 196, 184, 276], [296, 196, 392, 276]],
    PILLARS: [[136, 170], [344, 170], [64, 336], [416, 336]],
    SCONCES: [[72, 72], [408, 72]],
    ALTAR: { x: 240, y: 246 },
    LIGHT: { x: 240, y: 230, rx: 80, ry: 50 },
    SHAFT: { x: 190, y: -6 }
}
const VEIN_ORIGIN = { x: 240, y: 384 }
const VEIN_REACH = 380

// tiles the shrine needs clear of bushes
function templeCoversTile(tx, ty) {
    const x = tx * 32 + 16 - TEMPLE.X
    const y = ty * 32 + 24 - TEMPLE.Y
    return x > -44 && x < 204 && y > 0 && y < 232
}

// --- STATE ---
const shrine = {
    inside: false,
    time: 0,
    veins: -1,       // radius of the lit wave inside, -1 before it starts
    dark: 0.88,      // how dark the room is
    awake: false,
    glow: 0,         // outside glow, eased
    brush: 0,        // vines over the door swinging after the cat passes
    trans: null,     // { dir: "in" | "out", t }
    auto: null,      // forced walking during a transition
    armed: true,     // false until the cat has stepped clear of the door it came through
    card: null,      // { row, t }
    shake: 0,
    seenTitle: false
}
const motes = []     // golden specks, in whichever scene is showing
const TRANS = { CLOSE: 0.5, HOLD: 0.18, OPEN: 0.6 }

// --- COLLISION ---
// feet in world (or room) pixels
function templeSolid(x, y) {
    const sx = x - TEMPLE.X
    const sy = y - TEMPLE.Y
    const dx = sx - TEMPLE.DOOR
    const doorway = Math.abs(dx) < 12 && sy > TEMPLE.FOOT - 30
    if (!doorway) {
        if (Math.abs(dx) < 64 && sy > TEMPLE.FOOT - 40 && sy < TEMPLE.FOOT + 4) return true
        if ((dx / 60) ** 2 + ((sy - (TEMPLE.FOOT - 40)) / 22) ** 2 < 1) return true
    }
    for (const p of TEMPLE_PROPS) {
        const w = p.kind === "statue" ? 13 : 9
        if (Math.abs(sx - p.x) < w && sy > p.y - 7 && sy < p.y + 3) return true
    }
    return false
}

function roomSolid(x, y) {
    const inDoor = x > ROOM.DOOR_X0 + 3 && x < ROOM.DOOR_X1 - 3 && y >= ROOM.FLOOR_BOT - 4 && y < ROOM.H - 4
    const onFloor = x > ROOM.SIDE + 3 && x < ROOM.W - ROOM.SIDE - 3 && y > ROOM.FLOOR_TOP + 6 && y < ROOM.FLOOR_BOT - 2
    if (!inDoor && !onFloor) return true
    for (const [x0, y0, x1, y1] of ROOM.POOLS) {
        if (x > x0 - 2 && x < x1 + 2 && y > y0 + 2 && y < y1 + 4) return true
    }
    for (const [px, py] of ROOM.PILLARS) {
        if (Math.abs(x - px) < 12 && y > py - 8 && y < py + 3) return true
    }
    if (Math.abs(x - ROOM.ALTAR.x) < 16 && y > ROOM.ALTAR.y - 10 && y < ROOM.ALTAR.y + 7) return true
    return false
}

// can the cat stand with its top left at tile (x, y)? checks across the paws
function shrineAllows(x, y) {
    const fy = y * 32 + 28
    const solid = shrine.inside ? roomSolid : templeSolid
    for (const fx of [x * 32 + 9, x * 32 + 16, x * 32 + 23]) {
        if (solid(fx, fy)) return false
    }
    return true
}

// the size of the scene the camera moves over, in world pixels
function sceneSize() {
    return shrine.inside ? { w: ROOM.W, h: ROOM.H } : { w: CONFIG.MAP_WIDTH * CONFIG.TILE_SIZE, h: CONFIG.MAP_HEIGHT * CONFIG.TILE_SIZE }
}

// the cat is in the arch, between the darkness and the door frame
function catInTempleDoor() {
    if (shrine.inside || grab.mode === "holding") return false
    const f = catFeet()
    return Math.abs(f.x - TEMPLE.X - TEMPLE.DOOR) < 16 && f.y - TEMPLE.Y < TEMPLE.FOOT && f.y - TEMPLE.Y > TEMPLE.FOOT - 34
}

// --- MOVING BETWEEN SCENES ---
function startTransition(dir) {
    shrine.trans = { dir, t: 0 }
    shrine.auto = { x: 0, y: dir === "in" ? -1 : 1 }
}

function swapScene(dir) {
    const size = CONFIG.TILE_SIZE
    const place = (fx, fy) => {
        userState.x = (fx - 16) / size
        userState.y = (fy - 28) / size
    }
    if (dir === "in") {
        shrine.inside = true
        place(ROOM.W / 2, ROOM.H - 16)
        if (shrine.veins < 0) shrine.veins = -0.9 // a beat of darkness, then the wave starts
    } else {
        shrine.inside = false
        place(TEMPLE.X + TEMPLE.DOOR + 0.5, TEMPLE.Y + TEMPLE.FOOT - 2)
        shrine.brush = 1
    }
    shrine.armed = false
    Object.assign(userState, { z: 0, vz: 0, squash: 0, facing: dir === "in" ? "N" : "S" })
    camera.offsetX = camera.offsetY = 0
    // only the wisps come along, still circling the cat
    const cat = catCenter()
    for (let i = particles.length - 1; i >= 0; i--) {
        if (particles[i].type === "wisp") Object.assign(particles[i], { x: cat.x, y: cat.y })
        else particles.splice(i, 1)
    }
    motes.length = 0
    if (dir === "in" && !shrine.seenTitle) {
        shrine.seenTitle = true
        shrine.card = { row: 0, t: -0.5 }
    }
}

function updateTransition(dt) {
    const tr = shrine.trans
    if (!tr) return
    const before = tr.t
    tr.t += dt
    if (before < TRANS.CLOSE && tr.t >= TRANS.CLOSE) swapScene(tr.dir)
    // keep walking a few steps out of the doorway, then hand control back
    if (tr.t > TRANS.CLOSE + TRANS.HOLD + 0.3) shrine.auto = null
    if (tr.t > TRANS.CLOSE + TRANS.HOLD + TRANS.OPEN) shrine.trans = null
}

// --- UPDATE ---
function updateShrine(dt) {
    shrine.time += dt
    updateTransition(dt)
    shrine.brush = Math.max(0, shrine.brush - dt * 0.8)
    shrine.shake = Math.max(0, shrine.shake - dt)
    if (shrine.card) {
        shrine.card.t += dt
        if (shrine.card.t > 4) shrine.card = null
    }
    const free = grab.mode === "off" && userState.z === 0 && !shrine.trans
    const f = catFeet()

    if (!shrine.inside) {
        const sx = f.x - TEMPLE.X - TEMPLE.DOOR
        const sy = f.y - TEMPLE.Y
        if (sy > TEMPLE.FOOT + 12 || Math.abs(sx) > 30) shrine.armed = true
        if (catInTempleDoor()) shrine.brush = Math.max(shrine.brush, 0.6)
        // only from inside the arch's pocket, which the walls seal off from the back and sides
        const inPocket = Math.abs(sx) < 12 && sy > TEMPLE.FOOT - 30 && sy < TEMPLE.FOOT - 6
        if (free && shrine.armed && inPocket) startTransition("in")
        // the carvings wake as the cat comes near
        const near = Math.max(0, 1 - Math.hypot(sx, (sy - TEMPLE.FOOT) * 1.3) / 150)
        const want = shrine.awake ? 1 : 0.15 + near * 0.6
        shrine.glow += (want - shrine.glow) * (1 - Math.exp(-3 * dt))
        // specks drift up out of the door and the cracks
        const rate = shrine.awake ? 5 : near * 3
        if (Math.random() < rate * dt) {
            motes.push({
                x: TEMPLE.X + TEMPLE.DOOR + rand(-30, 30), y: TEMPLE.Y + TEMPLE.FOOT - rand(0, 50),
                vx: rand(-4, 4), vy: rand(-14, -7), age: 0, life: rand(2, 3.4), phase: rand(0, 6)
            })
        }
    } else {
        if (f.y < ROOM.FLOOR_BOT - 4) shrine.armed = true
        if (free && shrine.armed && f.y > ROOM.FLOOR_BOT + 12) startTransition("out")

        // the wave of light runs out from the door, then the room settles a little brighter
        if (shrine.veins < VEIN_REACH) shrine.veins += dt * (shrine.veins < 0 ? 1 : 170)
        const lit = Math.max(0, Math.min(1, shrine.veins / VEIN_REACH))
        const want = shrine.awake ? 0.5 : 0.88 - lit * 0.28
        shrine.dark += (want - shrine.dark) * (1 - Math.exp(-(shrine.awake ? 0.9 : 2) * dt))

        if (!shrine.awake && lit > 0.55 && free && Math.hypot(f.x - ROOM.ALTAR.x, (f.y - ROOM.ALTAR.y - 12) * 1.4) < 34) wake()

        // dust turning in the sunbeam, and specks rising off the orb once it's lit
        if (Math.random() < 6 * dt) {
            const y = rand(20, 220)
            motes.push({
                x: ROOM.SHAFT.x + 34 + y * 0.2 + rand(-16, 16), y, vx: rand(-2, 2), vy: rand(2, 6),
                age: 0, life: rand(3, 5), phase: rand(0, 6), dust: true
            })
        }
        if (shrine.awake && Math.random() < 5 * dt) {
            motes.push({
                x: ROOM.ALTAR.x + rand(-10, 10), y: ROOM.ALTAR.y - 30 + rand(-4, 4),
                vx: rand(-6, 6), vy: rand(-16, -8), age: 0, life: rand(1.6, 2.6), phase: rand(0, 6)
            })
        }
    }

    for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i]
        m.age += dt
        if (m.age > m.life) {
            motes.splice(i, 1)
            continue
        }
        m.x += (m.vx + Math.sin(m.age * 2 + m.phase) * 4) * dt
        m.y += m.vy * dt
    }
}

function wake() {
    shrine.awake = true
    shrine.shake = 0.35
    shrine.card = { row: 1, t: 0 }
    for (let i = 0; i < 40; i++) {
        const a = rand(0, Math.PI * 2)
        const s = rand(20, 70)
        motes.push({
            x: ROOM.ALTAR.x, y: ROOM.ALTAR.y - 33, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6 - 10,
            age: 0, life: rand(1.2, 2.2), phase: rand(0, 6), burst: true
        })
    }
}

// --- DRAWING: OUTSIDE ---
function templeOnScreen() {
    return TEMPLE.X - 60 < camera.x + canvas.width / CONFIG.SCALE && TEMPLE.X + TEMPLE.W + 60 > camera.x
        && TEMPLE.Y < camera.y + canvas.height / CONFIG.SCALE && TEMPLE.Y + 240 > camera.y
}

// flat, under everything standing
function drawTempleGround() {
    if (!templeOnScreen()) return
    ctx.drawImage(templeGround, TEMPLE.X - 48 - camera.x, TEMPLE.Y + 96 - camera.y)
}

// standing things, sorted around the cat by main.js
function templeProps() {
    if (!templeOnScreen()) return []
    const props = TEMPLE_PROPS.map(p => ({
        y: TEMPLE.Y + p.y,
        draw: () => {
            const x = TEMPLE.X + p.x - camera.x
            const y = TEMPLE.Y + p.y - camera.y
            if (p.kind === "pillar") ctx.drawImage(templePillars, p.col * 24, 0, 24, 52, x - 12, y - 49, 24, 52)
            else ctx.drawImage(templeStatue, x - 18, y - 33)
        }
    }))
    props.push({ y: TEMPLE.Y + TEMPLE.FOOT, draw: drawTemple })
    return props
}

function drawTemple() {
    const left = TEMPLE.X - camera.x
    const top = TEMPLE.Y - camera.y
    ctx.drawImage(templeDoor, left, top)
    if (catInTempleDoor()) drawCat()
    ctx.drawImage(templeFog, left, top)
    ctx.drawImage(templeBody, left, top)

    // the carvings breathe
    ctx.globalAlpha = Math.min(1, shrine.glow * (0.82 + 0.18 * Math.sin(shrine.time * 2.2)))
    ctx.drawImage(templeGlow, left, top)
    ctx.globalAlpha = 1

    // vines sway in 2px strips, more when the cat has just pushed through them
    const swing = 0.6 + shrine.brush * 2.2
    for (let row = 0; row < TEMPLE.H; row += 2) {
        const nearDoor = row > 70 ? 1 : 0.4
        const offset = Math.round(Math.sin(shrine.time * (1.3 + shrine.brush * 3) + row * 0.13) * swing * nearDoor * Math.min(1, row / 60))
        ctx.drawImage(templeVines, 0, row, TEMPLE.W, 2, left + offset, top + row, TEMPLE.W, 2)
    }
    drawMotes()
}

function drawMotes() {
    for (const m of motes) {
        const fade = Math.min(1, m.age * 2, (m.life - m.age) * 1.5)
        const twinkle = 0.6 + 0.4 * Math.sin(m.age * 7 + m.phase)
        ctx.globalAlpha = fade * (m.dust ? 0.55 : twinkle)
        ctx.fillStyle = m.dust ? "#fff1c4" : m.burst || twinkle > 0.8 ? "#fff7cf" : "#ffd65e"
        ctx.fillRect(Math.round(m.x - camera.x), Math.round(m.y - camera.y), 1, 1)
        if (!m.dust && twinkle > 0.85) {
            ctx.globalAlpha *= 0.5
            ctx.fillStyle = "#f5a03a"
            const x = Math.round(m.x - camera.x)
            const y = Math.round(m.y - camera.y)
            ctx.fillRect(x - 1, y, 1, 1)
            ctx.fillRect(x + 1, y, 1, 1)
            ctx.fillRect(x, y - 1, 1, 1)
            ctx.fillRect(x, y + 1, 1, 1)
        }
    }
    ctx.globalAlpha = 1
}

// --- DRAWING: INSIDE ---
// darkness is worked out at half size, then the lit veins are cut out of it at full size
const lightSmall = Object.assign(document.createElement("canvas"), { width: ROOM.W / 2, height: ROOM.H / 2 })
const lightSmallCtx = lightSmall.getContext("2d")
const lightData = lightSmallCtx.createImageData(ROOM.W / 2, ROOM.H / 2)
const lightBig = Object.assign(document.createElement("canvas"), { width: ROOM.W, height: ROOM.H })
const lightBigCtx = lightBig.getContext("2d")

function veinsLitFraction() {
    return Math.max(0, Math.min(1, shrine.veins / VEIN_REACH))
}

// how far the wave has reached, as a clip
function clipToWave(c) {
    c.beginPath()
    c.arc(VEIN_ORIGIN.x - (c === ctx ? camera.x : 0), VEIN_ORIGIN.y - (c === ctx ? camera.y : 0), Math.max(0, shrine.veins), 0, Math.PI * 2)
    c.clip()
}

function buildDarkness() {
    const W = ROOM.W / 2
    const H = ROOM.H / 2
    const d = lightData.data
    const lit = veinsLitFraction()
    const flicker = 0.96 + 0.04 * Math.sin(shrine.time * 3.1) * Math.sin(shrine.time * 1.7)
    const pulse = 1 + 0.08 * Math.sin(shrine.time * 2.4)
    const cat = catCenter()
    const lights = [
        // x, y, radius, strength, squash
        [ROOM.LIGHT.x, ROOM.LIGHT.y, ROOM.LIGHT.rx, 1.25 * flicker, ROOM.LIGHT.rx / ROOM.LIGHT.ry],
        [ROOM.W / 2, ROOM.H, 70, 0.75, 1.3],
        [cat.x, cat.y + 6, 36, 0.55, 1.2]
    ]
    for (const [sx, sy] of ROOM.SCONCES) {
        if (Math.hypot(sx - VEIN_ORIGIN.x, sy - VEIN_ORIGIN.y) < shrine.veins) lights.push([sx, sy + 10, 64 * pulse, 0.85, 1])
    }
    if (shrine.awake) lights.push([ROOM.ALTAR.x, ROOM.ALTAR.y - 34, 130 * pulse, 1.1, 1.25])
    else lights.push([ROOM.ALTAR.x, ROOM.ALTAR.y - 34, 26, 0.3 * lit, 1])
    for (const p of particles) if (p.type === "wisp") lights.push([p.x, p.y, 16, 0.35, 1])

    // the beam lights a slanted strip on its way down
    const beamX = ROOM.SHAFT.x + 34
    for (let y = 0; y < H; y++) {
        const wy = y * 2 + 1
        const beamC = beamX + (wy - ROOM.SHAFT.y) * 0.2
        for (let x = 0; x < W; x++) {
            const wx = x * 2 + 1
            let light = 0
            for (const [lx, ly, r, s, q] of lights) {
                const dx = (wx - lx) / r
                const dy = (wy - ly) * q / r
                const k = 1 - (dx * dx + dy * dy)
                if (k > 0) light += k * s
            }
            if (wy < 236) {
                const b = 1 - Math.abs(wx - beamC) / 22
                if (b > 0) light += b * 0.35
            }
            // banded in flat steps, like hand-shaded pixel light
            const a = Math.round(shrine.dark * Math.max(0, 1 - light) * 10) / 10
            const i = (y * W + x) * 4
            d[i] = 4
            d[i + 1] = 11
            d[i + 2] = 13
            d[i + 3] = a * 255
        }
    }
    lightSmallCtx.putImageData(lightData, 0, 0)

    lightBigCtx.globalCompositeOperation = "copy"
    lightBigCtx.imageSmoothingEnabled = false
    lightBigCtx.drawImage(lightSmall, 0, 0, ROOM.W, ROOM.H)
    // lit veins shine through the dark
    if (shrine.veins > 0) {
        lightBigCtx.globalCompositeOperation = "destination-out"
        lightBigCtx.save()
        clipToWave(lightBigCtx)
        lightBigCtx.drawImage(roomVeins, 0, 0)
        lightBigCtx.restore()
    }
    lightBigCtx.globalCompositeOperation = "source-over"
}

function drawShrineRoom() {
    // shake the view a touch when the orb wakes
    const jolt = shrine.shake > 0 ? Math.round(Math.sin(shrine.time * 80) * shrine.shake * 4) : 0
    ctx.save()
    ctx.translate(jolt, 0)
    ctx.fillStyle = "#040b0d"
    ctx.fillRect(-4, -4, canvas.width / CONFIG.SCALE + 8, canvas.height / CONFIG.SCALE + 8)
    const ox = -camera.x
    const oy = -camera.y
    ctx.drawImage(roomBase, ox, oy)

    // veins: faint everywhere, bright where the wave has passed
    ctx.globalAlpha = 0.12
    ctx.drawImage(roomVeins, ox, oy)
    if (shrine.veins > 0) {
        ctx.save()
        clipToWave(ctx)
        ctx.globalAlpha = 0.8 + 0.2 * Math.sin(shrine.time * 2.4)
        ctx.drawImage(roomVeins, ox, oy)
        ctx.restore()
    }
    ctx.globalAlpha = 1

    for (const [sx, sy] of ROOM.SCONCES) {
        const on = Math.hypot(sx - VEIN_ORIGIN.x, sy - VEIN_ORIGIN.y) < shrine.veins
        ctx.drawImage(roomSconce, on ? 16 : 0, 0, 16, 24, sx - 8 + ox, sy - 12 + oy, 16, 24)
    }
    drawPoolGlints(ox, oy)

    // standing things, sorted around the cat
    const things = ROOM.PILLARS.map(([px, py]) => ({ y: py, draw: () => ctx.drawImage(roomPillar, px - 16 + ox, py - 92 + oy) }))
    things.push({
        y: ROOM.ALTAR.y,
        draw: () => ctx.drawImage(roomAltar, shrine.awake ? 48 : 0, 0, 48, 56, ROOM.ALTAR.x - 24 + ox, ROOM.ALTAR.y - 52 + oy, 48, 56)
    })
    things.push({ y: catFeet().y, draw: drawCat })
    things.sort((a, b) => a.y - b.y)
    for (const t of things) t.draw()

    ctx.drawImage(roomFront, ox, oy)
    drawParticles()

    buildDarkness()
    ctx.drawImage(lightBig, ox, oy)

    // the sunbeam and its dust, over the dark
    ctx.globalAlpha = 0.85 + 0.15 * Math.sin(shrine.time * 0.8)
    ctx.drawImage(roomShaft, ROOM.SHAFT.x + ox, ROOM.SHAFT.y + oy)
    ctx.globalAlpha = 1
    drawMotes()
    ctx.restore()
}

// little sparks drifting over the pools
function drawPoolGlints(ox, oy) {
    ctx.fillStyle = "#9ee3e0"
    for (const [x0, y0, x1, y1] of ROOM.POOLS) {
        for (let i = 0; i < 6; i++) {
            const t = shrine.time * 0.4 + i * 1.7 + x0
            const phase = t % 1
            if (phase > 0.5) continue
            const seed = Math.floor(t)
            const x = x0 + 8 + ((seed * 73 + i * 31) % (x1 - x0 - 16))
            const y = y0 + 12 + ((seed * 41 + i * 17) % (y1 - y0 - 18))
            ctx.globalAlpha = Math.sin(phase * 2 * Math.PI) * 0.7
            ctx.fillRect(x + ox, y + oy, phase < 0.25 ? 1 : 3, 1)
        }
    }
    ctx.globalAlpha = 1
}

// --- DRAWING: SCREEN ---
// the iris, and the title cards. in world pixels on screen, so it stays crisp
function drawShrineOverlay() {
    const viewW = canvas.width / CONFIG.SCALE
    const viewH = canvas.height / CONFIG.SCALE

    if (shrine.card && shrineTitle.complete) {
        const t = shrine.card.t
        const a = Math.max(0, Math.min(1, t * 2, (4 - t) * 1.2))
        if (a > 0) {
            ctx.globalAlpha = a
            const rise = Math.round((1 - Math.min(1, t * 2)) * 4)
            ctx.drawImage(shrineTitle, 0, shrine.card.row * 19, 131, 19, Math.round((viewW - 131) / 2), 12 + rise, 131, 19)
            ctx.globalAlpha = 1
        }
    }

    const tr = shrine.trans
    if (!tr) return
    let k // how open the iris is, 1 to 0
    if (tr.t < TRANS.CLOSE) k = 1 - tr.t / TRANS.CLOSE
    else if (tr.t < TRANS.CLOSE + TRANS.HOLD) k = 0
    else k = (tr.t - TRANS.CLOSE - TRANS.HOLD) / TRANS.OPEN
    k = k * k * (3 - 2 * k)
    const cat = catCenter()
    const cx = Math.round(cat.x - camera.x)
    const cy = Math.round(cat.y - camera.y)
    const r = k * Math.hypot(viewW, viewH)
    ctx.fillStyle = "#040b0d"
    for (let y = 0; y < viewH; y++) {
        const dy = y + 0.5 - cy
        if (Math.abs(dy) >= r) {
            ctx.fillRect(0, y, viewW, 1)
            continue
        }
        const half = Math.round(Math.sqrt(r * r - dy * dy))
        ctx.fillRect(0, y, Math.max(0, cx - half), 1)
        ctx.fillRect(cx + half, y, viewW, 1)
    }
}
