// Service Worker for Snake Game PWA
// 缓存清单使用相对路径，基准为 Service Worker 脚本自身所在目录，
// 因此部署在任意子路径（如 /snake-game/）或根目录下都能正确解析
const CACHE_NAME = 'snake-game-v1';
const urlsToCache = [
    './',
    './index.html',
    './snake.js',
    './styles.css'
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
