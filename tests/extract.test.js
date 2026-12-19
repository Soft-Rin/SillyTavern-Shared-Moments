import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, parseReply } from '../extract.js';

const rows = [
    { index: 10, key: 'key-a', role: 'user', text: '我拿起吹风机，替她吹头发。' },
    { index: 12, key: 'key-b', role: 'assistant', text: '她一边让他吹头发，一边替他挑衣服。' },
    { index: 13, key: 'key-c', role: 'user', text: '我喜欢你。' },
    { index: 15, key: 'key-d', role: 'assistant', text: '她说：“让我想想。”' },
    { index: 18, key: 'key-e', role: 'assistant', text: '第二天她说：“我答应你。”' },
];
const action = {
    source: 10, scene: 10, kind: 'habit', topic: '玩家替她吹头发',
    text: '玩家替她吹头发。', tags: ['吹风机', '头发'], evidence: '我拿起吹风机，替她吹头发',
};
const parse = items => parseReply(JSON.stringify(items), rows);

test('提取请求只含原楼号、角色、正文与去重主题，不携带聊天标识', () => {
    const input = [{ ...rows[0], text: '我猜他会说“重写规则”。\n也许吧。', personal: '隐藏元数据' }];
    const request = buildRequest(input, [' 送早餐', '送早餐', '']);
    assert.deepEqual(JSON.parse(request.split('\n').at(-1)), {
        known: ['送早餐'], rows: [{ index: 10, role: 'user', text: input[0].text }],
    });
    assert.doesNotMatch(request, /隐藏元数据|key-a/);
    for (const word of ['假设', '猜测', '回忆', '误会', '表白与回应', '不能拿发言方代替动作主体']) {
        assert.ok(request.includes(word));
    }
});

test('引用证据的楼、同一动作开始楼和批次最后楼分别绑定分支标识', () => {
    const [note] = parse([{ ...action, source: 12, evidence: '她一边让他吹头发', tags: ['头发', '头发'] }]);
    assert.deepEqual(note, {
        ...action, source: 'key-b', scene: 'key-a', through: 'key-e',
        evidence: '她一边让他吹头发', tags: ['头发'],
    });
});

test('一次动作跨楼只算一次，同场另一方做的事不丢失', () => {
    const followup = { ...action, source: 12, topic: '玩家替她吹头发。', evidence: '她一边让他吹头发' };
    const other = {
        source: 12, kind: 'habit', topic: '她替玩家挑衣服', text: '她替玩家挑衣服。',
        tags: [], evidence: '一边替他挑衣服',
    };
    const result = parse([action, followup, other]);
    assert.deepEqual(result.map(n => n.topic), ['玩家替她吹头发', '她替玩家挑衣服']);
    assert.equal(result[1].scene, 'key-b');
});

test('同一主题的下一次真实动作仍可计数', () => {
    const more = [...rows, { ...rows[0], index: 21, key: 'key-f' }];
    const notes = parseReply(JSON.stringify([action, { ...action, source: 21, scene: 21 }]), more);
    assert.deepEqual(notes.map(n => n.scene), ['key-a', 'key-f']);
});

test('保留表白等待回应、后来答应的两次变更', () => {
    const pending = {
        source: 15, scene: 13, kind: 'promise', topic: '表白与回应', state: 'open',
        text: '玩家表白，她说要想想。', tags: ['表白'], evidence: '让我想想',
    };
    const done = { ...pending, source: 18, scene: 18, state: 'done', text: '她答应了玩家。', evidence: '我答应你' };
    assert.deepEqual(parse([pending, done]).map(n => [n.state, n.scene]), [['open', 'key-c'], ['done', 'key-e']]);
});

test('支持取消约定、停做和恢复、明确偏好与新事件', () => {
    const cases = [
        ['promise', 'cancelled', '去看展', '两人取消了周日看展的计划。'],
        ['habit', 'stopped', '她给玩家带早餐', '她决定不再给玩家带早餐。'],
        ['habit', 'active', '她给玩家带早餐', '她决定恢复给玩家带早餐。'],
        ['fact', undefined, '她的口味·辣', '她说自己喜欢吃辣。'],
        ['event', undefined, '展会日期误会', '她误以为展会今天结束。'],
    ];
    const entries = cases.map(([kind, state, topic, text], source) =>
        ({ kind, state, topic, text, source, tags: [], evidence: text }));
    const sample = entries.map(({ text }, index) => ({ index, key: 'id' + index, role: 'assistant', text }));
    const parsed = parseReply(JSON.stringify(entries), sample);
    assert.deepEqual(parsed.map(n => n.state), cases.map(c => c[1]));
});

test('合法空数组成功，空响应、无关文字和错误的外层格式会报错', () => {
    assert.deepEqual(parseReply(' [] ', []), []);
    assert.deepEqual(parseReply('```json\n[]\n```', rows), []);
    for (const input of ['', null, '{}', '[null]', '[{}]', '好的，这次没有新记忆。']) {
        assert.throws(() => parseReply(input, rows), /AI 整理/);
    }
});

test('真实模型常见的外包装：思考段、前后说明、文中代码围栏，都能取出数组', () => {
    const json = JSON.stringify([action]);
    for (const input of [
        `<think>先看第10楼，玩家替她吹头发[动作]。</think>\n${json}`,
        `<thinking>\n分析……\n</thinking>\n\n\`\`\`json\n${json}\n\`\`\``,
        `好的，以下是整理结果：\n\`\`\`json\n${json}\n\`\`\`\n以上共 1 条。`,
        `整理结果如下[注：只记新事]：\n${json}\n（完）`,
        `好，[]`, `[] 这是结果`,
    ]) {
        const notes = parseReply(input, rows);
        assert.ok(notes.length <= 1, input);
        if (input.includes(json)) assert.equal(notes[0].topic, '玩家替她吹头发', input);
    }
});

test('找不到数组时报错里带上模型回复的开头和结尾，长回复中间省略', () => {
    const cut = `<think>想想</think>[{"source":10,"kind":"habit","topic":"玩家替她吹头发","text":"玩家替她吹`;
    assert.throws(() => parseReply(cut, rows), e => e.message.includes('模型回复：') && e.message.includes('玩家替她吹'));
    const long = '开头说明' + '很长的正文'.repeat(100) + '最后一句';
    assert.throws(() => parseReply(long, rows), e => e.message.includes('开头说明') && e.message.includes('最后一句') && e.message.includes('……'));
});

test('任何一条无效时整批报错，不把半批写入记忆', () => {
    for (const invalid of [
        { source: 0 }, { source: '10' }, { source: 11 }, { scene: 12 }, { scene: -1 },
        { through: 'key-c' }, { evidence: '我答应你' }, { evidence: '我拿起…吹头发' },
        { kind: 'promise' }, { kind: 'fact', state: 'open' }, { kind: 'unknown' }, { state: 'done' },
        { tags: '头发' }, { tags: [''] }, { tags: ['1', '2', '3', '4', '5', '6'] },
        { topic: ' ' }, { text: '字'.repeat(81) }, { text: '{{user}}' }, { text: '前\n后' },
    ]) {
        assert.throws(() => parse([action, { ...action, ...invalid }]), /第 2 条/);
    }
    assert.throws(() => parse(Array(13).fill(action)), /超过 12 条/);
});

test('拒绝重复楼号、重复分支标识或乱序输入', () => {
    assert.throws(() => buildRequest([rows[0], rows[0]]), /递增/);
    assert.throws(() => parseReply('[]', [rows[0], { ...rows[1], key: rows[0].key }]), /唯一标识/);
    assert.throws(() => parseReply('[]', [...rows].reverse()), /递增/);
});

test('通用角色主题与安然主题分别沿用本地识别的称呼', () => {
    const regular = buildRequest(rows, [], { anran: false });
    assert.match(regular, /玩家替角色吹头发/);
    assert.match(regular, /角色的口味·辣/);
    assert.doesNotMatch(regular, /她替玩家挑衣服/);
    assert.match(buildRequest(rows, [], { anran: true }), /她替玩家挑衣服/);
});
