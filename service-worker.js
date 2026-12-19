// Service Worker for Snake Game PWA
// 缓存清单使用相对路径，基准为 Service Worker 脚本自身所在目录，
// 因此部署在任意子路径（如 /snake-game/）或根目录下都能正确解析
// vendor/ 下的第三方依赖与 firebase.js 一并预缓存，
// 保证断网时页面仍能正常启动（缺 firebase.js 会导致游戏代码不初始化）
const CACHE_NAME = 'snake-game-v4';
const urlsToCache = [
    './',
    './index.html',
    './firebase.js',
    './snake.js',
    './styles.css',
    './vendor/firebase-app-compat.js',
    './vendor/firebase-database-compat.js',
    './vendor/firebase-auth-compat.js',
    './vendor/email.min.js'
];

// Install event
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                return cache.addAll(urlsToCache);
            })
    );
});

// Fetch event
self.addEventListener('fetch', (event) => {
    event.respondWith(
        caches.match(event.request)
            .then((response) => {
                if (response) {
                    return response;
                }
                return fetch(event.request);
            })
    );
});

// Activate event
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME) {
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
});
