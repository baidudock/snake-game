// 构建部署产物：把线上需要的静态文件复制到 dist/
//
// 为什么要单独构建：仓库根目录里还有 node_modules、测试文件、
// 历史遗留页面和手工调试页（debug-login.html 等）。
// 直接把整个目录上传到托管平台，等于把这些不该公开的东西也发布出去。
// dist/ 只包含真正生效的文件，与 AGENTS.md「目录与关键文件」一节保持一致。
//
// 用法：npm run build:deploy
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist');

// 线上真正生效的文件（改这个清单前先看 AGENTS.md）
const FILES = [
    'index.html',
    'README.html',
    'snake.js',
    'firebase.js',
    'styles.css',
    'service-worker.js',
    'manifest.json',
    'vendor/firebase-app-compat.js',
    'vendor/firebase-database-compat.js',
    'vendor/firebase-auth-compat.js',
    'vendor/email.min.js'
];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const rel of FILES) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) {
        console.error('缺少文件：' + rel);
        process.exit(1);
    }
    const dest = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    console.log('  + ' + rel);
}

console.log('构建完成：' + FILES.length + ' 个文件 -> dist/');

// 生成 dist/edgeone.json
// 官方要求直接上传的目录里带 edgeone.json，否则 rewrites（SPA 回退）不生效。
// 但直接上传时平台不会再跑一次构建，所以要剥掉 buildCommand / outputDirectory
// 这类只对「从仓库构建」有意义的字段 —— 否则平台会去执行产物里并不存在的
// 构建脚本，报 "Func build failed"。
const rootConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'edgeone.json'), 'utf8'));
const deployConfig = {
    name: rootConfig.name,
    rewrites: rootConfig.rewrites,
    // headers 是运行时生效的安全响应头，必须随产物一起上传。
    // 只剥掉 buildCommand / outputDirectory 这类「从仓库构建」时才用的字段。
    headers: rootConfig.headers
};
fs.writeFileSync(
    path.join(OUT, 'edgeone.json'),
    JSON.stringify(deployConfig, null, 4) + '\n'
);
console.log('  + edgeone.json（部署版：' + Object.keys(deployConfig).join(', ') + '）');
