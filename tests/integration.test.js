import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createController } from '../controller.js';
import { collect, recall } from '../memory.js';
import { toRows } from '../journal.js';

const player=mes=>({is_user:true,mes});
const anran=mes=>({is_user:false,mes});
function fake(chat=[anran('早啊。'),player('我看了看衣柜里的衣服。')]) {
    const c={characters:[{name:'范安然',avatar:'fan.png'}],characterId:0,chatId:'a',chat,
        chatMetadata:{}, saves:0, calls:0, prompts:{},
        async saveMetadata(){ ++this.saves; },
        async generateRaw(){ ++this.calls; return '[]'; },
        setExtensionPrompt(id,t,pos,depth,scan,role){this.prompts[id]=t; this.meta={pos,depth,scan,role};}};
    const ctrl=createController(()=>c);
    return {c,ctrl,api:ctrl.api,render(type='normal'){
        ctrl.intercept([],8192,()=>assert.fail(),type);
        return Object.values(c.prompts).join('');
    }};
}
const invented = {topic:'雨天的暗号',kind:'habit',text:'她下雨会给玩家发一个纸船表情。',tags:['下雨','雨伞','纸船']};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('enabled by default, ordinary generation is read only; repeated calls reuse one slot',async()=>{
    const {c,api,render}=fake();
    const before=structuredClone(c.chat);
    assert.equal(api.view().enabled,true);
    assert.match(render(),/衣服/);
    assert.deepEqual(c.chatMetadata,{});
    await api.set('enabled',true);
    const first=render();
    assert.match(first,/衣服/);
    assert.doesNotMatch(first,/洗衣|洗坏|拎东西|古着店/);
    assert.equal(first,render());
    assert.equal(Object.keys(c.prompts).length,1);
    assert.deepEqual(c.meta,{pos:1,depth:2,scan:false,role:0});
    assert.equal(c.saves,1);
    assert.equal(c.calls,0);
    assert.deepEqual(c.chat,before);
    assert.equal(render('quiet'),'');
    assert.equal(render('impersonate'),'');
    await api.set('enabled',false);
    assert.equal(render(),'');
});
test('new chats, other cards and groups do not inherit Anran memories',async()=>{
    const {c,ctrl,api,render}=fake();
    await api.set('enabled',true);
    const prior=c.chatMetadata;
    assert.ok(render());
    c.chatId='b'; c.chatMetadata={}; c.characters[0].name='其他人'; ctrl.switched();
    assert.equal(render(),'');
    await api.set('enabled',true);
    assert.equal(api.view().anran,false);
    assert.equal(render(),'');
    c.groupId='team'; c.chatMetadata=prior;
    assert.equal(render(),'');
    assert.equal(api.view().available,false);
});
test('local habits need distinct occurrences; 500 turns later recall still works',()=>{
    const chat=[player('我帮她吹干了头发。')];
    const inspect=()=>collect(toRows(chat),{anran:true}).find(i=>i.topic==='玩家替她吹头发');
    assert.equal(inspect()?.state,'刚发生');
    chat.push(player('我继续帮她吹头发。'));
    assert.equal(inspect()?.count,1);
    chat.push(player('第二天，我帮她吹头发。'));
    assert.equal(inspect()?.count,2);
    chat.push(player('隔天，我帮她吹干了头发。'));
    assert.equal(inspect()?.state,'已养成');
    for(let i=0;i<500;i++) chat.push(i%2?player('去上课。'):anran('下课了。'));
    const run=()=>recall(collect(toRows(chat),{anran:true}),toRows(chat));
    assert.equal(run(),'');
    chat.push(player('我把吹风机放在桌上。'));
    assert.match(run(),/已养成.*吹头发/);
    chat[2]=player('第二天，我没帮她吹头发。');
    assert.notEqual(inspect()?.state,'已养成');
});
test('pause, edit, fork, swipe, and restore by original prose',async()=>{
    const {c,api,render}=fake([player('又下雨了。'),anran('有雨伞呢。')]);
    await api.set('enabled',true);
    await api.add(invented);
    const {id}=api.view().items.find(n=>n.topic===invented.topic);
    assert.match(render(),/纸船/);
    await api.mute(id,true); assert.doesNotMatch(render(),/纸船/);
    await api.mute(id,false);
    assert.doesNotMatch(render('swipe'),/纸船/);
    const original=c.chat.pop();
    assert.doesNotMatch(render('regenerate'),/纸船/);
    c.chat.push(original);
    assert.match(render(),/纸船/);
    c.chat[1].mes='别淋雨。';
    assert.doesNotMatch(render(),/纸船/);
    c.chatId='fork'; c.chat=c.chat.slice(0,1);
    assert.doesNotMatch(render(),/纸船/);
});
test('AI result is anchored to its evidence and whole batch; no MVU or thoughts sent', async()=>{
    const {c,api,render}=fake([player('我把一把铜钥匙交给她。'),anran('放好了。<think>秘密</think><UpdateVariable>错误样例</UpdateVariable>')]);
    c.generateRaw=async ({prompt})=>{
        c.calls++;
        assert.doesNotMatch(prompt,/秘密|错误样例/);
        return JSON.stringify([{kind:'fact',source:0,scene:0,topic:'铜钥匙',text:'玩家已把铜钥匙给了她。',tags:['铜钥匙'],evidence:'我把一把铜钥匙交给她'}]);
    };
    await api.set('enabled',true);
    await api.extract(); await api.extract();
    assert.equal(c.calls,1);
    assert.match(render(),/铜钥匙/);
    assert.doesNotMatch(render('swipe'),/铜钥匙/);
    assert.equal(api.view().items.filter(n=>n.origin==='ai').length,1);
});
test('late completion after switching chat cannot write into either conversation',async()=>{
    const {c,api,ctrl}=fake();
    await api.set('enabled',true);
    let release;
    c.generateRaw=()=>new Promise(r=>release=r);
    const work=api.extract();
    const old=JSON.stringify(c.chatMetadata), previous=c.chatMetadata;
    c.chatMetadata={}; c.chatId='b'; ctrl.switched();
    release('[]');
    await assert.rejects(work,/过期/);
    assert.equal(JSON.stringify(previous),old);
    assert.deepEqual(c.chatMetadata,{});
});
test('malformed result is not stored, metadata write errors undo optimistic change', async()=>{
    const {api,c}=fake();
    await api.set('enabled',true);
    c.generateRaw=async ()=>'不合格';
    await assert.rejects(api.extract(),/JSON/);
    assert.equal(api.view().items.filter(i=>i.origin==='ai').length,0);
    c.saveMetadata=async()=>{throw Error('error');};
    await assert.rejects(api.add(invented),/保存失败/);
    assert.equal(api.view().items.find(i=>i.topic===invented.topic),undefined);
});
test('auto is opt-in, waits for 12 new rows + 2 buffered, branch opt-in is separate', async()=>{
    const {c,ctrl,api}=fake();
    await api.set('enabled',true); await api.set('auto',true);
    const outputs=[];
    c.generateRaw=async ({prompt})=>{outputs.push(prompt); return '[]';};
    for(let i=1;i<=12;i++) c.chat.push(i%2?player('对话标识-'+i+'。'):anran('对话标识-'+i+'。'));
    const run=async text=>{
        ctrl.started('normal');
        ctrl.intercept([],8192,()=>{},'normal');
        c.chat.push(anran(text));
        ctrl.received(c.chat.length-1,'normal');
        ctrl.ended();
        ctrl.changed();
        await wait(510);
    };
    await run('对话标识-13。');
    assert.equal(outputs.length,0);
    await run('第十四楼。');
    assert.equal(outputs.length,1);
    assert.match(outputs[0],/对话标识-12/);
    assert.doesNotMatch(outputs[0],/对话标识-13|第十四楼/);
    c.chatId='fork'; ctrl.switched();
    assert.equal(api.view().auto,false);
    ctrl.dispose();
});
test('bounded retrieval limits the prompt even with 100 relevant notes',()=>{
    const rows=toRows([player('下雨了。')]);
    const notes=Array.from({length:100},(_,i)=>({...invented,origin:'manual',source:'root',state:'active',topic:'提醒'+i,text:'下雨约定'+i+'。'}));
    const text=recall(collect(rows,{notes}),rows);
    assert.equal(text.split('\n· ').length-1,3);
    assert.ok(text.length<=360);
});
