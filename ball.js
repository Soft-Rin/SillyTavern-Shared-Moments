// Resident Anran ball on the chat screen. Clicking it opens the full panel
// in a floating window; it is the only entry point to the panel.
import { prefs, writePrefs } from './controller.js';
import { createPanel } from './panel.js';

const BALL = 'shared-moments-ball';
const WINDOW = 'shared-moments-window';
const IMAGE = new URL('./assets/anran-ball.png', import.meta.url).href;
const MARGIN = 12;
const REST_MS = 3200;

// Single (non-group) chat with the Anran card, by name or by the chat's option.
export function ballVisible(view) {
    return !!(view && view.available && (view.character === '范安然' || view.anran === true));
}

// Items injected by the last generation that the panel has not shown yet.
export function badgeCount(view, seen) {
    return view && view.shot && view.shot !== seen && view.count > 0 ? view.count : 0;
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export function savedPosition(value) {
    const side = value?.side === 'left' ? 'left' : 'right';
    const y = Number.isFinite(value?.y) ? clamp(value.y, 0, 1) : 0.62;
    return { side, y };
}

// Top-left corner of the ball for a saved side and vertical fraction.
export function ballPlace(pos, size, box) {
    const x = pos.side === 'left' ? MARGIN : box.width - size - MARGIN;
    const y = clamp(pos.y * box.height - size / 2, 8, box.height - size - 8);
    return { x, y };
}

export function mountBall(api, context) {
    const doc = document, win = window;
    let pos = savedPosition(prefs(context()).ball);
    let at = { x: 0, y: 0 }, drag = null, suppressUntil = 0, restTimer = 0;
    let open = false, seen = 0, shownShot = 0, hovering = false, view;

    const ball = doc.createElement('button');
    ball.type = 'button';
    ball.id = BALL;
    ball.hidden = true;
    ball.setAttribute('aria-haspopup', 'dialog');
    ball.setAttribute('aria-expanded', 'false');
    ball.title = '相处记忆';
    const face = doc.createElement('span');
    face.className = 'sm-ball-face';
    const img = doc.createElement('img');
    img.src = IMAGE;
    img.alt = '';
    img.draggable = false;
    face.append(img);
    const badge = doc.createElement('span');
    badge.className = 'sm-ball-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.hidden = true;
    ball.append(face, badge);

    const box = doc.createElement('div');
    box.id = WINDOW;
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'shared-moments-panel-title');
    const panel = createPanel(api, () => close());
    box.append(panel.root);
    doc.body.append(ball, box);

    function viewport() {
        const root = doc.documentElement;
        const pick = (a, b) => [a, b].filter(v => v > 0).reduce((m, v) => Math.min(m, v), Infinity);
        const width = pick(root.clientWidth, win.innerWidth), height = pick(root.clientHeight, win.innerHeight);
        return { width: Number.isFinite(width) ? width : 360, height: Number.isFinite(height) ? height : 640 };
    }
    const size = () => ball.offsetWidth || 56;
    function setAt(x, y) {
        at = { x, y };
        ball.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
    }
    function placeBall() {
        if (ball.hidden) return;
        const p = ballPlace(pos, size(), viewport());
        setAt(p.x, p.y);
        ball.dataset.side = pos.side;
    }
    function placeWindow() {
        if (box.hidden) return;
        const vp = viewport(), s = size();
        // ST's top bar (#top-settings-holder, z-index 3005) sits above this
        // window; start below it so the title strip is not covered on phones.
        const bar = doc.getElementById('top-settings-holder')?.getBoundingClientRect?.();
        const minTop = Math.max(8, (bar && bar.bottom > 0 && bar.bottom < vp.height / 2 ? bar.bottom : 0) + 8);
        box.style.maxHeight = Math.max(160, vp.height - minTop - 8) + 'px';
        const width = box.offsetWidth, height = box.offsetHeight;
        let left, top;
        if (vp.width < 560) {
            left = (vp.width - width) / 2;
            top = clamp(at.y + s / 2 - height / 2, minTop, vp.height - height - 8);
        } else {
            left = pos.side === 'left' ? at.x + s + MARGIN : at.x - MARGIN - width;
            left = clamp(left, 8, vp.width - width - 8);
            top = clamp(at.y + s / 2 - height / 2, minTop, vp.height - height - 8);
        }
        box.style.left = Math.round(left) + 'px';
        box.style.top = Math.round(top) + 'px';
    }
    function wake() {
        clearTimeout(restTimer);
        ball.classList.remove('is-resting');
    }
    function rest() {
        wake();
        restTimer = setTimeout(() => {
            if (!open && !drag && !hovering) ball.classList.add('is-resting');
        }, REST_MS);
    }

    function render() {
        view = api.view();
        const visible = ballVisible(view);
        if (!visible) {
            if (open) close(false);
            ball.hidden = true;
            return;
        }
        const wasHidden = ball.hidden;
        ball.hidden = false;
        if (wasHidden) { placeBall(); rest(); }
        if (open) seen = view.shot || seen;
        const count = badgeCount(view, seen);
        ball.classList.toggle('is-off', !view.enabled);
        ball.classList.toggle('is-open', open);
        badge.hidden = !count;
        badge.textContent = count ? String(count) : '';
        if (count && view.shot !== shownShot) {
            shownShot = view.shot;
            badge.classList.remove('is-pop');
            void badge.offsetWidth;
            badge.classList.add('is-pop');
            wake();
            rest();
        }
        ball.setAttribute('aria-label', '相处记忆' + (view.enabled ? '' : '，本聊天已关闭')
            + (count ? '，上次加入 ' + count + ' 条记忆' : ''));
    }
    function refresh() {
        render();
        if (open) { panel.refresh(); placeWindow(); }
    }
    function show() {
        if (open || ball.hidden) return;
        open = true;
        box.hidden = false;
        ball.setAttribute('aria-expanded', 'true');
        wake();
        panel.refresh();
        render();
        placeWindow();
    }
    function close(focusBall = true) {
        if (!open) return;
        open = false;
        box.hidden = true;
        ball.setAttribute('aria-expanded', 'false');
        ball.classList.remove('is-open');
        if (focusBall && !ball.hidden) ball.focus({ preventScroll: true });
        rest();
    }

    ball.addEventListener('contextmenu', e => e.preventDefault());
    ball.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: at.x, y: at.y, moved: false };
        try { ball.setPointerCapture(e.pointerId); } catch { /* already released */ }
        wake();
    });
    ball.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved) {
            if (Math.hypot(dx, dy) < 6) return;
            drag.moved = true;
            ball.classList.add('is-dragging');
            ball.classList.remove('is-snapping');
            if (open) close(false);
        }
        const vp = viewport(), s = size();
        setAt(clamp(drag.x + dx, 4, vp.width - s - 4), clamp(drag.y + dy, 4, vp.height - s - 4));
    });
    const endDrag = e => {
        if (!drag || e.pointerId !== drag.id) return;
        const moved = drag.moved;
        drag = null;
        ball.classList.remove('is-dragging');
        if (!moved) { if (e.pointerType !== 'mouse') rest(); return; }
        suppressUntil = Date.now() + 400;
        const vp = viewport(), s = size();
        pos = { side: at.x + s / 2 < vp.width / 2 ? 'left' : 'right', y: clamp((at.y + s / 2) / vp.height, 0, 1) };
        const saved = { ...pos };
        writePrefs(context(), p => { p.ball = saved; });
        ball.classList.add('is-snapping');
        placeBall();
        setTimeout(() => ball.classList.remove('is-snapping'), 520);
        rest();
    };
    ball.addEventListener('pointerup', endDrag);
    ball.addEventListener('pointercancel', endDrag);
    ball.addEventListener('click', () => {
        if (Date.now() < suppressUntil) return;
        if (open) close(); else show();
    });
    ball.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hovering = true; wake(); });
    ball.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hovering = false; rest(); });
    ball.addEventListener('focus', wake);
    ball.addEventListener('blur', rest);

    const outside = e => {
        if (open && !box.contains(e.target) && !ball.contains(e.target)) close(false);
    };
    const escape = e => {
        if (open && e.key === 'Escape') { e.stopPropagation(); close(); }
    };
    const resize = () => { placeBall(); placeWindow(); };
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('keydown', escape, true);
    win.addEventListener('resize', resize);
    win.visualViewport?.addEventListener('resize', resize);

    refresh();
    return {
        refresh,
        open: show,
        unmount() {
            clearTimeout(restTimer);
            doc.removeEventListener('pointerdown', outside, true);
            doc.removeEventListener('keydown', escape, true);
            win.removeEventListener('resize', resize);
            win.visualViewport?.removeEventListener('resize', resize);
            ball.remove();
            box.remove();
        },
    };
}
