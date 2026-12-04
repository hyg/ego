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

console.log('\n=== 测试结果 ===');
console.log(`通过: ${passed}`);
console.log(`失败: ${failed}`);
console.log(`总计: ${passed + failed}`);

module.exports = { passed, failed };
