// Run with Node 22.4+ and Chromium / Edge. Optional SM_BROWSER selects a browser.
// Serves only the plugin modules and an in-memory mock. No SillyTavern server needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
assert.equal(manifest.generate_interceptor, 'sharedMomentsIntercept');
const assets = new Map(readdirSync(root).filter(n => /\.(js|css)$/.test(n))
    .map(n => ['/' + n, readFileSync(join(root, n))]));
assert.ok(assets.has('/index.js') && assets.has('/' + manifest.css), 'plugin entry or stylesheet missing');

// This function runs inside a temporary browser profile. Names and argument
// order match the relevant SillyTavern 1.18 events, including chat_id_changed.
function mockHost() {
    const listeners = new Map();
    const fixture = window.fixture = { prompts: new Map(), calls: [], domWrites: 0, errors: [], saves: 0 };
    window.addEventListener('error', e => fixture.errors.push(e.message || 'resource error'));
    window.addEventListener('unhandledrejection', e => fixture.errors.push(String(e.reason)));
    document.addEventListener('securitypolicyviolation', e => fixture.errors.push(e.blockedURI));
    new MutationObserver(changes => { fixture.domWrites += changes.length; })
        .observe(document.querySelector('#chat'), { subtree: true, childList: true, characterData: true, attributes: true });
    const context = {
        chat: [
            { name: '范安然', is_user: false, mes: '明天早上有课，穿哪件？' },
            { name: '玩家', is_user: true, mes: '我把明天要穿的衣服从衣柜里拿出来，等她帮我挑。' },
        ],
        characters: [{ name: '范安然', avatar: 'test.png' }, { name: '范安然', avatar: 'peer.png' }],
        characterId: 0, groupId: null, name1: '玩家', name2: '范安然', chatId: 'offline-smoke',
        getCurrentChatId: () => context.chatId,
        eventTypes: {
            APP_READY: 'app_ready', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chatLoaded',
            CHAT_DELETED: 'chat_deleted', GENERATION_STARTED: 'generation_started',
            GENERATION_ENDED: 'generation_ended', GENERATION_STOPPED: 'generation_stopped',
            MESSAGE_RECEIVED: 'message_received', MESSAGE_EDITED: 'message_edited',
            MESSAGE_DELETED: 'message_deleted', MESSAGE_SENT: 'message_sent',
            MESSAGE_SWIPE_DELETED: 'message_swipe_deleted', MESSAGE_SWIPED: 'message_swiped',
            MESSAGE_UPDATED: 'message_updated', CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
            CHARACTER_FIRST_MESSAGE_SELECTED: 'character_first_message_selected',
        },
        eventSource: {
            on(key, fn) {
                if (!listeners.has(key)) listeners.set(key, new Set());
                listeners.get(key).add(fn);
            },
            off(key, fn) { listeners.get(key)?.delete(fn); },
            removeListener(key, fn) { this.off(key, fn); },
            async emit(key, ...args) { for (const fn of [...(listeners.get(key) ?? [])]) await fn(...args); },
        },
        chatMetadata: JSON.parse(sessionStorage.getItem('test.png') || '{}'),
        async saveMetadata() {
            fixture.saves++;
            const key = context.characters[context.characterId].avatar;
            if (!fixture.dropSave) sessionStorage.setItem(key, JSON.stringify(context.chatMetadata));
        },
        setExtensionPrompt(key, text) { fixture.prompts.set(key, text); },
        async generateRaw({ prompt }) {
            fixture.calls.push(prompt);
            return fixture.reply ? fixture.reply() : '[]';
        },
    };
    fixture.chatBefore = JSON.stringify(context.chat);
    window.SillyTavern = { getContext: () => context };
}

async function exercise(reloaded) {
    const host = SillyTavern.getContext();
    const emit = (name, ...args) => host.eventSource.emit(host.eventTypes[name], ...args);
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const pause = (ms = 20) => new Promise(r => setTimeout(r, ms));
    async function until(ready, message) {
        for (let i = 0; !ready() && i < 40; i++) await pause();
        check(ready(), message);
    }
    const panel = () => document.querySelector('#extensions_settings2 #shared-moments-panel');
    const inject = async () => {
        fixture.prompts.clear();
        await globalThis.sharedMomentsIntercept([], 8192, () => {}, 'normal');
        return [...fixture.prompts.values()].filter(Boolean).join('\n');
    };
    await import('/index.js');
    await emit('APP_READY');
    await until(panel, 'settings panel missing');
    await import('/index.js?second-instance');
    await emit('CHAT_CHANGED', host.chatId);
    await pause();
    check(document.querySelectorAll('#shared-moments-panel').length === 1, 'duplicate settings panels');
    check(panel()?.tagName === 'DETAILS', 'panel not in settings');
    panel().open = true;
    const find = selector => panel().querySelector(selector);
    const [enabled, , auto] = panel().querySelectorAll('.sm-switches input[type=checkbox]');
    const form = find('.sm-form'), fold = form.closest('details'), preview = find('.sm-prompt').closest('details');
    const topic = find('[aria-label="话题"]'), content = find('[aria-label="记忆内容"]');
    const tags = find('[aria-label="检索词"]'), kind = find('[aria-label="记忆类型"]');
    const query = find('[aria-label="搜索记忆"]'), filter = find('[aria-label="筛选记忆"]');
    const status = find('.sm-status'), extract = find('.sm-extract button');
    check(enabled && auto && !auto.checked, 'automation restored without consent');
    if (!reloaded) {
        check(!enabled.checked && !await inject(), 'memory must start off');
        enabled.click();
        await until(() => fixture.saves && !enabled.disabled, 'toggle not submitted');
    } else {
        check(enabled.checked, 'enabled state lost on reload');
    }
    check((await inject()).includes('衣服'), 'missing Anran clothing memory');
    check([...fixture.prompts.values()].filter(Boolean).length === 1, 'more than one memory block');
    const note = '临出门会帮他把衬衫领子翻正。';
    if (!reloaded) {
        fold.open = true;
        topic.value = '整理领口';
        content.value = note;
        tags.value = '衣柜';
        form.requestSubmit();
        await pause();
        check((await inject()).includes(note), 'manual habit missing');
        const toggle = () => [...panel().querySelectorAll('.sm-item')]
            .find(row => row.textContent.includes(note))?.querySelector('button');
        check(toggle(), 'missing manual habit in settings');
        toggle().click();
        await pause();
        check(!(await inject()).includes(note), 'muted habit still injected');
        toggle().click();
        await pause();
    }
    const recalled = await inject();
    check(recalled.split(note).length === 2, 'manual habit missing or duplicated after unmute/reload');
    check(fixture.calls.length === 0, 'unexpected model call');
    fold.open = preview.open = true;
    await pause();
    const widths = [document.documentElement, document.querySelector('#extensions_settings2'), panel(), form]
        .map(el => [el.clientWidth, el.scrollWidth]);
    check(widths.every(([client, scroll]) => client > 0 && scroll <= client + 1),
        'horizontal overflow at ' + innerWidth + 'px: ' + JSON.stringify(widths));

    // Two identically named characters, both enabled, with identically named chats.
    const primary = { characterId: 0, chat: host.chat, chatMetadata: host.chatMetadata };
    const peer = { characterId: 1, chat: [{ mes: '今天才认识。', is_user: true }],
        chatMetadata: structuredClone(host.chatMetadata) };
    const select = async chat => {
        Object.assign(host, chat);
        await emit('CHAT_CHANGED', host.chatId);
    };
    const arm = async () => {
        check(!auto.checked && !auto.disabled, 'cannot enable automation');
        auto.click();
        await until(() => auto.checked && !auto.disabled, 'automation did not turn on');
    };
    await arm();
    const staleMute = find('.sm-item button');
    kind.value = 'fact';
    topic.value = '旧话题';
    content.value = '旧聊天的草稿';
    tags.value = query.value = '检索';
    filter.value = 'fact';
    await select(peer);
    check(!auto.checked && enabled.checked, 'automation inherited by same-name chat');
    check(!topic.value && !content.value && !tags.value && !query.value && filter.value === 'all'
        && kind.value === 'habit' && !fold.open && !preview.open, 'same-name draft or filters leaked');
    check(!panel().textContent.includes(note), 'same-name prompt or manual memory leaked');
    const saves = fixture.saves;
    staleMute.click();
    check(fixture.saves === saves, 'detached button changed new chat');
    // Host state can switch before the CHAT_CHANGED notification reaches us.
    fold.open = true;
    topic.value = '不可提交';
    content.value = '尚未收到切卡事件';
    Object.assign(host, primary);
    form.requestSubmit();
    await emit('CHAT_CHANGED', host.chatId);
    check(fixture.saves === saves && !topic.value && !auto.checked, 'stale submission or restored grant');
    // A late rejected extraction must not put errors into the next chat.
    let finish;
    fixture.reply = () => new Promise(resolve => { finish = resolve; });
    extract.click();
    await until(() => finish, 'manual request not started');
    await select(peer);
    const statusBefore = status.textContent;
    finish('[]');
    await until(() => !enabled.disabled, 'panel stayed locked after chat switch');
    check(fixture.saves === saves && status.textContent === statusBefore, 'late result affected another chat');
    fixture.reply = undefined;

    // A swallowed host error cannot be observed by the extension.
    fixture.dropSave = true;
    fold.open = true;
    topic.value = '只在页面中';
    content.value = '模拟酒馆未写盘。';
    form.requestSubmit();
    await pause();
    fixture.dropSave = false;
    check(status.textContent.includes('无法确认') && !status.textContent.includes('已保存'), 'false persistence claim');

    // Simulate both host event orders. The host alone mutates the synthetic array.
    const expected = structuredClone(host.chat);
    let next = 0;
    function append(is_user) {
        const message = { is_user, mes: '离线正文第' + ++next + '条。' };
        host.chat.push(message);
        expected.push(structuredClone(message));
    }
    async function generate(mode) {
        await emit('GENERATION_STARTED', 'normal', {}, false);
        await inject();
        if (mode !== 'failed') append(false);
        if (mode === 'stopped') await emit('GENERATION_STOPPED');
        if (mode === 'stream') await emit('GENERATION_ENDED', host.chat.length);
        if (mode !== 'failed') {
            await emit('MESSAGE_RECEIVED', host.chat.length - 1, 'normal');
            await emit('CHARACTER_MESSAGE_RENDERED', host.chat.length - 1, 'normal');
        }
        if (mode !== 'stream') await emit('GENERATION_ENDED', host.chat.length);
        await pause(490);
    }
    const beforeAuto = fixture.calls.length;
    check(beforeAuto === 1, 'unexpected extra requests before automation');
    await arm();
    for (let i = 0; i < 14; i++) append(i % 2 === 0);
    // Exercise the ordinary and streaming event orders on different viewports.
    // Each check waits past the controller's actual 400 ms timer.
    await generate(reloaded ? 'stopped' : 'failed');
    check(fixture.calls.length === beforeAuto, 'failed or stopped generation triggered automation');
    if (reloaded) fixture.reply = () => { throw new Error('synthetic failure'); };
    await generate(reloaded ? 'stream' : 'normal');
    const request = fixture.calls.at(-1);
    check(fixture.calls.length === beforeAuto + 1 && request.includes('离线正文第12条')
        && !request.includes('离线正文第13条'), 'wrong automatic batch or duplicate event handling');
    if (reloaded) {
        check(!auto.checked, 'stream failure did not revoke automation');
        await generate('normal');
        check(fixture.calls.length === beforeAuto + 1, 'failed extraction retried without consent');
    } else {
        check(auto.checked, 'successful extraction turned automation off');
        // Revoking consent while a request is in flight drops its result.
        finish = undefined;
        fixture.reply = () => new Promise(resolve => { finish = resolve; });
        for (let i = 0; i < 12; i++) append(i % 2 === 0);
        const beforeCancel = fixture.saves;
        await generate('stream');
        await until(() => finish, 'stream did not start extraction');
        check(auto.checked && !auto.disabled, 'cannot stop automatic extraction during request');
        auto.click();
        finish('[]');
        await until(() => !enabled.disabled, 'panel stayed locked after cancellation');
        check(!auto.checked && fixture.saves === beforeCancel, 'cancelled extraction persisted');
    }
    check(JSON.stringify(host.chat) === JSON.stringify(expected), 'host transcript changed');
    await select(primary);
    await arm(); // The next real page reload must not restore this consent.
    await pause();
    check(JSON.stringify(host.chat) === fixture.chatBefore, 'original chat text changed');
    check(fixture.domWrites === 0 && document.querySelectorAll('#chat .mes').length === 1, 'chat DOM changed');
    check(document.querySelectorAll('#shared-moments-panel').length === 1, 'duplicate panel after switching');
    check(!fixture.errors.length, fixture.errors.join('; '));
    return { width: innerWidth, reloaded, panelWidth: panel().clientWidth, mockCalls: fixture.calls.length,
        domWrites: fixture.domWrites, sameNameSwitch: true, failedGenerationCalls: 0 };
}

assets.set('/mock-host.js', '(' + mockHost.toString() + ')()');
assets.set('/', '<!doctype html><html lang="zh"><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>*{box-sizing:border-box}body{margin:0;padding:8px;font:16px sans-serif}' +
    '#extensions_settings2{width:100%;max-width:560px}</style>' +
    '<link rel="stylesheet" href="/' + manifest.css + '"><link rel="icon" href="data:,">' +
    '<div id="extensions_settings2"></div><div id="chat"><div class="mes">原始聊天内容</div></div>' +
    '<script src="/mock-host.js"></script></html>');
const unexpected = [];
const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (req.method !== 'GET' || !assets.has(path)) {
        unexpected.push(req.method + ' ' + path);
        res.writeHead(404).end();
        return;
    }
    const mime = path === '/' ? 'text/html' : path.endsWith('.css') ? 'text/css' : 'text/javascript';
    res.writeHead(200, {
        'Content-Type': mime + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'none'",
    }).end(assets.get(path));
});

const cache = join(process.env.LOCALAPPDATA || tmpdir(), 'ms-playwright');
const shells = existsSync(cache) ? readdirSync(cache).filter(n => n.startsWith('chromium_headless_shell-'))
    .sort().reverse().map(n => join(cache, n, 'chrome-win', 'headless_shell.exe')) : [];
const browser = [process.env.SM_BROWSER, ...shells,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(p => p && existsSync(p));
assert.ok(browser, 'Set SM_BROWSER to the path of a Chromium-based browser');
const temp = resolve(tmpdir());
const profile = mkdtempSync(join(temp, 'shared-moments-smoke-'));
let child, socket;
try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    child = spawn(browser, [
        '--headless=new', '--disable-gpu', '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-networking', '--disable-sync',
        '--disable-extensions', '--disable-component-update', '--no-first-run', '--no-default-browser-check',
        '--proxy-server=http://127.0.0.1:9', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--remote-debugging-port=0', '--user-data-dir=' + profile,
        ...(/headless_shell/i.test(browser) ? ['--in-process-gpu', '--single-process'] : []), 'about:blank',
    ], { windowsHide: true, stdio: 'ignore' });
    await once(child, 'spawn');
    const portFile = join(profile, 'DevToolsActivePort');
    for (let i = 0; !existsSync(portFile) && i < 120 && child.exitCode === null; i++) await sleep(100);
    assert.ok(existsSync(portFile), 'browser did not start: ' + basename(browser));
    const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
    const list = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) });
    const target = (await list.json()).find(item => item.type === 'page');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
    let id = 0;
    const pending = new Map();
    socket.onclose = () => {
        for (const finish of pending.values()) finish({ error: { message: 'Browser disconnected during test' } });
        pending.clear();
    };
    socket.onmessage = e => {
        const msg = JSON.parse(e.data);
        if (pending.has(msg.id)) {
            pending.get(msg.id)(msg);
            pending.delete(msg.id);
        }
    };
    function send(method, params = {}) {
        return new Promise((accept, reject) => {
            const seq = ++id;
            const timer = setTimeout(() => reject(new Error('CDP timeout: ' + method)), 10000);
            pending.set(seq, msg => {
                clearTimeout(timer);
                if (msg.error) reject(new Error(msg.error.message)); else accept(msg.result);
            });
            socket.send(JSON.stringify({ id: seq, method, params }));
        });
    }
    async function evaluate(expression) {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    }
    await send('Page.enable');
    for (const width of [1440, 375]) {
        const mobile = width < 700;
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile });
        await send(mobile ? 'Page.reload' : 'Page.navigate', mobile ? { ignoreCache: true } : { url });
        for (let i = 0; i < 80; i++) {
            await sleep(50);
            if (await evaluate('document.readyState === "complete" && !!window.fixture && !window.hasRun')) break;
        }
        const result = await evaluate('window.hasRun = true; (' + exercise.toString() + ')(' + mobile + ')');
        assert.equal(result.width, width);
        console.log('browser smoke OK', result);
    }
    assert.deepEqual(unexpected, []);
} finally {
    if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ id: -1, method: 'Browser.close' }));
        socket.close();
    }
    if (child?.pid && child.exitCode === null) {
        await once(child, 'exit', { signal: AbortSignal.timeout(2000) }).catch(() => child.kill());
    }
    server.close();
    server.closeAllConnections();
    if (dirname(profile) === temp && /^shared-moments-smoke-[a-z0-9]{6}$/i.test(basename(profile))) {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}
