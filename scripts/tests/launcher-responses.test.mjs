import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { asResponses, sendResponsesChat } from '../../mobile/android/app/src/main/assets/st-patches/launcher-responses.mjs';

const request = { messages: [{ role: 'user', content: 'hello' }], model: 'test', max_tokens: 123 };
const reply = { output: [{ type: 'message', content: [{ type: 'output_text', text: '收到' }] }] };
const base = 'http://127.0.0.1:8080/v1/';
function sink() {
    return {
        headers: {}, chunks: [], statusCode: 200,
        setHeader(k, v) { this.headers[k] = v; },
        write(s) { this.chunks.push(s); }, end(s) { this.write(s); },
        status(code) { this.statusCode = code; return this; },
        json(data) { this.data = data; },
    };
}

test('Responses targets the selected route with the ST request headers and abort signal', async () => {
    const config = { method: 'post', signal: new AbortController().signal, headers: { authorization: 'test' } };
    const res = sink();
    await sendResponsesChat(async (url, opts) => {
        assert.equal(url, base + 'responses');
        assert.equal(opts.headers, config.headers);
        assert.equal(opts.signal, config.signal);
        assert.deepEqual(JSON.parse(opts.body), { input: request.messages, store: false, stream: false, model: 'test', max_output_tokens: 123 });
        return { ok: true, json: async () => reply };
    }, base, config, request, res);
    assert.deepEqual(res.data.choices[0].message, { role: 'assistant', content: '收到' });
});

test('Responses stream converts split UTF-8 SSE events without repeating the completed text', async () => {
    const bytes = Buffer.from([
        { type: 'response.created' }, { type: 'response.output_text.delta', delta: '收' },
        { type: 'response.output_text.delta', delta: '到' }, { type: 'response.completed', response: reply },
    ].map(e => 'data: ' + JSON.stringify(e) + '\r\n\r\n').join(''));
    const res = sink();
    const fetch = async () => ({ ok: true, body: Readable.from([...bytes].map(b => Buffer.of(b))) });
    await sendResponsesChat(fetch, base, {}, { ...request, stream: true }, res);
    const chunks = res.chunks.slice(0, -1).map(s => JSON.parse(s.slice(6)).choices[0]);
    assert.equal(chunks.map(c => c.delta.content ?? '').join(''), '收到');
    assert.equal(chunks.at(-1).finish_reason, 'stop');
    assert.equal(res.chunks.at(-1), 'data: [DONE]\n\n');
});

test('Responses propagates provider errors and incomplete streams', async () => {
    const res = sink();
    await sendResponsesChat(async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'busy' } }) }), base, {}, request, res);
    assert.equal(res.statusCode, 429);
    assert.equal(res.data.error.message, 'busy');
    const interrupted = sink();
    await sendResponsesChat(async () => ({ ok: true, body: Readable.from([]) }), base, {}, { ...request, stream: true }, interrupted);
    assert.ok(JSON.parse(interrupted.chunks[0].slice(6)).error.message);
});

test('Responses preserves multimodal and tool-call history', () => {
    const chat = asResponses({ messages: [
        { role: 'user', content: [{ type: 'text', text: 'test' }, { type: 'image_url', image_url: { url: 'https://example.invalid/a' } }] },
        { role: 'assistant', tool_calls: [{ id: 'tool', function: { name: 'lookup', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'tool', content: 'result' },
    ] });
    assert.equal(chat.input[0].content[1].type, 'input_image');
    assert.equal(chat.input[1].type, 'function_call');
    assert.equal(chat.input[2].type, 'function_call_output');
    assert.equal(chat.input[1].call_id, chat.input[2].call_id);
});
