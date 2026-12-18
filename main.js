const canvas = document.getElementById("gameCanvas")
const ctx = canvas.getContext("2d")

// image loader
const loadImg = (path) => Object.assign(new Image(), { src: path })

// cat animation strips: 32x32 frames, left to right
const DIRS = ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW']
const byDir = (prefix) => Object.fromEntries(DIRS.map(d => [d, loadImg(`sprites/${prefix}_${d}.png`)]))
const CAT_WALK = byDir("cat_walk")    // 4 frames. row 1: eyes closed
const catSit = loadImg("sprites/cat_sit.png") // columns: rest, ear twitch. row 1: eyes closed
const catAir = loadImg("sprites/cat_air.png")   // columns: N, S, E, W, no baked-in shadow
const catHeld = loadImg("sprites/cat_held.png") // 32x38. columns: hang, kick, kick. row 1: eyes closed
const handOpen = loadImg("sprites/hand_open.png")
const handGrab = loadImg("sprites/hand_grab.png")

// config
const CONFIG = {
    TILE_SIZE: 32,
    MAP_WIDTH: 64,
    MAP_HEIGHT: 64,
    MOVE_SPEED: 3,
    SCALE: 5,       // set by resizeHandle
    SCALE_LARGE: 5,
    SCALE_SMALL: 3  // phones
}

// USER STATE (x, y)
const userState = {
    x: 20,
    y: 20,
    isMoving: false,
    facing: 'S',
    // animation
    animTime: 0,   // seconds spent walking
    idleTime: 0,   // seconds spent sitting
    // jumping / falling
    z: 0,          // height above the ground in world pixels
    vz: 0,
    squash: 0      // seconds left of the landing squash
}

const WALK_FRAME_TIME = 0.15
const GRAVITY = 520
const SQUASH_TIME = 0.18

// KEY STATES
const keys = {
    w: false,
    a: false,
    s: false,
    d: false,
}
const validKeys = ["w", "a", "s", "d", "escape"]

// RENDERING VARIABLES
let isResizing = false
let resizeTimer = 0
let lastMoveTime = 0;

// MAP 
// tile id dictionary
const TILE_TYPE = {
    "GRASS": 0,
    "WATER": 1,
    "BUSH": 2,
    "TREE": 3,
    "WALL": 4,
    "GRASS3": 11,
    "GRASS4": 12,
    "GRASS5": 13,
    "COLLIDER": 99
}

const grassSprite = loadImg("sprites/grass.png")

// grass variation test
const grass3Sprite = loadImg("sprites/grass3.png")
const grass4Sprite = loadImg("sprites/grass4.png")
const grass5Sprite = loadImg("sprites/grass5.png")

const grassVariants = {
    [TILE_TYPE.GRASS]: 92.5,
    [TILE_TYPE.GRASS3]: 2.5,
    [TILE_TYPE.GRASS4]: 2.5,
    [TILE_TYPE.GRASS5]: 0.5,
}

function pickGrassTile() {
    const roll = Math.random() * 100;
    let cumulative = 0;
    for (const [id, chance] of Object.entries(grassVariants)) {
        cumulative += chance;
        if (roll < cumulative) return parseInt(id);
    }
    return TILE_TYPE.GRASS;
}


const bushSprite = loadImg("sprites/bush.png")
const berryBushSprite = loadImg("sprites/bush_berry.png")
const bounceBushSprite = loadImg("sprites/bush_bounce.png")
const wispBushSprite = loadImg("sprites/bush_wisp.png")
const wispBushOffSprite = loadImg("sprites/bush_wisp_off.png")
const trunkSprite = new Image()
const leavesSprite = new Image()
trunkSprite.src = "sprites/trunk.png"
// leavesSprite.src = "sprites/leaves.png"

// L1: [BASE] grass, water 
// L2: [OBSTACLES / STRUCTURES] trunk, rocks, walls
// L3: USER LAYER
// L4: [OVERLAYS] bush, leaves
// L5: [AIR/ATMOSPHERE] birds, butterflies etc flying around

// layer 1 array 
const mapL1 = Array.from({ length: CONFIG.MAP_HEIGHT }, () =>
    Array.from({ length: CONFIG.MAP_WIDTH }, pickGrassTile)
);

// layer 2 array (Obstacles/Deco)
// Initialized to null (empty) for manual painting
const mapL2 = Array.from({ length: CONFIG.MAP_HEIGHT }, () =>
    Array.from({ length: CONFIG.MAP_WIDTH }, () => null)
);


// --- MANUAL MAP PAINTING ---
// mapL2[y][x] = TILE_TYPE.BUSH
// mapL2[12][15] = TILE_TYPE.TREE
// mapL2[15][10] = TILE_TYPE.TREE

// BUSHES
const BUSH = {
    CHANCE: 0.05,
    BUTTERFLY_CHANCE: 0.2,
    SHAKE_TIME: 0.6,
    BERRY_REGROW: 20, // seconds
    WISP_REGROW: 12,
    MAX_WISPS: 24,
    BOUNCE: 235,      // launch speed
    MIN_BOUNCE: 80    // weaker than this and the cat stays put
}

const bushes = []
function randomBushKind() {
    const roll = Math.random()
    if (roll < 0.35) return "plain"
    if (roll < 0.6) return "berry"
    if (roll < 0.8) return "bounce"
    return "wisp"
}
function addBush(x, y, kind = randomBushKind()) {
    mapL2[y][x] = TILE_TYPE.BUSH
    bushes.push({ x, y, kind, regrow: 0, shake: 0, rustleTimer: 0, touching: false, power: 0 })
}

// plain grass around the pond, so nothing is cut off by the shore
for (let y = 0; y < CONFIG.MAP_HEIGHT; y++) {
    for (let x = 0; x < CONFIG.MAP_WIDTH; x++) {
        if (pondCoversTile(x, y) || templeCoversTile(x, y)) mapL1[y][x] = TILE_TYPE.GRASS
    }
}

// one of each next to spawn so they are visible right away
addBush(22, 18, "berry")
addBush(20, 22, "bounce") // right by the water, for cannonballs
addBush(17, 22, "plain")
addBush(13, 21, "wisp")

// scatter the rest, keeping the spawn area clear
for (let y = 1; y < CONFIG.MAP_HEIGHT - 1; y++) {
    for (let x = 1; x < CONFIG.MAP_WIDTH - 1; x++) {
        const nearSpawn = Math.abs(x - userState.x) < 5 && Math.abs(y - userState.y) < 5
        if (!nearSpawn && !pondCoversTile(x, y) && !templeCoversTile(x, y) && Math.random() < BUSH.CHANCE) addBush(x, y)
    }
}
// draw back to front
bushes.sort((a, b) => a.y - b.y)

// PARTICLES (leaves, berries, butterflies), positions in world pixels
const particles = []
const LEAF_COLORS = {
    plain: ["#68a44c", "#42804c"],
    bounce: ["#f08fb0", "#ffd3e0", "#4c9448"],
    wisp: ["#56a0b4", "#3a6c98"]
}
const rand = (min, max) => min + Math.random() * (max - min)

function spawnLeaves(bush, count) {
    const colors = LEAF_COLORS[bush.kind] || LEAF_COLORS.plain
    for (let i = 0; i < count; i++) {
        particles.push({
            type: "leaf",
            x: bush.x * CONFIG.TILE_SIZE + rand(8, 24),
            y: bush.y * CONFIG.TILE_SIZE + rand(12, 22),
            vx: rand(-30, 30), vy: rand(-55, -20),
            floor: bush.y * CONFIG.TILE_SIZE + rand(24, 32),
            color: colors[Math.floor(Math.random() * colors.length)],
            age: 0, life: rand(0.8, 1.4)
        })
    }
}

function spawnBerries(bush) {
    for (let i = 0; i < 5; i++) {
        particles.push({
            type: "berry",
            x: bush.x * CONFIG.TILE_SIZE + rand(9, 23),
            y: bush.y * CONFIG.TILE_SIZE + rand(15, 23),
            vx: rand(-40, 40), vy: rand(-60, -25),
            floor: bush.y * CONFIG.TILE_SIZE + rand(26, 36),
            age: 0, life: rand(3, 4)
        })
    }
}

function spawnButterfly(bush) {
    particles.push({
        type: "butterfly",
        x: bush.x * CONFIG.TILE_SIZE + 16,
        y: bush.y * CONFIG.TILE_SIZE + 12,
        vx: rand(12, 28) * (Math.random() < 0.5 ? -1 : 1), vy: rand(-28, -16),
        color: Math.random() < 0.5 ? "#8fb4e8" : "#f2d66b",
        age: 0, life: 4
    })
}

// little lights that circle the cat for a while
function spawnWisps(bush) {
    const active = particles.filter(p => p.type === "wisp").length
    const count = Math.min(8, BUSH.MAX_WISPS - active)
    for (let i = 0; i < count; i++) {
        particles.push({
            type: "wisp",
            x: bush.x * CONFIG.TILE_SIZE + rand(6, 26),
            y: bush.y * CONFIG.TILE_SIZE + rand(8, 24),
            angle: (i / 8) * Math.PI * 2, radius: rand(16, 25), chase: rand(2.5, 6),
            age: 0, life: rand(8, 11)
        })
    }
}

function updateBushes(dt) {
    // a carried or airborne cat passes over bushes
    const grounded = grab.mode !== "holding" && userState.z === 0
    for (const bush of bushes) {
        // the cat is in the bush when their feet overlap it
        const touching = grounded && Math.abs(userState.x - bush.x) < 0.6 && Math.abs(userState.y - bush.y) < 0.45
        const entered = touching && !bush.touching
        bush.touching = touching

        bush.shake = Math.max(0, bush.shake - dt)
        bush.regrow = Math.max(0, bush.regrow - dt)
        bush.rustleTimer = Math.max(0, bush.rustleTimer - dt)

        // rustle on entering, and keep rustling while walking around inside
        if (entered || (touching && userState.isMoving && bush.rustleTimer === 0)) {
            bush.shake = BUSH.SHAKE_TIME
            bush.rustleTimer = 0.4
            spawnLeaves(bush, entered ? 7 : 2)
        }
        if (entered) {
            if (bush.kind === "berry" && bush.regrow === 0) {
                spawnBerries(bush)
                bush.regrow = BUSH.BERRY_REGROW
            }
            if (bush.kind === "wisp" && bush.regrow === 0) {
                spawnWisps(bush)
                bush.regrow = BUSH.WISP_REGROW
            }
            if (bush.kind === "bounce") bounceOff(bush)
            if (Math.random() < BUSH.BUTTERFLY_CHANCE) spawnButterfly(bush)
        }
    }
}

// walking in is a full launch. landing back on it with no keys held bounces lower each time
function bounceOff(bush) {
    const falling = userState.squash > 0
    bush.power = falling && !userState.isMoving && bush.power > 0 ? bush.power * 0.65 : BUSH.BOUNCE
    if (bush.power < BUSH.MIN_BOUNCE) {
        bush.power = 0
        return
    }
    userState.vz = bush.power
    userState.z = 0.01
    spawnLeaves(bush, 8)
}

function updateParticles(dt) {
    const cat = catCenter()
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.age += dt
        if (p.age > p.life) {
            particles.splice(i, 1)
            continue
        }
        if (p.type === "drop") {
            updateDrop(p, dt)
        } else if (p.type === "wisp") {
            p.angle += 2.4 * dt
            const follow = 1 - Math.exp(-p.chase * dt)
            p.x += (cat.x + Math.cos(p.angle) * p.radius - p.x) * follow
            p.y += (cat.y + Math.sin(p.angle) * p.radius * 0.6 - p.y) * follow
        } else if (p.type === "butterfly") {
            p.x += (p.vx + Math.sin(p.age * 7) * 20) * dt
            p.y += (p.vy + Math.cos(p.age * 11) * 24) * dt
        } else if (p.y < p.floor || p.vy < 0) {
            // fall until it lands
            p.vy += (p.type === "leaf" ? 110 : 260) * dt
            p.x += p.vx * dt
            p.y += p.vy * dt
        }
    }
}

function bushImage(bush) {
    const ready = bush.regrow === 0
    if (bush.kind === "berry" && ready) return berryBushSprite
    if (bush.kind === "bounce") return bounceBushSprite
    if (bush.kind === "wisp") return ready ? wispBushSprite : wispBushOffSprite
    return bushSprite
}

function drawBush(bush) {
    const left = bush.x * CONFIG.TILE_SIZE - camera.x
    const top = bush.y * CONFIG.TILE_SIZE - camera.y
    const sprite = bushImage(bush)
    // a still bush is a single draw; only a rustling one is drawn in slices
    if (bush.shake === 0) {
        ctx.drawImage(sprite, left, top)
        return
    }
    // wobble: the higher the row, the further it sways. the base stays put
    const wobble = Math.sin(bush.shake * 30) * 3 * (bush.shake / BUSH.SHAKE_TIME)
    for (let row = 0; row < 32; row += 2) {
        const offset = Math.round(wobble * Math.max(0, 28 - row) / 18)
        ctx.drawImage(sprite, 0, row, 32, 2, left + offset, top + row, 32, 2)
    }
}

function drawParticles() {
    for (const p of particles) {
        const x = Math.round(p.x - camera.x)
        const y = Math.round(p.y - camera.y)
        // fade out at the end of life
        ctx.globalAlpha = Math.min(1, (p.life - p.age) * 3)
        if (p.type === "leaf") {
            ctx.fillStyle = p.color
            ctx.fillRect(x, y, 2, 1)
            ctx.fillRect(x + 1, y + 1, 2, 1)
        } else if (p.type === "drop") {
            ctx.globalAlpha = 1
            const top = Math.round(p.y - p.z - camera.y)
            // stretched while moving fast
            ctx.fillStyle = "#f4fffd"
            ctx.fillRect(x, top, p.big ? 2 : 1, Math.abs(p.vz) > 60 ? 3 : 2)
            ctx.fillStyle = "#8fdcea"
            ctx.fillRect(x, top + (Math.abs(p.vz) > 60 ? 2 : 1), p.big ? 2 : 1, 1)
        } else if (p.type === "scrap") {
            ctx.fillStyle = p.color
            ctx.fillRect(x, y, 2, 1)
        } else if (p.type === "berry") {
            ctx.fillStyle = "#d64237"
            ctx.fillRect(x, y, 2, 2)
            ctx.fillStyle = "#f29682"
            ctx.fillRect(x, y, 1, 1)
        } else if (p.type === "wisp") {
            const fade = ctx.globalAlpha
            ctx.globalAlpha = fade * (0.35 + 0.15 * Math.sin(p.age * 6 + p.angle))
            ctx.fillStyle = "#6fe0ff"
            ctx.fillRect(x - 2, y - 1, 5, 3)
            ctx.fillRect(x - 1, y - 2, 3, 5)
            ctx.globalAlpha = fade
            ctx.fillStyle = "#3f9fd0"
            ctx.fillRect(x - 1, y, 3, 1)
            ctx.fillRect(x, y - 1, 1, 3)
            ctx.fillStyle = "#f4ffff"
            ctx.fillRect(x, y, 1, 1)
        } else {
            const open = Math.floor(p.age * 12) % 2 === 0
            const wing = open ? 3 : 1
            ctx.fillStyle = p.color
            ctx.fillRect(x - wing, y - 1, wing, 3)
            ctx.fillRect(x + 1, y - 1, wing, 3)
            ctx.fillStyle = "#433321"
            ctx.fillRect(x, y - 1, 1, 4)
        }
    }
    ctx.globalAlpha = 1
}

// round a world position to the nearest screen pixel
const snap = (v) => Math.round(v * CONFIG.SCALE) / CONFIG.SCALE

// camera state (x, y)
const camera = {
    x: 0,
    y: 0,
    offsetX: 0, // distance from the cat, eased out after a drop
    offsetY: 0
};

// handle window resize
function resizeHandle() {
    // 1. enter resizing mode
    isResizing = true
    canvas.classList.add("blur-mode")

    // 2. cancel previous timer
    // note: clearTimeout(timeoutID) cancels a previously set timeout so the function never runs
    clearTimeout(resizeTimer)

    // 3. start new countdown (AFTER user stops dragging)
    // note: setTimeout(fn, delay) schedules a function to run once after a specififed number of milliseconds. returns a timeout ID
    resizeTimer = setTimeout(() => {
        // set width / height
        // match the size on the page exactly, or the picture gets stretched
        canvas.width = canvas.clientWidth
        canvas.height = canvas.clientHeight
        CONFIG.SCALE = Math.min(canvas.width, canvas.height) < 600 ? CONFIG.SCALE_SMALL : CONFIG.SCALE_LARGE
        ctx.scale(CONFIG.SCALE, CONFIG.SCALE)

        // re-disbale smoothing since change width height resets context
        ctx.imageSmoothingEnabled = false

        // exit resizing mode
        isResizing = false
        canvas.classList.remove("blur-mode")
        console.log(`resized to: ${canvas.width}x${canvas.height}`)
    }, 200)
}
window.addEventListener("resize", resizeHandle)


// check if tile is good to move to
function goodTile(x, y) {
    x = Math.floor(x)
    y = Math.floor(y)

    // bounds
    if (x < 0 || x >= CONFIG.MAP_WIDTH || y < 0 || y >= CONFIG.MAP_HEIGHT) {
        return false
    }
    // obstacles
    // if mapL2[y][x] is an obstacle, return false
    if (mapL2[y][x] === 3) {
        return false
    }

    return true
}

// can the cat stand with its top left at tile (x, y)? the map's tiles, plus the shrine inside and out
function catCanStand(x, y) {
    if (shrine.inside) return shrineAllows(x, y)
    return goodTile(x, y + 1) && goodTile(x + 1, y + 1) && shrineAllows(x, y)
}

function update(dt) {
    updateBlink(dt)
    updateShrine(dt)
    if (grab.mode === "holding") {
        updateHeld(dt)
        if (!shrine.inside) updateBushes(dt)
        updatePond(dt)
        updateParticles(dt)
        updateCamera(dt)
        return
    }

    // update player position here since it runs at a steady 60fps
    const dist = CONFIG.MOVE_SPEED * dt

    // calculate new position
    let newX = userState.x
    let newY = userState.y

    const move = moveInput()
    if (swim.on) {
        const drift = swimStep(move, dt)
        newX += drift.x
        newY += drift.y
    } else {
        newX += move.x * dist
        newY += move.y * dist
    }

    // COLLISION, checked at the feet, one axis at a time so the cat slides along walls
    if (catCanStand(newX, userState.y)) userState.x = newX
    if (catCanStand(userState.x, newY)) userState.y = newY

    // MOVEMENT
    // movement state for animation
    userState.isMoving = move.x !== 0 || move.y !== 0

    // get direction
    if (userState.isMoving) {
        // nearest of 8 directions, clockwise from east
        const eighth = Math.round(Math.atan2(move.y, move.x) / (Math.PI / 4))
        userState.facing = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"][(eighth + 8) % 8]
    }

    // animation timers
    if (userState.isMoving) {
        userState.animTime += dt
        userState.idleTime = 0
    } else {
        userState.animTime = 0
        userState.idleTime += dt
    }

    // JUMPING / FALLING
    userState.squash = Math.max(0, userState.squash - dt)
    let landed = 0
    if (userState.z > 0) {
        userState.vz -= GRAVITY * dt
        userState.z += userState.vz * dt
        if (userState.z <= 0) {
            landed = -userState.vz
            userState.z = 0
            userState.vz = 0
            userState.squash = SQUASH_TIME
            userState.idleTime = 0
        }
    }

    if (!shrine.inside) {
        updateSwim(dt, landed)
        updateBushes(dt)
    }
    updatePond(dt)
    updateParticles(dt)
    updateCamera(dt)
}

function updateCamera(dt) {
    // find center of current frame/screen
    const centerX = (canvas.width / CONFIG.SCALE) / 2
    const centerY = (canvas.height / CONFIG.SCALE) / 2

    const targetX = (userState.x * CONFIG.TILE_SIZE) - centerX + (CONFIG.TILE_SIZE / 2);
    const targetY = (userState.y * CONFIG.TILE_SIZE) - centerY + (CONFIG.TILE_SIZE / 2);

    if (grab.mode === "holding") {
        // the cat is on the mouse, so WASD / the joystick looks around instead
        const pan = CONFIG.MOVE_SPEED * 2 * CONFIG.TILE_SIZE * dt
        const move = moveInput()
        camera.x += move.x * pan
        camera.y += move.y * pan
    } else {
        // after a drop, the leftover distance to the cat shrinks to nothing
        const ease = Math.exp(-5 * dt)
        camera.offsetX *= ease
        camera.offsetY *= ease
        camera.x = targetX + camera.offsetX
        camera.y = targetY + camera.offsetY
    }

    // prevent camera from going off map
    // stop camera x, y from going below 0
    if (camera.x < 0) camera.x = 0;
    if (camera.y < 0) camera.y = 0;

    // stop camera x,y from going beyond the scene's width, height
    const scene = sceneSize()
    const maxCameraX = scene.w - (canvas.width / CONFIG.SCALE);
    const maxCameraY = scene.h - (canvas.height / CONFIG.SCALE);

    if (camera.x > maxCameraX) camera.x = maxCameraX;
    if (camera.y > maxCameraY) camera.y = maxCameraY;
    // a scene smaller than the screen sits in the middle
    if (maxCameraX < 0) camera.x = maxCameraX / 2
    if (maxCameraY < 0) camera.y = maxCameraY / 2

    // snap to screen pixels: crisp, and scrolls in small even steps
    camera.x = snap(camera.x);
    camera.y = snap(camera.y);

}

function visibleTiles() {
    const size = CONFIG.TILE_SIZE
    return {
        left: Math.max(0, Math.floor(camera.x / size) - 1),
        top: Math.max(0, Math.floor(camera.y / size) - 1),
        right: Math.min(CONFIG.MAP_WIDTH - 1, Math.ceil((camera.x + canvas.width / CONFIG.SCALE) / size) + 1),
        bottom: Math.min(CONFIG.MAP_HEIGHT - 1, Math.ceil((camera.y + canvas.height / CONFIG.SCALE) / size) + 1)
    }
}

function draw() {
    // clear previous frame's pixels
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    if (shrine.inside) {
        drawShrineRoom()
        drawHand()
        drawShrineOverlay()
        return
    }

    const view = visibleTiles()

    // L1: map
    for (let i = view.top; i <= view.bottom; i++) {
        for (let j = view.left; j <= view.right; j++) {
            let sprite = null
            let id = mapL1[i][j]

            if (id === TILE_TYPE.GRASS) sprite = grassSprite
            if (id === TILE_TYPE.GRASS3) sprite = grass3Sprite
            if (id === TILE_TYPE.GRASS4) sprite = grass4Sprite
            if (id === TILE_TYPE.GRASS5) sprite = grass5Sprite

            if (sprite) {
                ctx.drawImage(
                    sprite,
                    (j * CONFIG.TILE_SIZE) - camera.x,
                    (i * CONFIG.TILE_SIZE) - camera.y,
                    CONFIG.TILE_SIZE,
                    CONFIG.TILE_SIZE
                );
            }
        }
    }

    drawPond()
    drawTempleGround()

    // L2: obstacles
    for (let i = view.top; i <= view.bottom; i++) {
        for (let j = view.left; j <= view.right; j++) {
            let sprite = null
            let id = mapL2[i][j]
            if (!id) continue
            if (id === TILE_TYPE.TREE) sprite = trunkSprite

            if (sprite && sprite.complete) {
                const offsetW = sprite.width - CONFIG.TILE_SIZE
                const offsetH = sprite.height - CONFIG.TILE_SIZE

                ctx.drawImage(
                    sprite,
                    (j * CONFIG.TILE_SIZE) - camera.x,
                    (i * CONFIG.TILE_SIZE) - camera.y - offsetH,
                    sprite.width,
                    sprite.height
                );
            }
        }
    }

    // L3: player, with bushes, reeds and posts sorted around them for depth
    const behindCat = []
    const inFrontOfCat = []
    const feetY = userState.y * CONFIG.TILE_SIZE + 28
    const standing = bushes
        .filter(b => b.x >= view.left && b.x <= view.right && b.y >= view.top && b.y <= view.bottom)
        .map(bush => ({ y: bush.y * CONFIG.TILE_SIZE + 28, draw: () => drawBush(bush) }))
        .concat(pondProps(), templeProps())
        .sort((a, b) => a.y - b.y)
    for (const thing of standing) (thing.y < feetY ? behindCat : inFrontOfCat).push(thing)
    for (const thing of behindCat) thing.draw()
    if (!splashInFront()) drawSplashes()
    if (!catInTempleDoor()) drawCat() // otherwise the shrine draws the cat inside its doorway
    for (const thing of inFrontOfCat) thing.draw()
    if (splashInFront()) drawSplashes()

    // L4: overlays
    for (let i = view.top; i <= view.bottom; i++) {
        for (let j = view.left; j <= view.right; j++) {
            if (mapL2[i][j] === TILE_TYPE.TREE && leavesSprite.complete) {
                ctx.drawImage(
                    leavesSprite,
                    (j * CONFIG.TILE_SIZE) - camera.x,
                    (i * CONFIG.TILE_SIZE) - camera.y - leavesSprite.height,
                    leavesSprite.width,
                    leavesSprite.height
                )
            }
        }
    }

    // L5: air
    drawParticles()
    drawHand()
    drawShrineOverlay()
}

// BLINKING: random gaps, sometimes a double blink, and much more often while held
const blink = { closed: false, timer: 1 }
function updateBlink(dt) {
    blink.timer -= dt
    if (blink.timer > 0) return
    blink.closed = !blink.closed
    if (blink.closed) blink.timer = 0.13
    else if (Math.random() < 0.3) blink.timer = 0.12
    else blink.timer = grab.mode === "holding" ? rand(0.3, 0.9) : rand(0.8, 2)
}

// pick the strip and frame for what the cat is doing right now
function catFrame() {
    if (userState.z > 0) return [catAir, "NSEW".indexOf(userState.facing[0]), 0]

    if (userState.isMoving) {
        const frame = Math.floor(userState.animTime / WALK_FRAME_TIME) % 4
        return [CAT_WALK[userState.facing], frame, blink.closed ? 1 : 0]
    }

    // idle: sit down right away
    const t = userState.idleTime
    const pose = t % 5.3 > 5.15 ? 1 : 0 // ear twitch
    return [catSit, pose, blink.closed ? 1 : 0]
}

// the middle of the cat in world pixels, wherever they are
function catCenter() {
    const size = CONFIG.TILE_SIZE
    if (grab.mode === "holding") {
        const m = mouseWorld()
        return { x: m.x, y: m.y + 18 }
    }
    return { x: userState.x * size + 16, y: userState.y * size + 16 - userState.z }
}

function drawShadow(x, y, height) {
    const w = Math.max(4, Math.round(9 - height / 12))
    // blue on water, brown on land
    const wx = x + camera.x
    const wy = y + camera.y
    ctx.fillStyle = isWater(wx, wy) && !onDock(wx, wy) ? "rgba(12, 48, 78, 0.45)" : "rgba(68, 52, 34, 0.5)"
    ctx.fillRect(x - w, y - 1, w * 2, 3)
    ctx.fillRect(x - w + 2, y - 2, w * 2 - 4, 1)
    ctx.fillRect(x - w + 2, y + 2, w * 2 - 4, 1)
}

function drawCat() {
    const size = CONFIG.TILE_SIZE
    // shivers side to side while shaking off water
    const shiver = swim.shake > 0 ? (Math.floor(swim.shake * 22) % 2 ? 1 : -1) : 0
    const x = snap(userState.x * size) - camera.x + shiver
    const y = snap(userState.y * size) - camera.y

    if (grab.mode === "holding") {
        drawShadow(x + 16, y + 28, 20) // where the cat will land
        return
    }
    if (swim.on && userState.z === 0) {
        drawFloaty()
        return
    }
    if (userState.z > 0) drawShadow(x + 16, y + 28, userState.z)

    const [strip, col, row] = catFrame()
    // squash down and back up on landing, feet stay put
    const squash = Math.sin(userState.squash / SQUASH_TIME * Math.PI) * 0.25
    const w = size * (1 + squash * 0.6)
    const h = size * (1 - squash)
    ctx.drawImage(
        strip,
        col * 32, row * 32, 32, 32,
        x - (w - size) / 2, y + (size - h) - snap(userState.z),
        w, h
    )
}

// GRABBING THE CAT
// off -> (button) -> reaching -> (click the cat) -> holding -> (esc, or the exit button) -> off
const grab = { mode: "off", angle: 0, spin: 0, kick: 0, time: 0, lastX: 0, pointer: null }
const mouse = { x: 0, y: 0, onCanvas: false, touch: false } // screen pixels
const grabButton = document.getElementById("grabButton")
const grabHint = document.getElementById("grabHint")

const HANG = 41   // from the hand down to the cat's landing spot
const DROP = 14   // how far the cat falls when let go

const mouseWorld = () => ({
    x: mouse.x / CONFIG.SCALE + camera.x,
    y: mouse.y / CONFIG.SCALE + camera.y
})

function setGrabMode(mode) {
    grab.mode = mode
    canvas.classList.toggle("hand-cursor", mode !== "off")
    grabButton.setAttribute("aria-pressed", mode !== "off")
    grabButton.setAttribute("aria-label", mode === "holding" ? "Let go of the cat" : mode === "reaching" ? "Cancel" : "Grab the cat")
    grabHint.classList.toggle("show", mode === "holding")
}

function mouseOverCat() {
    const m = mouseWorld()
    const x = m.x - userState.x * CONFIG.TILE_SIZE
    const y = m.y - userState.y * CONFIG.TILE_SIZE + userState.z
    const pad = mouse.touch ? 10 : 0 // fingers are big
    return x > 2 - pad && x < 30 + pad && y > -2 - pad && y < 32 + pad
}

function pickUp() {
    endSwim()
    Object.assign(grab, { angle: 0, spin: 4, kick: 1, time: 0, lastX: mouseWorld().x })
    Object.assign(userState, { isMoving: false, z: 0, vz: 0, squash: 0 })
    setGrabMode("holding")
}

function letGo() {
    if (grab.mode === "holding") {
        userState.z = DROP
        userState.vz = 0
        userState.facing = "S"
        userState.idleTime = 0
        // keep the view where it is, then glide back to the cat
        const size = CONFIG.TILE_SIZE
        camera.offsetX = camera.x - (userState.x * size - canvas.width / CONFIG.SCALE / 2 + size / 2)
        camera.offsetY = camera.y - (userState.y * size - canvas.height / CONFIG.SCALE / 2 + size / 2)
    }
    setGrabMode("off")
}

function updateHeld(dt) {
    const m = mouseWorld()

    // keep the landing spot under the hand and on the map
    const size = CONFIG.TILE_SIZE
    const scene = sceneSize()
    const x = Math.min(Math.max(m.x / size - 0.5, 0), scene.w / size - 1.01)
    const y = Math.min(Math.max((m.y + HANG - 29) / size, 0), scene.h / size - 1.01)
    if (catCanStand(x, y)) {
        userState.x = x
        userState.y = y
    }

    // dangle like a pendulum, dragged by the hand
    const dx = m.x - grab.lastX
    grab.lastX = m.x
    grab.spin += dx * 0.12 - (grab.angle * 70 + grab.spin * 4) * dt
    grab.angle = Math.min(0.6, Math.max(-0.6, grab.angle + grab.spin * dt))

    // swinging gets the legs going
    grab.time += dt
    grab.kick = Math.max(0, grab.kick - dt)
    if (Math.abs(grab.spin) > 2.5) grab.kick = 0.4
}

function drawHand() {
    if (grab.mode === "off") return
    const x = snap(mouse.x / CONFIG.SCALE)
    const y = snap(mouse.y / CONFIG.SCALE)

    if (grab.mode === "reaching" && mouse.touch) {
        // no cursor on a touch screen, so the hand hovers over the cat as a prompt
        const cat = catCenter()
        const bob = Math.round(Math.sin(performance.now() / 160) * 2)
        ctx.drawImage(handOpen, snap(cat.x - camera.x - 8), snap(cat.y - camera.y - 40) + bob)
        return
    }
    if (grab.mode === "reaching") {
        if (!mouse.onCanvas) return
        // bob when the cat is in reach
        const bob = mouseOverCat() ? Math.round(Math.sin(performance.now() / 90)) : 0
        ctx.drawImage(handOpen, x - 8, y - 8 + bob)
        return
    }

    // now and then the cat wriggles even when held still
    const kicking = grab.kick > 0 || grab.time % 4 > 3.3
    const col = kicking ? [1, 0, 2, 0][Math.floor(grab.time / 0.1) % 4] : 0
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(grab.angle)
    ctx.drawImage(catHeld, col * 32, blink.closed ? 38 : 0, 32, 38, -15.5, -1, 32, 38)
    ctx.restore()
    ctx.drawImage(handGrab, x - 8.5, y - 11)
}

// JOYSTICK (touch screens)
const joystick = document.getElementById("joystick")
const joystickKnob = document.getElementById("joystickKnob")
const stick = { x: 0, y: 0, pointer: null } // x, y from -1 to 1

// keyboard and joystick combined. opposite keys cancel out
function moveInput() {
    if (shrine.auto) return shrine.auto // walking through a doorway
    const x = (keys.d ? 1 : 0) - (keys.a ? 1 : 0)
    const y = (keys.s ? 1 : 0) - (keys.w ? 1 : 0)
    return x || y ? { x, y } : { x: stick.x, y: stick.y }
}

function moveStick(e) {
    const box = joystick.getBoundingClientRect()
    const reach = (box.width - joystickKnob.offsetWidth) / 2 - 4
    let x = (e.clientX - box.left - box.width / 2) / reach
    let y = (e.clientY - box.top - box.height / 2) / reach
    const length = Math.hypot(x, y)
    if (length > 1) {
        x /= length
        y /= length
    }
    joystickKnob.style.transform = `translate(${x * reach}px, ${y * reach}px)`
    // ignore tiny wobbles around the middle
    const dead = length < 0.15
    stick.x = dead ? 0 : x
    stick.y = dead ? 0 : y
}

function releaseStick() {
    Object.assign(stick, { x: 0, y: 0, pointer: null })
    joystick.classList.remove("active")
    joystickKnob.style.transform = ""
}

joystick.addEventListener("pointerdown", (e) => {
    if (stick.pointer !== null) return
    stick.pointer = e.pointerId
    joystick.setPointerCapture(e.pointerId)
    joystick.classList.add("active")
    moveStick(e)
})
joystick.addEventListener("pointermove", (e) => { if (e.pointerId === stick.pointer) moveStick(e) })
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    joystick.addEventListener(type, (e) => { if (e.pointerId === stick.pointer) releaseStick() })
}

window.addEventListener("pointerdown", (e) => { mouse.touch = e.pointerType === "touch" }, true)
// no long-press menu
window.addEventListener("contextmenu", (e) => { if (mouse.touch) e.preventDefault() })

window.addEventListener("pointermove", (e) => {
    // with several fingers down, only the one dragging the cat counts
    if (e.pointerId === stick.pointer) return
    if (e.pointerType === "touch" && e.pointerId !== grab.pointer) return
    mouse.x = e.clientX
    mouse.y = e.clientY
    mouse.onCanvas = e.target === canvas
})
document.documentElement.addEventListener("pointerleave", () => { mouse.onCanvas = false })

canvas.addEventListener("pointerdown", (e) => {
    if (grab.mode === "holding" && e.pointerType !== "touch") return
    mouse.x = e.clientX
    mouse.y = e.clientY
    if (grab.mode === "holding") {
        // the cat hops to wherever the finger lands
        grab.pointer = e.pointerId
        grab.lastX = mouseWorld().x
        return
    }
    if (grab.mode === "reaching" && mouseOverCat()) {
        grab.pointer = e.pointerId
        pickUp()
    }
})

grabButton.addEventListener("click", () => {
    if (shrine.trans) return
    if (grab.mode === "off") setGrabMode("reaching")
    else letGo()
    grabButton.blur() // so space / enter don't press it again
})

// key logic (movement and pause)
window.addEventListener("keydown", keydownHandle)
window.addEventListener("keyup", keyupHandle)
window.addEventListener("blur", () => {
    // reset all keys to false when the player leaves the window
    keys.w = false; keys.a = false; keys.s = false; keys.d = false;
    releaseStick()
});

function keydownHandle(e) {
    // check if e.key is valid key. we want to handle wasd and esc
    const key = e.key.toLowerCase()
    if (!validKeys.includes(key)) return
    if (key === "escape") {
        letGo()
        return
    }

    // handle each key
    keys[key] = true
    return
}

function keyupHandle(e) {
    keys[e.key.toLowerCase()] = false
}

// core loop (state -> update -> render)
function gameLoop(timestamp) {
    // perform work and render if not resizing
    if (!isResizing) {
        // calculate dt in seconds and render 
        // dt is the exact amt of time passed btwn previous and curr frame
        let dt = (timestamp - lastMoveTime) / 1000
        if (dt > 0.1) dt = 0.1

        // stamps current time
        lastMoveTime = timestamp

        // update position and draw
        update(dt)
        draw()
    }

    // recursive call to continue
    requestAnimationFrame(gameLoop)
}

// inital size and gameLoop
resizeHandle();

// timestamp is similar to performance.now(), given from browser
requestAnimationFrame((timestamp) => {
    lastMoveTime = timestamp;
    gameLoop(timestamp);
});