// THE POND: water, koi, lily pads, dock, and the cat's swim tube
// loaded before main.js. anything of main.js's is only touched once the game is running
const pondImg = (name) => Object.assign(new Image(), { src: `sprites/${name}.png` })
const pondBase = pondImg("pond_base")
const pondShore = pondImg("pond_shore")     // rocks and grass, over the moving water
const pondShimmer = pondImg("pond_shimmer") // 16 frames, 4 to a row
const pondDock = pondImg("pond_dock")
const pondPost = pondImg("pond_post")
const lilyPads = pondImg("lily_pads")       // 28x22. columns: small, medium, large, medium flower, large flower
const reedSprite = pondImg("reeds")         // 40x44. columns: flowers, cattails
const koiSprite = pondImg("koi")            // 28x28. columns: 16 headings. rows: 4 tail frames for each coat, the last coat is the shadow
const catFloat = pondImg("cat_float")       // 48x48. columns: as DIRS. rows: paddle, paddle, then both with eyes closed
const catFloatLegs = pondImg("cat_float_legs")
const splashSprite = pondImg("splash")      // 8 frames of 64x56

// shape shared with tools/make_pond.py
const POND = { X: 660, Y: 568, W: 384, H: 248, CX: 194, CY: 122, RX: 152, RY: 90, BANK: 6 }
const DOCK = { x: 22, y: 124, ux: 96, uy: 26, vx: 12, vy: -26 }

const SWIM = {
    SPEED: 78,      // world pixels per second
    GRIP: 3.2,      // how fast the floaty reaches that speed
    DRAG: 1.3,      // how fast it glides to a stop
    HOP_IN: 95,     // launch speeds
    HOP_OUT: 120,
    POP_DELAY: 0.16, // under water before the floaty pops up
    POP_TIME: 0.42,
    WET_TIME: 4
}

const pondWobble = (t) => 1 + 0.07 * Math.sin(2 * t + 0.6) + 0.06 * Math.sin(3 * t + 1.9) + 0.03 * Math.sin(5 * t + 0.4)

// 0 in the middle, 1 at the shore, more on land (pond coordinates)
function pondField(x, y) {
    const dx = (x - POND.CX) / POND.RX
    const dy = (y - POND.CY) / POND.RY
    return Math.hypot(dx, dy) / pondWobble(Math.atan2(dy, dx))
}
// same, but also counts the far bank's wall as land (world coordinates)
function shoreAt(x, y) {
    return Math.max(pondField(x - POND.X, y - POND.Y), pondField(x - POND.X, y - POND.Y - POND.BANK))
}
function onDock(x, y, inset = 0) {
    const px = x - POND.X - DOCK.x
    const py = y - POND.Y - DOCK.y
    const det = DOCK.ux * DOCK.vy - DOCK.uy * DOCK.vx
    const u = (px * DOCK.vy - py * DOCK.vx) / det
    const v = (DOCK.ux * py - DOCK.uy * px) / det
    return u > inset / 3 && u < 1 - inset / 3 && v > inset && v < 1 - inset
}

// one entry per pixel, so ripples can stop exactly at the shore
const pondMask = new Uint8Array(POND.W * POND.H)
for (let y = 0; y < POND.H; y++) {
    for (let x = 0; x < POND.W; x++) {
        if (shoreAt(x + POND.X, y + POND.Y) < 1) pondMask[y * POND.W + x] = 1
    }
}
function isWater(x, y) {
    x = Math.floor(x - POND.X)
    y = Math.floor(y - POND.Y)
    return x >= 0 && x < POND.W && y >= 0 && y < POND.H && pondMask[y * POND.W + x] === 1
}

// tiles the pond needs clear of bushes
function pondCoversTile(tx, ty) {
    const x = tx * 32 + 16 - POND.X
    const y = ty * 32 + 24 - POND.Y
    return pondField(x, y) < 1.3 || (x > -10 && x < 60 && y > 70 && y < 160)
}

// a point on the shore, by angle
function shorePoint(angle, scale) {
    const k = pondWobble(angle) * scale
    return {
        x: POND.X + POND.CX + Math.cos(angle) * POND.RX * k,
        y: POND.Y + POND.CY + Math.sin(angle) * POND.RY * k + (Math.sin(angle) < 0 ? POND.BANK : 0)
    }
}

// --- STATE ---
let pondTime = 0
const ripples = []
const splashes = []
const swim = {
    on: false,
    time: 0,        // since falling in
    still: 0,       // since the last key press
    vx: 0, vy: 0,   // world pixels per second
    wet: 0, drip: 0, shake: 0,
    rippleTimer: 0, paddleTimer: 0
}

const pads = [
    // far right
    [262, 72, 2], [282, 80, 4], [243, 66, 1], [270, 88, 0], [298, 92, 1], [252, 82, 3], [290, 70, 0], [310, 104, 2], [294, 104, 0],
    // near side
    [226, 178, 4], [206, 184, 1], [246, 172, 2], [222, 166, 0], [262, 176, 1], [192, 178, 0], [240, 186, 3],
    // left, above the dock
    [112, 66, 2], [94, 74, 1], [130, 58, 3], [104, 82, 0],
    // strays
    [172, 108, 1], [160, 162, 0], [318, 142, 4], [304, 152, 1], [130, 176, 2]
].map(([x, y, kind], i) => ({
    kind, homeX: POND.X + x, homeY: POND.Y + y, x: POND.X + x, y: POND.Y + y, vx: 0, vy: 0, phase: i * 1.7
})).filter(p => shoreAt(p.x, p.y) < 0.93).sort((a, b) => a.homeY - b.homeY)

const reeds = [[-0.5, 0], [-0.42, 1], [-0.33, 0], [-0.25, 0], [-2.0, 0], [-1.88, 1], [2.36, 0], [2.46, 1], [0.62, 1], [0.72, 0]]
    .map(([angle, kind]) => ({ ...shorePoint(angle, 0.95), kind, phase: angle * 5 }))

// along the near edge of the dock
const posts = [0.6, 0.95].map(u => ({ x: POND.X + DOCK.x + DOCK.ux * u, y: POND.Y + DOCK.y + DOCK.uy * u }))

const koi = Array.from({ length: 8 }, (_, i) => ({
    x: POND.X + POND.CX + Math.cos(i * 2.4) * 80,
    y: POND.Y + POND.CY + Math.sin(i * 2.4) * 42,
    angle: i * 1.9, turn: 0, coat: i % 4, phase: i * 0.37, pace: 11 + (i * 5) % 8,
    fright: 0, spin: i % 2 ? 1 : -1
}))

// where the cat touches the ground, in world pixels
const catFeet = () => ({ x: userState.x * CONFIG.TILE_SIZE + 16, y: userState.y * CONFIG.TILE_SIZE + 28 })

// --- EFFECTS ---
function addRipple(x, y, from, to, life, alpha = 0.8) {
    if (ripples.length < 40 && isWater(x, y)) ripples.push({ x, y, from, to, life, alpha, age: 0, seed: Math.random() * 6 })
}

function spawnDrops(x, y, count, power) {
    for (let i = 0; i < count; i++) {
        const angle = rand(0, Math.PI * 2)
        const out = rand(0.25, 1) * power
        particles.push({
            type: "drop", x: x + Math.cos(angle) * 6, y: y + Math.sin(angle) * 3,
            vx: Math.cos(angle) * out * 0.55, vy: Math.sin(angle) * out * 0.25,
            z: 1, vz: rand(0.5, 1.15) * power, big: Math.random() < 0.4, age: 0, life: 3
        })
    }
}

// drops fly on their own height and leave a small ring where they land on water
function updateDrop(p, dt) {
    p.vz -= 330 * dt
    p.z += p.vz * dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    if (p.z > 0) return
    p.age = p.life
    if (p.big) addRipple(p.x, p.y, 1, 5, 0.45, 0.7)
}

function bigSplash(x, y, strength) {
    splashes.push({ x, y, age: 0 })
    spawnDrops(x, y, Math.round(16 + 16 * strength), 85 + 55 * strength)
    addRipple(x, y, 6, 30 + 14 * strength, 1.1, 1)
    addRipple(x, y, 2, 22 + 10 * strength, 1.5, 0.9)
    addRipple(x, y, 0, 14 + 8 * strength, 1.9, 0.8)
    for (const fish of koi) {
        if (Math.hypot(fish.x - x, fish.y - y) < 110) fish.fright = rand(1.2, 2.2)
    }
    for (const pad of pads) {
        const dx = pad.x - x
        const dy = pad.y - y
        const d = Math.hypot(dx, dy) || 1
        const push = Math.max(0, 1 - d / 100) * 60 * strength
        pad.vx += dx / d * push
        pad.vy += dy / d * push
    }
}

// the tube bursts into scraps
function popFloaty(x, y) {
    const colors = ["#ffffff", "#94b4ee", "#c3dafc", "#6885cf"]
    for (let i = 0; i < 14; i++) {
        particles.push({
            type: "scrap", x: x + rand(-14, 14), y: y - rand(0, 8),
            vx: rand(-55, 55), vy: rand(-95, -35), floor: y + rand(0, 10),
            color: colors[i % colors.length], age: 0, life: rand(0.6, 1)
        })
    }
}

// --- SWIMMING ---
function startSwim(impact) {
    const feet = catFeet()
    const move = moveInput()
    Object.assign(swim, {
        on: true, time: 0, still: 0, wet: 0, shake: 0, rippleTimer: 0.7,
        vx: move.x * SWIM.SPEED * 0.15, vy: move.y * SWIM.SPEED * 0.15
    })
    userState.squash = 0
    bigSplash(feet.x, feet.y, Math.min(1.3, Math.max(0.4, impact / 180)))
}

// leaving any way at all: hopping out or being picked up
function endSwim() {
    if (!swim.on) return
    const feet = catFeet()
    popFloaty(feet.x, feet.y)
    spawnDrops(feet.x, feet.y, 10, 80)
    addRipple(feet.x, feet.y, 8, 26, 0.9, 0.9)
    Object.assign(swim, { on: false, wet: SWIM.WET_TIME, vx: 0, vy: 0 })
}

// how far the floaty drifts this frame, in tiles
function swimStep(move, dt) {
    const pushing = move.x !== 0 || move.y !== 0
    // can't steer until the floaty is up
    const ready = swim.time > SWIM.POP_DELAY
    const grip = 1 - Math.exp(-(pushing && ready ? SWIM.GRIP : SWIM.DRAG) * dt)
    const length = Math.max(1, Math.hypot(move.x, move.y))
    swim.vx += ((ready ? move.x / length * SWIM.SPEED : 0) - swim.vx) * grip
    swim.vy += ((ready ? move.y / length * SWIM.SPEED : 0) - swim.vy) * grip
    swim.still = pushing ? 0 : swim.still + dt

    // drifting into the shore bumps off it. only a push climbs out
    const feet = catFeet()
    const blocked = (x, y) => shoreAt(x, y) > 0.97 || onDock(x, y, 0)
    if (!pushing && blocked(feet.x + swim.vx * dt, feet.y + swim.vy * dt)) {
        swim.vx *= -0.5
        swim.vy *= -0.5
        if (blocked(feet.x + swim.vx * dt, feet.y + swim.vy * dt)) swim.vx = swim.vy = 0
    }
    return { x: swim.vx * dt / CONFIG.TILE_SIZE, y: swim.vy * dt / CONFIG.TILE_SIZE }
}

function hop(speed) {
    userState.vz = speed
    userState.z = 0.01
}

// landed: the speed the cat just hit the ground or water at, or 0
function updateSwim(dt, landed) {
    const feet = catFeet()
    if (userState.z > 0) return

    if (!swim.on) {
        const overWater = shoreAt(feet.x, feet.y) < 0.97 && !onDock(feet.x, feet.y)
        if (overWater && landed) startSwim(landed)
        else if (overWater) hop(SWIM.HOP_IN)
        return
    }
    // a little slack compared to getting in, so the cat never flickers between the two
    if (shoreAt(feet.x, feet.y) > 1 || onDock(feet.x, feet.y, 0.08)) {
        endSwim()
        hop(SWIM.HOP_OUT)
        return
    }

    const before = swim.time
    swim.time += dt
    const popped = SWIM.POP_DELAY + SWIM.POP_TIME * 0.45
    if (before < popped && swim.time >= popped) {
        spawnDrops(feet.x, feet.y, 12, 75)
        addRipple(feet.x, feet.y - 5, 12, 30, 1, 0.9)
    }
    if (swim.time < popped) return

    const speed = Math.hypot(swim.vx, swim.vy)
    swim.rippleTimer -= dt
    if (swim.rippleTimer <= 0) {
        // gentle rings at rest, a trailing wake on the move
        if (speed > 18) {
            swim.rippleTimer = 0.15
            addRipple(feet.x - swim.vx / speed * 12, feet.y - swim.vy / speed * 5, 8, 24, 0.8, 0.65)
        } else {
            swim.rippleTimer = 1.5
            addRipple(feet.x, feet.y - 5, 17, 32, 1.8, 0.6)
        }
    }
    // paws throw water while paddling
    swim.paddleTimer -= dt
    if (swim.still === 0 && swim.paddleTimer <= 0) {
        swim.paddleTimer = 0.2
        const side = Math.random() < 0.5 ? -1 : 1
        // off either side of the floaty, across the way it is heading
        const nx = speed > 1 ? -swim.vy / speed : 1
        const ny = speed > 1 ? swim.vx / speed : 0
        spawnDrops(feet.x + nx * 15 * side, feet.y - 4 + ny * 8 * side, 3, 55)
    }
}

// back on land: drip for a while, or shake it all off when standing still
function updateWet(dt) {
    swim.shake = Math.max(0, swim.shake - dt)
    if (swim.shake > 0) {
        const cat = catFeet()
        if (Math.random() < dt * 60) spawnDrops(cat.x, cat.y - 4, 1, 85)
    }
    if (swim.wet <= 0) return
    swim.wet -= dt
    swim.drip -= dt
    if (swim.drip <= 0) {
        swim.drip = 0.14
        const cat = catCenter()
        const z = grab.mode === "holding" ? 8 : userState.z + 6
        particles.push({
            type: "drop", x: cat.x + rand(-6, 6), y: cat.y + 12 + (grab.mode === "holding" ? 0 : userState.z),
            vx: 0, vy: 0, z, vz: 0, big: false, age: 0, life: 2
        })
    }
    if (grab.mode === "off" && userState.z === 0 && !userState.isMoving && userState.idleTime > 0.45) {
        swim.wet = 0
        swim.shake = 0.55
    }
}

// --- LIFE ---
function updateKoi(dt) {
    const cat = catFeet()
    for (const fish of koi) {
        fish.fright = Math.max(0, fish.fright - dt)
        const dx = cat.x - fish.x
        const dy = (cat.y - fish.y) / 0.82
        const d = Math.hypot(dx, dy)
        let speed = fish.pace
        let agility = 1.5

        // where to head: away from a fright, around a resting floaty, or wherever
        fish.turn += rand(-5, 5) * dt
        fish.turn *= Math.exp(-dt)
        let want = fish.angle + fish.turn
        if (swim.on && d < 30 && swim.still < 0.5) fish.fright = Math.max(fish.fright, 0.5)
        if (fish.fright > 0) {
            want = Math.atan2(-dy, -dx)
            speed = 20 + 70 * Math.min(1, fish.fright)
            agility = 7
        } else if (swim.on && swim.still > 2 && d < 120) {
            const orbit = 36 + fish.phase * 8
            const inward = Math.max(-1, Math.min(1, (d - orbit) / 20))
            want = Math.atan2(dy, dx) + fish.spin * (1 - inward) * Math.PI / 2
            speed = fish.pace + 12
            agility = 3
        }
        // keep off the shore
        if (shoreAt(fish.x, fish.y) > 0.76) {
            want = Math.atan2(POND.Y + POND.CY - fish.y, POND.X + POND.CX - fish.x)
            agility = Math.max(agility, 3)
        }

        const diff = Math.atan2(Math.sin(want - fish.angle), Math.cos(want - fish.angle))
        fish.angle += Math.max(-agility * dt, Math.min(agility * dt, diff))
        const x = fish.x + Math.cos(fish.angle) * speed * dt
        const y = fish.y + Math.sin(fish.angle) * speed * 0.82 * dt
        if (shoreAt(x, y) < 0.92 || shoreAt(x, y) < shoreAt(fish.x, fish.y)) {
            fish.x = x
            fish.y = y
        }
        fish.phase += dt * (1.2 + speed / 14)
        // now and then one comes up for a nibble
        if (Math.random() < dt * 0.05) addRipple(fish.x, fish.y, 1, 9, 0.9, 0.7)
    }
}

function updatePads(dt) {
    const cat = catFeet()
    for (const pad of pads) {
        pad.vx += (pad.homeX - pad.x) * 2.2 * dt
        pad.vy += (pad.homeY - pad.y) * 2.2 * dt
        const dx = pad.x - cat.x
        const dy = (pad.y - cat.y + 1) / 0.55
        const d = Math.hypot(dx, dy) || 1
        if (swim.on && d < 28) {
            // shoved aside by the floaty
            pad.vx += dx / d * (28 - d) * 22 * dt
            pad.vy += dy / d * (28 - d) * 14 * dt
        }
        const drag = Math.exp(-2 * dt)
        pad.vx *= drag
        pad.vy *= drag
        const x = pad.x + pad.vx * dt
        const y = pad.y + pad.vy * dt
        if (shoreAt(x, y) < 0.95) {
            pad.x = x
            pad.y = y
        } else {
            pad.vx *= -0.4
            pad.vy *= -0.4
        }
    }
}

function updatePond(dt) {
    pondTime += dt
    updateKoi(dt)
    updatePads(dt)
    updateWet(dt)
    for (const list of [ripples, splashes]) {
        for (let i = list.length - 1; i >= 0; i--) {
            list[i].age += dt
            if (list[i].age > (list[i].life ?? 0.62)) list.splice(i, 1)
        }
    }
}

// --- DRAWING ---
// a flat pixel ring on the water, in broken arcs. gap: 0 is whole, 1 is gone
function drawRing(x, y, r, alpha, gap, seed) {
    ctx.fillStyle = `rgba(240, 255, 251, ${alpha})`
    const steps = Math.max(8, Math.round(r * 6))
    let lastX, lastY
    for (let i = 0; i < steps; i++) {
        const t = i / steps * Math.PI * 2
        if (Math.sin(t * 3 + seed) * 0.5 + 0.5 < gap) continue
        const px = Math.round(x + Math.cos(t) * r)
        const py = Math.round(y + Math.sin(t) * r * 0.5)
        if ((px === lastX && py === lastY) || !isWater(px, py)) continue
        lastX = px
        lastY = py
        ctx.fillRect(px - camera.x, py - camera.y, 1, 1)
    }
}

function pondOnScreen() {
    return POND.X < camera.x + canvas.width / CONFIG.SCALE && POND.X + POND.W > camera.x
        && POND.Y - 20 < camera.y + canvas.height / CONFIG.SCALE && POND.Y + POND.H > camera.y
}

// everything flat: goes over the grass and under the cat
function drawPond() {
    if (!pondOnScreen()) return
    const left = POND.X - camera.x
    const top = POND.Y - camera.y
    ctx.drawImage(pondBase, left, top)

    for (const layer of ["shadow", "fish"]) {
        for (const fish of koi) {
            const heading = ((Math.round(fish.angle / (Math.PI / 8)) % 16) + 16) % 16
            const row = (layer === "shadow" ? 4 : fish.coat) * 4 + Math.floor(fish.phase * 1.6) % 4
            const drop = layer === "shadow" ? 5 : 0
            ctx.drawImage(koiSprite, heading * 28, row * 28, 28, 28,
                snap(fish.x - 14) - camera.x + drop / 2, snap(fish.y - 14) - camera.y + drop, 28, 28)
        }
    }

    const frame = Math.floor(pondTime * 7) % 16
    ctx.drawImage(pondShimmer, (frame % 4) * POND.W, Math.floor(frame / 4) * POND.H, POND.W, POND.H, left, top, POND.W, POND.H)

    for (const r of ripples) {
        const t = r.age / r.life
        const size = r.from + (r.to - r.from) * (1 - (1 - t) * (1 - t))
        drawRing(r.x, r.y, size, r.alpha * (1 - t), t * 0.7, r.seed)
    }

    for (const pad of pads) {
        const sway = Math.round(Math.sin(pondTime * 0.9 + pad.phase))
        ctx.drawImage(lilyPads, pad.kind * 28, 0, 28, 22,
            snap(pad.x - 14 + sway) - camera.x, snap(pad.y - 11) - camera.y, 28, 22)
    }

    ctx.drawImage(pondShore, left, top)

    if (swim.on) drawUnderFloaty()
    // far posts, then the deck over them
    for (const u of [0.45, 0.93]) {
        ctx.drawImage(pondPost,
            Math.round(POND.X + DOCK.x + DOCK.ux * u + DOCK.vx - 5) - camera.x,
            Math.round(POND.Y + DOCK.y + DOCK.uy * u + DOCK.vy - 11) - camera.y)
    }
    ctx.drawImage(pondDock, left + 18, top + 94)
}

// standing things, sorted around the cat by main.js. y: where it meets the ground
function pondProps() {
    if (!pondOnScreen()) return []
    return [
        ...reeds.map(reed => ({ y: reed.y, draw: () => drawReed(reed) })),
        ...posts.map(post => ({
            y: post.y + 2,
            draw: () => ctx.drawImage(pondPost, Math.round(post.x - 5) - camera.x, Math.round(post.y - 10) - camera.y)
        }))
    ]
}

function drawReed(reed) {
    const cat = catFeet()
    const dx = reed.x - cat.x
    // leans away as the cat brushes past
    const near = Math.max(0, 1 - Math.hypot(dx, (reed.y - cat.y) * 1.5) / 30)
    const lean = Math.sin(pondTime * 1.5 + reed.phase) * 1.6 + (dx < 0 ? -5 : 5) * near
    for (let row = 0; row < 44; row += 2) {
        const height = (44 - row) / 44
        ctx.drawImage(reedSprite, reed.kind * 40, row, 40, 2,
            Math.round(reed.x - 20 + lean * height * height) - camera.x, Math.round(reed.y) - 41 + row - camera.y, 40, 2)
    }
}

// shadow, dangling legs and the water line
function drawUnderFloaty() {
    if (userState.z > 0 || swim.time < SWIM.POP_DELAY + SWIM.POP_TIME * 0.4) return
    const feet = catFeet()
    const x = snap(feet.x) - camera.x
    const y = snap(feet.y) - camera.y
    ctx.fillStyle = "rgba(12, 48, 78, 0.35)"
    for (let row = -7; row <= 7; row++) {
        const half = Math.round(15 * Math.sqrt(1 - (row / 7.5) ** 2))
        ctx.fillRect(x - half, y - 3 + row, half * 2, 1)
    }
    const moving = swim.still === 0
    const kick = Math.floor(swim.time * (moving ? 6 : 1.5)) % 2
    for (let row = 0; row < 16; row += 2) {
        const wave = Math.round(Math.sin(pondTime * 4 + row * 0.6))
        ctx.drawImage(catFloatLegs, kick * 24, row, 24, 2, x - 12 + wave, y + row, 24, 2)
    }
    const breathe = Math.sin(pondTime * 2.2)
    drawRing(feet.x - 0.5, feet.y - 6, 18 + breathe * 0.6, 0.85, 0.4, pondTime * 0.5)
    drawRing(feet.x - 0.5, feet.y - 5, 23 + breathe, 0.4, 0.7, 2 - pondTime * 0.4)
}

function drawFloaty() {
    const t = (swim.time - SWIM.POP_DELAY) / SWIM.POP_TIME
    if (t < 0) return // still under
    const feet = catFeet()
    // shoots up out of the water, overshoots, settles
    const back = Math.min(1, t) - 1
    const up = 1 + 2.9 * back ** 3 + 1.9 * back ** 2
    const sunk = Math.round(40 * (1 - up))
    const bob = t > 1 ? Math.round(Math.sin(swim.time * 2.4) * 1.1) : 0

    // facing the camera at rest
    const facing = swim.still > 0.6 ? "S" : userState.facing
    const paddle = Math.floor(swim.time * (swim.still === 0 ? 5 : 0.8)) % 2
    const row = paddle + (blink.closed ? 2 : 0)
    const x = snap(feet.x) - camera.x - 24
    const y = snap(feet.y) - camera.y - 40 + sunk + bob
    const height = Math.min(48, 48 - sunk)
    if (height > 0) ctx.drawImage(catFloat, DIRS.indexOf(facing) * 48, row * 48, 48, height, x, y, 48, height)
}

// the sheet of water hides the cat going under, then falls away behind the floaty
const splashInFront = () => !swim.on || swim.time < SWIM.POP_DELAY + SWIM.POP_TIME * 0.35

function drawSplashes() {
    for (const s of splashes) {
        const frame = Math.min(7, Math.floor(s.age * 13))
        ctx.drawImage(splashSprite, frame * 64, 0, 64, 56, Math.round(s.x - 32) - camera.x, Math.round(s.y - 41) - camera.y, 64, 56)
    }
}
