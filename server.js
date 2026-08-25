"use strict";

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

/* =========================================================
   SERVER
========================================================= */

const app = express();

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

/* =========================================================
   CONFIG
========================================================= */

const PORT = process.env.PORT || 3000;

/*
   Максимум игроков на одной карте.
*/
const MAX_PLAYERS = 15;

/*
   Карта.
*/
const MAP_WIDTH = 3000;
const MAP_HEIGHT = 3000;

/*
   Размер клетки краски.
*/
const CELL_SIZE = 20;

const COLS = Math.ceil(
    MAP_WIDTH / CELL_SIZE
);

const ROWS = Math.ceil(
    MAP_HEIGHT / CELL_SIZE
);

/*
   Игрок.
*/
const PLAYER_SIZE = 24;

const PLAYER_SPEED = 400;

/*
   Здоровье.
*/
const MAX_HP = 1000;

/*
   Восстановление здоровья.
*/
const HEALTH_REGEN_PER_SECOND = 20;

/*
   Урон от нахождения
   на чужой краске.
*/
const PAINT_DAMAGE_PER_SECOND = 12;

/*
   Выстрел.
*/
const SHOT_DAMAGE = 40;

const SHOT_COOLDOWN = 0.15;

/*
   Дальность выстрела.
*/
const BULLET_RANGE = 400;

/*
   Скорость выстрела.
*/
const BULLET_SPEED = 400;

/*
   Радиус зоны выстрела.

   35 = уже
   50 = средний
   75 = широкий
*/
const BULLET_RADIUS = 20;

/*
   Время жизни пули.
*/
const BULLET_LIFE = 0.9;

/*
   Радиус обычной покраски
   при движении.
*/
const PAINT_RADIUS = 42;

/*
   Время респавна.
*/
const RESPAWN_TIME = 3;

/*
   Частота обновления сервера.
*/
const TICK_RATE = 30;

const TICK_TIME =
    1000 / TICK_RATE;

/*
   Отправка состояния клиентам.
*/
const STATE_RATE = 20;

const STATE_TIME =
    1000 / STATE_RATE;

/* =========================================================
   COLORS
========================================================= */

const PLAYER_COLORS = [
    "#2d8cff",
    "#ff3b30",
    "#34c759",
    "#ffcc00",
    "#af52de",
    "#ff9500",
    "#00c7be",
    "#ff2d55",
    "#5856d6",
    "#64d2ff",
    "#30d158",
    "#bf5af2",
    "#ff9f0a",
    "#5e5ce6",
    "#ff375f"
];

/* =========================================================
   STATIC FILES
========================================================= */

/*
   index.html находится
   рядом с server.js.
*/

app.use(
    express.static(
        path.join(__dirname)
    )
);

/*
   Если пользователь открывает /,
   отдаём index.html.
*/

app.get(
    "/",
    (req, res) => {

        res.sendFile(
            path.join(
                __dirname,
                "index.html"
            )
        );

    }
);

/* =========================================================
   PAINT MAP
========================================================= */

/*
   Каждая клетка содержит:

   null
   или
   ID игрока.
*/

let paintGrid = [];

function createPaintGrid() {

    paintGrid = [];

    for (
        let y = 0;
        y < ROWS;
        y++
    ) {

        const row =
            new Array(COLS);

        row.fill(null);

        paintGrid.push(
            row
        );

    }

}

createPaintGrid();

/* =========================================================
   PLAYERS
========================================================= */

const players = new Map();

/* =========================================================
   BULLETS
========================================================= */

const bullets = [];

/* =========================================================
   TIME
========================================================= */

let lastUpdate =
    Date.now();

/* =========================================================
   HELPERS
========================================================= */

function clamp(
    value,
    min,
    max
) {

    return Math.max(
        min,
        Math.min(
            max,
            value
        )
    );

}

function distance(
    x1,
    y1,
    x2,
    y2
) {

    const dx =
        x2 - x1;

    const dy =
        y2 - y1;

    return Math.sqrt(
        dx * dx +
        dy * dy
    );

}

function normalize(
    x,
    y
) {

    const length =
        Math.sqrt(
            x * x +
            y * y
        );

    if (
        length <= 0.0001
    ) {

        return {
            x: 0,
            y: 0
        };

    }

    return {

        x:
            x / length,

        y:
            y / length

    };

}

function worldToCell(
    x,
    y
) {

    return {

        x:
            Math.floor(
                x /
                CELL_SIZE
            ),

        y:
            Math.floor(
                y /
                CELL_SIZE
            )

    };

}

function validCell(
    x,
    y
) {

    return (

        x >= 0 &&
        x < COLS &&
        y >= 0 &&
        y < ROWS

    );

}

/* =========================================================
   RANDOM SPAWN
========================================================= */

function getRandomSpawn() {

    const margin = 150;

    return {

        x:
            margin +
            Math.random() *
            (
                MAP_WIDTH -
                margin * 2
            ),

        y:
            margin +
            Math.random() *
            (
                MAP_HEIGHT -
                margin * 2
            )

    };

}

/* =========================================================
   PLAYER OBJECT
========================================================= */

function createPlayer(
    socketId,
    name,
    color
) {

    const spawn =
        getRandomSpawn();

    return {

        id:
            socketId,

        name:
            name ||
            "Player",

        color:
            color ||
            getUnusedColor(),

        x:
            spawn.x,

        y:
            spawn.y,

        vx: 0,
        vy: 0,

        aimX: 1,
        aimY: 0,

        /*
           Input от клиента.
        */

        inputX: 0,
        inputY: 0,

        shooting: false,

        /*
           HP.
        */

        hp:
            MAX_HP,

        maxHp:
            MAX_HP,

        alive: true,

        respawnTimer: 0,

        /*
           Последний выстрел.
        */

        lastShot: 0,

        /*
           Защита от мгновенного
           повторного респавна.
        */

        spawnProtection: 1.0,

        /*
           Статистика.
        */

        kills: 0,

        deaths: 0

    };

}

/* =========================================================
   UNUSED COLOR
========================================================= */

function getUnusedColor() {

    const used =
        new Set();

    for (
        const player
        of players.values()
    ) {

        used.add(
            player.color
        );

    }

    for (
        const color
        of PLAYER_COLORS
    ) {

        if (
            !used.has(
                color
            )
        ) {

            return color;

        }

    }

    return PLAYER_COLORS[
        Math.floor(
            Math.random() *
            PLAYER_COLORS.length
        )
    ];

}

/* =========================================================
   PAINT CIRCLE
========================================================= */

function paintCircle(
    x,
    y,
    radius,
    playerId
) {

    const center =
        worldToCell(
            x,
            y
        );

    const cellRadius =
        Math.ceil(
            radius /
            CELL_SIZE
        );

    for (
        let gy =
            center.y -
            cellRadius;

        gy <=
            center.y +
            cellRadius;

        gy++
    ) {

        if (
            gy < 0 ||
            gy >= ROWS
        ) {

            continue;

        }

        for (
            let gx =
                center.x -
                cellRadius;

            gx <=
                center.x +
                cellRadius;

            gx++
        ) {

            if (
                gx < 0 ||
                gx >= COLS
            ) {

                continue;

            }

            const cellCenterX =
                gx *
                CELL_SIZE +
                CELL_SIZE / 2;

            const cellCenterY =
                gy *
                CELL_SIZE +
                CELL_SIZE / 2;

            const dx =
                cellCenterX -
                x;

            const dy =
                cellCenterY -
                y;

            if (
                dx * dx +
                dy * dy <=
                radius * radius
            ) {

                paintGrid[gy][gx] =
                    playerId;

            }

        }

    }

}

/* =========================================================
   STARTING PAINT
========================================================= */

function createPlayerStartingArea(
    player
) {

    paintCircle(

        player.x,

        player.y,

        120,

        player.id

    );

}

/* =========================================================
   TERRITORY
========================================================= */

function calculateTerritory(
    playerId
) {

    let count = 0;

    const total =
        COLS *
        ROWS;

    for (
        let y = 0;
        y < ROWS;
        y++
    ) {

        for (
            let x = 0;
            x < COLS;
            x++
        ) {

            if (
                paintGrid[y][x] ===
                playerId
            ) {

                count++;

            }

        }

    }

    return (
        count /
        total *
        100
    );

}

/* =========================================================
   SNAPSHOT
========================================================= */

function getPlayersSnapshot() {

    const result = [];

    for (
        const player
        of players.values()
    ) {

        result.push({

            id:
                player.id,

            name:
                player.name,

            color:
                player.color,

            x:
                player.x,

            y:
                player.y,

            aimX:
                player.aimX,

            aimY:
                player.aimY,

            hp:
                Math.round(
                    player.hp
                ),

            maxHp:
                player.maxHp,

            alive:
                player.alive,

            territory:
                calculateTerritory(
                    player.id
                ),

            kills:
                player.kills,

            deaths:
                player.deaths

        });

    }

    return result;

}

/* =========================================================
   BULLET SNAPSHOT
========================================================= */

function getBulletsSnapshot() {

    return bullets.map(
        bullet => ({

            id:
                bullet.id,

            ownerId:
                bullet.ownerId,

            x:
                bullet.x,

            y:
                bullet.y,

            vx:
                bullet.vx,

            vy:
                bullet.vy,

            life:
                bullet.life,

            distance:
                bullet.distance,

            radius:
                bullet.radius,

            color:
                bullet.color

        })
    );

}

/* =========================================================
   BROADCAST STATE
========================================================= */

function broadcastState() {

    const state = {

        players:
            getPlayersSnapshot(),

        bullets:
            getBulletsSnapshot(),

        paintGrid:
            paintGrid

    };

    io.emit(
        "gameState",
        state
    );

}

/* =========================================================
   DAMAGE PLAYER
========================================================= */

function damagePlayer(
    target,
    damage,
    attackerId
) {

    if (
        !target ||
        !target.alive
    ) {

        return;

    }

    /*
       Небольшая защита
       после респавна.
    */

    if (
        target.spawnProtection >
        0
    ) {

        return;

    }

    target.hp -=
        damage;

    if (
        target.hp <= 0
    ) {

        target.hp = 0;

        killPlayer(
            target,
            attackerId
        );

    }

}

/* =========================================================
   KILL PLAYER
========================================================= */

function killPlayer(
    target,
    attackerId = null
) {

    if (
        !target.alive
    ) {

        return;

    }

    target.alive =
        false;

    target.hp = 0;

    target.vx = 0;
    target.vy = 0;

    target.shooting =
        false;

    target.respawnTimer =
        RESPAWN_TIME;

    target.deaths++;

    /*
       Если убийца существует
       и это другой игрок.
    */

    if (
        attackerId &&
        attackerId !==
        target.id
    ) {

        const attacker =
            players.get(
                attackerId
            );

        if (attacker) {

            attacker.kills++;

        }

    }

    io.emit(
        "playerDied",
        {

            id:
                target.id,

            attackerId:
                attackerId

        }
    );

}

/* =========================================================
   RESPAWN
========================================================= */

function respawnPlayer(
    player
) {

    const spawn =
        getRandomSpawn();

    player.x =
        spawn.x;

    player.y =
        spawn.y;

    player.vx = 0;
    player.vy = 0;

    player.aimX = 1;
    player.aimY = 0;

    player.hp =
        MAX_HP;

    player.alive =
        true;

    player.respawnTimer =
        0;

    /*
       Короткая защита
       после появления.
    */

    player.spawnProtection =
        1.0;

    createPlayerStartingArea(
        player
    );

    io.emit(
        "playerRespawn",
        {

            id:
                player.id,

            x:
                player.x,

            y:
                player.y,

            hp:
                player.hp,

            maxHp:
                player.maxHp,

            alive:
                true

        }
    );

}

/* =========================================================
   SHOOT
========================================================= */

function createBullet(
    player
) {

    if (
        !player ||
        !player.alive
    ) {

        return;

    }

    const now =
        Date.now();

    /*
       Переводим миллисекунды
       в секунды.
    */

    const currentTime =
        now / 1000;

    if (
        currentTime -
        player.lastShot <
        SHOT_COOLDOWN
    ) {

        return;

    }

    player.lastShot =
        currentTime;

    const direction =
        normalize(

            player.aimX,

            player.aimY

        );

    /*
       Если направление
       не задано — не стреляем.
    */

    if (
        direction.x === 0 &&
        direction.y === 0
    ) {

        return;

    }

    const bullet = {

        id:
            "bullet_" +
            Math.random()
                .toString(36)
                .slice(2),

        ownerId:
            player.id,

        x:
            player.x +
            direction.x *
            (
                PLAYER_SIZE +
                8
            ),

        y:
            player.y +
            direction.y *
            (
                PLAYER_SIZE +
                8
            ),

        vx:
            direction.x *
            BULLET_SPEED,

        vy:
            direction.y *
            BULLET_SPEED,

        life:
            BULLET_LIFE,

        distance: 0,

        radius:
            BULLET_RADIUS,

        color:
            player.color

    };

    bullets.push(
        bullet
    );

}

/* =========================================================
   BULLET UPDATE
========================================================= */

function updateBullets(
    dt
) {

    for (
        let i =
            bullets.length - 1;

        i >= 0;

        i--
    ) {

        const bullet =
            bullets[i];

        const oldX =
            bullet.x;

        const oldY =
            bullet.y;

        bullet.x +=
            bullet.vx *
            dt;

        bullet.y +=
            bullet.vy *
            dt;

        const moveDistance =
            distance(

                oldX,

                oldY,

                bullet.x,

                bullet.y

            );

        bullet.distance +=
            moveDistance;

        bullet.life -=
            dt;

        /*
           Каждая пуля
           закрашивает область.
        */

        paintCircle(

            bullet.x,

            bullet.y,

            bullet.radius,

            bullet.ownerId

        );

        /*
           Проверяем попадания.
        */

        for (
            const target
            of players.values()
        ) {

            if (
                !target.alive
            ) {

                continue;

            }

            if (
                target.id ===
                bullet.ownerId
            ) {

                continue;

            }

            const hitDistance =
                distance(

                    bullet.x,

                    bullet.y,

                    target.x,

                    target.y

                );

            if (
                hitDistance <=
                bullet.radius +
                PLAYER_SIZE /
                2
            ) {

                damagePlayer(

                    target,

                    SHOT_DAMAGE,

                    bullet.ownerId

                );

                /*
                   Один выстрел
                   может нанести
                   урон только один раз
                   каждому прохождению.
                */

                bullet.life = 0;

                break;

            }

        }

        /*
           Максимальная дальность.
        */

        if (
            bullet.distance >=
            BULLET_RANGE
        ) {

            bullet.life = 0;

        }

        /*
           Границы карты.
        */

        if (
            bullet.x < 0 ||
            bullet.y < 0 ||
            bullet.x >
                MAP_WIDTH ||
            bullet.y >
                MAP_HEIGHT
        ) {

            bullet.life = 0;

        }

        if (
            bullet.life <= 0
        ) {

            bullets.splice(
                i,
                1
            );

        }

    }

}

/* =========================================================
   PLAYER MOVEMENT
========================================================= */

function updatePlayers(
    dt
) {

    for (
        const player
        of players.values()
    ) {

        if (
            player.spawnProtection >
            0
        ) {

            player.spawnProtection -=
                dt;

            if (
                player.spawnProtection <
                0
            ) {

                player.spawnProtection =
                    0;

            }

        }

        if (
            !player.alive
        ) {

            player.respawnTimer -=
                dt;

            if (
                player.respawnTimer <=
                0
            ) {

                respawnPlayer(
                    player
                );

            }

            continue;

        }

        /*
           Нормализуем input,
           чтобы диагональ не была
           быстрее.
        */

        const direction =
            normalize(

                player.inputX,

                player.inputY

            );

        player.vx =
            direction.x *
            PLAYER_SPEED;

        player.vy =
            direction.y *
            PLAYER_SPEED;

        player.x +=
            player.vx *
            dt;

        player.y +=
            player.vy *
            dt;

        /*
           Границы карты.
        */

        const half =
            PLAYER_SIZE /
            2;

        player.x =
            clamp(

                player.x,

                half,

                MAP_WIDTH -
                half

            );

        player.y =
            clamp(

                player.y,

                half,

                MAP_HEIGHT -
                half

            );

        /*
           Если игрок движется,
           красим территорию.
        */

        if (
            Math.abs(
                direction.x
            ) > 0.01 ||
            Math.abs(
                direction.y
            ) > 0.01
        ) {

            paintCircle(

                player.x,

                player.y,

                PAINT_RADIUS *
                0.35,

                player.id

            );

        }

        /*
           Проверяем чужую краску.
        */

        const cell =
            worldToCell(

                player.x,

                player.y

            );

        let onEnemyPaint =
            false;

        if (
            validCell(
                cell.x,
                cell.y
            )
        ) {

            const owner =
                paintGrid[
                    cell.y
                ][
                    cell.x
                ];

            if (
                owner &&
                owner !==
                player.id
            ) {

                onEnemyPaint =
                    true;

                player.hp -=

                    PAINT_DAMAGE_PER_SECOND *
                    dt;

            }

        }

        /*
           Регенерация.

           На чужой краске
           здоровье НЕ восстанавливается.
        */

        if (
            !onEnemyPaint &&
            player.hp <
            MAX_HP
        ) {

            player.hp +=

                HEALTH_REGEN_PER_SECOND *
                dt;

            player.hp =
                Math.min(

                    MAX_HP,

                    player.hp

                );

        }

        /*
           Смерть от краски.
        */

        if (
            player.hp <= 0
        ) {

            player.hp = 0;

            killPlayer(
                player
            );

        }

        /*
           Автоматическая стрельба,
           если клиент держит
           кнопку/прицел.
        */

        if (
            player.shooting
        ) {

            createBullet(
                player
            );

        }

    }

}

/* =========================================================
   INPUT VALIDATION
========================================================= */

function sanitizeNumber(
    value,
    fallback = 0
) {

    const number =
        Number(value);

    if (
        !Number.isFinite(
            number
        )
    ) {

        return fallback;

    }

    return number;

}

/* =========================================================
   SOCKET.IO
========================================================= */

io.on(
    "connection",
    socket => {

        console.log(
            "Player connected:",
            socket.id
        );

        /*
           JOIN
        */

        socket.on(
            "joinGame",
            data => {

                /*
                   Если уже подключён.
                */

                if (
                    players.has(
                        socket.id
                    )
                ) {

                    return;

                }

                /*
                   Проверяем лимит.
                */

                if (
                    players.size >=
                    MAX_PLAYERS
                ) {

                    socket.emit(
                        "serverFull",
                        {

                            message:
                                "Server is full."

                        }
                    );

                    return;

                }

                let name =
                    "Player";

                if (
                    data &&
                    typeof data.name ===
                    "string"
                ) {

                    name =
                        data.name
                            .trim()
                            .slice(
                                0,
                                16
                            );

                }

                if (
                    !name
                ) {

                    name =
                        "Player";

                }

                /*
                   Цвет.

                   Не разрешаем клиенту
                   выбирать опасные данные,
                   но можем использовать
                   один из заранее заданных.
                */

                let color =
                    getUnusedColor();

                if (
                    data &&
                    typeof data.color ===
                    "string" &&
                    PLAYER_COLORS.includes(
                        data.color
                    )
                ) {

                    color =
                        data.color;

                }

                const player =
                    createPlayer(

                        socket.id,

                        name,

                        color

                    );

                players.set(
                    socket.id,
                    player
                );

                /*
                   Стартовая краска.
                */

                createPlayerStartingArea(
                    player
                );

                /*
                   Сообщаем самому игроку.
                */

                socket.emit(
                    "joined",
                    {

                        id:
                            player.id,

                        maxPlayers:
                            MAX_PLAYERS,

                        mapWidth:
                            MAP_WIDTH,

                        mapHeight:
                            MAP_HEIGHT,

                        maxHp:
                            MAX_HP,

                        playerSpeed:
                            PLAYER_SPEED,

                        bulletRange:
                            BULLET_RANGE,

                        bulletRadius:
                            BULLET_RADIUS

                    }
                );

                /*
                   Сообщаем остальным.
                */

                socket.broadcast.emit(
                    "playerJoined",
                    {

                        id:
                            player.id,

                        name:
                            player.name,

                        color:
                            player.color,

                        x:
                            player.x,

                        y:
                            player.y

                    }
                );

                /*
                   Сразу отправляем состояние.
                */

                socket.emit(
                    "gameState",
                    {

                        players:
                            getPlayersSnapshot(),

                        bullets:
                            getBulletsSnapshot(),

                        paintGrid:
                            paintGrid

                    }
                );

                console.log(

                    `Player ${player.name} joined ` +
                    `(${players.size}/${MAX_PLAYERS})`

                );

            }
        );

        /*
           PLAYER INPUT
        */

        socket.on(
            "playerInput",
            data => {

                const player =
                    players.get(
                        socket.id
                    );

                if (
                    !player ||
                    !data
                ) {

                    return;

                }

                if (
                    !player.alive
                ) {

                    return;

                }

                /*
                   Движение.
                */

                let dx =
                    sanitizeNumber(
                        data.dx
                    );

                let dy =
                    sanitizeNumber(
                        data.dy
                    );

                /*
                   Не разрешаем
                   слишком большие значения.
                */

                dx =
                    clamp(
                        dx,
                        -1,
                        1
                    );

                dy =
                    clamp(
                        dy,
                        -1,
                        1
                    );

                /*
                   Сервер нормализует
                   движение.
                */

                const move =
                    normalize(
                        dx,
                        dy
                    );

                player.inputX =
                    move.x;

                player.inputY =
                    move.y;

                /*
                   Прицел.
                */

                let aimX =
                    sanitizeNumber(
                        data.aimX,
                        player.aimX
                    );

                let aimY =
                    sanitizeNumber(
                        data.aimY,
                        player.aimY
                    );

                const aim =
                    normalize(
                        aimX,
                        aimY
                    );

                if (
                    aim.x !== 0 ||
                    aim.y !== 0
                ) {

                    player.aimX =
                        aim.x;

                    player.aimY =
                        aim.y;

                }

                /*
                   Автоматическая стрельба.
                */

                player.shooting =
                    data.shooting ===
                    true;

            }
        );

        /*
           DIRECT SHOOT
        */

        socket.on(
            "shoot",
            data => {

                const player =
                    players.get(
                        socket.id
                    );

                if (
                    !player ||
                    !player.alive
                ) {

                    return;

                }

                if (
                    !data
                ) {

                    return;

                }

                let aimX =
                    sanitizeNumber(
                        data.aimX
                    );

                let aimY =
                    sanitizeNumber(
                        data.aimY
                    );

                const aim =
                    normalize(
                        aimX,
                        aimY
                    );

                if (
                    aim.x === 0 &&
                    aim.y === 0
                ) {

                    return;

                }

                /*
                   ВАЖНО:

                   Прицел на сервере
                   устанавливается сервером,
                   а не просто принимается
                   как готовый вектор.
                */

                player.aimX =
                    aim.x;

                player.aimY =
                    aim.y;

                createBullet(
                    player
                );

            }
        );

        /*
           RESPAWN REQUEST
        */

        socket.on(
            "respawn",
            () => {

                const player =
                    players.get(
                        socket.id
                    );

                if (
                    !player
                ) {

                    return;

                }

                /*
                   Клиент НЕ может
                   самостоятельно мгновенно
                   воскреснуть.

                   Сервер сам решает,
                   когда респавнить.
                */

                if (
                    player.alive
                ) {

                    return;

                }

                if (
                    player.respawnTimer >
                    0
                ) {

                    return;

                }

                respawnPlayer(
                    player
                );

            }
        );

        /*
           PLAYER DIED

           Клиент не может сообщить
           серверу "я убил игрока".
           Это событие намеренно
           игнорируется для урона.

           Урон рассчитывается
           только сервером.
        */

        socket.on(
            "playerDied",
            () => {

                /*
                   Ничего не делаем.
                */

            }
        );

        /*
           DISCONNECT
        */

        socket.on(
            "disconnect",
            reason => {

                const player =
                    players.get(
                        socket.id
                    );

                if (
                    player
                ) {

                    console.log(

                        `Player ${player.name} ` +
                        `disconnected: ${reason}`

                    );

                }

                players.delete(
                    socket.id
                );

                /*
                   Удаляем краску
                   отключившегося игрока.

                   Это можно оставить
                   или изменить.

                   Сейчас оставляем краску,
                   чтобы территория карты
                   не исчезала мгновенно.
                */

                io.emit(
                    "playerLeft",
                    socket.id
                );

                console.log(

                    `Players online: ${players.size}`

                );

            }
        );

    }
);

/* =========================================================
   GAME LOOP
========================================================= */

function gameLoop() {

    const now =
        Date.now();

    let dt =
        (
            now -
            lastUpdate
        ) /
        1000;

    lastUpdate =
        now;

    /*
       Защита от слишком большого dt.
    */

    dt =
        Math.min(
            dt,
            0.1
        );

    /*
       Обновляем игроков.
    */

    updatePlayers(
        dt
    );

    /*
       Обновляем выстрелы.
    */

    updateBullets(
        dt
    );

}

setInterval(
    gameLoop,
    TICK_TIME
);

/* =========================================================
   STATE LOOP
========================================================= */

setInterval(
    () => {

        if (
            players.size > 0
        ) {

            broadcastState();

        }

    },
    STATE_TIME
);

/* =========================================================
   SERVER INFO
========================================================= */

app.get(
    "/api/status",
    (req, res) => {

        res.json({

            online:
                players.size,

            maxPlayers:
                MAX_PLAYERS,

            map: {

                width:
                    MAP_WIDTH,

                height:
                    MAP_HEIGHT

            },

            game: {

                maxHp:
                    MAX_HP,

                shotDamage:
                    SHOT_DAMAGE,

                shotCooldown:
                    SHOT_COOLDOWN,

                bulletRange:
                    BULLET_RANGE,

                bulletRadius:
                    BULLET_RADIUS,

                healthRegen:
                    HEALTH_REGEN_PER_SECOND,

                paintDamage:
                    PAINT_DAMAGE_PER_SECOND

            }

        });

    }
);

/* =========================================================
   START SERVER
========================================================= */

server.listen(
    PORT,
    "0.0.0.0",
    () => {

        console.log("");
        console.log(
            "======================================"
        );

        console.log(
            "        CUBE COLOR.io SERVER"
        );

        console.log(
            "======================================"
        );

        console.log(
            `Port: ${PORT}`
        );

        console.log(
            `Players: 0/${MAX_PLAYERS}`
        );

        console.log(
            `Map: ${MAP_WIDTH} x ${MAP_HEIGHT}`
        );

        console.log(
            `HP: ${MAX_HP}`
        );

        console.log(
            `Shot damage: ${SHOT_DAMAGE}`
        );

        console.log(
            `Shot cooldown: ${SHOT_COOLDOWN}s`
        );

        console.log(
            `Bullet range: ${BULLET_RANGE}`
        );

        console.log(
            `Bullet radius: ${BULLET_RADIUS}`
        );

        console.log(
            "======================================"
        );

        console.log("");

    }
);

/* =========================================================
   ERROR HANDLING
========================================================= */

process.on(
    "uncaughtException",
    error => {

        console.error(
            "UNCAUGHT EXCEPTION:",
            error
        );

    }
);

process.on(
    "unhandledRejection",
    error => {

        console.error(
            "UNHANDLED REJECTION:",
            error
        );

    }
);
