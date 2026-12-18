import { toRows } from './journal.js';
import { manualNote, collect, recall } from './memory.js';
import { buildRequest, parseReply } from './extract.js';
import { createConnection } from './connection.js';

const KEY = 'shared_moments_v1';
const PREFS = 'shared_moments';
const SLOT = 'shared_moments_recall';
const batchSize = 12;
const lastKey = rows => rows.at(-1)?.key || 'root';
const generationTypes = ['normal','swipe','regenerate','continue'];
const folder = decodeURIComponent(new URL('.',import.meta.url).pathname.split('/').at(-2));

// Extension-wide preferences (auto consent per character, ball position).
export function prefs(ctx) {
    const value=ctx?.extensionSettings?.[PREFS];
    return value && typeof value==='object' ? value : {};
}
export function writePrefs(ctx, fn) {
    const all=ctx?.extensionSettings;
    if(!all || typeof all!=='object') return;
    if(!all[PREFS] || typeof all[PREFS]!=='object') all[PREFS]={};
    fn(all[PREFS]);
    ctx.saveSettingsDebounced?.();
}
// Number of memory lines in an injected prompt (see memory.js recall).
export function countItems(prompt='') {
    return (prompt.match(/\n· /g) || []).length;
}

// A placeholder, an HTML space or a formatting-only continuation is not
// evidence that a new assistant response has actually arrived.
function visibleReply(text='') {
    return text.replace(/&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/gi,'')
        .replace(/[.…\s\p{Cf}\p{Cc}\p{M}\u2800]/gu,'');
}

function session(ctx) {
    const character = ctx.characters?.[ctx.characterId];
    const label = character?.name || ctx.name2 || '';
    const chatId = ctx.getCurrentChatId?.() || ctx.chatId;
    // ST can run registered interceptors even for a disabled extension.
    const disabled = ctx.extensionSettings?.disabledExtensions;
    const blocked = Array.isArray(disabled) && [folder,'shared-moments'].some(name =>
        disabled.includes(name) || disabled.includes('third-party/'+name));
    const available = !!(!blocked && chatId && ctx.chatMetadata && Array.isArray(ctx.chat)
        && ctx.groupId == null && ctx.characterId != null && label);
    const avatar = character?.avatar;
    const real = avatar && avatar!=='none';
    const id = available ? JSON.stringify([real ? avatar : [ctx.characterId,label],chatId]) : '';
    const raw = available ? ctx.chatMetadata[KEY] : null;
    let rows;
    return {ctx, id, available, raw, name:available ? label : '请打开一个单人聊天',
        character:available ? label : '', who:available ? (real ? avatar : 'name:'+label) : '',
        get rows() { return rows ??= toRows(ctx.chat); },
        // Memory works only where the ball shows (ball.js ballVisible): the Anran
        // card by name or this chat's anran option. Saved data is kept as is.
        get eligible() { return available && (label === '范安然' || this.data.anran === true); },
        get on() { return this.data.enabled && this.eligible; },
        // Old auto, autoChat and cursor fields never confer permission to spend.
        // Memory is on unless this chat saved an explicit choice.
        data: { enabled:typeof raw?.enabled==='boolean' ? raw.enabled : true, anran:raw?.anran ?? (label === '范安然'),
            notes:Array.isArray(raw?.notes) ? raw.notes : [],
            muted:Array.isArray(raw?.muted) ? raw.muted : [],
            covered:Array.isArray(raw?.covered) ? raw.covered :
                (typeof raw?.done==='string' ? [raw.done.split('-')] : []) }};
}

// A successful batch (including []) covers one or more ranges. A range
// remains valid only while the entire batch it came from is still on-branch.
function coverage(rows, ranges) {
    const at=new Map(rows.map((row,i)=>[row.key,i]));
    const seen=new Set();
    for(const range of ranges) {
        if(!Array.isArray(range)) continue;
        const [start,end,through=end]=range;
        const first=at.get(start), last=at.get(end);
        if(first===undefined || last===undefined || !at.has(through) || last-first>=batchSize) continue;
        for(let i=first;i<=last;i++) seen.add(rows[i].key);
    }
    return seen;
}

function coveredRanges(rows, target) {
    const keys=new Set(target.map(row=>row.key)), ranges=[];
    let range;
    for(const {key} of rows) {
        if(!keys.has(key)) { range=null; continue; }
        if(!range) {
            range=[key,key,lastKey(target)];
            ranges.push(range);
        } else range[1]=key;
    }
    return ranges;
}

export function createController(context, redraw=()=>{}) {
    let busy=false, disposed=false, timer, autoTimer, revision=0, shots=0;
    let indexCache, currentId, grant, round;
    let last={id:'',prompt:'',status:''};
    const connection=createConnection();
    function index(s, rows) {
        const d=s.data, old=indexCache, key=lastKey(rows);
        if (old && old.id===s.id && old.key===key && old.end===rows.at(-1)?.index
            && old.notes===d.notes && old.muted===d.muted && old.anran===d.anran) return old.items;
        const items=collect(rows,d);
        indexCache={id:s.id,key,end:rows.at(-1)?.index,notes:d.notes,muted:d.muted,anran:d.anran,items};
        return items;
    }
    function remember(s,patch) {
        last={id:s.id,prompt:'',status:'',...(s.id===last.id?last:{}),...patch};
    }
    const refresh=()=>{ if(!disposed) redraw(); };
    function clear(ctx=context()) {
        ctx.setExtensionPrompt(SLOT,'',1,2,false,0);
    }
    // forget: also drop the saved per-character consent (user turned it off
    // or extraction failed). A chat switch or memory off only pauses it.
    function revoke(forget) {
        grant=undefined;
        clearTimeout(autoTimer);
        if(forget?.who) writePrefs(forget.ctx,p=>{
            if(p.auto && typeof p.auto==='object') delete p.auto[forget.who];
        });
    }
    function consented(s) {
        const auto=prefs(s.ctx).auto;
        return !!(s.available && s.who && auto && typeof auto==='object' && auto[s.who]===true);
    }
    function reset(s) {
        ++revision;
        currentId=s.id;
        revoke();
        round=indexCache=undefined;
        clearTimeout(timer);
        last={id:'',prompt:'',status:''};
        clear(s.ctx);
    }
    function read() {
        const s=session(context());
        if(disposed) return s;
        if(currentId!==undefined && currentId!==s.id) reset(s);
        currentId=s.id;
        if(grant && !s.on) revoke();
        if(grant && [grant.through,grant.cursor].some(key=>key!=='root' && !s.rows.some(r=>r.key===key))) {
            // Owner 12-18 "不要关掉自动整理": continue from the current end
            // instead of switching auto off (same as resuming a saved consent).
            const cursor=lastKey(s.rows);
            grant={cursor,through:cursor};
            remember(s,{status:'整理起点或已整理的正文已改变，自动整理从当前位置继续。'});
        }
        // Saved consent resumes from the current end of the chat.
        if(!grant && s.on && consented(s)) {
            const cursor=lastKey(s.rows);
            grant={cursor,through:cursor};
        }
        return s;
    }
    function requireChat() {
        if(disposed) throw Error('插件已关闭。');
        const s=read();
        if(!s.available) throw Error('请先打开单人聊天。');
        return s;
    }
    async function save(s,data,valid=()=>true) {
        const epoch=revision, fresh=read();
        if(disposed || fresh.id!==s.id || !fresh.available || fresh.raw!==s.raw || !valid())
            throw Error('当前聊天已切换或修改，未提交保存。');
        const meta=fresh.ctx.chatMetadata, before=meta[KEY];
        meta[KEY]=data;
        try {
            // ST 1.18 can catch errors internally and return undefined on both
            // success and failure. Only claim the in-page change and submission.
            const result=await fresh.ctx.saveMetadata();
            if(result===false || result?.ok===false || result?.success===false) throw Error();
            const now=read();
            if(disposed || epoch!==revision || now.id!==s.id || now.raw!==data || !valid())
                throw Error();
        } catch {
            if(meta[KEY]===data) { if(before===undefined) delete meta[KEY]; else meta[KEY]=before; }
            throw Error('保存失败或聊天已改变，无法确认是否写入磁盘。');
        }
    }
    async function change(fn) {
        const s=requireChat();
        if(busy) throw Error('请等本次整理或保存完成。');
        busy=true;
        try {
            const data={...s.data};
            fn(s,data);
            indexCache=undefined;
            clear(s.ctx);
            remember(s,{prompt:'',status:''});
            await save(s,data);
        } finally { busy=false; refresh(); }
    }
    function view() {
        const s=read(), {enabled,anran}=s.data;
        const items=s.available && enabled ? index(s,s.rows) : [];
        const mine=last.id===s.id;
        return {name:s.name,character:s.character,sessionId:s.id,available:s.available,enabled,anran,items,busy,auto:!!grant,
            status:mine?last.status:'', prompt:mine?last.prompt:'',
            shot:mine?last.shot||0:0, count:mine?last.count||0:0};
    }
    async function set(option,value) {
        if(!['enabled','anran','auto'].includes(option) || typeof value!=='boolean') throw Error('选项无效。');
        if(option==='auto') {
            const s=requireChat();
            if(value) {
                if(!s.on) throw Error('请先打开本聊天的记忆。');
                if(busy) throw Error('请等本次整理或保存完成。');
                const cursor=lastKey(s.rows);
                grant ??= {cursor,through:cursor};
                writePrefs(s.ctx,p=>{
                    if(!p.auto || typeof p.auto!=='object') p.auto={};
                    p.auto[s.who]=true;
                });
                remember(s,{status:'已为「'+s.character+'」开启自动整理，刷新页面后仍保持。'});
            } else {
                revoke(s);
                remember(s,{status:'自动整理已关闭。已发出的请求仍可能计费。'});
            }
            refresh();
            return;
        }
        return change((_s,d)=>{
            d[option]=value;
            if(!d.enabled) revoke();
        });
    }
    function add(form) {
        return change((s,d)=>{
            if(!d.enabled) throw Error('请先打开本聊天的记忆。');
            const source=lastKey(s.rows);
            const note=manualNote(form,source);
            d.notes=[...d.notes.filter(n=>!(n.origin==='manual' && n.topic===note.topic && n.source===source)),note];
        });
    }
    function mute(id,yes) {
        return change((s,d)=>{
            if(typeof id!=='string' || !id) throw Error('找不到该主题。');
            const all=new Set(d.muted);
            if(yes) all.add(id); else all.delete(id);
            d.muted=[...all];
        });
    }

    async function extract(automatic=false) {
        const s=requireChat(), d=s.data, consent=grant;
        if(!s.on || (automatic && !consent)) return;
        if(busy || (round?.intercepted && !round.ended)) {
            if(automatic) return;
            throw Error('请等当前生成或整理完成。');
        }
        const all=s.rows;
        if(!all.length && !automatic) throw Error('当前还没有可整理的正文。');
        const seen=coverage(all,d.covered);
        const at=consent ? all.findIndex(r=>r.key===consent.cursor) : -1;
        const scope=automatic ? all.slice(at+1,-2) : all.slice(-batchSize);
        const target=scope.filter(r=>!seen.has(r.key)).slice(0,batchSize);
        if(automatic && target.length<batchSize) return;
        if(!target.length) {
            remember(s,{status:'这批内容已经整理过，无需重复调用。'});
            refresh(); return;
        }
        const through=lastKey(target), epoch=revision;
        const valid=()=>{
            if(disposed || epoch!==revision) return false;
            const now=read();
            return epoch===revision && s.id===now.id && now.on
                && (!automatic || grant===consent) && now.rows.some(r=>r.key===through);
        };
        busy=true;
        remember(s,{status:'正在整理这批对话…'});
        refresh();
        try {
            if(typeof s.ctx.generateRaw!=='function') throw Error('当前酒馆没有提供独立生成接口。');
            const known=collect(all.filter(r=>r.index<target[0].index),d)
                .filter(i=>!i.muted).slice(0,32).map(i=>i.topic);
            const prompt=buildRequest(target,known,{anran:d.anran});
            if(!valid()) throw Error('整理授权或聊天已改变，未发送请求。');
            let answer;
            try {
                answer=await s.ctx.generateRaw({prompt:connection.prompt(prompt,s.ctx.mainApi),trimNames:false});
            } catch(error) {
                // Keep the host's own reason: without it a failure cannot be traced.
                const why=String(error?.message ?? error ?? '').trim();
                throw Error('当前连接未完成整理'+(why ? '：'+why : '')+'。未保存新记忆。');
            }
            finally { connection.done(); }
            if(!valid()) throw Error('整理期间切换或修改了剧情，已舍弃过期结果。');
            const notes=parseReply(answer,target).map(n=>({...n,origin:'ai'}));
            const keys=new Set(notes.map(n=>n.source+'\n'+n.topic));
            const keep=d.notes.filter(n=>!(n.origin==='ai' && n.through===through && keys.has(n.source+'\n'+n.topic)));
            const covered=[...d.covered,...coveredRanges(all,target)];
            await save(s,{...d,notes:[...keep,...notes],covered},valid);
            if(!valid()) return;
            if(consent && grant===consent) {
                // Advance only over the covered prefix. A later manual batch
                // may have left a gap before it, which the next run must fill.
                for(const row of target) seen.add(row.key);
                let i=at+1;
                while(i<all.length && seen.has(all[i].key)) consent.cursor=all[i++].key;
                if(all.findIndex(r=>r.key===through)>all.findIndex(r=>r.key===consent.through))
                    consent.through=through;
            }
            remember(s,{status:'本页提取 '+notes.length+' 条记忆。'});
        } catch(e) {
            // Owner 12-18 "不要关掉自动整理": a failure keeps auto 整理 on; the
            // cursor did not move, so the next run retries the same batch.
            if(!disposed && read().id===s.id && epoch===revision && (!automatic || grant===consent))
                remember(s,{status:e.message});
            throw e;
        } finally { busy=false; refresh(); }
    }

    function switched() {
        if(disposed) return;
        reset(session(context()));
        refresh();
    }
    function changed() {
        if(disposed) return;
        const s=read();
        if(!round?.intercepted || round.ended || !s.on) clear(s.ctx);
        indexCache=undefined;
        clearTimeout(timer);
        timer=setTimeout(refresh,120);
    }
    function started(type='normal',opts,dryRun) {
        if(disposed || dryRun) return;
        const s=read();
        clearTimeout(timer); clearTimeout(autoTimer);
        clear(s.ctx);
        // STARTED can precede a slash command or another interceptor abort.
        round=s.on && generationTypes.includes(type)
            ? {type,consent:grant,signal:opts?.signal} : undefined;
    }
    function intercept(_chat,_size,_abort,type='normal') {
        if(disposed) return;
        const s=read();
        clear(s.ctx);
        if(!s.on || !generationTypes.includes(type) || round?.signal?.aborted) {
            round=undefined;
            return;
        }
        if(round && !round.intercepted && round.type===type) {
            round.intercepted=true;
            round.length=s.ctx.chat.length;
            round.previous=visibleReply(s.rows.at(-1)?.text);
        } else round=undefined;
        // Regenerate removes the old answer before interception. Swipe keeps
        // its slot in the host chat, but omits it from the generation prompt.
        const rows=type==='swipe' ? toRows(s.ctx.chat,'swipe') : s.rows;
        const prompt=recall(index(s,rows),rows);
        if(prompt) s.ctx.setExtensionPrompt(SLOT,prompt,1,2,false,0);
        remember(s,prompt ? {prompt,shot:++shots,count:countItems(prompt)} : {prompt});
    }
    function aborted(run,ctx) {
        const stream=ctx.streamingProcessor;
        return run.signal?.aborted || stream?.isStopped || stream?.abortController?.signal?.aborted;
    }
    function replyKey(s,run,id) {
        if(!Number.isInteger(id) || id<0 || id!==s.ctx.chat.length-1 || s.ctx.chat[id]?.is_user!==false) return;
        const row=s.rows.at(-1);
        if(row?.index!==id || row.role!=='assistant') return;
        const text=visibleReply(row.text);
        if(!text) return;
        if(id<run.length && !(id===run.length-1 && ['swipe','continue'].includes(run.type)
            && text!==run.previous)) return;
        return row.key;
    }
    function schedule(run) {
        if(!run.ended || !run.reply || run.scheduled) return;
        run.scheduled=true;
        autoTimer=setTimeout(()=>{
            if(disposed || round!==run) return;
            const s=read();
            if(round!==run) return;
            round=undefined;
            if(grant && run.consent===grant && !aborted(run,s.ctx)
                && run.reply===replyKey(s,run,run.index)) void extract(true).catch(()=>{});
        },400);
    }
    function received(id,type) {
        if(disposed) return;
        changed();
        const run=round;
        if(!run?.intercepted || !grant || run.consent!==grant || run.reply) return;
        if(run.ended && Date.now()-run.endedAt>5000) return;
        if(type && type!==run.type && !(run.type==='regenerate' && type==='normal')
            && !(run.type==='continue' && ['append','appendFinal'].includes(type))) return;
        const s=read();
        if(aborted(run,s.ctx)) { round=undefined; return; }
        const key=replyKey(s,run,id);
        if(!key || (run.ended && (id!==run.finalIndex || key!==run.finalKey))) return;
        run.index=id;
        run.reply=key;
        schedule(run);
    }
    function ended(_value,stopped=false) {
        if(disposed) return;
        const s=read(), run=round;
        clear(s.ctx);
        // ST 1.18 finalizes the streaming text before unlocking the UI, then
        // emits RECEIVED. Bind late events to that exact reply. A failed
        // stream can emit both reply events, even with partial text.
        const finalKey=run?.intercepted && grant && run.consent===grant
            && !stopped && !aborted(run,s.ctx) && s.ctx.streamingProcessor?.isFinished!==false
            && replyKey(s,run,s.ctx.chat.length-1);
        if(!finalKey || (run.reply && run.reply!==finalKey)) {
            clearTimeout(autoTimer);
            round=undefined;
        } else if(!run.ended) {
            run.ended=true;
            run.endedAt=Date.now();
            run.finalKey=finalKey;
            run.finalIndex=s.ctx.chat.length-1;
            schedule(run);
        }
        clearTimeout(timer);
        timer=setTimeout(refresh,120);
    }
    // CHAT_COMPLETION_SETTINGS_READY: remember a chat reply's connection, or
    // apply it to this plugin's own request (connection.js).
    function settingsReady(data) {
        if(disposed) return;
        connection.ready(data,context()?.mainApi);
    }
    function dispose() {
        if(disposed) return;
        disposed=true;
        connection.forget();
        reset(session(context()));
    }
    return {api:{view,set,add,mute,extract:()=>extract(false)},intercept,started,ended,received,changed,switched,settingsReady,dispose};
}
