// scripts/puppeteer-v5.js - 最小化测试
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

        // 直接调用 execCommand('paperSize', string) 测试
        const paperResult = await page.evaluate(() => {
            try {
                const editor = window.editorInstance.editor;
                editor.execCommand('paperSize', 'A4_portrait$top:15mm#right:5mm#bottom:5mm#left:5mm');
                const cmd = window.CKEDITOR && window.CKEDITOR.plugins && window.CKEDITOR.plugins.paperCmd;
                return {
                    ok: true,
                    inited: cmd ? cmd.inited : 'no cmd',
                    width: cmd ? cmd.logicPaperSize.width : '?',
                    height: cmd ? cmd.logicPaperSize.height : '?'
                };
            } catch (e) {
                return { error: e.message, stack: e.stack };
            }
        });
        console.log('paperResult:', JSON.stringify(paperResult, null, 2));

        // 简单 HTML 测试
        const simpleResult = await page.evaluate(() => {
            try {
                const editor = window.editorInstance.editor;
                const simpleHtml = '<body data-hm-papersize="A4_portrait$top:15mm#right:5mm#bottom:5mm#left:5mm" data-hm-widgetid="TEST_001"><p>测试内容</p></body>';
                window.editorInstance.setDocContent([{
                    code: 'TEST_001',
                    docTplName: '测试',
                    docContent: simpleHtml
                }]);
                return {
                    ok: true,
                    tableCount: editor.document.$.querySelectorAll('table').length,
                    paraCount: editor.document.$.querySelectorAll('p').length,
                    bodyHTMLLen: editor.document.getBody().getHtml().length
                };
            } catch (e) {
                return { error: e.message };
            }
        });
        console.log('simpleResult:', JSON.stringify(simpleResult, null, 2));

        await new Promise(r => setTimeout(r, 2000));

        // 现在加载真实模板
        const realResult = await page.evaluate(async () => {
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
                await new Promise(r => setTimeout(r, 2000));
                const editor = window.editorInstance.editor;
                const doc = editor.document.$;
                return {
                    ok: true,
                    tableCount: doc.querySelectorAll('table').length,
                    rowTableCount: doc.querySelectorAll('table[data-hm-table-type="row"]').length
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