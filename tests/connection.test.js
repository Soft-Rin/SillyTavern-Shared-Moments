import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

const singleton=Symbol.for('shared-moments.v1');
const drifted={chat_completion_source:'openai',model:'gpt-drifted',reverse_proxy:'https://drifted.example/v1',proxy_password:'drifted-pass'};
const chatConnection={chat_completion_source:'custom',model:'chat-model',custom_url:'https://hub.example/v1',
    custom_include_headers:'Authorization: test',custom_exclude_body:''};

// A mock host whose generateRaw follows ST 1.18 generateRawData for chat
// completion: string -> one user message, an array keeps its message objects,
// then CHAT_COMPLETION_SETTINGS_READY with the native (drifted) settings.
async function setup(t, mainApi='openai') {
    const bus=new EventEmitter();
    const types=new Proxy({}, {get:(_,name)=>name});
    const sent=[];
    const c={
        eventSource:bus,eventTypes:types,name2:'范安然',characterId:0,chatId:'connection',mainApi,
        characters:[{name:'范安然',avatar:'anna.png'}],extensionSettings:{disabledExtensions:[]},
        chatMetadata:{},chat:[{mes:'我看衣柜。',is_user:true}],
        setExtensionPrompt(){},
        async generateRaw({prompt}) {
            const messages=typeof prompt==='string' ? [{role:'user',content:prompt.trim()}] : prompt;
            for(const m of messages) m.content=String(m.content);
            const data={type:'quiet',messages:messages.filter(Boolean),...drifted};
            bus.emit('CHAT_COMPLETION_SETTINGS_READY',data);
            sent.push(JSON.parse(JSON.stringify(data)));
            return '[]';
        },
        async saveMetadata(){},
    };
    globalThis.SillyTavern={getContext:()=>c};
    const pkg=await import('../index.js');
    pkg.activate();
    t.after(()=>{pkg.deactivate();delete globalThis.SillyTavern;});
    const api=globalThis[singleton].api;
    for(let i=0;i<4;i++) c.chat.push({is_user:i%2===1,mes:'样例'+i});
    // A normal chat reply's request as ST builds it after API Hub's repair.
    const chatReply=(type='normal',extra={})=>{
        const data={type,messages:[{role:'user',content:'聊天'}],temperature:1,...chatConnection,...extra};
        bus.emit('CHAT_COMPLETION_SETTINGS_READY',data);
        return data;
    };
    return {api,c,bus,sent,chatReply};
}

const routing=body=>Object.fromEntries(Object.entries(body).filter(([k])=>
    ['chat_completion_source','model','reverse_proxy','proxy_password','custom_url',
        'custom_include_headers','custom_exclude_body'].includes(k)));

test('nothing recorded: the 整理 request goes out exactly as before',async t=>{
    const {api,sent}=await setup(t);
    await api.extract();
    assert.equal(sent.length,1);
    assert.deepEqual(routing(sent[0]),drifted);
});

test('a normal chat reply records its connection, which only the 整理 request uses',async t=>{
    const {api,c,sent,chatReply}=await setup(t);
    // Baseline prompt content without a recording.
    await api.extract();
    const baseline=sent[0].messages;
    c.chat.push({is_user:false,mes:'新回复一'},{is_user:true,mes:'新问题'});
    const reply=chatReply();
    // Recording does not change the chat reply's own request.
    assert.equal(reply.model,'chat-model');
    assert.equal(reply.custom_url,'https://hub.example/v1');
    await api.extract();
    assert.equal(sent.length,2);
    assert.deepEqual(routing(sent[1]),chatConnection);
    assert.equal(Object.hasOwn(sent[1],'reverse_proxy'),false);
    assert.equal(sent[1].type,'quiet');
    assert.equal(sent[1].messages.length,1);
    assert.equal(sent[1].messages[0].role,'user');
    assert.deepEqual(Object.keys(sent[1].messages[0]),Object.keys(baseline[0]));
    // Settings saved by the plugin never contain the connection.
    assert.doesNotMatch(JSON.stringify([c.chatMetadata,c.extensionSettings]),/hub\.example|chat-model|Authorization/);
});

test('the request text is the same string as the plain-string call',async t=>{
    const {api,c,sent,chatReply}=await setup(t);
    let raw;
    const generate=c.generateRaw;
    c.generateRaw=async opts=>{ raw=opts.prompt; return generate.call(c,opts); };
    chatReply();
    await api.extract();
    assert.ok(Array.isArray(raw));
    const text=sent[0].messages[0].content;
    assert.ok(text.startsWith('你为角色扮演聊天整理相处记忆'));
    assert.equal(text,text.trim());
});

test('another extension\'s quiet request and other chat-completion requests are untouched',async t=>{
    const {api,c,bus,chatReply}=await setup(t);
    chatReply('swipe');
    const quiet={type:'quiet',messages:[{role:'user',content:'别的扩展'}],...drifted};
    bus.emit('CHAT_COMPLETION_SETTINGS_READY',quiet);
    assert.deepEqual(routing(quiet),drifted);
    // Also while the plugin's own request is in flight.
    let release;
    const generate=c.generateRaw;
    c.generateRaw=opts=>new Promise(r=>release=()=>r(generate.call(c,opts)));
    const run=api.extract();
    const during={type:'quiet',messages:[{role:'user',content:'并发的别的请求'}],...drifted};
    bus.emit('CHAT_COMPLETION_SETTINGS_READY',during);
    assert.deepEqual(routing(during),drifted);
    release(); await run;
    const impersonate={type:'impersonate',messages:[],chat_completion_source:'claude',model:'other'};
    bus.emit('CHAT_COMPLETION_SETTINGS_READY',impersonate);
    // impersonate and quiet are not recorded as the chat connection.
    const after={type:'quiet',messages:[{role:'user',content:'之后'}],...drifted};
    bus.emit('CHAT_COMPLETION_SETTINGS_READY',after);
    assert.deepEqual(routing(after),drifted);
});

test('only for chat completion: other main APIs send the plain string unchanged',async t=>{
    const {api,c,bus}=await setup(t,'textgenerationwebui');
    const prompts=[];
    c.generateRaw=async ({prompt})=>{ prompts.push(prompt); return '[]'; };
    bus.emit('CHAT_COMPLETION_SETTINGS_READY',{type:'normal',messages:[],...chatConnection});
    await api.extract();
    assert.equal(typeof prompts[0],'string');
});
