// Small development-only CDP harness; no application/controller dependencies.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function launchChrome(root) {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-measure-'));
    const server = http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url, 'http://localhost');
            const file = path.resolve(root, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
            const relative = path.relative(root, file);
            if (relative.startsWith('..') || path.isAbsolute(relative)) throw Error('Outside root');
            res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream');
            res.end(await fs.readFile(file));
        } catch { res.statusCode = 404; res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const binary = process.env.CHROME_BIN || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
    const chrome = spawn(binary, ['--headless=new', '--no-sandbox', '--no-first-run', '--disable-features=BackForwardCache',
        '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disk-cache-size=1048576',
        '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
    let ws;
    const close = async () => {
        ws?.close(); chrome.kill(); server.closeAllConnections(); server.close();
        await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), wait(2000)]);
        // mkdtemp created this exact disposable directory; never clean a user profile.
        if (path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('atlas-measure-')) throw Error('Unsafe profile cleanup path');
        await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    };
    try {
        let port;
        for (let i = 0; i < 100; i++) {
            try { port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await wait(100); }
        }
        if (!port) throw Error('Chrome debugging endpoint unavailable; set CHROME_BIN if needed.');
        const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
        await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
        let sequence = 0;
        const pending = new Map(), errors = [];
        ws.addEventListener('message', ({ data }) => {
            const message = JSON.parse(data);
            if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
            if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args);
            pending.get(message.id)?.(message);
        });
        const call = (method, params = {}) => new Promise((resolve, reject) => {
            const id = ++sequence, timeout = setTimeout(() => { pending.delete(id); reject(Error(`Timeout: ${method}`)); }, 60000);
            pending.set(id, message => { clearTimeout(timeout); pending.delete(id); message.error ? reject(Error(JSON.stringify(message.error))) : resolve(message.result); });
            ws.send(JSON.stringify({ id, method, params }));
        });
        const evaluate = async expression => {
            const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
            if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
            return result.result.value;
        };
        await call('Runtime.enable'); await call('Page.enable');
        return { call, evaluate, errors, close, origin: `http://127.0.0.1:${server.address().port}` };
    } catch (error) { await close(); throw error; }
}
