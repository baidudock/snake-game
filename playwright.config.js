// Playwright Test 配置
//
// 运行：npx playwright test
// 只跑某个场景：npx playwright test -g "正常态"
const { defineConfig } = require('playwright/test');

module.exports = defineConfig({
    testDir: './tests',
    // 场景 C 要等 Firebase 读写超时（6 秒）+ 场景 D 要等 SW 装完，给足时间
    timeout: 180000,
    expect: { timeout: 15000 },
    reporter: [['list']],
    use: {
        // 失败时保留 trace，方便排查
        trace: 'retain-on-failure'
    }
});
