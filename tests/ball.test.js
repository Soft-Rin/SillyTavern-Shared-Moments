import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createController, countItems, prefs } from '../controller.js';
import { ballVisible, badgeCount, ballPlace, savedPosition } from '../ball.js';

function host(over={}) {
    const c={
        characters:[{name:'范安然',avatar:'anna.png'},{name:'其他人',avatar:'other.png'}],
        characterId:0,chatId:'a',chat:[{is_user:true,mes:'我把明天要穿的衣服从衣柜里拿出来，等她帮我挑。'}],
        chatMetadata:{},extensionSettings:{disabledExtensions:[]},settingsSaves:0,calls:0,
        setExtensionPrompt(_id,text){this.prompt=text;},
        async saveMetadata(){},
        async generateRaw(){this.calls++;return '[]';},
        saveSettingsDebounced(){this.settingsSaves++;},
        ...over,
    };
    return c;
}
const make=c=>createController(()=>c);

test('memory is on for a chat without a saved choice; an explicit off stays off',async()=>{
    const c=host(), ctrl=make(c);
    assert.equal(ctrl.api.view().enabled,true);
    ctrl.intercept([],8192,null,'normal');
    assert.match(c.prompt,/衣服/);
    await ctrl.api.set('enabled',false);
    assert.equal(c.chatMetadata.shared_moments_v1.enabled,false);
    const saved=c.chatMetadata;
    c.chatId='b'; c.chatMetadata={}; ctrl.switched();
    assert.equal(ctrl.api.view().enabled,true);
    c.chatId='a'; c.chatMetadata=saved; ctrl.switched();
    assert.equal(ctrl.api.view().enabled,false);
    // a reload reads the same chat metadata
    assert.equal(make(c).api.view().enabled,false);
});

test('panel header shows the character name only',()=>{
    const view=make(host()).api.view();
    assert.equal(view.name,'范安然');
    assert.equal(view.character,'范安然');
});

test('auto-extract consent is saved per character and restored after reload',async()=>{
    const c=host(), ctrl=make(c);
    assert.equal(ctrl.api.view().auto,false);
    await ctrl.api.set('auto',true);
    assert.deepEqual(prefs(c).auto,{'anna.png':true});
    assert.ok(c.settingsSaves>0);
    // reload: a new controller on the same host settings
    const again=make(c);
    assert.equal(again.api.view().auto,true);
    // another chat of the same character keeps it; another character does not
    c.chatId='b'; c.chatMetadata={}; again.switched();
    assert.equal(again.api.view().auto,true);
    c.characterId=1; c.chatId='x'; again.switched();
    assert.equal(again.api.view().auto,false);
    c.characterId=0; c.chatId='a'; again.switched();
    assert.equal(again.api.view().auto,true);
    await again.api.set('auto',false);
    assert.deepEqual(prefs(c).auto,{});
    assert.equal(make(c).api.view().auto,false);
});

test('a failed extraction keeps auto on (owner 12-18) and shows the host reason',async()=>{
    const c=host({async generateRaw(){throw Error('down');}});
    const ctrl=make(c);
    await ctrl.api.set('auto',true);
    const saved=JSON.stringify(prefs(c).auto['anna.png']);
    await assert.rejects(ctrl.api.extract(),{message:'当前连接未完成整理：down。未保存新记忆。'});
    assert.equal(ctrl.api.view().auto,true);
    assert.equal(JSON.stringify(prefs(c).auto['anna.png']),saved);
    assert.equal(make(c).api.view().auto,true);
});

test('consent default stays off and memory off in a chat pauses without forgetting',async()=>{
    const c=host(), ctrl=make(c);
    assert.equal(make(host()).api.view().auto,false);
    await ctrl.api.set('auto',true);
    await ctrl.api.set('enabled',false);
    assert.equal(ctrl.api.view().auto,false);
    assert.equal(prefs(c).auto['anna.png'],true);
    await ctrl.api.set('enabled',true);
    assert.equal(ctrl.api.view().auto,true);
});

test('ball shows for an Anran single chat or the anran option, never in groups or other cards',async()=>{
    const c=host();
    const ctrl=make(c);
    assert.equal(ballVisible(ctrl.api.view()),true);
    // Anran by name, even with the built-in habits option off
    c.chatMetadata={shared_moments_v1:{enabled:true,anran:false}}; ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),true);
    // another card
    c.characterId=1; c.chatId='o'; c.chatMetadata={}; ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),false);
    // another card with the chat's anran option on
    c.chatMetadata={shared_moments_v1:{enabled:true,anran:true}}; ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),true);
    // group chat
    c.characterId=0; c.groupId='team'; ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),false);
    // no chat open
    c.groupId=null; c.chatId=undefined; c.getCurrentChatId=()=>undefined; ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),false);
    assert.equal(ballVisible(undefined),false);
});

test('badge counts the items injected by the last generation until the panel has seen them',()=>{
    const c=host(), ctrl=make(c);
    assert.equal(badgeCount(ctrl.api.view(),0),0);
    ctrl.intercept([],8192,null,'normal');
    const view=ctrl.api.view();
    assert.ok(view.prompt);
    assert.equal(view.count,countItems(view.prompt));
    assert.equal(view.count,1);
    assert.equal(badgeCount(view,0),1);
    assert.equal(badgeCount(view,view.shot),0);
    // a generation that injects nothing keeps the unseen badge
    for(const mes of ['今天天气不错。','嗯。','走吧。']) c.chat.push({is_user:true,mes});
    ctrl.intercept([],8192,null,'normal');
    assert.equal(ctrl.api.view().prompt,'');
    assert.equal(badgeCount(ctrl.api.view(),0),1);
    // memory off: nothing injected, no new badge
    assert.equal(countItems(''),0);
    assert.equal(countItems('【相处记忆】说明\n· 平日｜一\n· 已养成｜二\n· 单次经历｜三'),3);
});

test('ball position: saved side and height are restored and kept inside the viewport',()=>{
    assert.deepEqual(savedPosition(undefined),{side:'right',y:0.62});
    assert.deepEqual(savedPosition({side:'left',y:4}),{side:'left',y:1});
    assert.deepEqual(ballPlace({side:'left',y:0.5},56,{width:400,height:800}),{x:12,y:372});
    assert.deepEqual(ballPlace({side:'right',y:1},56,{width:400,height:800}),{x:332,y:736});
    assert.deepEqual(ballPlace({side:'right',y:0},56,{width:400,height:300}),{x:332,y:8});
});

test('the settings drawer mount is gone; the ball is the only entry point',()=>{
    for(const file of ['index.js','panel.js','ball.js']) {
        const text=readFileSync(new URL('../'+file,import.meta.url),'utf8');
        assert.doesNotMatch(text,/extensions_settings/,file);
    }
    const index=readFileSync(new URL('../index.js',import.meta.url),'utf8');
    assert.match(index,/mountBall/);
    assert.doesNotMatch(index,/mountPanel/);
    const ball=readFileSync(new URL('../ball.js',import.meta.url),'utf8');
    assert.match(ball,/new URL\('\.\/assets\/anran-ball\.png', import\.meta\.url\)/);
});

test('memory works only where the ball shows: other card or group with enabled saved gets nothing',async()=>{
    const saved={shared_moments_v1:{enabled:true,anran:false,notes:[{origin:'manual',kind:'habit',topic:'衣柜',
        text:'她会帮忙挑衣服。',tags:['衣柜','衣服'],state:'已养成',source:'root',at:0}],muted:[],covered:[]}};
    const c=host({characterId:1,chatId:'o',chatMetadata:structuredClone(saved)});
    c.extensionSettings.shared_moments={auto:{'other.png':true}};
    for(let i=0;i<20;i++) c.chat.push({is_user:i%2===0,mes:'我把衣柜里的衣服拿出来，正文'+i});
    const ctrl=make(c);
    const before=JSON.stringify(c.chatMetadata);
    assert.equal(ballVisible(ctrl.api.view()),false);
    assert.equal(ctrl.api.view().auto,false);
    const run=()=>{
        ctrl.started('normal',{},false);
        ctrl.intercept([],8192,null,'normal');
        return c.prompt;
    };
    assert.equal(run(),'');
    c.chat.push({is_user:false,mes:'好呀。'});
    ctrl.received(c.chat.length-1,'normal'); ctrl.ended();
    await ctrl.api.extract();
    await new Promise(r=>setTimeout(r,600));
    assert.equal(c.calls,0);
    await assert.rejects(ctrl.api.set('auto',true));
    // group chat with the Anran card and enabled saved: nothing either
    c.characterId=0; c.groupId='team'; c.chatMetadata=structuredClone(saved); ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),false);
    assert.equal(run(),'');
    assert.equal(c.calls,0);
    // saved data is untouched
    c.characterId=1; c.groupId=null; c.chatMetadata=JSON.parse(before); ctrl.switched();
    assert.equal(JSON.stringify(c.chatMetadata),before);
    assert.equal(c.extensionSettings.shared_moments.auto['other.png'],true);
    // the same chat with the anran option on shows the ball and works
    c.chatMetadata.shared_moments_v1.anran=true; ctrl.switched();
    assert.equal(ballVisible(ctrl.api.view()),true);
    assert.match(run(),/挑衣服/);
});
