// scripts/puppeteer-v6.js - 只加载真实模板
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

        // 只加载真实模板
        const realResult = await page.evaluate(async () => {
            try {
                const resp = await fetch('file/print-table-error.html');
                const html = await resp.text();
                const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
                const docContent = m ? m[0] : html;
                console.log('template len:', docContent.length);

                // patch: 在调用前先看 $div 解析出来的 paperSize
                // 直接通过 setDocContent
                window.editorInstance.setDocContent([{
                    code: 'PRINT_TEST',
                    docTplName: '打印分页测试',
                    docContent
                }]);
                await new Promise(r => setTimeout(r, 3000));
                const editor = window.editorInstance.editor;
                const doc = editor.document.$;
                return {
                    ok: true,
                    tableCount: doc.querySelectorAll('table').length,
                    rowTableCount: doc.querySelectorAll('table[data-hm-table-type="row"]').length,
                    logicPageCount: doc.querySelectorAll('.hm-logic-page').length,
                    bodyDataPaperSize: doc.body.getAttribute('data-hm-papersize')
                };
            } catch (e) {
                return { error: e.message, stack: e.stack };
            }
        });
        console.log('realResult:', JSON.stringify(realResult, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();