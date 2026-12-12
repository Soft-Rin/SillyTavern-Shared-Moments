// The index is rebuilt from the selected branch. No copy of the transcript
// or snapshot of the whole memory table is written into a message.
import { liveNotes } from './journal.js';
import { detect, sceneFrames, permitsEvidence } from './rules.js';

const anranBase = [
    ['她替玩家挑衣服', '她平时会替玩家挑衣服，觉得不合适就直说。两人早就习惯这样。', '穿什么 穿哪 试衣 试穿 搭配 衣柜 穿搭 挑衣服'],
    ['她管洗衣服', '她怕玩家洗坏料子，平时自己管两个人的衣服怎么洗、怎么晾。', '洗衣 晾衣 烘干 衣服脏了 手洗 洗好衣服'],
    ['在家吃饭', '她很少下厨，家里多半由玩家做饭或两人点外卖。', '吃什么 做饭 下厨 外卖 厨房 饿了 早饭 晚饭'],
    ['两人的花销', '一起吃饭买东西谁顺手谁付，平时不逐笔算。房租两家各出一半。', '谁付 结账 算账 转账 房租 买单'],
    ['她去淘衣服', '她逛古着店或二手市场常叫玩家帮拎东西，和钟敏单独出去时也有自己的安排。', '拎包 淘衣服 古着店 秦姐 二手市场'],
    ['两家早就熟悉', '两家以前住隔壁，她和玩家从小在两家串门，在谁家吃饭都一样。', '我妈 你妈 我爸 你爸 爸妈 老家 小时候 家长 叔叔 阿姨'],
];

const kinds = new Set(['habit', 'event', 'promise', 'fact']);
const safe = (s, n) => typeof s === 'string'
    ? s.replace(/[<>{}\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0,n) : '';
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
const keyOf = topic => norm(topic)
    .replace(/^(她|玩家|角色)(?:帮|给|为)(她|玩家|角色)(吹头发|挑衣服|改衣服)$/, '$1替$2$3')
    .replace(/^(她|玩家|角色)(?:替|帮|为)(她|玩家|角色)带/, '$1给$2带');
const cleanTags = arr => Array.isArray(arr) ? arr.map(t=>safe(t,16)).filter(Boolean).slice(0,8) : [];

export function manualNote(data, source) {
    const topic = safe(data?.topic,32), text = safe(data?.text,120);
    if (!kinds.has(data?.kind) || !topic || !text) throw Error('请填写分类、主题和事实。');
    if (data.text.trim().length > 120 || data.topic.trim().length > 32) throw Error('主题限 32 字，内容限 120 字。');
    return { kind:data.kind, topic, text, tags:cleanTags(data.tags), source, scene:source, origin:'manual',
        state:data.kind === 'habit' ? 'active' : data.kind === 'promise' ? 'open' : undefined };
}

function words(s) {
    const pairs = [];
    for (const part of s.toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu) || []) {
        if (/^[a-z0-9]/.test(part)) { pairs.push(part); continue; }
        for(let i=0; i<part.length-1; i++) pairs.push(part.slice(i,i+2));
    }
    return pairs;
}
const ignore = new Set('玩家 你们 她们 他们 两个 个人 我们 这个 什么 那个 今天 一个 我想 开始 还是 就是 知道 怎么 已经 有点 时候 自己 可以 一下 出去 然后 安然 范安'.split(' '));

function stateOf(n) {
    if (n.kind === 'base') return '日常习惯';
    if (n.topic === '表白与回应') return ({open:'待回应', done:'已回应', cancelled:'已婉拒'})[n.state] || '已记录';
    if (n.state === 'stopped') return '已停止';
    if (n.state === 'cancelled') return '已取消';
    if (n.state === 'done') return '已兑现';
    if (n.kind === 'habit') return n.established || n.count >= 3 ? '已养成' : n.count === 2 ? '偶尔' : '刚发生';
    if (n.state === 'open' || n.kind === 'promise') return '约定中';
    return '已记录';
}

// An explicit scene from the model can refine an ambiguous local grouping.
// Neither a repeated extraction nor a long conversation while an action is in
// progress counts as another occurrence. Strong timeline cues take priority.
function observe(history, note, hint, frames, pos) {
    if (note.state === 'stopped') {
        history.seen.clear();
        history.anchors.clear();
        history.last = null;
        return;
    }
    if (note.state || note.origin === 'manual') return;
    const frame = frames.get(note.source), prev = history.last;
    const prior = prev && prev.period === frame?.period && !frame?.repeat;
    const finishing = /吹头发$/.test(note.topic) && frame?.sentences.some(s=>/吹干|吹完|吹好了/.test(s));
    let anchor = note.source;
    if (prior && (frame.continuing || finishing || !hint)) anchor = prev.anchor;
    else if (hint && !frame?.repeat && frames.get(hint)?.period === frame?.period && pos.has(hint)) {
        anchor = history.anchors.get(hint) || hint;
    }
    history.seen.add(anchor);
    history.anchors.set(note.source,anchor);
    history.last = {anchor,period:frame?.period};
}

export function collect(rows, data = {}) {
    const pos = new Map(rows.map(r=>[r.key,r.index]));
    pos.set('root',-1);
    const byTopic = new Map();
    const muted = new Set(Array.isArray(data.muted) ? data.muted : []);
    if (data.anran) for (const [topic,text,tags] of anranBase) {
        const id=keyOf(topic);
        byTopic.set(id,{id,kind:'base',topic,text,origin:'base',at:-1,count:0,tags:tags.split(' '),established:true});
    }
    const anran = !!data.anran, frames = sceneFrames(rows,anran);
    const logs = detect(rows,{anran,frames}).map(n=>({...n,origin:'local'}));
    const sourceId = n => JSON.stringify([keyOf(n.topic), n.source]);
    const local = new Map(logs.map(n=>[sourceId(n),n]));
    const hints = new Map();
    for (const n of liveNotes(data.notes,rows)) {
        if (!kinds.has(n.kind) || !safe(n.topic,32) || !safe(n.text,120)) continue;
        if (n.origin === 'manual') { logs.push(n); continue; }
        const frame = frames.get(n.source);
        if (!frame || !permitsEvidence(n,null,frame)) continue;
        // A clipped quote or a guessed reply cannot override the speaker,
        // direction or status of a confession. Keep the local verdict.
        if (/表白|告白|恋爱关系|谈恋爱|成为情侣|男女朋友|正式交往/.test(n.topic+n.text)) continue;
        const id = sourceId(n), match = local.get(id);
        if (n.kind === 'habit' && !n.state && !n.inferredScene && n.scene) hints.set(id,n.scene);
        if (match) continue;
        logs.push({...n,origin:'ai'});
    }
    const order = {local:0,ai:1,manual:2};
    logs.sort((a,b)=>pos.get(a.source)-pos.get(b.source) || order[a.origin]-order[b.origin]);
    const histories = new Map();
    for (const n of logs) {
        const topic = safe(n.topic,32), kind = n.kind, origin = n.origin;
        const id = keyOf(topic);
        const old = byTopic.get(id);
        if (old?.state === 'stopped' && origin !== 'manual' && !(kind === 'habit' && n.state === 'active')) continue;
        const at = pos.get(n.source);
        const record = {id,topic,kind,origin,at,text:safe(n.text,120),count:0,
            tags:[...new Set([...cleanTags(n.tags),...(old?.tags || [])])].slice(0,12),state:n.state};
        if (kind === 'habit') {
            if (!histories.has(id)) histories.set(id,{seen:new Set(),anchors:new Map()});
            const history = histories.get(id);
            if (!history.anchors.has(n.source) || n.state) observe(history,n,hints.get(sourceId(n)),frames,pos);
            record.count = history.seen.size;
            record.established = n.state === 'active' || (n.state !== 'stopped' && !!old?.established);
        }
        // Facts and commitments have a latest state. A separate event under
        // the same heading must not erase an earlier one.
        const slot = kind === 'event' && origin !== 'manual'
            ? JSON.stringify([id,n.scene || n.source,norm(record.text)]) : id;
        byTopic.set(slot,record);
    }
    return [...byTopic.values()].map(n=>({...n,muted:muted.has(n.id),state:stateOf(n)}))
        .sort((a,b)=>b.at-a.at);
}

// No instruction to repeat a gesture, play the user's part or invent feelings.
const head = '【相处记忆】仅供理解眼前的事。过去发生过不代表现在也要做。以新对话和当前关系状态为准，别替玩家行动或强行提起旧事。';
const broad = new Set(['一起','出门','回家','早上','喜欢','关系','偏好','衣服','头发','打包']);
function related(m, text) {
    if (m.origin !== 'manual') {
        if (m.topic.endsWith('挑衣服')) return /穿什么|穿哪|试衣|试穿|搭配|穿搭|衣柜|(?:挑|选|试|穿|换|搭).{0,10}(?:衣服|衣裳|衬衫|外套|裙|裤|上衣|毛衣|卫衣|短袖|T恤)|(?:衣服|衬衫|外套|裙子|裤子).{0,8}(?:挑|选|穿|搭)/i.test(text);
        if (m.topic === '她管洗衣服' && /(?:洗|晾|烘|晒).{0,6}(?:衣服|衬衫|外套|裙子|裤子)|(?:衣服|衬衫|外套|裙子|裤子).{0,6}(?:洗|晾|烘|晒|脏)/.test(text)) return true;
        if (m.topic === '表白与回应') return /表白|告白|交往|关系|恋爱|在一起|喜欢(?:你|我)(?:$|[了。，、！？!?…”])/i.test(text);
    }
    return m.tags.some(t=>(t.length>=2 || /^[辣甜酸苦葱蒜]$/.test(t)) && !ignore.has(t)
        && (m.origin==='manual' || (!broad.has(t) && !(m.kind==='fact' && /^(?:吃饭|穿搭)$/.test(t))))
        && text.includes(t.toLowerCase()));
}
export function recall(items, rows, limit=360) {
    if (!rows.length) return '';
    const recent = rows.slice(-3).reverse().map(r=>r.text.toLowerCase().slice(-1000));
    const pairs = recent.map(t=>new Set(words(t)));
    const scored = [];
    for (const m of items) {
        if (m.muted) continue;
        const ongoing = m.state === '待回应';
        const tokens = [...new Set(words(m.topic+' '+m.tags.join(' ')))].filter(t=>!ignore.has(t));
        const specific = m.kind==='base' || m.origin==='local' || m.topic.endsWith('挑衣服');
        let best=0;
        for (let i=0; i<recent.length; i++) {
            const hit = related(m,recent[i]);
            if (specific && !hit && !recent[i].includes(m.topic.toLowerCase())) continue;
            const common = tokens.reduce((score,t)=>score+Number(pairs[i].has(t)),0);
            best = Math.max(best, ((hit?7:0)+Math.min(common,6)*2) * [1,.6,.32][i]);
        }
        if (!ongoing && best<2) continue;
        const rank = best+(ongoing?25:0)+(m.state==='已养成'?3:0)+(m.origin==='manual'?2:0);
        scored.push({m,rank});
    }
    scored.sort((a,b)=>b.rank-a.rank || b.m.at-a.m.at);
    let prompt = '', count = 0;
    const used = new Set();
    for (const {m} of scored) {
        if (used.has(m.text)) continue;
        const label = m.kind==='base' ? '平日' : m.state==='刚发生' ? '单次经历' : m.state;
        const note = m.text;
        const line = '\n· '+label+'｜'+note;
        if ((prompt||head).length+line.length>limit) continue;
        prompt=(prompt||head)+line;
        used.add(m.text);
        if (++count===3) break;
    }
    return prompt;
}
