import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toRows, liveNotes } from '../journal.js';

const ai = mes => ({ is_user: false, mes });
const user = mes => ({ is_user: true, mes });
const system = mes => ({ is_system: true, mes });
const update = '<UpdateVariable><Analysis>analysis</Analysis><JSONPatch>[{"op":"delta","value":5}]</JSONPatch></UpdateVariable>';
const chat = [ai('早。'), user('吃饭吗？'), ai('一起去食堂。'), user('好'), ai('老位置见。')];
const keysOf = messages => toRows(messages).map(row => row.key);
const noteAt = row => ({ source: row.key, text: row.text });

test('read only selected raw messages and retain original floor numbers', () => {
    const raw = [
        system('hidden'),
        { ...ai('  早上好 🍳  '), swipe_id: 1, swipes: ['discarded', 'stale'], extra: { reasoning: 'private' } },
        ai(update), user('Good morning!\r\n\t饭呢？'), system('more'), null, ai(null), ai(' '),
    ];
    const snapshot = structuredClone(raw);
    const rows = toRows(raw);
    assert.deepEqual(rows.map(({ key, ...rest }) => rest), [
        { index: 1, role: 'assistant', text: '早上好 🍳' },
        { index: 3, role: 'user', text: 'Good morning! 饭呢？' },
    ]);
    assert.deepEqual(rows.map(row => row.key), keysOf([ai('早上好 🍳'), user('Good morning! 饭呢？')]));
    assert.deepEqual(raw, snapshot);
    assert.deepEqual(toRows(undefined), []);
});

test('ignore updates, scratch reasoning, panel markup and code without losing the story', () => {
    const blocks = [
        update, '<VariableUpdate x="1">data</variableupdate>', '<UPDATE>\ninfo\n</UPDATE>',
        '<Analysis>analysis</Analysis><jsonpatch>[]</jsonpatch>', '<think>plan\nmore</think>',
        '<THINKING source="model">two</THINKING>', '<reasoning>why?</reasoning>',
        '<status_current_variables>old state</status_current_variables>', '<StatusPlaceHolderImpl/>',
        '<details><summary>notes</summary>details</details>', '<!--comment-->',
        '```HTML\r\n<div>menu</div>\r\n```', '~~~html\ncard\n~~~', '```\n<div>panel</div>\n```',
        '<!DOCTYPE html><html><body>UI</body></html>', '<script>tools()</script><style>#panel {}</style>',
    ];
    const expected = toRows([ai('开头 结尾')]);
    for (const block of blocks) {
        assert.deepEqual(toRows([ai('开头 ' + block + ' <q>结尾</q>')]), expected, block);
        assert.deepEqual(toRows([ai(block)]), [], block);
    }
    assert.equal(toRows([user('1 < 3, 4 > 2。')])[0].text, '1 < 3, 4 > 2。');
});

test('unfinished auxiliary blocks and standalone status lines never become story', () => {
    for (const tail of ['<UpdateVariable>partial', '<think>\npartial', '<Analysis>partial', '```html\n<div>']) {
        assert.deepEqual(toRows([ai('回家了。' + tail)]), toRows([ai('回家了。')]));
    }
    assert.deepEqual(toRows([ai('<think/>正文')]), toRows([ai('正文')]));
});

test('branch shares only the actual narrative prefix, even with inherited chat metadata', () => {
    const rows = toRows(chat);
    const root = { source: 'root' };
    const pending = { source: rows[0].key, through: rows[3].key };
    const inherited = [root, noteAt(rows[1]), pending, noteAt(rows[4])];
    const shortBranch = toRows(chat.slice(0, 3));
    assert.deepEqual(shortBranch, rows.slice(0, 3));
    assert.deepEqual(liveNotes(inherited, shortBranch), inherited.slice(0, 2));
    assert.deepEqual(liveNotes(inherited, toRows([...chat.slice(0, 3), user('换个地方')])), inherited.slice(0, 2));
    assert.deepEqual(liveNotes(inherited, rows.slice(0, 4)), inherited.slice(0, 3));
    assert.deepEqual(liveNotes(inherited, rows), inherited);
    assert.deepEqual(liveNotes(inherited, []), [root]);
});

for (const mode of ['swipe', 'regenerate']) {
    test(mode + ' omits exactly the replaced reply, including blank and status-only candidate slots', () => {
        const prefix = toRows(chat);
        const alternatives = [ai('replaced'), ai(''), ai('  '), ai(update), ai('<think>still computing'), ai(null)];
        for (const alternative of alternatives) {
            assert.deepEqual(toRows([...chat, alternative, system('notice')], mode), prefix);
        }
        const endsWithUser = chat.slice(0, -1);
        assert.deepEqual(toRows(chat, mode), prefix.slice(0, -1));
        assert.deepEqual(toRows(endsWithUser, mode), prefix.slice(0, -1));
        assert.deepEqual(toRows([...endsWithUser, system('notice')], mode), prefix.slice(0, -1));
        assert.deepEqual(toRows([system('header')], mode), []);
        assert.deepEqual(toRows([], mode), []);
    });
}

test('continue retains the current answer and switching an old swipe back restores its history', () => {
    const rows = toRows(chat);
    const notes = rows.map(noteAt);
    const edited = structuredClone(chat);
    edited[2] = { ...ai('我吃过了。'), swipe_id: 1, swipes: [chat[2].mes, '我吃过了。'] };
    assert.deepEqual(toRows(chat, 'continue'), rows);
    assert.deepEqual(liveNotes(notes, toRows(edited)), notes.slice(0, 2));
    edited[2].mes = chat[2].mes;
    edited[2].swipe_id = 0;
    assert.deepEqual(liveNotes(notes, toRows(edited)), notes);
    edited[2].swipes = ['same candidate, renumbered', chat[2].mes];
    edited[2].swipe_id = 1;
    assert.deepEqual(toRows(edited), rows);
});

test('role changes, deletion, insertion and old edits invalidate dependent notes only', () => {
    const rows = toRows(chat);
    const notes = rows.map(noteAt);
    for (const changes of [[], [user(chat[2].mes)], [ai('新内容')], [ai('变了'), chat[2]]]) {
        const next = toRows([...chat.slice(0, 2), ...changes, ...chat.slice(3)]);
        assert.deepEqual(liveNotes(notes, next), notes.slice(0, 2));
    }
    assert.deepEqual(keysOf([chat[0], system('通知'), ...chat.slice(1)]), keysOf(chat));
    const metadataOnly = structuredClone(chat);
    metadataOnly[2].mes += update;
    assert.deepEqual(toRows(metadataOnly), rows);
    assert.equal(new Set(keysOf([ai('好'), ai('好'), ai('好')])).size, 3);
});

test('reject missing or invalid source and mismatched batch end, keep root and matching records in order', () => {
    const rows = toRows(chat);
    const kept = [{ source: 'root', through: 'root' }, { source: rows[0].key, through: rows[1].key }];
    const mixed = [kept[0], null, {}, { source: 'not-here' }, kept[1], { source: 'root', through: 'future' }];
    const snapshot = structuredClone(mixed);
    assert.deepEqual(liveNotes(mixed, rows), kept);
    assert.deepEqual(mixed, snapshot);
    assert.deepEqual(liveNotes(undefined, rows), []);
});

test('500 long multilingual messages preserve common prefixes and non-BMP characters', () => {
    const block = '👨‍👩‍👧 范安然—试试衣服。Try it on. '.repeat(50);
    const many = Array.from({ length: 500 }, (_, i) => (i % 2 ? user : ai)(block + i + update));
    const first = keysOf(many);
    assert.equal(new Set(first).size, 500);
    assert.deepEqual(keysOf([...many, user('再来一件')]).slice(0, 500), first);
    many[245].mes += '🌙';
    const second = keysOf(many);
    assert.deepEqual(first.slice(0, 245), second.slice(0, 245));
    assert.ok(first.slice(245).every((key, i) => key !== second[245 + i]));
});