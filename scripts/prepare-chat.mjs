// Run on the private, bundled copy only. Do not patch user-installed versions.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = fileURLToPath(new URL('../mobile/android/app/src/main/assets/st-patches/', import.meta.url));
const root = process.argv[2] || fileURLToPath(new URL('../src-tauri/resources/sillytavern-1.19.1/', import.meta.url));
if (JSON.parse(readFileSync(join(root, 'package.json'))).version !== '1.19.1') throw Error('Expected the bundled SillyTavern 1.19.1');
const files = new Map();
for (const {file, anchor, replace} of JSON.parse(readFileSync(join(assets, 'launcher-chat.json')))) {
    const src = files.get(file) ?? readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
    if (src.includes(replace)) continue;
    if (src.split(anchor).length !== 2) throw Error('Unknown SillyTavern layout: ' + file);
    files.set(file, src.replace(anchor, () => replace));
}
for (const name of ['launcher-chat.mjs', 'launcher-responses.mjs']) {
    copyFileSync(join(assets, name), join(root, 'src', name));
}
const speech = join(root, 'src/endpoints/speech.js');
const oldSpeech = readFileSync(speech, 'utf8');
if (oldSpeech.includes('TAVERN_ASR_PROXY')) {
    const updated = oldSpeech.replaceAll(
        `const key = readSecret(dirs, SECRET_KEYS.CUSTOM_OPENAI_TTS)
            || readSecret(dirs, SECRET_KEYS.CUSTOM)
            || readSecret(dirs, SECRET_KEYS.OPENAI);`,
        "const key = readSecret(dirs, 'api_key_tavern_launcher');");
    if (updated !== oldSpeech) writeFileSync(speech, updated);
}
for (const [file, text] of files) writeFileSync(join(root, file), text);
console.log('Prepared SillyTavern chat integration, patched files:', files.size);
