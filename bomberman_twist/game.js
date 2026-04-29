const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const TILE_SIZE = 40;
const COLS = 15;
const ROWS = 15;

const EMPTY = 0;
const WALL = 1;
const BLOCK = 2;

// Load images and remove white backgrounds for characters/items
const assets = {};

function loadTransparentSprite(src, key) {
    let img = new Image();
    img.onload = () => {
        let tempCanvas = document.createElement('canvas');
        tempCanvas.width = img.width;
        tempCanvas.height = img.height;
        let tempCtx = tempCanvas.getContext('2d');
        tempCtx.drawImage(img, 0, 0);
        let imgData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
        let data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
            // Remove pure/near white background
            if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) {
                data[i + 3] = 0;
            }
        }
        tempCtx.putImageData(imgData, 0, 0);
        let cleanImg = new Image();
        cleanImg.src = tempCanvas.toDataURL();
        assets[key] = cleanImg;
    };
    img.src = src;
}

loadTransparentSprite('assets/player_sprite_1777470573322.png', 'player');
loadTransparentSprite('assets/enemy_sprite_1777470586116.png', 'enemy');
loadTransparentSprite('assets/bomb_sprite_1777470599946.png', 'bomb');
loadTransparentSprite('assets/explosion_sprite_1777470674390.png', 'explosion');
loadTransparentSprite('assets/wall_sprite_1777470646670.png', 'wall');
loadTransparentSprite('assets/block_sprite_1777470659704.png', 'block');
loadTransparentSprite('assets/grass_sprite_1777471077404.png', 'grass');
loadTransparentSprite('assets/heart_powerup_1777472661281.png', 'heart');
loadTransparentSprite('assets/portal_powerup_1777472676780.png', 'portal');
loadTransparentSprite('assets/coin_powerup_1777472693173.png', 'coin');
loadTransparentSprite('assets/speed_powerup.png', 'speed');
loadTransparentSprite('assets/boss_sprite.png', 'boss');

let grid = [];
let player = {
    px: 40, py: 40, lastTx: 1, lastTy: 1, alive: true,
    score: 0, lives: 3, speed: 150,
    maxHp: 100,     // upgradeable
    atkBonus: 0,    // upgradeable
    bombRange: 1    // upgradeable
};
let bombs = [];
let explosions = [];
let enemies = [];
let powerups = [];
let powerupTimer = 10000;
let keys = {};
let currentLevel = 1;
let battleState = 'IDLE'; // 'IDLE' or 'ANIMATING'
let gameState = 'MAP'; // 'MAP' or 'BATTLE'
let currentMinigame = 'none';
let quickDrawTimeout;
let quickDrawEnemyTimeout;
let quickDrawStart;
let mashProgress = 0;
let mashTimer;
let levelTransitioning = false; // Guard against double nextLevel() calls

let activeEnemy = null;
let battleData = {
    playerHp: 100,
    playerDefending: false,
    enemyHp: 100
};

// Initialize game state
function init() {
    // Generate Grid
    for (let y = 0; y < ROWS; y++) {
        grid[y] = [];
        for (let x = 0; x < COLS; x++) {
            if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1) {
                grid[y][x] = WALL;
            } else if (x % 2 === 0 && y % 2 === 0) {
                grid[y][x] = WALL;
            } else {
                if ((x === 1 && y === 1) || (x === 1 && y === 2) || (x === 2 && y === 1)) {
                    grid[y][x] = EMPTY;
                } else {
                    grid[y][x] = Math.random() > 0.4 ? BLOCK : EMPTY;
                }
            }
        }
    }

    // Create Pac-Man style wrap-around tunnels
    let midY = Math.floor(ROWS / 2);
    grid[midY][0] = EMPTY;
    grid[midY][COLS - 1] = EMPTY;

    spawnEnemies();
    updateUI();
}

function spawnRandomPowerup() {
    let emptySpots = [];
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (grid[y] && grid[y][x] === EMPTY && !hasBombAt(x, y)) {
                emptySpots.push({ x, y });
            }
        }
    }

    if (emptySpots.length > 0) {
        let spot = emptySpots[Math.floor(Math.random() * emptySpots.length)];
        let rand = Math.random();
        let type = 'coin';
        if (rand < 0.2) type = 'heart';
        else if (rand < 0.4) type = 'portal';
        else if (rand < 0.6) type = 'speed';

        powerups.push({ x: spot.x, y: spot.y, type: type });
    }
}

function spawnEnemies() {
    enemies = [];
    let isBossLevel = (currentLevel % 3 === 0);

    if (isBossLevel) {
        // Spawn just the Boss
        let ex, ey;
        do {
            ex = Math.floor(Math.random() * COLS);
            ey = Math.floor(Math.random() * ROWS);
        } while (grid[ey][ex] !== EMPTY || (ex < 3 && ey < 3));

        let boss = {
            x: ex, y: ey, moveTimer: 0, type: 'boss',
            maxHp: 500 + (currentLevel * 80),
            atk: 40 + (currentLevel * 10),
            speed: 600
        };
        boss.hp = boss.maxHp;
        enemies.push(boss);

        // Flash boss warning
        let warn = document.getElementById('boss-warning');
        warn.style.display = 'flex';
        setTimeout(() => { warn.style.display = 'none'; }, 3000);
        return;
    }

    let numEnemies = 3 + currentLevel;
    let types = ['grunt', 'tank', 'assassin'];

    for (let i = 0; i < numEnemies; i++) {
        let ex, ey;
        do {
            ex = Math.floor(Math.random() * COLS);
            ey = Math.floor(Math.random() * ROWS);
        } while (grid[ey][ex] !== EMPTY || (ex < 3 && ey < 3));

        let type = types[Math.floor(Math.random() * types.length)];
        let enemy = { x: ex, y: ey, moveTimer: 0, type: type };

        if (type === 'grunt') {
            enemy.maxHp = 80 + (currentLevel * 20);
            enemy.atk = 15 + (currentLevel * 5);
            enemy.speed = 800;
        } else if (type === 'tank') {
            enemy.maxHp = 150 + (currentLevel * 30);
            enemy.atk = 10 + (currentLevel * 3);
            enemy.speed = 1200;
        } else if (type === 'assassin') {
            enemy.maxHp = 40 + (currentLevel * 10);
            enemy.atk = 30 + (currentLevel * 8);
            enemy.speed = 500;
        }
        enemy.hp = enemy.maxHp;

        enemies.push(enemy);
    }
}

function nextLevel() {
    if (levelTransitioning) return; // Prevent double calls
    levelTransitioning = true;
    openShop();
}

function advanceLevel() {
    currentLevel++;
    player.score = 0;
    player.px = 40;
    player.py = 40;
    player.lastTx = 1;
    player.lastTy = 1;
    levelTransitioning = false; // Allow next level transition
    gameState = 'MAP';
    init();
}

function openShop() {
    gameState = 'SHOP';
    document.getElementById('shop-score-display').innerText = player.score;
    document.getElementById('shop-overlay').style.display = 'flex';
    refreshShopButtons();
}

function refreshShopButtons() {
    document.querySelectorAll('.shop-buy-btn').forEach(btn => {
        let cost = parseInt(btn.getAttribute('data-cost'));
        btn.disabled = player.score < cost;
    });
    document.getElementById('shop-score-display').innerText = player.score;
}

document.querySelectorAll('.shop-buy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        let item = btn.getAttribute('data-item');
        let cost = parseInt(btn.getAttribute('data-cost'));
        if (player.score < cost) return;
        player.score -= cost;
        if (item === 'maxhp') {
            player.maxHp += 25;
        } else if (item === 'lives') {
            player.lives++;
        } else if (item === 'atk') {
            player.atkBonus += 10;
        } else if (item === 'speed') {
            player.speed = Math.min(player.speed + 30, 300);
        } else if (item === 'bomb') {
            player.bombRange = (player.bombRange || 1) + 1;
        }
        refreshShopButtons();
    });
});

document.getElementById('shop-close-btn').addEventListener('click', () => {
    document.getElementById('shop-overlay').style.display = 'none';
    advanceLevel();
});

function playAttackAnim(callback) {
    if (battleState === 'ANIMATING') return;
    battleState = 'ANIMATING';
    document.getElementById('attackBtn').disabled = true;
    document.getElementById('defendBtn').disabled = true;

    setTimeout(() => {
        battleState = 'IDLE';
        document.getElementById('attackBtn').disabled = false;
        document.getElementById('defendBtn').disabled = false;
        if (callback) callback();
    }, 1000);
}

document.getElementById('restartBtn').addEventListener('click', () => {
    player = {
        px: 40, py: 40, lastTx: 1, lastTy: 1,
        alive: true, score: 0, lives: 3,
        speed: 150, maxHp: 100, atkBonus: 0, bombRange: 1
    };
    bombs = [];
    explosions = [];
    enemies = [];
    powerups = [];
    powerupTimer = 10000;
    currentLevel = 1;
    gameState = 'MAP';
    currentMinigame = 'none';
    levelTransitioning = false;
    clearTimeout(quickDrawTimeout);
    clearTimeout(quickDrawEnemyTimeout);
    clearInterval(mashTimer);
    document.getElementById('battle-overlay').style.display = 'none';
    document.getElementById('shop-overlay').style.display = 'none';
    document.getElementById('boss-warning').style.display = 'none';
    init();
    document.getElementById('restartBtn').blur();
});

function hasBombAt(x, y) {
    return bombs.some(b => b.x === x && b.y === y);
}

function hasSolidBombAt(x, y) {
    return bombs.some(b => b.solid && b.x === x && b.y === y);
}

document.addEventListener('keydown', (e) => {
    keys[e.key] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
    }

    if (e.key === ' ' && gameState === 'BATTLE' && currentMinigame === 'mash') {
        mashProgress += 5;
        if (mashProgress >= 100) mashProgress = 100;
        document.getElementById('mash-bar').style.width = mashProgress + '%';
        if (mashProgress >= 100) {
            clearInterval(mashTimer);
            currentMinigame = 'none';
            logBattle('You completely overpowered the enemy!');
            playAttackAnim(true, () => endBattle(true));
        }
        return;
    }

    // Fire bomb placement exactly once per keydown
    if (e.key === ' ' && player.alive && gameState === 'MAP') {
        let tx = Math.round(player.px / TILE_SIZE);
        let ty = Math.round(player.py / TILE_SIZE);
        if (!hasBombAt(tx, ty)) {
            bombs.push({
                x: tx,
                y: ty,
                timer: 3000,
                path: [],
                solid: false
            });
        }
    }
});

document.addEventListener('keyup', (e) => {
    keys[e.key] = false;
});

function checkCollision(px, py) {
    let margin = 6;
    let hitBox = {
        left: px + margin,
        right: px + TILE_SIZE - margin,
        top: py + margin,
        bottom: py + TILE_SIZE - margin
    };

    let minTx = Math.floor(hitBox.left / TILE_SIZE);
    let maxTx = Math.floor(hitBox.right / TILE_SIZE);
    let minTy = Math.floor(hitBox.top / TILE_SIZE);
    let maxTy = Math.floor(hitBox.bottom / TILE_SIZE);

    for (let y = minTy; y <= maxTy; y++) {
        for (let x = minTx; x <= maxTx; x++) {
            if (grid[y] && grid[y][x] !== undefined) {
                if (grid[y][x] === WALL || grid[y][x] === BLOCK || hasSolidBombAt(x, y)) {
                    return true;
                }
            } else {
                // Allow out of bounds passing only at the middle tunnel
                if (y === Math.floor(ROWS / 2)) {
                    continue;
                }
                return true; // Out of bounds everywhere else
            }
        }
    }
    return false;
}

function drawSprite(img, x, y) {
    if (img && img.complete) {
        ctx.drawImage(img, x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    }
}

function drawSpritePx(img, px, py) {
    if (img && img.complete) {
        ctx.drawImage(img, px, py, TILE_SIZE, TILE_SIZE);
    }
}

let lastTime = 0;
function gameLoop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    let dt = timestamp - lastTime;
    lastTime = timestamp;

    // Cap delta time to prevent huge jumps if tab was inactive
    if (dt > 100) dt = 16;

    if (gameState === 'MAP') {
        update(dt);
    }
    draw();

    requestAnimationFrame(gameLoop);
}

function updateUI() {
    document.getElementById('level').innerText = 'Level: ' + currentLevel + (currentLevel % 3 === 0 ? ' 💀' : '');
    document.getElementById('score').innerText = 'Score: ' + player.score;
    document.getElementById('lives').innerText = 'Lives: ' + player.lives;
}

function update(dt) {
    if (!player.alive) return;

    powerupTimer -= dt;
    if (powerupTimer <= 0) {
        if (powerups.length < 3) {
            spawnRandomPowerup();
        }
        powerupTimer = 10000;
    }

    // Continuous Movement
    let dx = 0, dy = 0;
    if (keys['ArrowUp']) dy = -1;
    if (keys['ArrowDown']) dy = 1;
    if (keys['ArrowLeft']) dx = -1;
    if (keys['ArrowRight']) dx = 1;

    if (dx !== 0 || dy !== 0) {
        let speed = player.speed; // pixels per second
        let moveAmt = speed * (dt / 1000);

        let newPx = player.px + dx * moveAmt;
        if (!checkCollision(newPx, player.py)) {
            player.px = newPx;
            // Screen wrap
            if (player.px < -TILE_SIZE / 2) {
                player.px += canvas.width;
            } else if (player.px > canvas.width - TILE_SIZE / 2) {
                player.px -= canvas.width;
            }
        }

        let newPy = player.py + dy * moveAmt;
        if (!checkCollision(player.px, newPy)) {
            player.py = newPy;
        }

        // Check if we entered a new logical tile for bomb path tracking
        let currentTx = Math.round(player.px / TILE_SIZE);
        let currentTy = Math.round(player.py / TILE_SIZE);

        if (currentTx !== player.lastTx || currentTy !== player.lastTy) {
            let stepDx = currentTx - player.lastTx;
            let stepDy = currentTy - player.lastTy;
            bombs.forEach(bomb => bomb.path.push({ dx: stepDx, dy: stepDy }));
            player.lastTx = currentTx;
            player.lastTy = currentTy;
        }
    }

    // Update Bombs solid state
    let margin = 6;
    let hitBox = {
        left: player.px + margin,
        right: player.px + TILE_SIZE - margin,
        top: player.py + margin,
        bottom: player.py + TILE_SIZE - margin
    };

    // Update Bombs
    for (let i = bombs.length - 1; i >= 0; i--) {
        let bomb = bombs[i];

        if (!bomb.solid) {
            let bxLeft = bomb.x * TILE_SIZE;
            let bxRight = bxLeft + TILE_SIZE;
            let byTop = bomb.y * TILE_SIZE;
            let byBottom = byTop + TILE_SIZE;

            // If player completely leaves the bomb tile, make it solid
            if (hitBox.right < bxLeft || hitBox.left > bxRight || hitBox.bottom < byTop || hitBox.top > byBottom) {
                bomb.solid = true;
            }
        }

        bomb.timer -= dt;
        if (bomb.timer <= 0) {
            triggerExplosion(bomb);
            bombs.splice(i, 1);
        }
    }

    // Update Explosions
    for (let i = explosions.length - 1; i >= 0; i--) {
        explosions[i].timer -= dt;
        if (explosions[i].timer <= 0) {
            explosions.splice(i, 1);
        }
    }

    // Update Enemies
    enemies.forEach((enemy) => {
        enemy.moveTimer -= dt;
        if (enemy.moveTimer <= 0 || isNaN(enemy.moveTimer)) {
            enemy.moveTimer = enemy.speed || 800; // Move based on speed
            let dirs = [
                { dx: 0, dy: -1 }, { dx: 0, dy: 1 },
                { dx: -1, dy: 0 }, { dx: 1, dy: 0 }
            ];
            // Random valid direction
            let validDirs = dirs.filter(d => {
                let nx = enemy.x + d.dx;
                let ny = enemy.y + d.dy;
                // enemy wrap
                if (ny === Math.floor(ROWS / 2)) {
                    if (nx < 0) nx += COLS;
                    if (nx >= COLS) nx -= COLS;
                }
                return grid[ny] && grid[ny][nx] === EMPTY && !hasBombAt(nx, ny);
            });
            if (validDirs.length > 0) {
                let move = validDirs[Math.floor(Math.random() * validDirs.length)];
                enemy.x += move.dx;
                enemy.y += move.dy;
                // actual variable wrap
                if (enemy.x < 0) enemy.x += COLS;
                else if (enemy.x >= COLS) enemy.x -= COLS;
            }
        }
    });

    // Check Collisions for Damage
    let ptx = Math.round(player.px / TILE_SIZE);
    let pty = Math.round(player.py / TILE_SIZE);
    let hit = false;

    explosions.forEach(exp => {
        if (ptx === exp.x && pty === exp.y) hit = true;
        // Enemy hit
        for (let i = enemies.length - 1; i >= 0; i--) {
            if (enemies[i].x === exp.x && enemies[i].y === exp.y) {
                enemies.splice(i, 1);
                player.score += 50;
                updateUI();
                if (enemies.length === 0) {
                    // Delay so the explosion animation fully finishes before transitioning
                    setTimeout(() => nextLevel(), 800);
                }
            }
        }
        // Powerup hit
        for (let i = powerups.length - 1; i >= 0; i--) {
            if (powerups[i].x === exp.x && powerups[i].y === exp.y) {
                powerups.splice(i, 1);
            }
        }
    });

    // Apply explosion damage to player
    if (hit) {
        player.lives--;
        updateUI();
        if (player.lives <= 0) {
            player.alive = false;
        } else {
            // Brief invincibility: teleport back to spawn so player can't be hit again instantly
            player.px = 40;
            player.py = 40;
            player.lastTx = 1;
            player.lastTy = 1;
        }
    }

    for (let i = powerups.length - 1; i >= 0; i--) {
        let pu = powerups[i];
        if (pu.x === ptx && pu.y === pty) {
            if (pu.type === 'heart') {
                player.lives++;
            } else if (pu.type === 'coin') {
                player.score += 500;
            } else if (pu.type === 'speed') {
                player.speed = 225; // Boost speed!
            } else if (pu.type === 'portal') {
                let emptySpots = [];
                for (let y = 0; y < ROWS; y++) {
                    for (let x = 0; x < COLS; x++) {
                        if (grid[y] && grid[y][x] === EMPTY && !hasBombAt(x, y)) {
                            let safe = true;
                            if (x === ptx && y === pty) safe = false;
                            enemies.forEach(e => {
                                if (e.x === x && e.y === y) safe = false;
                            });
                            if (safe) emptySpots.push({ x, y });
                        }
                    }
                }
                if (emptySpots.length > 0) {
                    let spot = emptySpots[Math.floor(Math.random() * emptySpots.length)];
                    player.px = spot.x * TILE_SIZE;
                    player.py = spot.y * TILE_SIZE;
                    player.lastTx = spot.x;
                    player.lastTy = spot.y;
                }
            }
            powerups.splice(i, 1);
            updateUI();
        }
    }

    // Enemy touches player
    let hitMargin = 5;
    let pLeft = player.px + hitMargin;
    let pRight = player.px + TILE_SIZE - hitMargin;
    let pTop = player.py + hitMargin;
    let pBottom = player.py + TILE_SIZE - hitMargin;

    enemies.forEach(enemy => {
        let eLeft = enemy.x * TILE_SIZE + hitMargin;
        let eRight = enemy.x * TILE_SIZE + TILE_SIZE - hitMargin;
        let eTop = enemy.y * TILE_SIZE + hitMargin;
        let eBottom = enemy.y * TILE_SIZE + TILE_SIZE - hitMargin;

        if (pRight > eLeft && pLeft < eRight && pBottom > eTop && pTop < eBottom) {
            startRoulette(enemy);
        }
    });
}

// --- MINIGAME ROULETTE ---

const MINIGAMES = ['CLASSIC RPG', 'QUICK-DRAW!', 'ROCK PAPER SCISSORS', 'BUTTON MASHER'];

function hideAllActionMenus() {
    document.getElementById('actions-rpg').style.display = 'none';
    document.getElementById('actions-rps').style.display = 'none';
    document.getElementById('actions-quickdraw').style.display = 'none';
    document.getElementById('actions-mash').style.display = 'none';
}

function startRoulette(enemy) {
    gameState = 'BATTLE';
    battleState = 'ANIMATING';
    activeEnemy = enemy;
    battleData.playerHp = player.maxHp;
    battleData.enemyHp = enemy.hp;
    battleData.playerDefending = false;
    currentMinigame = 'none';

    // Set up sprites
    document.getElementById('battle-player-sprite').src = assets.player.src;
    let eSprite = document.getElementById('battle-enemy-sprite');
    if (enemy.type === 'boss') {
        eSprite.src = assets.boss ? assets.boss.src : assets.enemy.src;
        eSprite.style.filter = 'none';
        eSprite.style.transform = 'scaleX(1) scale(1.4)';
    } else {
        eSprite.src = assets.enemy.src;
        eSprite.style.transform = '';
        if (enemy.type === 'tank') eSprite.style.filter = 'hue-rotate(180deg) saturate(0.5)';
        else if (enemy.type === 'assassin') eSprite.style.filter = 'hue-rotate(280deg)';
        else eSprite.style.filter = 'none';
    }

    hideAllActionMenus();
    document.getElementById('battle-overlay').style.display = 'flex';
    document.getElementById('battle-log').innerHTML = '⚔️ Battle Roulette! Spinning...<br>';

    let chosen = MINIGAMES[Math.floor(Math.random() * MINIGAMES.length)];
    let spinCount = 0;
    let spinTotal = 20;
    let rouletteEl = document.getElementById('roulette-text');
    let rouletteOverlay = document.getElementById('roulette-overlay');
    rouletteOverlay.style.display = 'flex';

    function spin() {
        let preview = MINIGAMES[spinCount % MINIGAMES.length];
        rouletteEl.textContent = preview;
        spinCount++;
        let delay = spinCount < spinTotal * 0.6 ? 80 : 80 + (spinCount - spinTotal * 0.6) * 30;
        if (spinCount < spinTotal) {
            setTimeout(spin, delay);
        } else {
            rouletteEl.textContent = chosen;
            setTimeout(() => {
                rouletteOverlay.style.display = 'none';
                updateBattleUI();
                initMinigame(chosen, enemy);
            }, 900);
        }
    }
    spin();
}

function initMinigame(name, enemy) {
    let enemyName = enemy.type === 'tank' ? 'Tank' : enemy.type === 'assassin' ? 'Assassin' : enemy.type === 'boss' ? '💀 BOSS' : 'Grunt';
    // Boss always gets Classic RPG (no running!)
    if (enemy.type === 'boss') name = 'CLASSIC RPG';
    if (name === 'CLASSIC RPG') {
        currentMinigame = 'rpg';
        document.getElementById('actions-rpg').style.display = 'flex';
        document.getElementById('battle-log').innerHTML = `A ${enemyName} challenges you to battle!<br>Rolling for initiative...<br>`;
        setTimeout(() => {
            let pRoll = Math.floor(Math.random() * 20) + 1;
            let eRoll = Math.floor(Math.random() * 20) + 1;
            logBattle(`You rolled: ${pRoll} 🎲 | Enemy rolled: ${eRoll} 🎲`);
            setTimeout(() => {
                if (eRoll > pRoll) { logBattle('Enemy won initiative! Enemy attacks first!'); enemyTurn(); }
                else { logBattle('You won initiative! Your turn!'); battleState = 'IDLE'; }
            }, 1200);
        }, 800);
    } else if (name === 'ROCK PAPER SCISSORS') {
        currentMinigame = 'rps';
        battleState = 'IDLE';
        document.getElementById('actions-rps').style.display = 'flex';
        document.getElementById('battle-log').innerHTML = `${enemyName} wants to play Rock Paper Scissors!<br>Choose your move:<br>`;
    } else if (name === 'QUICK-DRAW!') {
        currentMinigame = 'quickdraw';
        battleState = 'ANIMATING';
        document.getElementById('actions-quickdraw').style.display = 'flex';
        document.getElementById('btn-draw').textContent = 'WAIT...';
        document.getElementById('btn-draw').style.backgroundColor = '#555';
        document.getElementById('battle-log').innerHTML = `${enemyName} faces off with you!<br>Wait for DRAW! then click fast!<br>`;
        let delay = 2000 + Math.random() * 3000;
        quickDrawStart = null;
        quickDrawTimeout = setTimeout(() => {
            document.getElementById('btn-draw').textContent = '⚡ DRAW! ⚡';
            document.getElementById('btn-draw').style.backgroundColor = '#e94560';
            quickDrawStart = Date.now();
            battleState = 'IDLE';
            // Enemy also reacts after random delay
            quickDrawEnemyTimeout = setTimeout(() => {
                if (battleState === 'IDLE' && currentMinigame === 'quickdraw') {
                    currentMinigame = 'none';
                    battleState = 'ANIMATING';
                    logBattle('Enemy drew first! You took damage!');
                    let dmg = Math.floor(activeEnemy.atk * 1.5);
                    battleData.playerHp -= dmg;
                    if (battleData.playerHp <= 0) { battleData.playerHp = 0; updateBattleUI(); endBattle(false); }
                    else { updateBattleUI(); setTimeout(() => endBattle(true), 1500); } // survive but lose
                }
            }, 600 + Math.random() * 500);
        }, delay);
    } else if (name === 'BUTTON MASHER') {
        currentMinigame = 'mash';
        battleState = 'IDLE';
        mashProgress = 50;
        document.getElementById('mash-bar').style.width = '50%';
        document.getElementById('actions-mash').style.display = 'flex';
        document.getElementById('battle-log').innerHTML = `${enemyName} challenges you to a power struggle!<br>Mash SPACEBAR! Fill the bar!<br>`;
        // Enemy auto-presses mash bar downward
        mashTimer = setInterval(() => {
            if (currentMinigame !== 'mash') { clearInterval(mashTimer); return; }
            mashProgress -= 2;
            if (mashProgress <= 0) {
                mashProgress = 0;
                document.getElementById('mash-bar').style.width = '0%';
                clearInterval(mashTimer);
                currentMinigame = 'none';
                logBattle('The enemy overpowered you!');
                endBattle(false);
            } else {
                document.getElementById('mash-bar').style.width = mashProgress + '%';
            }
        }, 150);
    }
}

// --- RPG BATTLE SYSTEM ---

function startBattle(enemy) {
    gameState = 'BATTLE';
    battleState = 'ANIMATING';
    activeEnemy = enemy;
    battleData.playerHp = 100;
    battleData.enemyHp = enemy.hp;
    battleData.playerDefending = false;

    document.getElementById('battle-player-sprite').src = assets.player.src;
    let eSprite = document.getElementById('battle-enemy-sprite');
    eSprite.src = assets.enemy.src;

    if (enemy.type === 'tank') {
        eSprite.style.filter = 'hue-rotate(180deg) saturate(0.5)';
        document.getElementById('battle-log').innerHTML = 'A bulky Tank ambushed you!<br>Rolling for initiative...<br>';
    } else if (enemy.type === 'assassin') {
        eSprite.style.filter = 'hue-rotate(280deg)';
        document.getElementById('battle-log').innerHTML = 'A swift Assassin ambushed you!<br>Rolling for initiative...<br>';
    } else {
        eSprite.style.filter = 'none';
        document.getElementById('battle-log').innerHTML = 'A Grunt ambushed you!<br>Rolling for initiative...<br>';
    }

    document.getElementById('battle-overlay').style.display = 'flex';
    updateBattleUI();

    setTimeout(() => {
        let pRoll = Math.floor(Math.random() * 20) + 1;
        let eRoll = Math.floor(Math.random() * 20) + 1;
        logBattle(`You rolled: ${pRoll} | Enemy rolled: ${eRoll}`);

        setTimeout(() => {
            if (eRoll > pRoll) {
                logBattle('Enemy won initiative! Enemy attacks first!');
                enemyTurn();
            } else {
                logBattle('You won initiative! Your turn!');
                battleState = 'IDLE';
            }
        }, 1200);
    }, 1000);
}

function updateBattleUI() {
    let pAtk = 15 + Math.floor(player.score / 50) + player.atkBonus;
    let pDef = 5 + Math.floor(player.score / 100);

    document.getElementById('battle-player-hp').innerText = `HP: ${battleData.playerHp}/${player.maxHp}`;
    document.getElementById('battle-player-atk').innerText = `ATK: ${pAtk}`;
    document.getElementById('battle-player-def').innerText = `DEF: ${pDef}`;

    document.getElementById('battle-enemy-hp').innerText = `HP: ${battleData.enemyHp}/${activeEnemy.maxHp}`;
    document.getElementById('battle-enemy-atk').innerText = `ATK: ${activeEnemy.atk}`;
}

function logBattle(text) {
    let log = document.getElementById('battle-log');
    log.innerHTML += text + '<br>';
    log.scrollTop = log.scrollHeight;
}

function playAttackAnim(isPlayer, callback) {
    battleState = 'ANIMATING';
    let pSprite = document.getElementById('battle-player-sprite');
    let eSprite = document.getElementById('battle-enemy-sprite');
    let slash = document.getElementById('slash-effect');

    if (isPlayer) {
        pSprite.classList.add('dash-right');
        setTimeout(() => {
            slash.className = 'slash-enemy';
            slash.style.display = 'block';
            pSprite.classList.remove('dash-right');
            setTimeout(() => {
                slash.style.display = 'none';
                callback();
            }, 150);
        }, 200);
    } else {
        eSprite.classList.add('dash-left');
        setTimeout(() => {
            slash.className = 'slash-player';
            slash.style.display = 'block';
            eSprite.classList.remove('dash-left');
            setTimeout(() => {
                slash.style.display = 'none';
                callback();
            }, 150);
        }, 200);
    }
}

function endBattle(won) {
    setTimeout(() => {
        document.getElementById('battle-overlay').style.display = 'none';

        if (won) {
            let scoreGain = activeEnemy.type === 'boss' ? 3000 + (currentLevel * 500) : 150;
            player.score += scoreGain;
            let idx = enemies.indexOf(activeEnemy);
            if (idx > -1) enemies.splice(idx, 1);
            activeEnemy = null;

            if (enemies.length === 0) {
                // Open shop — don't set gameState to MAP first to avoid stale frame
                updateUI();
                nextLevel();
            } else {
                gameState = 'MAP';
                updateUI();
            }
        } else {
            player.lives--;
            updateUI();
            if (player.lives <= 0) {
                player.alive = false;
                alert('Game Over! Score: ' + player.score);
            } else {
                player.px = 40;
                player.py = 40;
                player.lastTx = 1;
                player.lastTy = 1;
                spawnEnemies();
            }
        }
        activeEnemy = null;
    }, 1500);
}

function enemyTurn() {
    if (battleData.enemyHp <= 0) return;

    playAttackAnim(false, () => {
        let pDef = 5 + Math.floor(player.score / 100);
        let baseDmg = activeEnemy.atk;
        let dmg = Math.max(1, baseDmg - Math.floor(pDef / 2));
        if (battleData.playerDefending) dmg = Math.floor(dmg / 2);

        battleData.playerHp -= dmg;
        logBattle(`Enemy attacks for ${dmg} damage!`);

        if (battleData.playerHp <= 0) {
            battleData.playerHp = 0;
            updateBattleUI();
            logBattle('<span style="color:#d81b60">You were defeated...</span>');
            endBattle(false);
        } else {
            updateBattleUI();
            battleState = 'IDLE';
        }
    });
}

document.getElementById('btn-attack').addEventListener('click', () => {
    if (gameState !== 'BATTLE' || battleState !== 'IDLE' || battleData.playerHp <= 0 || battleData.enemyHp <= 0) return;

    battleData.playerDefending = false;
    let pAtk = 15 + Math.floor(player.score / 50) + player.atkBonus;
    let dmg = Math.floor(pAtk * (0.8 + Math.random() * 0.4)); // +/- 20%

    playAttackAnim(true, () => {
        battleData.enemyHp -= dmg;
        activeEnemy.hp = battleData.enemyHp;
        logBattle(`You attack for <span style="color:#ffb300">${dmg}</span> damage!`);

        if (battleData.enemyHp <= 0) {
            battleData.enemyHp = 0;
            updateBattleUI();
            logBattle('Enemy destroyed! You win!');
            endBattle(true);
        } else {
            updateBattleUI();
            setTimeout(enemyTurn, 600);
        }
    });
});

document.getElementById('btn-defend').addEventListener('click', () => {
    if (gameState !== 'BATTLE' || battleState !== 'IDLE' || battleData.playerHp <= 0 || battleData.enemyHp <= 0) return;

    battleData.playerDefending = true;
    battleState = 'ANIMATING';
    logBattle('You take a defensive stance.');
    setTimeout(enemyTurn, 600);
});

document.getElementById('btn-run').addEventListener('click', () => {
    if (gameState !== 'BATTLE' || battleState !== 'IDLE' || battleData.playerHp <= 0 || battleData.enemyHp <= 0) return;
    if (activeEnemy && activeEnemy.type === 'boss') {
        logBattle('<span style="color:#ff1744">You cannot flee from the BOSS!</span>');
        return;
    }

    battleState = 'ANIMATING';
    if (Math.random() > 0.4) { // 60% chance to escape
        logBattle('You escaped successfully!');
        setTimeout(() => {
            document.getElementById('battle-overlay').style.display = 'none';
            gameState = 'MAP';
            // Push player back slightly to avoid instant re-trigger
            player.px = 40;
            player.py = 40;
            player.lastTx = 1;
            player.lastTy = 1;
        }, 1000);
    } else {
        logBattle('Failed to escape!');
        setTimeout(enemyTurn, 600);
    }
});

// --- RPS LISTENER ---
function rpsResult(playerChoice) {
    if (currentMinigame !== 'rps' || battleState !== 'IDLE') return;
    battleState = 'ANIMATING';
    currentMinigame = 'none';
    const choices = ['rock', 'paper', 'scissors'];
    let enemyChoice = choices[Math.floor(Math.random() * 3)];
    const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
    logBattle(`You chose ${playerChoice} | Enemy chose ${enemyChoice}`);
    setTimeout(() => {
        if (beats[playerChoice] === enemyChoice) {
            logBattle('<span style="color:#ffb300">You win! Enemy is defeated!</span>');
            playAttackAnim(true, () => endBattle(true));
        } else if (beats[enemyChoice] === playerChoice) {
            let dmg = Math.floor(activeEnemy.atk * 2);
            battleData.playerHp -= dmg;
            logBattle(`<span style="color:#d81b60">You lose! -${dmg} HP!</span>`);
            if (battleData.playerHp <= 0) { battleData.playerHp = 0; updateBattleUI(); endBattle(false); }
            else { updateBattleUI(); setTimeout(() => { document.getElementById('actions-rps').style.display = 'flex'; currentMinigame = 'rps'; battleState = 'IDLE'; logBattle('Play again!'); }, 1000); }
        } else {
            logBattle("It's a tie! Play again!");
            document.getElementById('actions-rps').style.display = 'flex';
            currentMinigame = 'rps';
            battleState = 'IDLE';
        }
    }, 700);
}
document.getElementById('btn-rock').addEventListener('click', () => rpsResult('rock'));
document.getElementById('btn-paper').addEventListener('click', () => rpsResult('paper'));
document.getElementById('btn-scissors').addEventListener('click', () => rpsResult('scissors'));

// --- QUICK DRAW LISTENER ---
document.getElementById('btn-draw').addEventListener('click', () => {
    if (currentMinigame !== 'quickdraw' || battleState !== 'IDLE') return;
    clearTimeout(quickDrawEnemyTimeout);
    currentMinigame = 'none';
    battleState = 'ANIMATING';
    let reactionTime = Date.now() - quickDrawStart;
    logBattle(`You drew in ${reactionTime}ms! Lightning fast!`);
    playAttackAnim(true, () => endBattle(true));
});

function triggerExplosion(bomb) {
    explosions.push({ x: bomb.x, y: bomb.y, timer: 500 });

    // Classic Bomberman Cross Blast
    let blastRadius = player.bombRange || 1;
    let dirs = [{ dx: 0, dy: -1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 }];
    for (let d of dirs) {
        for (let i = 1; i <= blastRadius; i++) {
            let cx = bomb.x + d.dx * i;
            let cy = bomb.y + d.dy * i;
            if (!grid[cy] || grid[cy][cx] === undefined || grid[cy][cx] === WALL) break;

            if (grid[cy][cx] === BLOCK) {
                grid[cy][cx] = EMPTY;
                explosions.push({ x: cx, y: cy, timer: 500 });
                player.score += 10;
                updateUI();
                break;
            }
            explosions.push({ x: cx, y: cy, timer: 500 });
        }
    }

    // Normal Path
    let cx = bomb.x, cy = bomb.y;
    let normalPathLen = Math.max(0, bomb.path.length - 1);
    for (let i = 0; i < normalPathLen; i++) {
        let step = bomb.path[i];
        cx += step.dx;
        cy += step.dy;

        // Tunnel Wrap Logic
        if (cy === Math.floor(ROWS / 2)) {
            if (cx < 0) cx += COLS;
            else if (cx >= COLS) cx -= COLS;
        }

        if (!grid[cy] || grid[cy][cx] === undefined || grid[cy][cx] === WALL) break;

        if (grid[cy][cx] === BLOCK) {
            grid[cy][cx] = EMPTY;
            explosions.push({ x: cx, y: cy, timer: 500 });
            player.score += 10;
            updateUI();
            break;
        }
        explosions.push({ x: cx, y: cy, timer: 500 });
    }

    // Inverse Path
    let ix = bomb.x, iy = bomb.y;
    let inversePathLen = Math.max(0, bomb.path.length - 1);
    for (let i = 0; i < inversePathLen; i++) {
        let step = bomb.path[i];
        ix -= step.dx;
        iy -= step.dy;

        // Tunnel Wrap Logic
        if (iy === Math.floor(ROWS / 2)) {
            if (ix < 0) ix += COLS;
            else if (ix >= COLS) ix -= COLS;
        }

        if (!grid[iy] || grid[iy][ix] === undefined || grid[iy][ix] === WALL) break;

        if (grid[iy][ix] === BLOCK) {
            grid[iy][ix] = EMPTY;
            explosions.push({ x: ix, y: iy, timer: 500 });
            player.score += 10;
            updateUI();
            break;
        }
        explosions.push({ x: ix, y: iy, timer: 500 });
    }
}

function draw() {
    // Don't render canvas during shop - prevents frozen last-frame showing through
    if (gameState === 'SHOP') return;

    // Fill background with a base green so transparent gaps are hidden
    ctx.fillStyle = '#1e3f16';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw Grass on all tiles first with a slight overlap to remove seams
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (assets.grass && assets.grass.complete) {
                ctx.drawImage(assets.grass, x * TILE_SIZE - 2, y * TILE_SIZE - 2, TILE_SIZE + 4, TILE_SIZE + 4);
            }
        }
    }

    // Draw Powerups
    powerups.forEach(pu => {
        let img = assets[pu.type];
        let bob = Math.sin(Date.now() / 150) * 3;
        if (img && img.complete) {
            ctx.drawImage(img, pu.x * TILE_SIZE + 4, pu.y * TILE_SIZE + 4 + bob, TILE_SIZE - 8, TILE_SIZE - 8);
        }
    });

    // Draw Grid objects (Walls and Blocks)
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (grid[y][x] === WALL) {
                drawSprite(assets.wall, x, y);
            } else if (grid[y][x] === BLOCK) {
                drawSprite(assets.block, x, y);
            }
        }
    }

    // Draw Bombs
    bombs.forEach(bomb => {
        let scale = 1 + Math.sin(bomb.timer / 100) * 0.1;
        ctx.save();
        ctx.translate(bomb.x * TILE_SIZE + TILE_SIZE / 2, bomb.y * TILE_SIZE + TILE_SIZE / 2);
        ctx.scale(scale, scale);
        if (assets.bomb.complete) {
            ctx.drawImage(assets.bomb, -TILE_SIZE / 2, -TILE_SIZE / 2, TILE_SIZE, TILE_SIZE);
        }
        ctx.restore();
    });

    // Draw Explosions
    explosions.forEach(exp => drawSprite(assets.explosion, exp.x, exp.y));

    // Draw Enemies
    enemies.forEach(enemy => {
        ctx.save();
        if (enemy.type === 'boss') {
            // Draw boss bigger (2x) centered on tile
            if (assets.boss && assets.boss.complete) {
                ctx.drawImage(assets.boss, enemy.x * TILE_SIZE - TILE_SIZE / 2, enemy.y * TILE_SIZE - TILE_SIZE / 2, TILE_SIZE * 2, TILE_SIZE * 2);
            }
        } else if (assets.enemy && assets.enemy.complete) {
            if (enemy.type === 'tank') ctx.filter = 'hue-rotate(180deg) saturate(0.5)';
            else if (enemy.type === 'assassin') ctx.filter = 'hue-rotate(280deg)';
            drawSprite(assets.enemy, enemy.x, enemy.y);
        }
        ctx.restore();
    });

    // Draw Player
    if (player.alive) {
        drawSpritePx(assets.player, player.px, player.py);
    } else {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#FFF';
        ctx.font = '30px "Press Start 2P"';
        ctx.textAlign = 'center';
        ctx.fillText('GAME OVER', canvas.width / 2, canvas.height / 2);
    }
}

// Start game
init();
requestAnimationFrame(gameLoop);
