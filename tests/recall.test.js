import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detect} from '../rules.js';
import {collect, recall} from '../memory.js';
import {parseReply} from '../extract.js';
import {toRows, liveNotes} from '../journal.js';

function rows(...texts) {
    return texts.map((text,index)=>({index,key:'s'+index,role:text.startsWith('>')?'assistant':'user',text:text.replace(/^>/,'')}));
}
const scan = (...texts) => detect(rows(...texts),{anran:true});
const states = (...texts) => scan(...texts).map(n=>n.state);
const get = (rs, topic, notes=[]) => collect(rs,{anran:true,notes}).find(n=>n.topic===topic);
const ai = (row,topic,kind='habit',data={}) => ({source:row.key,scene:row.key,origin:'ai',kind,topic,
    evidence:row.text,text:topic+'。',tags:[],...data});

test('心声、转述、梦境、电视、配角和疑问不构成表白，截取引文也不能绕过',()=>{
    for (const message of [
        '>我喜欢你，是把你当兄弟的那种喜欢。','>我喜欢你，作为朋友。','>她看着你：“我喜欢你。开玩笑的。”',
        '>她看着你：“我喜欢你。才怪。”','>“我喜欢你。”她说，“才怪。”','>“我喜欢你。”她赶紧解释，“只是朋友之间的那种。”',
        '>钟敏跟你说："我喜欢你。"', '>‘我喜欢你。’钟敏把情书塞进你怀里。',
        '>“我喜欢你。”钟敏把情书塞进你怀里。', '>钟敏对你说：「我喜欢你。」',
        '>她没有说：“我喜欢你。”','>她并未说：“我喜欢你。”','>她收到钟敏的短信：“我喜欢你。”','>她抱着你说：“我喜欢你，跟喜欢兄弟一样。”',
        '>“我喜欢你。”钟敏低声呢喃。','>“我喜欢你。”钟敏向那男孩表白。','>钟敏走过来，她说：“我喜欢你。”',
        '>“我喜欢你。”钟敏轻声道。','>“我喜欢你。”是钟敏的声音。','>她对钟敏说：“我喜欢你。”',
        '>“我喜欢你。”她对钟敏说。','>“我喜欢你。”这声音来自电视。','>她私下想：“我喜欢你。”',
        '>她在日记里写道：“我喜欢你。”','>钟敏跟你说：我喜欢你。',
        '>电视里传来男主角的声音。“我喜欢你。”', '>电视里的男主角说：“我喜欢你。”',
        '我在心里说了无数遍我喜欢你。','我在心里说了无数遍：“我喜欢你。”',
        '我只是做了个梦：我向她表白了，她答应了。','我只是做了个梦。我向她表白了。她答应了。',
        '我转述钟敏的原话：“我喜欢你。”','>你是不是喜欢我？','>她说她喜欢你改的裤子。',
    ]) {
        for (const anran of [false,true]) {
            const rs = rows(message);
            assert.deepEqual(detect(rs,{anran}),[],message);
            const evidence = rs[0].text.match(/我喜欢你|我向她表白了|喜欢你|喜欢我/)?.[0] || rs[0].text;
            const note = ai(rs[0],'表白与回应','promise',{state:'done',evidence});
            assert.equal(collect(rs,{anran,notes:[note]}).some(n=>n.topic==='表白与回应'),false,message);
        }
    }
    assert.deepEqual(states('>她说：“我喜欢你。”'),['open']);
    assert.deepEqual(states('>“我喜欢你。”范安然轻声说。'),['open']);
});

test('收到明确回应才收束，不能把不相干的答应变成接受表白',()=>{
    assert.deepEqual(states('我向她表白了。她拒绝了。'),['open','cancelled']);
    for (const message of ['>我不能答应你。','>我没法答应你。','>“抱歉，我不能答应你。”','>她说：“抱歉，我没法答应你。”']) {
        assert.deepEqual(states('我向她表白了。',message),['open','cancelled'],message);
    }
    assert.deepEqual(states('我向她表白了。','>她最终接受了你的表白。'),['open','done']);
    assert.deepEqual(states('我向她表白了。','>她拒绝了。'),['open','cancelled']);
    assert.deepEqual(states('我向她表白了。','>她点了点头：“我答应你。”'),['open','done']);
    assert.deepEqual(states('我向她表白了。','>她摇了摇头：“我拒绝。”'),['open','cancelled']);
    assert.deepEqual(states('我向她表白了。','>她接受了你的表白。'),['open','done']);
    assert.deepEqual(states('我向她表白了。','>“我只是把你当好兄弟。”'),['open','cancelled']);
    assert.deepEqual(states('>她向你表白了。','我点了点头：“我答应你。”'),['open','done']);
    for (const message of ['>我也很喜欢你。','>我也一直喜欢你。','>我也喜欢你很久了。','>她低下头，轻声说：“我也喜欢你。”','>她点了点头，轻声说：“我答应你。”']) {
        assert.deepEqual(states('我向她表白了。',message),['open','done'],message);
    }
    assert.deepEqual(states('我向她表白了。','>她沉默片刻，拒绝了你的表白。'),['open','cancelled']);
    for (const message of ['>她点了点头：“我答应你，明天给你带早餐。”','>我答应你。','>她答应帮你买早餐。','>她点了点头。','>钟敏点了点头：“我答应你。”','>我喜欢你改的裤子。']) {
        assert.deepEqual(states('我向她表白了。',message),['open'],message);
    }
    const rs=rows('我向她表白了。','你帮我带杯咖啡好吗？','>她答应了。');
    const n=ai(rs[2],'表白与回应','promise',{state:'done',text:'她接受了表白。'});
    assert.equal(get(rs,'表白与回应',[n]).state,'待回应');
});

test('否定取消不会撤销约定，合法的兑现与取消仍生效',()=>{
    const plan='我们约好周六去看电影。';
    for (const message of ['我们没有取消周六看电影的计划。','我们不会取消看电影的安排。','我们并未取消去看电影。']) {
        assert.deepEqual(states(plan,message),['open'],message);
        const rs=rows(plan,message);
        const n = ai(rs[1],'约定·看电影','promise',{state:'cancelled',evidence:'取消'});
        assert.equal(get(rs,n.topic,[n]).state,'约定中');
        assert.deepEqual(parseReply(JSON.stringify([{kind:n.kind,topic:n.topic,source:1,text:n.text,tags:[],state:n.state,evidence:'取消'}]),rs),[]);
    }
    assert.deepEqual(states(plan,'我们取消了周六看电影的计划。'),['open','cancelled']);
    assert.deepEqual(states(plan,'我们没有取消周六看电影的计划。','我们如约去看电影。'),['open','done']);
});

test('楼距不能创造独立事件，明确换日不能被相近楼号或相同场次覆盖',()=>{
    const messages = Array(13).fill('聊起窗外的雨。');
    messages[0]='我开始帮她吹头发。';
    messages[6]='我继续给她吹头发。';
    messages[12]='我终于帮她把头发吹干了。';
    const rs=rows(...messages), topic='玩家替她吹头发';
    assert.deepEqual(scan(...messages).map(n=>n.scene),['s0','s0','s0']);
    const model=[0,6,12].map(i=>ai(rs[i],topic));
    assert.equal(get(rs,topic,model).count,1);
    const days=rows('>周二，她给你带了早餐。','谢谢。','>星期三早晨她给你带了一份早饭。','辛苦了。','>周四她给你带了早餐。');
    const morning='她给玩家带早餐';
    const notes=[0,2,4].map(i=>ai(days[i],morning,'habit',{scene:'s0'}));
    assert.equal(get(days,morning).count,3);
    assert.equal(get(days,morning,notes).state,'已养成');
    assert.equal(get(rows('>周二，她给你带了早餐。','>星期二，她给你带了早饭。'),morning).count,1);
});

test('显式场次能纠正同来源的模糊归组，重叠批次和相同事实不重复计数',()=>{
    const rs=rows('我给她带了早餐。','我给她带了早饭。','我给她带了份早餐。');
    const topic='玩家给她带早餐';
    assert.equal(get(rs,topic).count,1);
    const separate = ai(rs[1],topic);
    const continuation = ai(rs[2],topic,'habit',{scene:rs[1].key});
    assert.equal(get(rs,topic,[separate,separate,continuation]).count,2);
    assert.equal(get(rs,topic,[separate,ai(rs[1],topic,'habit',{scene:rs[0].key})]).count,1);
    const aliases=rs.map(r=>ai(r,'玩家帮她带早餐。'));
    assert.equal(get(rs,topic,aliases).count,3);
    const inferred=parseReply(JSON.stringify(rs.map(r=>({source:r.index,kind:'habit',topic,text:r.text,tags:[],evidence:r.text}))),rs);
    assert.equal(get(rs,topic,inferred).count,1);
});

test('截取原文片段不能把否定、未来请求和未确定的停止当成事实',()=>{
    const topic = '她给玩家带早餐';
    for (const text of ['她今天不给你带早餐。','她没能给你带早餐。','她下周给你带早餐。','她没说以后不再给你带早餐。','她不同意以后不再给你带早餐。']) {
        const rs=rows('>'+text);
        const state = text.includes('不再') ? 'stopped' : undefined;
        const note={kind:'habit',topic,state,text:'她给玩家带早餐。',source:0,evidence:'给你带早餐',tags:[]};
        assert.deepEqual(parseReply(JSON.stringify([note]),rs),[],text);
        assert.equal(get(rs,topic,[ai(rs[0],topic,'habit',{state,evidence:note.evidence})]),undefined,text);
    }
});

test('已停止的习惯不会因偶发动作、错误状态或普通事实被恢复',()=>{
    const rs=rows('我帮她吹头发。','我以后不再帮她吹头发。','第二天，我帮她吹头发。');
    const topic='玩家替她吹头发';
    const notes = [ai(rs[2],topic),ai(rs[2],topic,'habit',{state:'active'}),ai(rs[2],topic,'fact')];
    const stopped=get(rs,topic,notes);
    assert.equal(stopped.state,'已停止');
    assert.equal(stopped.count,0);
    const resumed = rows(...rs.map(r=>r.text),'我重新开始帮她吹头发。');
    assert.equal(get(resumed,topic,notes).state,'已养成');
    const base=rows('>她不再替你挑衣服了。','>她帮你挑了件衬衫。');
    assert.equal(get(base,'她替玩家挑衣服').state,'已停止');
});

test('不同事件保留，同一事件重复整理只显示一次',()=>{
    const rs=rows('她送了我一张票。','她又送了我一本书。');
    const notes=rs.map(r=>ai(r,'送礼物','event',{text:r.text}));
    assert.deepEqual(collect(rs,{notes:[...notes,...notes]}).map(n=>n.text),[rs[1].text,rs[0].text]);
    const more=rows('她送了我一张票和一本书。');
    const parsed=parseReply(JSON.stringify(notes.map(n=>({kind:'event',topic:n.topic,text:n.text,source:0,scene:0,evidence:more[0].text,tags:[]}))),more);
    assert.equal(collect(more,{notes:parsed}).length,2);
});

test('衣物的普通描写、洗衣和选衣按场景召回，出门不自动触发选衣',()=>{
    const run=text=>{const rs=rows(text);return recall(collect(rs,{anran:true}),rs)};
    assert.equal(run('她把衣服放到椅背上。'),'');
    assert.equal(run('出门了。'),'');
    assert.match(run('我把衣服洗好了。'),/洗坏/);
    assert.doesNotMatch(run('我把衣服洗好了。'),/挑衣服/);
    assert.match(run('帮我挑一件衬衫吧。'),/挑衣服/);
    assert.match(run('我看了看衣柜里的衣服。'),/挑衣服/);
    assert.doesNotMatch(run('范安然帮我挑好衣服。'),/洗坏/);
});

test('已失效或发生在证据之后的场次不能参与计数，隐藏独白不进正文',()=>{
    const rs=rows('第一楼。','第二楼。');
    assert.deepEqual(liveNotes([{source:'s0',scene:'s1'},{source:'s1',scene:'stale'},{source:'s1',through:'s0'}],rs),[]);
    for (const tag of ['private','inner','monologue','inner_monologue','innerVoice']) {
        assert.equal(toRows([{mes:'<'+tag+'>我喜欢你。</'+tag+'>她拿起书。'}])[0].text,'她拿起书。');
    }
});
