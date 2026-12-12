// Local evidence only. One occurrence does not imply a permanent routine.
const day = /次日|翌日|隔天|第[二三四五六七八九十\d]+天|新的一天|又过了|[一两几三四五六七八九十\d]+(?:天|周|个月)(?:之|以)?后|隔了几天/;
const date = /^(?:今天是|时间来到|转眼到了?|到了?)?((?:这|本|下)?(?:周|星期|礼拜)[一二三四五六日天]|(?:\d{1,2}月)?\d{1,2}[号日])/;
const continuation = /继续|接着|仍在|还在|正在|刚才|还没吹完|吹到一半|终于吹干|最后一缕/;
const another = /又一次|再一次|再次|第[二三四五六七八九十\d]+次|又(?:给|帮|替|为|等|买|带|捎)/;
const privateScene = /(?:没(?:有)?|并未|从未|还未|无法|不能|不敢|没敢|没能|没法|未曾).{0,6}(?:说|开口|出声|讲|答(?!应)|喊)|心里|内心|心底|心中|心声|心想|暗想|心道|私下想|默默想|暗忖|日记|独白|心语|默念|腹诽|暗自|自言自语|没(?:有)?说出口|没(?:有)?出声|脑海|脑子里|梦中|梦到|梦境|做(?:了|过)?(?:一)?(?:个|场)?[^。！？\n]{0,8}梦|转述|复述|转告|念(?:出|着|起)了?|朗读|电视|电影(?:里|中|上|的台词)|屏幕(?:中|里|上)|男主角|女主角|旁白|广播里|视频(?:里|中)|配音|歌词|剧本/;
// A correction may be in the next sentence or beyond the closing quote.
const retracted = /(?:喜欢你|表白|告白|答应你)[\s\S]{0,55}?(?:开玩笑|说笑|才怪|闹着玩|逗你|说着玩|玩笑话|骗你的)|喜欢你[\s\S]{0,45}?(?:(?:当(?:成)?|作为|只是|是|像)(?:个|好)?(?:朋友|兄弟|哥们|闺蜜)|朋友之间|兄弟之间|友情|不是那种喜欢|跟喜欢(?:朋友|兄弟|哥们)一样)/;
const thirdParty = /钟敏|何嘉树|秦姐|(?:他的|她的|我的|你的)?(?:同学|朋友|闺蜜|室友|舍友|同事|路人|男孩|女孩|男生|女生|别人)/;
const cancelPlan = /取消|作废|不去了|不去啦|算了|改天再|爽约/;
const deniedCancellation = /(?:没(?:有)?|并未|尚未|从未|别|不(?:会|想|要|用|必|打算|准备|能|该|得)?|拒绝|避免|阻止|考虑|打算|准备|想要|差点|是否|要不要)[^，。；!?！？]{0,12}(?:取消|作废|爽约|不去了|算了|改天再)/;
const indirect = /如果|假如|假设|倘若|要是|要不|万一|梦见|梦里|做梦|想象|幻想|回忆|回想|想起|记得|上次|上回|以前|之前|曾经|昨天|昨晚|那天|那次|当时|听说|据说|提到|说起|提起|说过|想当年|小说|台词|排练|玩笑|说着玩|逗你玩|其实并没有|并非|不是|才怪|说说而已|只在嘴上|随口说|说着玩|说来玩|这件事|那件事|这事|这回事|这句话|的话|提及|打趣|调侃|骗你|演习|愿望|误会|误以为|以为|会不会|该不会|可能|大概|或许|也许|好像|差点|[?？]/;
const notDone = /不|没|别|从未|未曾|拒绝|准备|打算|计划|要求|希望|想要|本想|愿意|让|请|提议|拜托|想|可以|试图|要|能|会帮|会给|会替|说好|答应|约好|承诺|等会|待会|明天|明早|明晚|下次|下周|以后|改天|例外|破例|下回|将来|每次|总是|经常|通常|取消|还差|[吧吗呢][呀啊嘛哦]?$/;
const exception = /今天(?!起)|今晚|今早|这两天|这回|这次|这一次|暂时|只限|仅限|偶尔|破例|例外|先别|先不|这几天|这阵子/;
const stop = /不再|别再|不要再|不用再|不必再|再也不|(?:以后|从此|今后|往后|从今天起).{0,6}(?:不用|不要|不必|别|不需要|不帮|不给|不替|不等)/;
const resume = /重新开始|又开始|恢复(?:了|给|替|帮|为|等)/;
const lead = /^(?:[「『“"'*（）()【\[\]】\s—…]+|第二天|次日|翌日|隔天|新的一天|早上|今天|晚上|早晨|早饭后|下午|中午|夜里|回家后|洗完澡后|今晚|这次|这回|这一次|以后|从此|从今天起|今后|往后|现在|接着|然后|于是|这时|随后|只见|又|顺手|照例|正在|正|在(?=帮|给|替|等|为)|刚才|刚刚|刚|已经|依旧|还是|还在|再|顺路|顺便|特意|轻轻地?|认真地?|默默地?|主动|继续|当面|正式|明确地?|也|就|才|先|直接|终于|最终)+/;
const strip = s => s.trim().replace(/^[‘’]+/,'').replace(lead,'').replace(date,'')
    .replace(/^(?:清晨|早晨|上午|傍晚|晚间|早饭后|又一次|再一次|再次|开始|仍在)+/,'')
    .replace(lead,'').replace(/[」』”’"'*）)\]】\s]+$/g,'');
const actions = [
    ['吹头发', /^吹(?:干|过|好|着|了|起|完|了会儿|了会|了下|了一会儿|了好一会儿)*(?:湿漉漉的|湿的|湿)?(?:头发|头|发梢|长发)|^(?:把)?(?:湿漉漉的|湿的|湿|刚洗过的)?(?:头发|头|发梢|长发)(?:给)?吹(?:干|了|好|到|着)/, ['吹头发','吹风机','洗头','洗澡','头发']],
    ['挑衣服', /^(?:挑|选|搭配|搭|挑选)(?:好|了|出|着|完|过|起|一|两|几|三|这|那|个|套|身|件|条|款|今天|出门|穿|的|新|合适|好看|黑色|白色|蓝色|短袖|长袖){0,12}(?:衣服|外套|上衣|衬衫|衬衣|毛衣|卫衣|裙子|裙|连衣裙|裤子|牛仔裤|穿搭|鞋子|T恤|西装|衣裳|搭配|衣裤|行头|服装|穿的)|^(?:挑|选|搭)(?:好了?|了)(?:一身|一套)$/i, ['穿搭','衣服','挑衣服','衣柜','出门']],
    ['吃饭', /^(?:回来|回家|下课|下班|到家|来|忙完|到|洗完澡|一起|再|才|了|去|坐下|过来){0,6}(?:开饭|开动|动筷|吃(?:早|中|午|晚|夜)?(?:饭|餐|宵))/, ['吃饭','等饭','晚饭','午饭','回家'],'等'],
    ['带早餐', /^(?:带|买|捎|留|打包)(?:了|好|来|回|份|个|一|两|杯|碗|袋|点|热|的){0,8}(?:早餐|早饭|早点|豆浆|包子|油条)/, ['早餐','早饭','带饭','早上','豆浆'],'给'],
    ['带饭', /^(?:带|买|捎|打包)(?:了|好|来|回|一|两|份|盒|点|热|的){0,7}(?:午饭|午餐|晚饭|晚餐|饭菜|盒饭|夜宵|宵夜|饭)/, ['带饭','打包','吃饭','午饭','晚饭'],'给'],
    ['带饮料', /^(?:带|买|捎|打包)(?:了|好|来|回|一|两|份|杯|瓶|点|热|冰|的|无糖|少糖){0,8}(奶茶|咖啡|饮料|可乐|果茶|柠檬茶)/, ['奶茶','咖啡','饮料','带喝的'],'给'],
    ['改衣服', /^(?:改|缝|补|修补|缝补|裁短)(?:了|好|完|短|过|着|一|条|件|那|这|的){0,6}(?:裤脚|裤子|牛仔裤|衣服|外套|上衣|衬衫|袖口|毛衣|衣领|裙子|T恤)/i,['改衣服','缝纫机','量尺寸','裤脚','衣服'],'替',true],
];
function names(role, anran) {
    const other = anran ? '她' : '角色', self = role === 'user' ? '玩家' : other;
    const opposite = who => who === '玩家' ? other : '玩家';
    const parse = s => {
        const m = s.match(/^(玩家|我|你|她|范安然|安然|然然|饭饭)(?!们|俩|爸|妈|姐|妹|哥|弟|朋友|家人|的)/);
        if (!m || (!anran && /安然|然然|饭饭/.test(m[1]))) return null;
        return {who:m[1] === '我' ? self : m[1] === '你' ? opposite(self) : m[1] === '玩家' ? '玩家' : other, body:s.slice(m[1].length)};
    };
    return {other,self,opposite,parse};
}
function action(s, actor, people, anran) {
    const start = strip(s).match(/^(帮|替|给|为|等着|等了|等到|等)(.+)$/);
    if (!start) return;
    const target = people.parse(start[2]);
    if (!target || target.who === actor) return;
    for (const [label,re,tags,verb='替',special] of actions) {
        if ((special && !anran) || start[1].startsWith('等') !== (verb === '等')) continue;
        const hit = strip(target.body).match(re);
        if (!hit) continue;
        return {topic:actor + verb + target.who + (hit[1] ? '带'+hit[1] : label), tags};
    }
}
function preference(body, actor) {
    const match = body.match(/^(?:一直|向来|其实|最|很|特别|平时|从来|一点也|真的|比较|更)*(不再喜欢|不喜欢|不爱|不吃|不喝|讨厌|喜欢|爱吃|爱喝|偏爱|爱|只喝|只吃|只要)(?:吃|喝)?(辣椒|辣的|辣|香菜|葱花|葱|蒜|甜食|甜的|甜|苦的|咖啡|美式|拿铁|奶茶|牛奶|豆浆|茶|可乐|冰的|热的|无糖|少糖|全糖|半糖|三分糖|香草|芒果|草莓|榴莲|火锅|酸的|海鲜|古着|宽松的衣服|黑色|白色)(?:啊|呀|的|了|嘛|哦|~|～)*$/);
    if (!match || body.length > 40) return;
    const item = match[2].replace(/^(辣|甜)的$/, '$1'), flavor = !/衣服|色|古着/.test(item);
    return {kind:'fact', topic:actor + (flavor ? '的口味·' : '的偏好·') + item, text:actor + body + '。', tags:[item, '偏好', flavor ? '吃饭' : '穿搭']};
}
const plans = [
    [/古着店|淘古着|逛古着/, '逛古着店'], [/看电影|去电影院/, '看电影'], [/逛街|逛商场/, '逛街'],
    [/吃火锅/, '吃火锅'], [/吃(?:午|晚|早)?[饭餐]/, '吃饭'], [/自习/, '自习'],
    [/散步/, '散步'], [/买衣服/, '买衣服'], [/打游戏/, '打游戏'], [/回老家/, '回老家'],
];
function plan(s, other, active) {
    const context = s.replace(/^(?:次日|翌日|第二天|周[一二三四五六日天]|早上|下午|晚上|今天|今晚)[，,\s]*/, '');
    const found = plans.find(([re]) => re.test(s));
    if (!found || !/^(?:我们|咱们|两人|两个人|你们|我和(?:你|她|安然|范安然)|(?:她|安然|范安然)和(?:我|你)|你和(?:她|安然|范安然))/.test(context) || /朋友|同学|别人|他们|她们|爸妈/.test(s)) return;
    const label = found[1], topic = '约定·' + label;
    let state;
    if (deniedCancellation.test(s)) return;
    if (cancelPlan.test(s)) state = 'cancelled';
    else if (/如约|按约定|兑现|履约|遵守约定/.test(s) && !/没|不/.test(s)) state = 'done';
    else if (/约好|约定|说定|说好|一言为定|定好|约了/.test(s) && !/没|不|准备|打算|别去|还要/.test(s)) state = 'open';
    if (!state || (state !== 'open' && !active.has(topic))) return;
    if (state === 'open') active.add(topic);
    else active.delete(topic);
    const when = (s.match(/(?:这周|下周|周末|明天|明早|明晚|星期[一二三四五六日天]|周[一二三四五六日天]|今晚|今天|后天|一会儿|下次|晚上|下午|早上|中午|放学后|下课后|下班后|[一二三四五六七八九十\d]+点)/g) || []).join('').slice(0,20);
    const verb = {open:'约好', done:'已按约定一起', cancelled:'取消了'}[state];
    return {kind:'promise', topic, text:'玩家和' + other + verb + when + label + (state === 'cancelled' ? '的计划' : '') + '。', state, tags:[label,'约定','一起']};
}
// Check the attribution on both sides before splitting at punctuation inside a quote.
const quotes = /“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|‘[^’\n]*’|"[^"\n]*"|'[^'\n]*'/g;
function attributedElsewhere(prefix, people) {
    const phrase = strip(prefix).replace(/^[，,]+/,'');
    if (!phrase) return false;
    const author = people.parse(phrase);
    if (author?.who !== people.self) return true;
    const address = author.body.match(/(?:对|跟|向|冲|朝|和|给)(?:着)?(.+)/);
    return !!address && people.parse(strip(address[1]))?.who !== people.opposite(people.self);
}
function narrative(row, people) {
    return row.text.replace(quotes, (quote, at, text) => {
        const before = text.slice(Math.max(0,at-120),at).split(/[。！？!?；;\n”」』’"]/).at(-1).trim();
        const after = text.slice(at+quote.length,at+quote.length+120).split(/[。！？!?；;\n“「『‘"]/)[0].trim();
        if (indirect.test(before + after) || privateScene.test(before + after)) return ' ';
        if (thirdParty.test(before) || thirdParty.test(after)) return ' ';
        const intro = before.split(/[，,]/).filter(Boolean).at(-1) || '';
        const attribution = people.parse(strip(intro)) ? intro : before;
        if (intro && /说|问|喊|答|开口|笑|声音|道|[:：]$/.test(intro) && attributedElsewhere(attribution,people)) return ' ';
        const follow = after.replace(/^[，,*\s]+/,'');
        if (follow && /说|问|喊|答|开口|道|声音|表白|告白|呢喃|喃喃|低语|^.{1,5}(?:把|递|拿|塞|抱|凑|笑|看|走|低头|点头)/.test(follow)
            && attributedElsewhere(follow,people)) return ' ';
        return quote;
    });
}

// Local and model evidence must refer to public events in the same passage.
// Keep the original punctuation so a shorter citation cannot hide its context.
function observed(row, anran) {
    const sentences = [];
    const people = names(row.role,anran);
    const withdrawn = retracted.test(row.text);
    let imaginary = false, offstage = false;
    for (const sentence of narrative(row,people).split(/(?<=[。！？!?；;\n])/)) {
        if (/醒来|醒了|回到现实|回过神|当面说|说出口/.test(sentence)) imaginary = false;
        if (/梦见|做梦|梦里|梦到|做了.{0,5}梦|梦境|幻想|想象/.test(sentence)) imaginary = true;
        const aside = privateScene.test(sentence);
        const reported = sentence.match(/^(.{1,80}?(?:说|喊|问|答|道|开口))[，,:：]\s*我/);
        const hidden = imaginary || aside || indirect.test(sentence) ||
            (withdrawn && /喜欢你|表白|告白|答应你/.test(sentence)) ||
            (offstage && /^[\s*“「『"'‘]*(?:我|你|她|我们|你们)/.test(sentence) && /喜欢你|表白|告白|答应|交往|在一起/.test(sentence)) ||
            (reported && attributedElsewhere(reported[1], people));
        sentences.push(hidden ? '' : sentence);
        offstage = aside;
    }
    return sentences;
}

export function sceneFrames(rows, anran=false) {
    const result = new Map();
    let period = 0, lastDate = '';
    for (const row of rows) {
        if (!row || !['assistant','user'].includes(row.role) || typeof row.text !== 'string') continue;
        const sentences = observed(row,anran), text = sentences.join('');
        for (const sentence of sentences) {
            const namedDate = sentence.replace(/^[\s*【（(]+/,'').match(date)?.[1]?.replace(/星期|礼拜/,'周').replace('天','日');
            if (day.test(sentence)) { period++; lastDate = ''; }
            if (namedDate && namedDate !== lastDate) { period++; lastDate = namedDate; }
        }
        result.set(row.key,{sentences,period,repeat:another.test(text),continuing:continuation.test(text)});
    }
    return result;
}

export function permitsEvidence(note, row, frame) {
    // Misunderstandings are allowed as events only when described as such.
    if (note.kind === 'event' && /误会|误以为/.test(note.text) && /误会|误以为/.test(note.evidence)) return true;
    const sentences = frame?.sentences ?? observed(row,true);
    const evidence = note.evidence || '';
    const text = sentences.filter(s=>s.includes(evidence)).join('') || sentences.join('');
    if (!text.trim() || !text.includes(evidence)) return false;
    if (note.state === 'cancelled' && deniedCancellation.test(text)) return false;
    if (note.kind === 'habit') {
        if (note.state) {
            if (exception.test(text) || /不确定|没说|没想|不想|并没有|没有|不打算|从没|不同意|打算|考虑|想过|没决定|怕你|从未|并未|拒绝|不愿|不肯/.test(text)) return false;
            if (note.state === 'active') return resume.test(text) && !/不|没/.test(text);
            return note.state === 'stopped' && stop.test(text);
        }
        if (notDone.test(text.replace(/一边让/g,'')) || stop.test(text) || /尚未|并未|未能/.test(text)) return false;
    }
    return true;
}

function relationship(s, people, prior, immediate, confirmation, actor) {
    const {other, parse, opposite} = people;
    const event = (text,state) => ({kind:'promise',topic:'表白与回应',text,state,tags:['喜欢','表白','告白','关系','在一起']});
    if (/^(?:我们(?:俩)?|咱们(?:俩)?|两人|两个人|你们(?:俩)?)(?:终于|已经|从今天起|正式|确定|开始|决定|真的|现在|就)*(?:在一起了|交往了|是(?:一对|情侣|男女朋友)了|确定了(?:恋爱|情侣|男女朋友)关系|成为了情侣)$/.test(s)) return event('玩家和' + other + '明确确认了恋爱关系。','done');
    const from = parse(s) || (actor && /^(接受|答应|拒绝|婉拒|回绝)/.test(s) ? {who:actor,body:s} : null);
    if (!from) return;
    const who = from.who, to = opposite(who), body = strip(from.body);
    if (prior && prior !== who && immediate) {
        if (/^(?:答应|接受|同意)了(?:我|你|她)?$/.test(body) || (confirmation && /^答应你(?:了)?$/.test(body))) return event(who + '接受了' + to + '的表白。', 'done');
        if (/^(?:拒绝|婉拒|回绝)(?:了(?:我|你|她)?)?$/.test(body)) return event(who + '婉拒了' + to + '的表白。', 'cancelled');
    }
    const explicit = body.match(/^(接受|答应|拒绝|婉拒|回绝)了?(.+?)的(?:表白|告白)$/);
    if (explicit && parse(explicit[2])?.who === to && !parse(explicit[2]).body) {
        const agreed = /接受|答应/.test(explicit[1]);
        return event(who + (agreed ? '接受' : '婉拒') + '了' + to + '的表白。', agreed ? 'done' : 'cancelled');
    }
    const direct = /^(?:真的|很|一直|其实|真心|确实)*喜欢你(?:啊|呀|了|很久了)?$/.test(body) && /^我/.test(s);
    if (prior && prior !== who && (direct || /^(?:愿意和你在一起|答应和你在一起|愿意做你(?:的)?(?:男|女)朋友)$/.test(body))) return event(who + '回应了' + to + '的表白，明确表示喜欢对方。','done');
    if (prior && prior !== who && /^(?:只(?:是)?把你当(?:成)?(?:好)?(?:朋友|兄弟|哥们)|不喜欢你|不能答应你|拒绝你的表白|不想和你在一起|没法答应你)$/.test(body)) return event(who + '婉拒了' + to + '的表白。','cancelled');
    const declared = body.match(/^(?:向|跟|对|和)(.+?)(?:认真地?|当面|正式|郑重地?)*(?:表白|告白)(?:了|了心意)?$/);
    if (direct || (declared && parse(declared[1])?.who === to && !parse(declared[1]).body)) return event(who + '向' + to + '表白了，尚未记录明确答复。','open');
}
export function detect(rows, {anran=false, frames=sceneFrames(rows,anran)}={}) {
    const events = [], byTopic = new Map(), promises = new Set();
    let pending = null, answered = false, immediate = false;
    for (const row of rows) {
        const frame = frames.get(row?.key);
        if (!frame) continue;
        const people = names(row.role, anran), seen = new Set();
        function emit(e) {
            if (!e) return;
            const id = [e.topic,e.state,e.text].join('|');
            if (seen.has(id)) return;
            seen.add(id);
            const prev = byTopic.get(e.topic);
            const same = prev && prev.period === frame.period && !frame.repeat && !e.state && !prev.state;
            const scene = same ? prev.scene : row.key;
            byTopic.set(e.topic, {scene,period:frame.period,state:e.state});
            events.push({...e, source:row.key, scene});
        }
        for (const sentence of frame.sentences) {
            // Even a question or a private aside can interrupt the adjacency
            // needed to interpret an otherwise unspecified “她答应了”.
            if (!sentence.trim()) { immediate = false; continue; }
            const raw = sentence.replace(/\{\{user\}\}/gi,'玩家').replace(/[。！!；;\n]/g,'').trim();
            if (!raw || /[吗吧呢][」』”"]?$/.test(raw)) { immediate = false; continue; }
            emit(plan(raw, people.other, promises));
            let actor = null, confirmation = false;
            const hasComplement = /(?:答应你|答应了|同意了|拒绝了)[，,]\s*[^”’」』"']/.test(raw);
            for (const part of raw.split(/[，,：:]/)) {
                const s = strip(part);
                if (!s) continue;
                const rel = relationship(s, people, pending, immediate && !hasComplement, confirmation, actor);
                if (rel?.state === 'open' && answered && !/表白|告白/.test(s)) continue;
                if (rel) {
                    emit(rel);
                    immediate = rel.state === 'open';
                    answered = rel.state === 'done';
                    pending = rel.state === 'open' ? (rel.text.startsWith('玩家') ? '玩家' : people.other) : null;
                    continue;
                }
                const p = people.parse(s);
                if (p) actor = p.who;
                if (immediate && !/^(?:她|你|我|安然|范安然)?(?:说|回答|答道|开口|低声说|轻声说)$/.test(s)) {
                    confirmation = actor === people.opposite(pending) && /点(?:了点|了)?头|点点头|郑重地点头/.test(s);
                    const shake = actor === people.opposite(pending) && /摇(?:了摇|了)?头|摇摇头/.test(s);
                    if (!confirmation && !shake) immediate = false;
                }
                const body = strip(p ? p.body : s);
                if (p && !exception.test(raw) && !/今天|今晚|以后|明天|下次|打算|准备|只在|要是|突然|好像/.test(raw)) emit(preference(body, actor));
                const stopped = stop.test(raw), resumed = resume.test(raw) && !/不|没/.test(raw);
                if ((stopped || resumed) && (exception.test(raw) || /不确定|没说|没想|不想|并没有|不打算|从没|不同意|打算|考虑|想过|说过|没决定|怕你/.test(raw))) continue;
                if (!stopped && !resumed && notDone.test(raw)) continue;
                const cleaned = stopped || resumed ? body.replace(/^(?:从今天起|以后|从此|今后|往后|再也|不再|不用再|别再|不必再|不要再|不要|不用|不必|不需要|重新开始|又开始|开始|恢复了|不|别)+/,'') : body;
                const act = action(cleaned, actor || people.self, people, anran);
                if (!act) continue;
                if (stopped || resumed) emit({...act,kind:'habit',state:stopped?'stopped':'active',text:act.topic + (stopped ? '这件事已明确停止。' : '这件事已重新开始。')});
                else emit({...act,kind:'habit',text:act.topic + '。'});
            }
        }
    }
    return events;
}
