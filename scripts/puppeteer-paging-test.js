// scripts/puppeteer-paging-test.js - 测试分页流程
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    page.on('console', m => console.log('[browser]', m.text()));
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0' });
    await new Promise(r => setTimeout(r, 2000));
    await page.evaluate(() => {
        return new Promise((resolve, reject) => {
            window.HMEditorLoader.createEditorAsync({
                container: '#editorContainer',
                id: 'testPrintEditor',
                style: { width: '100%', height: '100%', border: 'none' },
                readOnly: false,
                realtimePageBreak: true,
                editorConfig: { realtimePageBreak: true },
                editShowPaddingTopBottom: true
            }).then(editor => {
                window.editorInstance = editor;
                resolve();
            }).catch(e => reject(e.message));
        });
    });
    await new Promise(r => setTimeout(r, 3000));

    // 加载模板
    await page.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        const docContent = m ? m[0] : html;
        window.editorInstance.setDocContent([{
            code: 'PRINT_TEST',
            docTplName: '测试',
            docContent
        }]);
        await new Promise(r => setTimeout(r, 2000));
    });

    const r1 = await page.evaluate(() => {
        const ins = window.editorInstance;
        const editor = ins.editor;
        const pbc = editor.plugins.pagebreakCmd;
        return {
            realtimePageBreak: editor.HMConfig.realtimePageBreak,
            currentOps: JSON.stringify(pbc.currentOperations),
            autoPaging: pbc.autoPaging,
            inited: pbc.inited,
            paperSize: editor.HMConfig.paperSize
        };
    });
    console.log('after setDocContent:', JSON.stringify(r1, null, 2));

    // 触发 performAutoPaging
    await page.evaluate(() => {
        const ins = window.editorInstance;
        const editor = ins.editor;
        const pbc = editor.plugins.pagebreakCmd;
        pbc.currentOperations.setContent = false;
        try {
            pbc.performAutoPaging(editor, { name: 'afterSync' });
            console.log('[hook] performAutoPaging called, returned');
        } catch (e) {
            console.log('[hook] performAutoPaging error:', e.message);
        }
    });
    await new Promise(r => setTimeout(r, 5000));

    const r2 = await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        return {
            logicPageCount: doc.querySelectorAll('.hm-logic-page').length,
            pageContentCount: doc.querySelectorAll('.hm-page-content').length,
            tableCount: doc.querySelectorAll('table').length,
            rowTableCount: doc.querySelectorAll('table[data-hm-table-type="row"]').length
        };
    });
    console.log('after performAutoPaging:', JSON.stringify(r2, null, 2));

    await browser.close();
})();