/**
 * Build the same frontend library as the Android Node service, with the exact
 * dependencies in the trusted local APK input. No git, npm or downloads.
 * Run "node mobile/android/prebuild-st.mjs" before packaging.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const assets = fileURLToPath(new URL('./app/src/main/assets/', import.meta.url));
const zip = path.join(assets, 'sillytavern.zip');
const destination = path.join(assets, 'st-prebuilt');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tavern-mobile-'));
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const originalCwd = process.cwd();

function replaceOnce(source, before, after) {
    if (source.split(before).length !== 2) throw Error('SillyTavern layout changed: ' + before);
    return source.replace(before, () => after);
}

try {
    execFileSync('unzip', ['-q', '-o', zip, '-d', temp]);
    process.chdir(temp);
    const require = createRequire(path.join(temp, 'package.json'));
    const webpack = require('webpack');
    const config = (await import(pathToFileURL(path.join(temp, 'webpack.config.js')).href)).default({ forceDist: true });
    const compiler = webpack(config);
    try {
        const stats = await new Promise((resolve, reject) => {
            compiler.run((err, stats) => err ? reject(err) : resolve(stats));
        });
        if (stats.hasErrors()) throw Error(stats.toString(config.stats));
    } finally {
        await new Promise((resolve, reject) => compiler.close(err => err ? reject(err) : resolve()));
    }

    // Only the two entry modules differ. Keep original server.js and server-main.js
    // intact on the phone so custom versions and missing assets use normal Webpack.
    const build = path.join(temp, 'mobile-output');
    fs.mkdirSync(build);
    fs.writeFileSync(path.join(build, 'launcher-entry.js'), replaceOnce(
        fs.readFileSync('server.js', 'utf8'), "'./src/server-main.js'", "'./src/launcher-main.js'"));
    fs.writeFileSync(path.join(build, 'launcher-main.js'), replaceOnce(
        fs.readFileSync('src/server-main.js', 'utf8'),
        "import getWebpackServeMiddleware from './middleware/webpack-serve.js';",
        `function getWebpackServeMiddleware() {
    function serve(request, response, next) {
        if (request.method === 'GET' && request.path === '/lib.js') {
            return response.sendFile('lib.js', { root: path.join(serverDirectory, 'launcher-assets') });
        }
        next();
    }
    serve.runWebpackCompiler = async () => console.log('Using verified bundled frontend library.');
    return serve;
}`));
    const outputs = ['lib.js', 'lib.js.LICENSE.txt', 'launcher-entry.js', 'launcher-main.js'];
    for (const name of outputs.slice(0, 2)) fs.copyFileSync(path.join(config.output.path, name), path.join(build, name));
    for (const name of outputs.filter(n => n.endsWith('.js'))) execFileSync(process.execPath, ['--check', path.join(build, name)]);
    const sources = ['package.json', 'server.js', 'src/server-main.js', 'src/middleware/webpack-serve.js',
        'webpack.config.js', 'public/lib.js', 'node_modules/webpack/package.json'];
    const manifest = {
        version: require('./package.json').version,
        sources: Object.fromEntries(sources.map(name => [name, digest(name)])),
        files: Object.fromEntries(outputs.map(name => [name, digest(path.join(build, name))])),
    };
    fs.mkdirSync(destination, { recursive: true });
    for (const name of outputs) fs.copyFileSync(path.join(build, name), path.join(destination, name));
    fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log('SillyTavern', manifest.version, 'lib.js sha256', manifest.files['lib.js']);
} finally {
    process.chdir(originalCwd);
    fs.rmSync(temp, { recursive: true, force: true });
}
