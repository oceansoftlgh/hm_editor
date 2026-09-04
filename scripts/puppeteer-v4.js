// scripts/puppeteer-v4.js - 先初始化编辑器，再加载模板
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security']
    });
    const page = await browser.newPage();
    page.on('console', msg => {
        const t = msg.text();
        console.log('[browser ' + msg.type() + ']', t);
    });
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    try {
        await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0', timeout: 30000 });
        await new Promise(r => setTimeout(r, 2000));

        // 等待 window.HMEditorLoader
        await page.waitForFunction(() => !!window.HMEditorLoader, { timeout: 10000 });
        console.log('HMEditorLoader 已加载');

        // 直接初始化编辑器
        const initResult = await page.evaluate(async () => {
            try {
                return await new Promise((resolve, reject) => {
                    window.HMEditorLoader.createEditorAsync({
                        container: '#editorContainer',
                        id: 'testPrintEditor',
                        style: { width: '100%', height: '100%', border: 'none' },
                        readOnly: false,
                        editorConfig: { realtimePageBreak: true },
                        editShowPaddingTopBottom: true
                    }).then(editor => {
                        window.editorInstance = editor;
                        window.tptEditor = editor;
                        console.log('createEditorAsync done');
                        resolve({ ok: true });
                    }).catch(e => {
                        console.error('createEditorAsync error:', e.message);
                        reject(e);
                    });
                });
            } catch (e) {
                return { error: e.message };
            }
        });
        console.log('initResult:', JSON.stringify(initResult));

        await new Promise(r => setTimeout(r, 3000));

        // 检查编辑器
        const check = await page.evaluate(() => {
            const ins = window.editorInstance;
            if (!ins) return { error: 'no ins' };
            const editor = ins.editor;
            if (!editor) return { error: 'no editor' };
            const doc = editor.document.$;
            return {
                editorReady: true,
                tableCount: doc.querySelectorAll('table').length,
                logicPageCount: doc.querySelectorAll('.hm-logic-page').length,
                bodyHTMLLen: editor.document.getBody().getHtml().length
            };
        });
        console.log('check:', JSON.stringify(check));

        // 加载模板
        const loadResult = await page.evaluate(async () => {
            try {
                const resp = await fetch('file/print-table-error.html');
                const html = await resp.text();
                const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
                const docContent = m ? m[0] : html;
                console.log('template len:', docContent.length);
                window.editorInstance.setDocContent([{
                    code: 'PRINT_TEST',
                    docTplName: '打印分页测试',
                    docContent
                }]);
                console.log('setDocContent called');
                await new Promise(r => setTimeout(r, 2000));
                const editor = window.editorInstance.editor;
                const doc = editor.document.$;
                return {
                    docContentLen: docContent.length,
                    tableCount: doc.querySelectorAll('table').length,
                    rowTableCount: doc.querySelectorAll('table[data-hm-table-type="row"]').length,
                    logicPageCount: doc.querySelectorAll('.hm-logic-page').length,
                    bodyHTMLStart: editor.document.getBody().getHtml().substring(0, 200)
                };
            } catch (e) {
                return { error: e.message, stack: e.stack };
            }
        });
        console.log('loadResult:', JSON.stringify(loadResult, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();