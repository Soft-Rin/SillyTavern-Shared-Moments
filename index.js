import { createController } from './controller.js';
import { mountBall } from './ball.js';

const singleton = Symbol.for('shared-moments.v1');

export function activate() {
    if (globalThis[singleton]) return;
    const context = () => globalThis.SillyTavern.getContext();
    const host = context();
    const events = host.eventTypes || host.event_types;
    let refresh, ball;
    const controller = createController(context,()=>refresh?.());
    const listeners=[];
    globalThis[singleton] = controller;
    globalThis.sharedMomentsIntercept = controller.intercept;
    const on=(type,fn)=>{
        const name=events?.[type];
        if (!name) return;
        host.eventSource.on(name,fn);
        listeners.push([name,fn]);
    };
    controller.unmount = () => {
        const off=host.eventSource.removeListener || host.eventSource.off;
        for(const [event,cb] of listeners) off?.call(host.eventSource,event,cb);
        refresh=null;
        ball?.unmount();
        ball=null;
    };
    on('GENERATION_STARTED',controller.started);
    on('GENERATION_ENDED',controller.ended);
    on('GENERATION_STOPPED',()=>controller.ended(null,true));
    on('CHAT_COMPLETION_SETTINGS_READY',controller.settingsReady);
    for(const name of ['MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED']) on(name,controller.received);
    for(const name of ['CHAT_CHANGED','CHAT_LOADED','CHAT_DELETED']) on(name,controller.switched);
    // ST invokes the enable hook before removing this entry from disabledExtensions.
    on('SETTINGS_UPDATED',controller.changed);
    on('EXTENSION_SETTINGS_LOADED',controller.changed);
    for(const name of ['MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPE_DELETED',
        'MESSAGE_SWIPED','MESSAGE_UPDATED','MESSAGE_SENT','CHARACTER_FIRST_MESSAGE_SELECTED'])
        on(name,controller.changed);
    // The panel lives only in the floating window opened from the ball.
    if (typeof document!=='undefined' && document.body) {
        ball=mountBall(controller.api,context);
        refresh=ball.refresh;
        on('APP_READY',refresh);
    }
}

export function deactivate() {
    const active=globalThis[singleton];
    if(!active) return;
    if(globalThis.sharedMomentsIntercept===active.intercept) delete globalThis.sharedMomentsIntercept;
    active.dispose();
    active.unmount();
    delete globalThis[singleton];
}

activate();
