import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../rules.js';

function rows(...messages) {
    return messages.map((message, index) => ({
        index, key:'s'+index, role:message.startsWith('>') ? 'assistant' : 'user', text:message.replace(/^>/,''),
    }));
}
const scan = (...args) => detect(rows(...args), {anran:true});
const topics = (...args) => scan(...args).map(x => x.topic);
const states = (...args) => scan(...args).map(x => x.state);

test('two-way actions use the person in the sentence', () => {
    for (const [text, topic] of [
        ['我替她吹头发。','玩家替她吹头发'],
        ['*我拿起吹风机，帮她把头发吹干了。*','玩家替她吹头发'],
        ['>你正替她吹着头发。','玩家替她吹头发'],
        ['>安然顺手帮你吹干了头发。','她替玩家吹头发'],
        ['>范安然帮你挑好了今天出门穿的衣服。','她替玩家挑衣服'],
        ['她给我挑了一件衬衫。','她替玩家挑衣服'],
        ['我等她回来一起吃晚饭。','玩家等她吃饭'],
        ['>她等你下课再吃饭。','她等玩家吃饭'],
        ['>饭饭给你带了份早饭。','她给玩家带早餐'],
        ['我给她捎了一杯奶茶。','玩家给她带奶茶'],
        ['>她帮你改好了裤脚。','她替玩家改衣服'],
    ]) assert.deepEqual(topics(text), [topic], text);
});

test('generic mode excludes names and card-specific matches', () => {
    assert.deepEqual(detect(rows('我替她吹头发。','>范安然替你挑衣服。','>她帮你改裤脚。')).map(x=>x.topic), ['玩家替角色吹头发']);
});

test('one continuing action has one anchor, new days reset it', () => {
    const r = scan('我替她吹头发。','>你在给她吹头发。','我继续帮她吹头发。','第二天，我给她吹头发。','>次日清晨，你替她吹头发。');
    assert.deepEqual(r.map(x=>x.scene), ['s0','s0','s0','s3','s4']);
    for (const e of r) {
        assert.equal(e.kind,'habit');
        assert.equal(e.state,undefined);
        assert.ok(e.tags.length <= 5 && e.text.length <=80);
        assert.doesNotMatch(e.text,/习惯|每次|一直|常常/);
    }
});

test('reported, requested, hypothetical or denied actions are not observations', () => {
    for (const text of [
        '我没有给她吹头发。','如果她洗了头，我给她吹头发。','假如我帮她吹头发，你会怎么想？',
        '我想给她吹头发。','我准备给她吹头发。','我给她吹头发好吗？','我要帮她吹头发。','我给她吹头发吧。',
        '我梦见自己给她吹头发。','还记得上次我帮她吹头发吗？','昨天我给她吹了头发。','我给她吹头发这件事从未发生。',
        '我给她吹头发，只是开玩笑。','我给她吹头发？别逗啦。','我说过给她吹头发。','她说起我替她吹头发的事。',
        '我帮钟敏吹头发。','>钟敏给你带来了早餐。','>她给何嘉树带了早餐。','我给她妈妈带了早饭。',
        '>她明天给你带早餐。','我今天先不帮她吹头发了。','我喜欢你的衣服。','我喜欢你做的饭。',
        '我还没向她表白。','我打算向她表白。','我爱吃辣子鸡。','这次我不吃辣。','我今天不吃辣。'
    ]) assert.deepEqual(scan(text), [], text);
});

test('permanent change is separate from one-day exception', () => {
    assert.deepEqual(states('我给她吹头发。','今天我不帮她吹头发。','我以后不再帮她吹头发。','我重新开始给她吹头发。'),[undefined,'stopped','active']);
    assert.deepEqual(states('>她不再替你挑衣服了。','>她又开始替你挑衣服了。'),['stopped','active']);
});

test('food preferences preserve the subject, polarity and stable topic', () => {
    const r = scan('我喜欢吃辣。','我不吃辣。','>“我不喜欢香菜。”','>你不喝咖啡。');
    assert.deepEqual(r.map(x=>x.topic), ['玩家的口味·辣','玩家的口味·辣','她的口味·香菜','玩家的口味·咖啡']);
    assert.equal(r[1].text,'玩家不吃辣。');
});

test('a plan needs a real commitment and is not a completed action', () => {
    assert.deepEqual(states('我们约好周六去看电影。','>周六，我们如约去看电影。'), ['open','done']);
    assert.deepEqual(states('我们说好下周末去古着店。','>我们取消了去古着店的计划。'), ['open','cancelled']);
    assert.deepEqual(scan('我们要不要一起去看电影？','我们还没约好去看电影。'), []);
});

test('confession keeps direction and remains pending until acknowledged', () => {
    assert.deepEqual(states('我认真地向她表白了。','>“我得想想。”','>她接受了你的表白。'),['open','done']);
    assert.deepEqual(states('我喜欢你。','>“我只把你当兄弟。”'),['open','cancelled']);
    assert.deepEqual(states('>安然向你表白了。','我婉拒了她的告白。'),['open','cancelled']);
    assert.deepEqual(states('我喜欢你。','>她笑了笑，继续吃饭。','>你们正式在一起了。'),['open','done']);
    assert.deepEqual(scan('我们在一起吧。','她没有接受我的表白。','她说她喜欢别人。'),[]);
});

test('attributed quotes, hypotheticals, and one-time stops are not facts', () => {
    for (const message of [
        '钟敏说：“我喜欢你。”','>钟敏说：“我喜欢你。”','“我不吃辣。”钟敏说。',
        '她说：“我喜欢你。”','“我喜欢你。”我开玩笑地说。','我没想过以后不帮她吹头发。',
        '我今天不再帮她吹头发。','我给她吹头发这件事，我只在嘴上说说。','>她以为你给她带早餐。',
    ]) assert.deepEqual(scan(message),[],message);
    assert.deepEqual(states('我向她表白了，她拒绝了我。'),['open','cancelled']);
    assert.deepEqual(states('我向她表白了，她答应了。'),['open','done']);
    assert.deepEqual(states('我喜欢你。','>范安然说：“我也喜欢你。”','我喜欢你。'),['open','done']);
});

