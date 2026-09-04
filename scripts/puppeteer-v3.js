// scripts/puppeteer-v3.js - 详细日志诊断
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

        // 直接调用 setDocContent,捕获错误
        const result = await page.evaluate(async () => {
            if (!window.editorInstance) return { error: 'no editor instance' };

            const ins = window.editorInstance;
            const editor = ins.editor;
            try {
                // 用 fetch 加载模板
                const resp = await fetch('file/print-table-error.html');
                const html = await resp.text();
                const bodyMatch = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
                const docContent = bodyMatch ? bodyMatch[0] : html;

                console.log('docContent length:', docContent.length);
                console.log('docContent start:', docContent.substring(0, 200));

                // 调用 setDocContent
                ins.setDocContent([{
                    code: 'PRINT_TABLE_TEST',
                    docTplName: '打印分页测试模板',
                    docContent
                }]);
                console.log('setDocContent called');

                // 等 500ms
                await new Promise(r => setTimeout(r, 500));

                const body = editor.document.getBody();
                const tableCount = body.find('table').count();
                console.log('tableCount after setDocContent:', tableCount);

                return {
                    ok: true,
                    docContentLen: docContent.length,
                    tableCount,
                    bodyHTMLLen: body.getHtml().length
                };
            } catch (e) {
                console.error('Error:', e.message, e.stack);
                return { error: e.message, stack: e.stack };
            }
        });
        console.log('=== result ===');
        console.log(JSON.stringify(result, null, 2));

        // 再等 2 秒看是否有后续操作
        await new Promise(r => setTimeout(r, 3000));

        const debug = await page.evaluate(() => {
            const ins = window.editorInstance;
            if (!ins) return { error: 'no ins' };
            const editor = ins.editor;
            const doc = editor.document.$;
            return {
                    tableCount: doc.querySelectorAll('table').length,
                    rowTableCount: doc.querySelectorAll('table[data-hm-table-type="row"]').length,
                    bodyHTMLLen: editor.document.getBody().getHtml().length,
                    bodyHTMLStart: editor.document.getBody().getHtml().substring(0, 200)
                };
        });
        console.log('=== after wait ===');
        console.log(JSON.stringify(debug, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();