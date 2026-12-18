// Organizing (整理) uses the connection of the last chat reply on this page.
// ST's generateRaw emits no GENERATION_STARTED, so extensions that repair the
// native connection on that event (e.g. API Hub) do not run before it, and the
// quiet request can leave with drifted native settings. The routing fields of
// the last normal chat-completion request are kept in memory only (never
// saved) and copied onto this plugin's own request.

// Fields ST's chat-completions backend reads to pick endpoint, model and key
// (public/scripts/openai.js createGenerationParameters,
// src/endpoints/backends/chat-completions.js, src/endpoints/google.js).
export const routingFields = [
    'chat_completion_source', 'model', 'secret_id',
    'reverse_proxy', 'proxy_password',
    'custom_url', 'custom_include_body', 'custom_exclude_body', 'custom_include_headers',
    'azure_base_url', 'azure_deployment_name', 'azure_api_version',
    'vertexai_auth_mode', 'vertexai_region', 'vertexai_express_project_id',
    'zai_endpoint', 'siliconflow_endpoint', 'minimax_endpoint', 'workers_ai_account_id',
];
const chatTypes = ['normal','swipe','regenerate','continue'];
// Symbol keys are skipped by JSON.stringify, so the request body is unchanged.
const tag = Symbol('shared-moments.request');

export function createConnection() {
    let recorded, pending;
    // CHAT_COMPLETION_SETTINGS_READY listener.
    function ready(data, mainApi) {
        if(!data || typeof data!=='object' || mainApi!=='openai') return;
        const messages=Array.isArray(data.messages) ? data.messages : [];
        if(pending && messages.some(m=>m?.[tag]===pending)) {
            if(!recorded) return;
            for(const field of routingFields) {
                if(Object.hasOwn(recorded,field)) data[field]=recorded[field];
                else delete data[field];
            }
            return;
        }
        if(!chatTypes.includes(data.type) || !data.chat_completion_source) return;
        const fields={};
        for(const field of routingFields)
            if(data[field]!==undefined) fields[field]=data[field];
        recorded=fields;
    }
    // The prompt to hand to generateRaw. With nothing recorded, or another
    // main API, it is the same string as before. Otherwise it is the single
    // user message ST would build from that string, tagged to find it again.
    function prompt(text, mainApi) {
        if(!recorded || mainApi!=='openai') return text;
        pending={};
        return [{role:'user',content:text.trim(),[tag]:pending}];
    }
    function done() { pending=undefined; }
    function forget() { recorded=pending=undefined; }
    return {ready,prompt,done,forget};
}
