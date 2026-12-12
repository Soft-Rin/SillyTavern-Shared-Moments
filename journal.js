// Only narrative text contributes to a branch. Never read the inactive swipes,
// the rendered DOM, attachment data or SillyTavern's separate reasoning field.
const fencedUi = /(```|~~~)[ \t]*(?:(?:html?|xml|css|javascript|js|json|svg|vue|jsx|tsx)\b|\n\s*(?=<(?:!doctype|html|style|script|svg|div)\b))[\s\S]*?(?:\1|$)/gi;
const hiddenBlock = /<(updatevariable|variableupdate|update|analysis|jsonpatch|think|thinking|reasoning|thoughts?|private|inner|monologue|inner[_-]?(?:thoughts?|voice|monologue)|private[_-]?thoughts?|status_current_variables|statusbar|details|style|script|html|head|iframe|svg)(?=[\s>])[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;

function prose(mes) {
    if (typeof mes !== 'string') return '';
    return mes.replace(/\r\n?/g, '\n')
        .replace(fencedUi, ' ')
        .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
        .replace(/<[a-z][\w:-]*\b[^<>]*\/>/gi, ' ')
        .replace(hiddenBlock, ' ')
        .replace(/<!doctype\s+html[^>]*>|<\/?[a-z][\w:-]*(?:\s+[^<>]*)?>/gi, '')
        .replace(/\s+/g, ' ').trim();
}

// A compact, deterministic 64-bit content fingerprint, not a message identifier
// supplied by ST. Chaining the previous key makes every later key depend on the
// entire visible prefix without ever concatenating the full history.
function nextKey(previous, role, text) {
    const input = previous + (role === 'user' ? 'u' : 'a') + text;
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) {
        const c = input.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x85ebca6b);
        b ^= b >>> 13;
    }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** Read the current raw ST chat. Use normal mode if the old reply was already removed. */
export function toRows(chat, type = 'normal') {
    if (!Array.isArray(chat)) return [];
    let end = chat.length;
    if (type === 'swipe' || type === 'regenerate') {
        // Find the slot before filtering text. A blank or MVU-only candidate
        // occupies the slot too, so its predecessor must remain untouched.
        while (end && chat[end - 1]?.is_system) end--;
        if (end && !chat[end - 1]?.is_user) end--;
    }
    const rows = [];
    let key = 'root';
    for (let index = 0; index < end; index++) {
        const message = chat[index];
        if (!message || message.is_system) continue;
        const text = prose(message.mes);
        if (!text) continue;
        const role = message.is_user ? 'user' : 'assistant';
        key = nextKey(key, role, text);
        rows.push({ index, key, role, text });
    }
    return rows;
}

/** A batch result can depend on context beyond its cited source. Check both. */
export function liveNotes(notes, rows) {
    if (!Array.isArray(notes)) return [];
    const positions = new Map([['root',-1]]);
    for (const [i,row] of (rows ?? []).entries()) {
        if (typeof row?.key === 'string' && row.key) positions.set(row.key,i);
    }
    return notes.filter(note => positions.has(note?.source)
        && (note.scene === undefined || positions.get(note.scene) <= positions.get(note.source))
        && (note.through === undefined || positions.get(note.through) >= positions.get(note.source)));
}