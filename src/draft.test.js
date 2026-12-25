const assert = require('assert');
const draft = require('./draft.js');
const config = require('./config.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        console.log(`✓ ${name}`);
        passed++;
    } catch (e) {
        console.error(`✗ ${name}`);
        console.error(`  ${e.message}`);
        failed++;
    }
}

console.log('=== draft.js 测试 ===');

test('normalizeDraftPath - 绝对路径转为相对路径', () => {
    const abs = config.draftrepopath + '2026/20261202.01.md';
    assert.strictEqual(draft.normalizeDraftPath(abs), '2026/20261202.01.md');
});

test('normalizeDraftPath - 去除 ../../draft/ 前缀', () => {
    assert.strictEqual(draft.normalizeDraftPath('../../draft/2026/20261202.01.md'), '2026/20261202.01.md');
});

test('resolveDraftPath - 绝对路径和相对路径均能正确解析', () => {
    const abs = config.draftrepopath + '2026/20261202.01.md';
    assert.strictEqual(draft.resolveDraftPath(abs), abs);
    assert.strictEqual(draft.resolveDraftPath('2026/20261202.01.md'), abs);
});

test('assembleHistoryDrafts - 汇编历史手稿', () => {
    const content = draft.assembleHistoryDrafts('PSMD', 'term + COM matedata -> deploy metadata -> deploy view');
    assert.ok(typeof content === 'string');
    if (content) {
        assert.ok(content.includes('历史工作记录'));
    }
});

test('generateInitialDraft - 生成初始手稿', () => {
    const content = draft.generateInitialDraft('PSMD.term + COM matedata', '20260301');
    assert.ok(typeof content === 'string');
    assert.ok(content.includes('term + COM matedata'));
});

test('getTodoDrafts - 获取todo手稿', () => {
    const drafts = draft.getTodoDrafts('PSMD', 'term + COM matedata -> deploy metadata -> deploy view');
    assert.ok(Array.isArray(drafts));
});

test('getTaskDrafts - 获取task所有手稿', () => {
    const drafts = draft.getTaskDrafts('PSMD');
    assert.ok(Array.isArray(drafts));
});

test('getPrioritizedTodos - 获取优先级todo列表', () => {
    const result = draft.getPrioritizedTodos();
    assert.ok(result.external_front);
    assert.ok(result.internal_front);
    assert.ok(result.normal);
});

const fs = require('fs');
const path = require('path');
const os = require('os');

test('normalizeDraftPath - 同步区平铺路径转为 yyyy/ 相对路径', () => {
    const abs = config.syncdraftpath + '20261225.01.md';
    assert.strictEqual(draft.normalizeDraftPath(abs), '2026/20261225.01.md');
});

test('finalizeDayDrafts - 移出已进行手稿并删除未进行手稿', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ego-draft-test-'));
    const oldFormal = config.draftrepopath;
    const oldSync = config.syncdraftpath;
    try {
        const formal = path.join(base, 'formal') + path.sep;
        const sync = path.join(base, 'sync') + path.sep;
        fs.mkdirSync(formal, { recursive: true });
        fs.mkdirSync(sync, { recursive: true });
        config.draftrepopath = formal;
        config.syncdraftpath = sync;

        fs.writeFileSync(path.join(sync, '20261225.01.md'), 'done');
        fs.writeFileSync(path.join(sync, '20261225.02.md'), 'skipped');
        fs.writeFileSync(path.join(sync, '20261225.03.md'), 'manual');

        const dayobj = {
            date: '20261225',
            time: [
                { begin: '20261225100000', amount: 60, type: 'work', output: path.join(sync, '20261225.01.md') },
                { begin: '20261225110000', amount: 0, type: 'work', output: path.join(sync, '20261225.02.md') }
            ]
        };
        draft.finalizeDayDrafts(dayobj);

        assert.strictEqual(fs.existsSync(path.join(formal, '2026', '20261225.01.md')), true);
        assert.strictEqual(fs.existsSync(path.join(sync, '20261225.01.md')), false);
        assert.strictEqual(fs.existsSync(path.join(sync, '20261225.02.md')), false);
        assert.strictEqual(fs.existsSync(path.join(formal, '2026', '20261225.02.md')), false);
        assert.strictEqual(fs.existsSync(path.join(formal, '2026', '20261225.03.md')), true);
        assert.strictEqual(dayobj.time[0].output, path.join(formal, '2026', '20261225.01.md'));
        assert.strictEqual(dayobj.time[1].output, undefined);
    } finally {
        config.draftrepopath = oldFormal;
        config.syncdraftpath = oldSync;
        fs.rmSync(base, { recursive: true, force: true });
    }
});

console.log('\n=== 测试结果 ===');
console.log(`通过: ${passed}`);
console.log(`失败: ${failed}`);
console.log(`总计: ${passed + failed}`);

module.exports = { passed, failed };
