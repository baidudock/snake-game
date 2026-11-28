// 贪吃蛇游戏端到端回归测试
//
// 运行：npx playwright test
// 只跑某个场景：npx playwright test -g "正常态"
//
// 覆盖四种场景，与 AGENTS.md「降级与离线机制」一节一一对应：
//   A 正常态      —— SDK 本地加载 + RTDB 可达
//   B SDK 缺失    —— vendor/firebase-*.js 加载失败，验证不会白屏
//   C RTDB 不可达 —— WebSocket + REST 双通道均失败，验证本地数据兜底
//   D 断网离线    —— 仅靠 Service Worker 缓存，验证仍可游玩
//
// 测试自带静态服务器（随机端口），不依赖 npx serve 等外部命令。
//
// 注意：场景 A 会真的访问 Firebase RTDB，网络抖动时远端可能读超时并降级为本地数据，
// 因此 A 场景对排行榜的断言是「写入流程必须走完 + 远端正常时必须有数据」，
// 而不是死卡条数。这是刻意为之，避免把网络抖动当成回归失败。

const { test, expect } = require('playwright/test');
const http = require('http');
const fs = require('fs');
const path = require('path');

// SNAKE_ROOT 可指向其它目录，用于验证部署产物：
//   SNAKE_ROOT=dist npx playwright test
const ROOT = path.resolve(process.env.SNAKE_ROOT || path.join(__dirname, '..'));

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon'
};

let server;
let baseUrl;

test.beforeAll(async () => {
    server = http.createServer((req, res) => {
        let p = decodeURIComponent(req.url.split('?')[0]);
        if (p === '/') p = '/index.html';
        const file = path.resolve(path.join(ROOT, p));
        if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        fs.readFile(file, (err, data) => {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, {
                'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
                'Cache-Control': 'no-cache'
            });
            res.end(data);
        });
    });
    // 端口 0 = 由系统分配，避免与本机其它服务冲突
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/index.html`;
});

test.afterAll(async () => {
    // 浏览器的 keep-alive 连接会让 close() 一直等，先强制断开
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
});

// 场景本身故意制造的网络失败不算致命错误
function isFatalConsoleError(msg) {
    return !msg.includes('net::ERR') &&
           !msg.includes('Failed to load resource') &&
           !msg.includes('ERR_FAILED') &&
           !msg.includes('status of 4') &&
           !msg.includes('status of 5');
}

// 打开页面并收集控制台输出与错误
// 用 Playwright 的 context fixture —— 每个用例结束后自动关闭，避免连接泄漏
async function openPage(context, { routes = [], initScripts = [], seedLocal = false } = {}) {
    const page = await context.newPage();

    const logs = [];
    const errors = [];
    page.on('console', m => {
        logs.push(m.text());
        if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

    for (const [pattern, handler] of routes) {
        await page.route(pattern, handler);
    }
    for (const script of initScripts) {
        await context.addInitScript(script);
    }
    if (seedLocal) {
        // 埋一条本地记录，用来验证远端不可达时不会被覆盖成空
        await context.addInitScript(() => {
            const keep = [{ score: 999, name: 'LOCAL_KEEP', date: '2026-01-01' }];
            localStorage.setItem('snake-records', JSON.stringify(keep));
            localStorage.setItem('snake-top-records', JSON.stringify(keep));
        });
    }
    return { page, logs, errors };
}

// 等某条控制台日志出现
async function waitForLog(page, logs, needle, timeoutMs = 20000, fromIndex = 0) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (logs.slice(fromIndex).some(l => l.includes(needle))) return true;
        await page.waitForTimeout(200);
    }
    return false;
}

// 等 initAuth 跑到结尾（此时监听器才绑定完）
// fromIndex：只统计该下标之后的新日志（离线场景重新加载后复用同一个 page）
async function waitForInit(page, logs, timeoutMs = 60000, fromIndex = 0) {
    return waitForLog(page, logs, '=== 初始化完成 ===', timeoutMs, fromIndex);
}

// 点「游客进入」：监听器绑定有延迟，所以「点击 + 校验」轮询
async function enterGuestMode(page) {
    for (let i = 0; i < 25; i++) {
        try {
            const el = await page.$('#guest-btn');
            if (el) await el.click({ timeout: 2000 });
        } catch (e) { /* 元素还没就绪，重试 */ }
        await page.waitForTimeout(400);
        const ok = await page.evaluate(() =>
            !!(window.game && window.game.snake) &&
            document.getElementById('auth-panel').style.display === 'none');
        if (ok) return true;
    }
    return false;
}

// 点「开始游戏」：启动前要从 Firebase 拉数据，可能要等超时
async function startGame(page) {
    for (let i = 0; i < 30; i++) {
        try {
            const el = await page.$('#start-btn');
            if (el) await el.click({ timeout: 2000 });
        } catch (e) { /* 元素还没就绪，重试 */ }
        await page.waitForTimeout(500);
        if (await page.evaluate(() => !!(window.game && window.game.isRunning))) return true;
    }
    return false;
}

// 读取本地排行榜条数
async function readRecordCount(page) {
    return page.evaluate(() => {
        try { return JSON.parse(localStorage.getItem('snake-records') || '[]').length; }
        catch (e) { return -1; }
    });
}

test.describe('贪吃蛇端到端回归', () => {

    test('A 正常态：SDK 本地加载 + RTDB 可达', async ({ context }) => {
        const { page, logs, errors } = await openPage(context);
        const t0 = Date.now();
        await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

        expect(await waitForInit(page, logs)).toBe(true);
        console.log(`  初始化耗时 ${Date.now() - t0}ms`);

        // 不能白屏：认证系统必须正常起来
        expect(await page.evaluate(() =>
            !!(window.auth && window.auth.users) &&
            !!document.getElementById('auth-panel'))).toBe(true);

        expect(await page.evaluate(() => window.useFirebase)).toBe(true);

        expect(await enterGuestMode(page)).toBe(true);
        expect(await startGame(page)).toBe(true);

        const before = await page.evaluate(() => window.game.snake[0].x);
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(1200);
        const after = await page.evaluate(() => window.game.snake[0].x);
        expect(after).not.toBe(before);

        // 排行榜写入流程必须走完（远端可达时是远端数据，不可达时是本地镜像）
        const recLoaded = await waitForLog(page, logs, '游客模式加载了', 25000);
        expect(recLoaded).toBe(true);

        const recCount = await readRecordCount(page);
        expect(recCount).toBeGreaterThanOrEqual(0);

        const remoteTimedOut = logs.some(l => l.includes('Firebase 读取超时'));
        if (remoteTimedOut) {
            console.log('  本次远端读超时，已降级为本地数据（不校验条数）');
        } else {
            expect(recCount).toBeGreaterThan(0);
        }

        expect(errors.filter(isFatalConsoleError)).toEqual([]);
    });

    test('B SDK 缺失：不白屏，退化为本地数据', async ({ context }) => {
        const abort = route => route.abort('failed');
        const { page, logs, errors } = await openPage(context, {
            routes: [
                ['**/vendor/firebase-app-compat.js', abort],
                ['**/vendor/firebase-database-compat.js', abort]
            ],
            seedLocal: true
        });
        const t0 = Date.now();
        await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

        expect(await waitForInit(page, logs)).toBe(true);
        console.log(`  初始化耗时 ${Date.now() - t0}ms`);

        expect(await page.evaluate(() =>
            !!(window.auth && window.auth.users) &&
            !!document.getElementById('auth-panel'))).toBe(true);

        // SDK 缺失时 useFirebase 必须为 false
        expect(await page.evaluate(() => window.useFirebase)).toBe(false);

        expect(await enterGuestMode(page)).toBe(true);
        expect(await startGame(page)).toBe(true);

        const before = await page.evaluate(() => window.game.snake[0].x);
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(1200);
        const after = await page.evaluate(() => window.game.snake[0].x);
        expect(after).not.toBe(before);

        expect(await readRecordCount(page)).toBeGreaterThan(0);

        // 关键：本地记录不能被远端空数据覆盖
        const kept = await page.evaluate(() => {
            try {
                const r = JSON.parse(localStorage.getItem('snake-records') || '[]');
                return r.some(x => x.name === 'LOCAL_KEEP');
            } catch (e) { return false; }
        });
        expect(kept).toBe(true);

        expect(errors.filter(isFatalConsoleError)).toEqual([]);
    });

    test('C RTDB 不可达：超时后用本地数据，游戏照常可玩', async ({ context }) => {
        const abort = route => route.abort('failed');
        // RTDB 首选 WebSocket 通道，page.route 不拦 WS，必须从源头禁掉
        const blockWebSocket = () => {
            const Original = window.WebSocket;
            window.WebSocket = function () {
                throw new Error('WebSocket blocked by test');
            };
            window.WebSocket.prototype = Original.prototype;
            window.WebSocket.CONNECTING = 0;
            window.WebSocket.OPEN = 1;
            window.WebSocket.CLOSING = 2;
            window.WebSocket.CLOSED = 3;
        };
        const { page, logs, errors } = await openPage(context, {
            routes: [
                ['**://*.firebasedatabase.app/**', abort],
                ['**://*.firebaseio.com/**', abort]
            ],
            initScripts: [blockWebSocket],
            seedLocal: true
        });
        const t0 = Date.now();
        await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

        expect(await waitForInit(page, logs)).toBe(true);
        console.log(`  初始化耗时 ${Date.now() - t0}ms（含一次远端超时）`);

        expect(await page.evaluate(() =>
            !!(window.auth && window.auth.users) &&
            !!document.getElementById('auth-panel'))).toBe(true);

        expect(await page.evaluate(() => window.useFirebase)).toBe(true);

        expect(await enterGuestMode(page)).toBe(true);
        expect(await startGame(page)).toBe(true);

        const before = await page.evaluate(() => window.game.snake[0].x);
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(1200);
        const after = await page.evaluate(() => window.game.snake[0].x);
        expect(after).not.toBe(before);

        expect(await readRecordCount(page)).toBeGreaterThan(0);

        // 关键：本地记录不能被远端空数据覆盖
        const kept = await page.evaluate(() => {
            try {
                const r = JSON.parse(localStorage.getItem('snake-records') || '[]');
                return r.some(x => x.name === 'LOCAL_KEEP');
            } catch (e) { return false; }
        });
        expect(kept).toBe(true);

        expect(errors.filter(isFatalConsoleError)).toEqual([]);
    });

    test('D 断网离线：靠 Service Worker 缓存仍可游玩', async ({ context }) => {
        const page = await context.newPage();
        const logs = [];
        const errors = [];
        page.on('console', m => {
            logs.push(m.text());
            if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

        await page.goto(baseUrl, { waitUntil: 'load' });

        const swReady = await page.evaluate(async () => {
            if (!('serviceWorker' in navigator)) return false;
            const reg = await navigator.serviceWorker.ready;
            return !!(reg && reg.active);
        });
        expect(swReady).toBe(true);

        // 等预缓存写完
        await page.waitForTimeout(3000);
        const cached = await page.evaluate(async () => {
            const names = await caches.keys();
            const c = await caches.open(names[0]);
            const keys = await c.keys();
            return keys.map(r => new URL(r.url).pathname);
        });
        expect(cached.some(p => p.includes('vendor/firebase-app-compat.js'))).toBe(true);
        expect(cached.some(p => p.endsWith('/firebase.js'))).toBe(true);

        // 断网后重新加载
        await context.setOffline(true);
        const logMark = logs.length;   // 只统计重新加载之后的新日志
        await page.reload({ waitUntil: 'domcontentloaded' });

        expect(await waitForInit(page, logs, 60000, logMark)).toBe(true);

        // SDK 必须是从缓存里加载成功的
        expect(await page.evaluate(() =>
            !!(window.auth && window.auth.users) && window.useFirebase === true)).toBe(true);

        expect(await enterGuestMode(page)).toBe(true);

        expect(errors.filter(isFatalConsoleError)).toEqual([]);
        await context.setOffline(false);
    });
});
