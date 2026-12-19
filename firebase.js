// Firebase 配置
const firebaseConfig = {
    projectId: "snake-game-6e39e",
    databaseURL: "https://snake-game-6e39e-default-rtdb.asia-southeast1.firebasedatabase.app/"
};

// ============================================
// Firebase SDK 可用性检测与降级保护
// ============================================
// SDK 已本地化到 vendor/ 目录（见 vendor/README.md），正常情况必定加载成功。
// 但若脚本缺失，下面的 initializeApp 会直接抛 ReferenceError，
// 整个 firebase.js 中断 → snake.js 连锁失败 → 整页白屏。
// 因此这里先做存在性检测，缺失时安装一个空实现桩（stub），
// 让上层逻辑回落到 localStorage 本地数据，而不是崩溃。
//
// 另外，网络不可达时 Firebase 的 once('value') 会无限重试、永远不回调
// （SDK 只负责重连，不会给 once 报错），会把「初始化」和「开始游戏」卡死。
// 统一给读写加超时保护后，超时即视为「远端不可用」，
// 改用 localStorage 中的本地数据继续运行。

// 远端读写超时时间（毫秒）
const FIREBASE_TIMEOUT = 6000;

// 远端一旦确认不可达，后续读写直接用本地数据，不再每次都干等超时
let firebaseRemoteUnreachable = false;

// Firebase 路径 → localStorage 键 的本地镜像映射
// 远端不可用时用本地数据兜底，避免把 localStorage 里的数据覆盖成空
const LOCAL_MIRROR_KEYS = {
    'users': 'snake-users',
    'records': 'snake-records',
    'topRecords': 'snake-top-records',
    'badwords': 'snake-badwords'
};

// 读取 localStorage 中的本地镜像数据
function readLocalMirror(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null || raw === undefined) return fallback;
        return JSON.parse(raw);
    } catch (e) {
        return fallback;
    }
}

// 按 Firebase 路径取本地镜像数据
function getLocalMirrorValue(path) {
    // achievements/<用户名>
    if (path.startsWith('achievements/')) {
        const username = path.slice('achievements/'.length);
        return readLocalMirror('snake-achievements-' + username, null);
    }
    // 根路径：拼出整棵树
    if (path === '' || path === '/') {
        return {
            users: readLocalMirror('snake-users', {}),
            records: readLocalMirror('snake-records', []),
            topRecords: readLocalMirror('snake-top-records', [])
        };
    }
    const mirrorKey = LOCAL_MIRROR_KEYS[path];
    if (!mirrorKey) return null;
    return readLocalMirror(mirrorKey, null);
}

// 构造与 Firebase DataSnapshot 兼容的本地快照
function createLocalSnapshot(value) {
    return {
        val: () => value,
        exists: () => value !== null && value !== undefined,
        forEach: (callback) => {
            if (Array.isArray(value)) {
                value.forEach(item => callback({ val: () => item }));
            } else if (value && typeof value === 'object') {
                Object.keys(value).forEach(key => callback({ val: () => value[key] }));
            }
        }
    };
}

// 远端不可用时的统一处理：
// 调用方自带错误处理 → 走错误分支（由调用方决定如何收尾）；
// 只等 Promise 或没有错误处理 → 用本地镜像数据继续，保证流程不中断
function deliverFallback(onSuccess, onError, path, error) {
    if (onError) {
        onError(error);
        return createLocalSnapshot(null);
    }
    const snapshot = createLocalSnapshot(getLocalMirrorValue(path));
    if (onSuccess) onSuccess(snapshot);
    return snapshot;
}

// Firebase SDK 缺失时的空实现桩：读取返回本地镜像数据，写入静默成功
function createFirebaseStub() {
    const createStubRef = (path = '') => {
        const ref = {
            key: 'local-' + Math.random().toString(36).slice(2, 10),
            once: (eventType, onSuccess, onError) => {
                const snapshot = deliverFallback(
                    onSuccess, onError, path, new Error('Firebase 不可用'));
                return Promise.resolve(snapshot);
            },
            set: () => Promise.resolve(),
            update: () => Promise.resolve(),
            remove: () => Promise.resolve(),
            push: () => createStubRef(path),
            on: (eventType, onSuccess, onError) => {
                if (onError) {
                    onError(new Error('Firebase 不可用'));
                } else if (onSuccess) {
                    onSuccess(createLocalSnapshot(getLocalMirrorValue(path)));
                }
                return () => {};
            },
            off: () => {},
            orderByChild: () => createStubRef(path),
            equalTo: () => createStubRef(path)
        };
        return ref;
    };

    return {
        initializeApp: () => ({ name: 'local-stub' }),
        database: () => ({ ref: (path = '') => createStubRef(path) })
    };
}

// 给 Firebase 引用加读写超时保护
function createTimeoutProxy(target, path = '') {
    if (!target || typeof target.once !== 'function') return target;

    return new Proxy(target, {
        get(obj, prop) {
            // 读取：超时时按「远端不可用」处理，绝不让 await 永久挂起
            if (prop === 'once') {
                return (eventType, onSuccess, onError) => {
                    // 远端已确认不可达：直接用本地数据，不再干等超时
                    if (firebaseRemoteUnreachable) {
                        return Promise.resolve(deliverFallback(
                            onSuccess, onError, path, new Error('Firebase 远端不可达')));
                    }
                    let settled = false;
                    let resolveOuter;
                    const outer = new Promise((resolve) => {
                        resolveOuter = resolve;
                    });

                    const timer = setTimeout(() => {
                        if (settled) return;
                        settled = true;
                        console.warn('Firebase 读取超时（' + FIREBASE_TIMEOUT + 'ms），改用本地数据');
                        firebaseRemoteUnreachable = true;
                        resolveOuter(deliverFallback(
                            onSuccess, onError, path, new Error('Firebase 读取超时')));
                    }, FIREBASE_TIMEOUT);

                    const inner = obj.once(eventType,
                        (snapshot) => {
                            if (settled) return;
                            settled = true;
                            clearTimeout(timer);
                            if (onSuccess) onSuccess(snapshot);
                            resolveOuter(snapshot);
                        },
                        (error) => {
                            if (settled) return;
                            settled = true;
                            clearTimeout(timer);
                            resolveOuter(deliverFallback(onSuccess, onError, path, error));
                        });

                    // Firebase 内部的 Promise 失败时不要产生未捕获的 rejection
                    if (inner && typeof inner.catch === 'function') inner.catch(() => {});

                    return outer;
                };
            }

            // 写入：离线时 Firebase 会把写入排队、一直等服务端确认而不 settle，
            // 这里加一层超时，避免 await 永久挂起（数据此时已存在 localStorage）
            if (prop === 'set' || prop === 'update' || prop === 'remove') {
                return (...args) => {
                    // 远端已确认不可达：数据此时已存在 localStorage，直接返回
                    if (firebaseRemoteUnreachable) return Promise.resolve();
                    const result = obj[prop](...args);
                    if (!result || typeof result.then !== 'function') return result;
                    return Promise.race([
                        result,
                        new Promise((resolve) => setTimeout(() => {
                            console.warn('Firebase 写入超时（' + FIREBASE_TIMEOUT + 'ms），数据已保存在本地');
                            resolve();
                        }, FIREBASE_TIMEOUT))
                    ]);
                };
            }

            const value = obj[prop];
            if (typeof value === 'function') {
                return (...args) => {
                    const result = value.apply(obj, args);
                    // orderByChild() / push() 等会返回新的引用或查询对象，继续套上超时保护
                    if (result && typeof result === 'object' && typeof result.once === 'function') {
                        return createTimeoutProxy(result, path);
                    }
                    return result;
                };
            }
            return value;
        }
    });
}

// 包装 database，让 ref() 返回的引用都带上超时保护
function wrapDatabase(db) {
    return new Proxy(db, {
        get(obj, prop) {
            if (prop === 'ref') {
                return (path = '') => createTimeoutProxy(obj.ref(path), path);
            }
            const value = obj[prop];
            if (typeof value === 'function') return value.bind(obj);
            return value;
        }
    });
}

// ============================================
// Firebase Auth SDK 动态加载
// ============================================
//
// 为什么不用 <script src> 直接引入：
//   firebase-auth-compat.js 的 UMD 包装器会读取 firebase.INTERNAL.modularAPIs。
//   若 app-compat 加载失败（离线、CDN 故障、被拦截），firebase 对象存在但
//   缺少 INTERNAL 属性，Auth 脚本执行的那一刻就抛 ReferenceError，
//   导致整页白屏 —— 与 database SDK 已有的降级保护相矛盾。
//
// 解决：等 firebase.js 确认 app-compat 可用后，再动态注入 Auth 脚本。
// app-compat 缺失 → Auth 根本不加载 → 不会有异常；
// Auth 加载失败   → 捕获后静默降级，上层继续走本地模式。
function loadAuthSdk() {
    return new Promise((resolve) => {
        if (typeof firebase !== 'undefined' && firebase.INTERNAL) {
            // 已经有别的途径加载过 Auth，直接用
            if (typeof firebase.auth === 'function') {
                resolve(true);
                return;
            }
        }

        const existing = document.querySelector('script[data-firebase-auth]');
        if (existing) {
            existing.addEventListener('load', () => resolve(typeof firebase !== 'undefined' && typeof firebase.auth === 'function'));
            existing.addEventListener('error', () => resolve(false));
            return;
        }

        const script = document.createElement('script');
        script.src = 'vendor/firebase-auth-compat.js';
        script.setAttribute('data-firebase-auth', 'true');
        script.onload = () => {
            resolve(typeof firebase !== 'undefined' && typeof firebase.auth === 'function');
        };
        script.onerror = () => {
            console.warn('Firebase Auth SDK 加载失败，已回退本地模式');
            resolve(false);
        };
        document.head.appendChild(script);
    });
}

// SDK 是否可用
const firebaseSdkAvailable = (typeof firebase !== 'undefined' && typeof firebase.database === 'function');

if (!firebaseSdkAvailable) {
    console.warn('Firebase SDK 不可用，已启用本地降级模式（数据仅保存在浏览器本地）');
    firebaseRemoteUnreachable = true;
    window.firebase = createFirebaseStub();
} else {
    // 统一给所有 database 引用加读写超时保护
    const originalDatabaseFn = firebase.database.bind(firebase);
    const wrappedDatabaseFn = (...args) => wrapDatabase(originalDatabaseFn(...args));
    try {
        Object.defineProperty(firebase, 'database', {
            value: wrappedDatabaseFn,
            writable: true,
            configurable: true
        });
    } catch (e) {
        console.warn('无法包装 firebase.database，超时保护未启用:', e.message);
    }
}

// 初始化 Firebase（带错误处理）
let database = null;
let auth = null;
try {
    firebase.initializeApp(firebaseConfig);
    database = firebase.database();
    // 是否启用 Firebase（SDK 缺失时为 false，数据只保存在浏览器本地）
    window.useFirebase = firebaseSdkAvailable;
    window.useFirebaseAuth = false;
} catch (e) {
    console.error('Firebase 初始化失败:', e);
    window.useFirebase = false;
    window.useFirebaseAuth = false;
    firebaseRemoteUnreachable = true;
    // 初始化失败时装空实现桩，保证上层不会因数据库不可用而崩溃
    window.firebase = createFirebaseStub();
    database = firebase.database();
}

// 异步加载 Auth SDK 并初始化 Auth
//
// 必须在 app-compat 可用之后才加载 —— 见 loadAuthSdk() 的注释。
// 这个过程不阻塞页面启动：Auth 只是可选增强，加载失败会静默降级。
(function initAuthWhenReady() {
    if (!firebaseSdkAvailable) {
        // app-compat 缺失，不加载 Auth（否则会因缺少 firebase.INTERNAL 而抛错）
        console.warn('Firebase SDK 不可用，跳过 Auth 加载，已启用本地降级模式');
        return;
    }
    loadAuthSdk().then((loaded) => {
        if (!loaded) return;
        try {
            auth = firebase.auth();
            window.useFirebaseAuth = true;
            console.log('Firebase Auth 已就绪');
        } catch (e) {
            console.warn('Firebase Auth 初始化失败，将使用本地降级模式:', e.message);
            auth = null;
            window.useFirebaseAuth = false;
        }
    }).catch(e => {
        console.warn('Auth 加载异常，已回退本地模式:', e.message);
        window.useFirebaseAuth = false;
    });
})();

// ============================================
// Firebase Auth 封装
// ============================================
//
// 背景：安全审计发现原项目的鉴权完全在客户端 —— 密码用 simpleHash 存进
// 匿名可写的数据库，管理员标志位 isAdmin 也是数据库里的一个普通字段。
// 任何人都能读走全部账号的密码哈希并自行提权。
//
// 修复思路：用 Firebase Authentication 承载身份，让数据库规则能够依据
// auth.uid / auth.token 做服务端鉴权（见 database.rules.json）。
//
// 重要约束 —— 必须先在 Firebase 控制台启用 Authentication：
//   1. Authentication → Sign-in method → 启用「Custom」；
//   2. Admin SDK 侧用 createCustomToken(uid, { username }) 签发自定义 token；
//   3. 客户端用 signInWithCustomToken(token) 换取 ID token；
//   4. ID token 的 claims 里带 username，供规则中 auth.token.username 匹配。
//
// 客户端无法自行签发 token —— 这是「服务端鉴权」与「客户端鉴权」的本质差别。
const FirebaseAuth = {
    isAvailable() {
        return auth !== null && window.useFirebaseAuth;
    },

    // 当前是否已登录（已换取 ID token）
    isSignedIn() {
        if (!this.isAvailable()) return false;
        return !!(auth && auth.currentUser);
    },

    // 获取当前用户的 ID token（供数据库规则鉴权）
    async getIdToken(forceRefresh = false) {
        if (!this.isAvailable() || !auth.currentUser) return null;
        try {
            return await auth.currentUser.getIdToken(forceRefresh);
        } catch (e) {
            console.warn('获取 ID token 失败:', e.message);
            return null;
        }
    },

    // 用自定义 token 登录
    async signInWithCustomToken(customToken) {
        if (!this.isAvailable()) return { success: false, error: 'Firebase Auth 不可用' };
        try {
            const credential = await auth.signInWithCustomToken(customToken);
            return { success: true, user: credential.user };
        } catch (e) {
            return { success: false, error: e.message };
        }
    },

    // 匿名登录（游客模式使用）
    async signInAnonymously() {
        if (!this.isAvailable()) return { success: false, error: 'Firebase Auth 不可用' };
        try {
            const credential = await auth.signInAnonymously();
            return { success: true, user: credential.user };
        } catch (e) {
            return { success: false, error: e.message };
        }
    },

    // 登出
    async signOut() {
        if (!this.isAvailable()) return;
        try {
            await auth.signOut();
        } catch (e) {
            console.warn('登出失败:', e.message);
        }
    }
};

window.FirebaseAuth = FirebaseAuth;

// 数据操作函数
const FirebaseDB = {
    // 检查数据库是否可用
    isAvailable() {
        return database !== null && window.useFirebase;
    },

    // 读取所有数据
    async getAll() {
        if (!this.isAvailable()) return { users: {}, records: [], topRecords: [] };
        const snapshot = await database.ref('/').once('value');
        return snapshot.val() || { users: {}, records: [], topRecords: [] };
    },

    // 保存用户
    async saveUser(username, userData) {
        if (!this.isAvailable()) return;
        await database.ref('users/' + username).set(userData);
    },

    // 读取用户
    async getUser(username) {
        if (!this.isAvailable()) return null;
        const snapshot = await database.ref('users/' + username).once('value');
        return snapshot.val();
    },

    // 读取所有用户
    async getAllUsers() {
        if (!this.isAvailable()) return {};
        const snapshot = await database.ref('users').once('value');
        return snapshot.val() || {};
    },

    // 保存成绩记录
    async saveRecord(record) {
        if (!this.isAvailable()) return;
        const recordsRef = database.ref('records');
        const newRecordRef = recordsRef.push();
        await newRecordRef.set(record);
    },

    // 读取所有成绩
    async getAllRecords() {
        if (!this.isAvailable()) return [];
        const snapshot = await database.ref('records').once('value');
        const records = [];
        snapshot.forEach(child => {
            records.push(child.val());
        });
        return records;
    },

    // 保存最高分记录
    async saveTopRecord(record) {
        if (!this.isAvailable()) return;
        const recordsRef = database.ref('topRecords');
        const newRecordRef = recordsRef.push();
        await newRecordRef.set(record);
    },

    // 读取最高分记录
    async getTopRecords() {
        if (!this.isAvailable()) return [];
        const snapshot = await database.ref('topRecords').once('value');
        const records = [];
        snapshot.forEach(child => {
            records.push(child.val());
        });
        return records;
    },

    // 批量保存（用于初始化）
    async batchSave(data) {
        if (!this.isAvailable()) return;
        if (data.users) {
            for (const [key, value] of Object.entries(data.users)) {
                await database.ref('users/' + key).set(value);
            }
        }
        if (data.records) {
            for (const record of data.records) {
                await this.saveRecord(record);
            }
        }
        if (data.topRecords) {
            for (const record of data.topRecords) {
                await this.saveTopRecord(record);
            }
        }
    }
};

// ============================================
// 多人游戏房间系统
// ============================================
const RoomManager = {
    // 检查数据库是否可用
    isAvailable() {
        return database !== null && window.useFirebase;
    },

    // 创建房间
    async createRoom(hostUsername, settings = {}) {
        if (!this.isAvailable()) return null;
        const roomId = roomRef.key;
        const roomData = {
            roomId,
            host: hostUsername,
            players: [hostUsername],
            status: 'waiting',
            settings: {
                gridSize: settings.gridSize || 20,
                speed: settings.speed || 5,
                gameTime: settings.gameTime || 120,
                targetScore: settings.targetScore || 500
            },
            createdAt: Date.now()
        };
        await roomRef.set(roomData);
        return roomId;
    },

    // 加入房间
    async joinRoom(roomId, username) {
        console.log('RoomManager.joinRoom:', roomId, username);
        const roomRef = database.ref('rooms/' + roomId);
        try {
            const snapshot = await roomRef.once('value');
            const room = snapshot.val();
            console.log('Room data:', room);

            if (!room) {
                return { success: false, error: '房间不存在' };
            }
            if (room.players.length >= 4) {
                return { success: false, error: '房间已满' };
            }
            if (room.players.includes(username)) {
                return { success: false, error: '已在房间中' };
            }

            const newPlayers = [...room.players, username];
            await roomRef.update({ players: newPlayers });
            console.log('Successfully joined room');
            return { success: true };
        } catch (error) {
            console.error('Join room error:', error);
            return { success: false, error: error.message };
        }
    },

    // 离开房间
    async leaveRoom(roomId, username) {
        const roomRef = database.ref('rooms/' + roomId);
        const snapshot = await roomRef.once('value');
        const room = snapshot.val();

        if (!room) return { success: false };

        const newPlayers = room.players.filter(p => p !== username);

        if (newPlayers.length === 0) {
            // 删除房间
            await roomRef.remove();
            await database.ref('gameStates/' + roomId).remove();
            return { success: true, roomDeleted: true };
        }

        // 如果房主离开，转移房主
        let updates = { players: newPlayers };
        if (room.host === username) {
            updates.host = newPlayers[0];
        }

        await roomRef.update(updates);
        return { success: true, newHost: newPlayers[0] };
    },

    // 获取房间信息
    async getRoom(roomId) {
        const snapshot = await database.ref('rooms/' + roomId).once('value');
        return snapshot.val();
    },

    // 获取等待中的房间列表
    async getWaitingRooms() {
        const snapshot = await database.ref('rooms').orderByChild('status').equalTo('waiting').once('value');
        const rooms = [];
        snapshot.forEach(child => {
            rooms.push(child.val());
        });
        return rooms;
    },

    // 监听房间列表变化
    onRoomListChange(callback) {
        return database.ref('rooms').orderByChild('status').equalTo('waiting').on('value', snapshot => {
            const rooms = [];
            snapshot.forEach(child => {
                rooms.push(child.val());
            });
            callback(rooms);
        });
    },

    // 监听房间变化
    onRoomChange(roomId, callback) {
        return database.ref('rooms/' + roomId).on('value', snapshot => {
            callback(snapshot.val());
        });
    },

    // 取消房间监听
    offRoomListChange() {
        database.ref('rooms').off();
    },

    offRoomChange(roomId) {
        database.ref('rooms/' + roomId).off();
    },

    // 开始游戏
    async startGame(roomId) {
        await database.ref('rooms/' + roomId).update({ status: 'playing' });
        // 初始化游戏状态
        const room = await this.getRoom(roomId);

        // 蛇的起始位置
        const startPositions = [
            {x: 10, y: 10, direction: {x: 1, y: 0}},
            {x: 30, y: 10, direction: {x: -1, y: 0}},
            {x: 10, y: 18, direction: {x: 1, y: 0}},
            {x: 30, y: 18, direction: {x: -1, y: 0}}
        ];

        const gameState = {
            roomId,
            tick: 0,
            snakes: room.players.map((username, index) => {
                const pos = startPositions[index] || startPositions[0];
                const body = [];
                for (let i = 0; i < 3; i++) {
                    body.push({x: pos.x - i, y: pos.y});
                }
                return {
                    playerId: username,
                    playerIndex: index,
                    body: body,
                    direction: pos.direction,
                    score: 0,
                    alive: true
                };
            }),
            food: null,
            status: 'playing',
            winner: null,
            lastUpdate: Date.now()
        };
        await database.ref('gameStates/' + roomId).set(gameState);
    },

    // 获取游戏状态
    async getGameState(roomId) {
        const snapshot = await database.ref('gameStates/' + roomId).once('value');
        return snapshot.val();
    },

    // 监听游戏状态变化
    onGameStateChange(roomId, callback) {
        return database.ref('gameStates/' + roomId).on('value', snapshot => {
            callback(snapshot.val());
        });
    },

    // 取消游戏状态监听
    offGameStateChange(roomId) {
        database.ref('gameStates/' + roomId).off();
    },

    // 更新玩家方向
    async updatePlayerDirection(roomId, playerId, direction) {
        const room = await this.getGameState(roomId);
        if (!room) return;

        const snakeIndex = room.snakes.findIndex(s => s.playerId === playerId);
        if (snakeIndex !== -1) {
            const updates = {};
            updates['snakes/' + snakeIndex + '/direction'] = direction;
            updates['lastUpdate'] = Date.now();
            await database.ref('gameStates/' + roomId).update(updates);
        }
    },

    // 更新游戏状态（蛇位置等）
    async updateGameState(roomId, gameState) {
        gameState.lastUpdate = Date.now();
        await database.ref('gameStates/' + roomId).update(gameState);
    },

    // 更新食物
    async updateFood(roomId, food) {
        await database.ref('gameStates/' + roomId).update({
            food,
            lastUpdate: Date.now()
        });
    },

    // 结束游戏
    async endGame(roomId, winner = null) {
        await database.ref('rooms/' + roomId).update({ status: 'finished' });
        await database.ref('gameStates/' + roomId).update({
            status: 'finished',
            winner
        });
    },

    // 返回等待大厅
    async returnToLobby(roomId) {
        await database.ref('rooms/' + roomId).update({ status: 'waiting' });
        await database.ref('gameStates/' + roomId).remove();
    }
};
