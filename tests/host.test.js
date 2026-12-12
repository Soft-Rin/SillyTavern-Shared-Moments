import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';

const manifest=JSON.parse(readFileSync(new URL('../manifest.json',import.meta.url)));
const singleton=Symbol.for('shared-moments.v1');
const reply=mes=>({is_user:false,mes});

async function setup(t) {
    t.mock.timers.enable({apis:['setTimeout']});
    const bus=new EventEmitter();
    const types=new Proxy({}, {get:(_,name)=>name});
    const c={
        eventSource:bus,eventTypes:types,name2:'范安然',characterId:0,chatId:'isolated',
        characters:[{name:'范安然',avatar:'anna.png'}],extensionSettings:{disabledExtensions:[]},
        chatMetadata:{},chat:[{mes:'我看衣柜。',is_user:true}],calls:0,
        setExtensionPrompt(id,text){this.prompt=text;},
        async generateRaw(){this.calls++;return '[]';},
        async saveMetadata(){},
    };
    globalThis.SillyTavern={getContext:()=>c};
    const pkg=await import('../index.js');
    pkg.activate();
    t.after(()=>{pkg.deactivate();delete globalThis.SillyTavern;});
    const api=globalThis[singleton].api;
    await api.set('enabled',true);
    await api.set('auto',true);
    const backlog=()=>{
        for(let i=0;i<13;i++) c.chat.push({is_user:i%2===0,mes:'样例'+i});
    };
    const start=(type='normal',opts={},dry=false)=>{
        bus.emit('GENERATION_STARTED',type,opts,dry);
        if(!dry) globalThis[manifest.generate_interceptor]([],8192,null,type);
    };
    const end=()=>bus.emit('GENERATION_ENDED',c.chat.length);
    const message=(event='MESSAGE_RECEIVED',type='normal',id=c.chat.length-1)=>bus.emit(event,id,type);
    const complete=()=>{
        start();
        c.chat.push(reply('本轮回复'));
        message();
        message('CHARACTER_MESSAGE_RENDERED');
        end();
    };
    const wait=async(ms=500)=>{ t.mock.timers.tick(ms); await setImmediate(); };
    return {pkg,api,c,bus,backlog,start,end,message,complete,wait};
}

test('ST lifecycle: imports are idempotent, disable cancels pending work, enable resumes saved consent from the end',async t=>{
    const {pkg,api,c,bus,backlog,complete,wait}=await setup(t);
    await import('../index.js?duplicate');
    pkg[manifest.hooks.activate]();
    assert.equal(bus.listenerCount('MESSAGE_RECEIVED'),1);
    assert.equal(bus.listenerCount('CHARACTER_MESSAGE_RENDERED'),1);
    backlog(); complete();
    pkg[manifest.hooks.disable]();
    assert.equal(c.prompt,'');
    assert.equal(bus.listenerCount('MESSAGE_RECEIVED'),0);
    assert.equal(bus.listenerCount('CHARACTER_MESSAGE_RENDERED'),0);
    assert.equal(globalThis[manifest.generate_interceptor],undefined);
    await wait();
    assert.equal(c.calls,0);
    pkg[manifest.hooks.enable]();
    assert.equal(bus.listenerCount('MESSAGE_RECEIVED'),1);
    const next=globalThis[singleton].api;
    // Consent is saved per character; the backlog before re-enabling is not billed.
    assert.equal(next.view().auto,true);
    complete(); await wait();
    assert.equal(c.calls,0);
    backlog(); complete(); await wait();
    assert.equal(c.calls,1);
});

test('both reply event orders, including delayed streaming events, bill once per valid round',async t=>{
    const {c,bus,start,end,message,backlog,wait}=await setup(t);
    for(const [i,event] of ['MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED','MESSAGE_RECEIVED'].entries()) {
        backlog(); start();
        c.chat.push(reply('真实回复'+i));
        if(i===0) message(event);
        end();
        if(i>0) {
            await wait(650);
            assert.equal(c.calls,i);
            message(event);
        }
        message(event);
        bus.emit('MESSAGE_UPDATED',c.chat.length-1);
        await wait();
        assert.equal(c.calls,i+1);
        end(); message(); await wait();
        assert.equal(c.calls,i+1);
    }
});

test('empty generations, synthetic messages, quiet, stopped and aborted streams never spend',async t=>{
    const {c,bus,start,end,message,backlog,wait}=await setup(t);
    backlog();
    c.chat.push(reply('已有回复'));
    bus.emit('GENERATION_STARTED','normal',{},false);
    c.chat.push(reply('斜杠命令输出'));
    message(); end(); await wait();
    start(); end(); await wait();
    c.chat.push(reply('生成结束后才插入的其他消息'));
    bus.emit('MESSAGE_RECEIVED',c.chat.length-1); await wait();
    start(); c.chat.push(reply('...')); end();
    c.chat.at(-1).mes='后来补上的正文'; message(); await wait();
    start(); c.chat.push(reply('流式中断'));
    c.streamingProcessor={isFinished:false}; end(); c.streamingProcessor=null;
    message(); await wait();
    start(); c.chat.push(reply('流式结束时的正文')); end();
    c.chat.at(-1).mes='事件前被改写的正文'; message(); await wait();
    start(); message(); end(); await wait();
    for(const m of [{is_user:true,mes:'玩家'}, {is_system:true,mes:'系统'},reply('...'),
        reply('…'),reply('<think>无正文</think>'),reply('  '),reply('\u200b'),reply('<div>&nbsp;</div>'),
        reply('&#x200B;'),reply('\u2800'),{mes:'未知作者'}]) {
        start(); c.chat.push(m); end(); message(); await wait();
    }
    c.chat.push(reply('上一条'));
    start('continue'); c.chat.at(-1).mes+='\u200b&#160;'; message('MESSAGE_RECEIVED','appendFinal');
    end(); await wait();
    for(const type of ['quiet','impersonate','group_chat']) {
        start(type); c.chat.push(reply('非正常生成')); message(); end(); await wait();
    }
    start('normal',{},true); c.chat.push(reply('预演')); message(); end(); await wait();
    start(); c.chat.push(reply('旧楼消息事件')); message('MESSAGE_RECEIVED','normal',1); end(); await wait();
    start(); c.chat.push(reply('开场白')); message('MESSAGE_RECEIVED','first_message'); end(); await wait();
    start(); c.chat.push(reply('未完成')); message(); end();
    bus.emit('GENERATION_STOPPED'); message(); await wait();
    start(); c.chat.push(reply('停止后发事件')); bus.emit('GENERATION_STOPPED'); end(); message(); await wait();
    const signal=AbortSignal.abort();
    start('normal',{signal}); c.chat.push(reply('中止')); message(); end(); await wait();
    start(); c.chat.push(reply('流式报错前已有部分文本'));
    c.streamingProcessor={isStopped:true,abortController:{signal}};
    end(); c.streamingProcessor=null; message(); await wait();
    start(); c.chat.push(reply('已换成别的回复')); message(); end();
    c.chat.at(-1).mes='修改后'; await wait();
    assert.equal(c.calls,0);
});

test('global disable blocks injection and timed generation without a reload',async t=>{
    const {api,c,backlog,complete,start,wait}=await setup(t);
    start();
    assert.ok(c.prompt);
    backlog(); complete();
    c.extensionSettings.disabledExtensions.push('third-party/shared-moments');
    await wait();
    assert.equal(c.calls,0);
    start();
    assert.equal(c.prompt,'');
    assert.equal(api.view().auto,false);
    c.extensionSettings.disabledExtensions=[];
    assert.equal(api.view().auto,true);
    backlog(); complete(); await wait();
    assert.equal(c.calls,1);
});

test('swipe, continue and regenerate match the real updated assistant slot',async t=>{
    const {c,start,end,message,backlog,wait}=await setup(t);
    for(const [i,type] of ['swipe','continue','regenerate'].entries()) {
        backlog();
        c.chat.push(reply('上一条回复'));
        if(type==='regenerate') c.chat.pop();
        start(type);
        if(type==='regenerate') c.chat.push(reply('重写'));
        else c.chat.at(-1).mes+='新内容';
        message('MESSAGE_RECEIVED',type==='continue'?'appendFinal':type);
        end(); await wait();
        assert.equal(c.calls,i+1);
    }
});

test('a pending or in-flight A → B → A run cannot commit or retry despite a restored legacy flag',async t=>{
    const {api,c,bus,backlog,complete,wait}=await setup(t);
    const previous=c.chatMetadata;
    const raw=previous.shared_moments_v1;
    assert.equal(Object.hasOwn(raw,'auto'),false);
    const original=api.view().sessionId;
    assert.deepEqual(JSON.parse(original),['anna.png','isolated']);
    Object.assign(raw,{auto:true,autoChat:original,cursor:'root'});
    const roundTrip=()=>{
        c.characters[0].avatar='peer.png';
        c.chatMetadata=structuredClone(previous);
        bus.emit('CHAT_CHANGED');
        assert.equal(api.view().auto,false);
        assert.notEqual(api.view().sessionId,original);
        c.characters[0].avatar='anna.png';
        c.chatMetadata=previous;
        bus.emit('CHAT_CHANGED');
        // Saved consent resumes as a new grant; the old round stays invalid.
        assert.equal(api.view().auto,true);
    };
    backlog(); complete();
    roundTrip(); await wait();
    complete(); await wait();
    assert.equal(c.calls,0);
    await api.set('auto',true);
    let release;
    c.generateRaw=()=>{c.calls++;return new Promise(r=>release=r);};
    backlog(); complete(); await wait();
    assert.equal(c.calls,1);
    assert.equal(api.view().busy,true);
    roundTrip();
    release('[]'); await wait();
    assert.equal(api.view().busy,false);
    assert.equal(previous.shared_moments_v1,raw);
    assert.equal(api.view().status,'');
    complete(); await wait();
    assert.equal(c.calls,1);
});

test('manually covering rows 2–13 keeps row 1 pending without billing 2–13 twice',async t=>{
    const {api,c,start,end,message,wait}=await setup(t);
    const calls=[];
    c.generateRaw=async({prompt})=>{
        const data=JSON.parse(prompt.split('\n').at(-1));
        calls.push(data.rows.map(row=>row.index));
        return '[]';
    };
    const indexes=(a,b)=>Array.from({length:b-a+1},(_,i)=>i+a);
    const add=(a,b)=>indexes(a,b).forEach(i=>c.chat.push({is_user:i%2===1,mes:'正文'+i}));
    const finish=async i=>{
        start(); c.chat.push(reply('正文'+i)); message(); end(); await wait();
    };
    add(1,13);
    await api.extract(); await api.extract();
    assert.deepEqual(calls,[indexes(2,13)]);
    await finish(14);
    add(15,24); await finish(25);
    assert.equal(calls.length,1);
    await finish(26);
    assert.deepEqual(calls[1],[1,...indexes(14,24)]);
    add(27,37); await finish(38);
    assert.deepEqual(calls[2],indexes(25,36));
    await api.extract();
    assert.deepEqual(calls[3],[37,38]);
    await api.extract();
    assert.equal(calls.length,4);
    assert.ok(!Object.hasOwn(c.chatMetadata.shared_moments_v1,'auto'));
});

test('an opt-out cancels timers and discards late results without saving or rearming',async t=>{
    const {api,c,backlog,complete,wait}=await setup(t);
    let saves=0, release;
    c.saveMetadata=async()=>{saves++;};
    c.generateRaw=()=>{c.calls++;return new Promise(r=>release=r);};
    backlog(); complete();
    await api.set('auto',false);
    await wait(); assert.equal(c.calls,0);
    await api.set('auto',true);
    backlog(); complete();
    await wait(); assert.equal(c.calls,1);
    await api.set('auto',false);
    release('[]'); await wait();
    assert.match(api.view().status,/自动整理已关闭/);
    assert.equal(saves,0);
    assert.equal(api.view().auto,false);
    complete(); await wait();
    assert.equal(c.calls,1);
});

test('invalid cursor, rejected save and malformed output shut down automatic requests',async t=>{
    const {api,c,backlog,complete,wait}=await setup(t);
    backlog(); complete();
    c.chat[0].mes='改了开头';
    await wait();
    assert.equal(api.view().auto,false);
    assert.equal(c.calls,0);
    await api.set('auto',true);
    c.saveMetadata=async()=>false;
    backlog(); complete(); await wait();
    assert.equal(c.calls,1);
    assert.equal(api.view().auto,false);
    assert.match(api.view().status,/保存失败/);
    assert.equal(c.chatMetadata.shared_moments_v1.covered.length,0);
    complete(); await wait();
    assert.equal(c.calls,1);
    await api.set('auto',true);
    c.generateRaw=async()=>{c.calls++;return '非 JSON';};
    backlog(); complete(); await wait();
    assert.equal(api.view().auto,false);
    assert.match(api.view().status,/JSON/);
    complete(); await wait();
    assert.equal(c.calls,2);
});

test('an unresolved host save cannot revive stale work or falsely confirm disk persistence',async t=>{
    const {api,c,bus,backlog,complete,wait}=await setup(t);
    backlog(); complete(); await wait();
    // A save that reports no failure shows no storage warning and claims nothing.
    assert.doesNotMatch(api.view().status,/无法确认是否写入磁盘|保存成功|已保存/);
    const before=c.chatMetadata.shared_moments_v1;
    let release;
    c.saveMetadata=()=>new Promise(r=>release=r);
    backlog(); complete(); await wait();
    assert.equal(api.view().busy,true);
    c.chatId='b'; bus.emit('CHAT_CHANGED');
    c.chatId='isolated'; bus.emit('CHAT_CHANGED');
    release(); await wait();
    assert.equal(api.view().auto,true); // restored consent, new grant
    assert.equal(api.view().status,'');
    assert.equal(c.chatMetadata.shared_moments_v1,before);
    complete(); await wait();
    assert.equal(c.calls,2);
});
