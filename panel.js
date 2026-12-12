// Mounted only in the extension settings column.
const ROOT = 'shared-moments-panel';
const INSTANCE = Symbol.for('shared-moments.panel');
const kinds = { habit: '习惯', event: '经历', fact: '事实', promise: '约定', base: '内置习惯' };
const sources = { local: '本地识别', manual: '手动添加', ai: '模型整理', base: '安然内置' };

function el(tag, cls = '', text = '') {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
}

function button(label) {
    const node = el('button', 'sm-action', label);
    node.type = 'button';
    return node;
}

function input(label, hint, max) {
    const node = el('input', 'sm-input');
    node.type = 'text';
    node.autocomplete = 'off';
    node.setAttribute('aria-label', label);
    node.placeholder = hint;
    if (max) node.maxLength = max;
    return node;
}

function select(label, entries) {
    const node = el('select', 'sm-input');
    node.setAttribute('aria-label', label);
    for (const [value, name] of Object.entries(entries)) {
        const option = el('option', '', name);
        option.value = value;
        node.append(option);
    }
    return node;
}

function fold(label) {
    const node = el('details', 'sm-fold');
    node.append(el('summary', '', label));
    return node;
}

function buildPanel(host, api) {
    const root = el('details');
    root.id = ROOT;
    const title = el('summary', 'sm-title', '相处记忆');
    const badge = el('span', 'sm-badge');
    title.append(badge);
    const body = el('div', 'sm-body');
    const chat = el('div', 'sm-chat');
    const switches = el('div', 'sm-row sm-switches');
    function toggle(key, text) {
        const label = el('label');
        const box = el('input');
        box.type = 'checkbox';
        box.addEventListener('change', () => {
            const checked = box.checked;
            run(() => api.set(key, checked), undefined, key === 'auto' && !checked);
        });
        label.append(box, el('span', '', text));
        switches.append(label);
        return box;
    }
    const enabled = toggle('enabled', '为本聊天启用记忆');
    const anran = toggle('anran', '安然内置习惯');
    const auto = toggle('auto', '本次聊天自动整理');
    const offHint = el('div', 'sm-note', '启用后会在本地识别相处习惯，聊天时将相关记忆加入提示词。默认不会额外调用模型。');
    const autoNotice = el('div', 'sm-note', '自动整理仅在本页当前聊天有效，切换聊天、刷新页面或整理失败后关闭。从开启时算起，保留最近 2 条正文，每次将 12 条未整理正文和已有话题发送给当前模型，可能产生费用。');
    autoNotice.id = ROOT + '-auto';
    auto.setAttribute('aria-describedby', autoNotice.id);
    const status = el('div', 'sm-status');
    status.setAttribute('role', 'status');
    const controls = el('div', 'sm-row sm-filters');
    const query = input('搜索记忆', '搜索话题或内容');
    query.type = 'search';
    const filter = select('筛选记忆', { all: '全部记忆', ...kinds, muted: '已暂停使用' });
    controls.append(query, filter);
    const list = el('div', 'sm-list');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', '当前聊天的记忆');

    const addBox = fold('手动添加');
    const form = el('form', 'sm-form');
    const fields = el('div', 'sm-row sm-filters');
    const { habit, event, fact, promise } = kinds;
    const kind = select('记忆类型', { habit, event, fact, promise });
    const topic = input('话题', '话题，如周六早餐', 32);
    topic.required = true;
    fields.append(topic, kind);
    const content = el('textarea', 'sm-input');
    content.rows = 2;
    content.maxLength = 120;
    content.required = true;
    content.setAttribute('aria-label', '记忆内容');
    content.placeholder = '具体发生了什么？最多 120 字';
    const tags = input('检索词', '检索词（选填），用逗号分隔');
    const save = button('添加到当前聊天');
    save.type = 'submit';
    const hint = el('div', 'sm-note');
    form.append(fields, content, tags, hint, save);
    addBox.append(form);
    const preview = fold('上次加入提示词的记忆');
    const prompt = el('pre', 'sm-prompt');
    preview.append(prompt);
    const analysis = el('div', 'sm-extract');
    const extract = button('用当前模型整理最近 12 楼');
    const notice = el('div', 'sm-note', '手动整理会将最近 12 条有效正文中尚未整理的部分和已有话题发送给当前模型，可能产生费用。');
    notice.id = ROOT + '-notice';
    extract.setAttribute('aria-describedby', notice.id);
    analysis.append(notice, extract);
    const storage = el('div', 'sm-note sm-storage', '记忆随聊天交给酒馆保存。面板只能显示当前状态，重要记录请重新加载聊天后核对。');
    body.append(chat, switches, offHint, autoNotice, status, controls, list, addBox, preview, analysis, storage);
    root.append(title, body);
    host.append(root);

    let view;
    let pending;
    function message(text = '', error = false) {
        status.textContent = text;
        status.classList.toggle('sm-error', error);
    }

    // A draft or a stale list action must never target a newly selected chat.
    async function run(action, done, stopAuto = false) {
        const current = api.view();
        if (pending || (current.busy && !(stopAuto && current.auto)) || !current.available ||
            !current.sessionId || current.sessionId !== view.sessionId || current.enabled !== view.enabled) {
            refresh();
            return;
        }
        // An old completion stays invalid even after a round trip to the same chat.
        const operation = Symbol();
        pending = operation;
        const active = () => pending === operation && current.sessionId === api.view().sessionId;
        message();
        try {
            const result = action();
            refresh();
            const value = await result;
            if (active()) done?.(value);
        } catch (error) {
            if (active()) message(error?.message || '操作未完成，请重试。', true);
        } finally {
            if (pending === operation) {
                pending = undefined;
                refresh();
            }
        }
    }

    function renderList() {
        const term = query.value.trim().toLowerCase();
        const matches = view.available && view.enabled ? view.items.filter(item =>
            (filter.value === 'all' || (filter.value === 'muted' ? item.muted : filter.value === item.kind)) &&
            [item.topic, item.text, item.state, sources[item.origin]].join(' ').toLowerCase().includes(term)
        ) : [];
        const nodes = matches.map(item => {
            const row = el('div', 'sm-item');
            row.setAttribute('role', 'listitem');
            row.classList.toggle('sm-muted', !!item.muted);
            const header = el('div', 'sm-row sm-item-head');
            const mute = button(item.muted ? '恢复使用' : '暂停使用');
            mute.disabled = !!pending || view.busy;
            mute.setAttribute('aria-label', mute.textContent + '「' + item.topic + '」');
            mute.addEventListener('click', () => {
                if (list.contains(mute)) run(() => api.mute(item.id, !item.muted));
            });
            header.append(el('strong', '', item.topic || kinds[item.kind]), mute);
            const meta = [kinds[item.kind], sources[item.origin], item.state];
            if (item.count > 0) meta.push(item.count + ' 次');
            if (item.origin !== 'base' && Number.isInteger(item.at) && item.at >= 0) meta.push('第 ' + item.at + ' 楼');
            if (item.muted) meta.push('已暂停使用');
            row.append(header, el('div', 'sm-text', item.text), el('div', 'sm-note', meta.filter(Boolean).join(' · ')));
            return row;
        });
        if (!nodes.length && view.available && view.enabled) {
            nodes.push(el('div', 'sm-empty', view.items.length ? '没有符合条件的记忆。' : '还没有记忆。可以手动添加一条。'));
        }
        list.replaceChildren(...nodes);
    }

    function refresh() {
        const next = api.view();
        const changed = !view || next.sessionId !== view.sessionId || next.available !== view.available;
        if (changed && view) {
            pending = undefined;
            form.reset();
            filter.value = 'all';
            query.value = '';
            list.scrollTop = 0;
            prompt.scrollTop = 0;
            preview.open = addBox.open = false;
        }
        if (changed || next.status !== view.status) message(next.status || '');
        view = next;
        const locked = !!pending || view.busy || !view.available;
        badge.textContent = !view.available ? '未选择聊天' : !view.enabled ? '已关闭' : view.busy ? '处理中…' : view.items.length + ' 条';
        chat.textContent = view.available ? view.name : '请先打开单人聊天。';
        enabled.checked = !!view.enabled;
        anran.checked = !!view.anran;
        auto.checked = !!view.auto;
        enabled.disabled = locked;
        anran.disabled = save.disabled = extract.disabled = locked || !view.enabled;
        auto.disabled = !!pending || !view.available || !view.enabled || (view.busy && !view.auto);
        extract.textContent = view.busy ? '正在处理…' : '用当前模型整理最近 12 楼';
        offHint.hidden = !view.available || view.enabled;
        for (const part of [controls, list, addBox, preview, analysis, autoNotice, storage]) part.hidden = !view.available || !view.enabled;
        for (const field of [topic, kind, content, tags]) field.disabled = locked || !view.enabled;
        prompt.textContent = (view.available && view.prompt) || '当前没有加入提示词的记忆。';
        renderList();
    }

    function formHint() {
        hint.textContent = (kind.value === 'habit' ? '手动添加的习惯直接记为「已养成」。' : '') + '检索词最多 8 个，每个 16 字以内。';
    }
    kind.addEventListener('change', formHint);
    form.addEventListener('reset', () => queueMicrotask(formHint));
    formHint();
    form.addEventListener('submit', e => {
        e.preventDefault();
        const words = [...new Set(tags.value.split(/[,，、\n]/).map(t => t.trim()).filter(Boolean))];
        if (!topic.value.trim() || !content.value.trim()) return message('请填写话题和记忆内容。', true);
        if (words.length > 8 || words.some(t => t.length > 16)) return message('最多 8 个检索词，每个不超过 16 字。', true);
        const item = { kind: kind.value, topic: topic.value.trim(), text: content.value.trim(), tags: words };
        run(() => api.add(item), () => {
            form.reset();
            addBox.open = false;
            filter.value = 'all';
            query.value = '';
            list.scrollTop = 0;
            message(api.view().status || '已在本页添加「' + item.topic + '」。');
        });
    });
    query.addEventListener('input', refresh);
    filter.addEventListener('change', refresh);
    extract.addEventListener('click', () => {
        if (!api.view().enabled || extract.disabled) return;
        run(() => api.extract(), () => message(api.view().status || '整理完成。'));
    });
    root[INSTANCE] = refresh;
    return refresh;
}

export function mountPanel(api) {
    function refresh() {
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (!host) return;
        const existing = document.getElementById(ROOT);
        const render = existing ? existing[INSTANCE] : buildPanel(host, api);
        render?.();
    }
    refresh();
    return refresh;
}
