// scripts/puppeteer-v7.js - 检查 paperSize 解析过程
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security']
    });
    const page = await browser.newPage();
    page.on('console', msg => console.log('[browser]', msg.text()));
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    try {
        await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0', timeout: 30000 });
        await new Promise(r => setTimeout(r, 2000));
        await page.waitForFunction(() => !!window.HMEditorLoader, { timeout: 10000 });
        await page.evaluate(() => {
            return new Promise((resolve, reject) => {
                window.HMEditorLoader.createEditorAsync({
                    container: '#editorContainer',
                    id: 'testPrintEditor',
                    style: { width: '100%', height: '100%', border: 'none' },
                    readOnly: false,
                    editorConfig: { realtimePageBreak: true },
                    editShowPaddingTopBottom: true
                }).then(editor => {
                    window.editorInstance = editor;
                    resolve();
                }).catch(e => reject(e));
            });
        });
        await new Promise(r => setTimeout(r, 3000));

        // 直接拦截 renderContent
        await page.evaluate(() => {
            // 拦截 paperSize 命令,看实际传入
            const origExec = window.editorInstance.editor.execCommand;
            window.editorInstance.editor.execCommand = function (cmd, data) {
                if (cmd === 'paperSize') {
                    console.log('[hook] execCommand paperSize data:', typeof data, JSON.stringify(data));
                }
                return origExec.apply(this, arguments);
            };

            // 拦截 all.min.js 中的 renderContent? 难
        });

        // 试加载模板
        const result = await page.evaluate(async () => {
            try {
                const resp = await fetch('file/print-table-error.html');
                const html = await resp.text();
                const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
                const docContent = m ? m[0] : html;
                // 模拟 renderContent 中的 paperSize 解析
                const $div = $(docContent.replace(/<(body)(.*?)>/, '<div$2>').replace('</body>', '</div>'));
                const paperSize = $div.attr('data-hm-papersize');
                console.log('[test] $div.length:', $div.length, 'paperSize:', typeof paperSize, JSON.stringify(paperSize).substring(0, 200));
                return {
                    ok: true,
                    divLen: $div.length,
                    paperSizeType: typeof paperSize,
                    paperSizeVal: String(paperSize).substring(0, 100)
                };
            } catch (e) {
                return { error: e.message };
            }
        });
        console.log('result:', JSON.stringify(result, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();