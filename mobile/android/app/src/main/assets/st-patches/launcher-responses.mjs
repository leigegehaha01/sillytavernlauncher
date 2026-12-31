// Only used when the launcher explicitly selected Responses for this endpoint.
// Keep ST's own URL, authorization, proxy settings and cancellation signal.
import { createInterface } from 'node:readline';

export function asResponses(body) {
    const input = [];
    for (const msg of body.messages || []) {
        if (msg.role === 'tool') {
            input.push({ type: 'function_call_output', call_id: msg.tool_call_id, output: msg.content });
            continue;
        }
        let content = msg.content;
        if (Array.isArray(content)) content = content.map(p => {
            if (p.type === 'text') return { type: 'input_text', text: p.text };
            if (p.type === 'image_url') return { type: 'input_image', image_url: p.image_url?.url ?? p.image_url, detail: p.image_url?.detail ?? 'auto' };
            return p;
        });
        if (content) input.push({ role: msg.role, content });
        for (const call of msg.tool_calls || []) input.push({
            type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments,
        });
    }
    const data = {
        model: body.model, input, store: false, stream: !!body.stream,
        max_output_tokens: body.max_completion_tokens ?? body.max_tokens,
    };
    if (body.tools?.length) {
        data.tools = body.tools.map(t => t.type === 'function' ? { type: 'function', ...t.function } : t);
        data.tool_choice = body.tool_choice?.function
            ? { type: 'function', name: body.tool_choice.function.name } : body.tool_choice;
    }
    if (body.response_format?.type === 'json_schema') {
        data.text = { format: { type: 'json_schema', ...body.response_format.json_schema } };
    }
    return data;
}

function result(data) {
    const parts = (data.output || []).flatMap(item => item.content || []);
    const content = data.output_text || parts.map(p => p.text ?? p.refusal ?? '').join('');
    const calls = (data.output || []).filter(t => t.type === 'function_call').map(t => ({
        id: t.call_id, type: 'function', function: { name: t.name, arguments: t.arguments },
    }));
    const message = { role: 'assistant', content };
    if (calls.length) message.tool_calls = calls;
    return {
        message,
        finish_reason: calls.length ? 'tool_calls' : data.status === 'incomplete' ? 'length' : 'stop',
    };
}

export async function sendResponsesChat(fetch, base, config, body, res) {
    const upstream = await fetch(base.replace(/\/+$/, '') + '/responses', {
        ...config, body: JSON.stringify(asResponses(body)),
    });
    if (!upstream.ok) {
        const err = await upstream.json().catch(() => ({}));
        return res.status(upstream.status).json({ error: { message: err.error?.message || 'Responses HTTP ' + upstream.status } });
    }
    if (!body.stream) {
        const data = await upstream.json();
        if (data.error) return res.status(502).json({ error: data.error });
        const choice = result(data);
        if (!choice.message.content && !choice.message.tool_calls) {
            return res.status(502).json({ error: { message: '模型未返回正文，请检查输出上限或更换模型。' } });
        }
        return res.json({ choices: [{ index: 0, ...choice }] });
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    const write = data => res.write('data: ' + JSON.stringify(data) + '\n\n');
    const chunk = (delta, finish_reason = null) => write({ choices: [{ index: 0, delta, finish_reason }] });
    let textSent = false;
    let completed = false;
    try {
        for await (const line of createInterface({ input: upstream.body, crlfDelay: Infinity })) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            const event = JSON.parse(data);
            switch (event.type) {
                case 'response.output_text.delta':
                case 'response.refusal.delta':
                    if (event.delta) { chunk({ content: event.delta }); textSent = true; }
                    break;
                case 'response.completed':
                case 'response.incomplete': {
                    const { message, finish_reason } = result(event.response || {});
                    if (!textSent && message.content) chunk({ content: message.content });
                    if (message.tool_calls) chunk({ tool_calls: message.tool_calls.map((c, index) => ({ index, ...c })) });
                    if (!textSent && !message.content && !message.tool_calls) throw Error('模型未返回正文，请检查输出上限或更换模型。');
                    chunk({}, finish_reason);
                    completed = true;
                    break;
                }
                case 'response.failed':
                case 'error':
                    throw Error(event.response?.error?.message || event.message || 'Responses 请求失败');
            }
            if (completed) break;
        }
        if (!completed) throw Error('模型连接提前中断，请重试。');
    } catch (e) {
        if (config.signal?.aborted || res.destroyed) return;
        write({ error: { message: e.message } });
    }
    res.end('data: [DONE]\n\n');
}
