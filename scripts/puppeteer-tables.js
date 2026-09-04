// scripts/puppeteer-tables.js
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1200 });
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
    await page.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        window.editorInstance.setDocContent([{
            code: 'PRINT_TEST',
            docTplName: '测试',
            docContent: m ? m[0] : html
        }]);
        await new Promise(r => setTimeout(r, 4000));
    });
    const r = await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        const tbls = Array.from(doc.querySelectorAll('table[data-hm-table-type="row"]'));
        return {
            totalTables: doc.querySelectorAll('table').length,
            rowTables: tbls.length,
            tblsInfo: tbls.map((t, i) => ({
                idx: i,
                isHeader: t.getAttribute('_paperheader'),
                isFooter: t.getAttribute('_paperfooter'),
                className: t.className.substring(0, 50),
                rows: t.tBodies[0] ? t.tBodies[0].rows.length : 0,
                parentTag: t.parentElement.tagName + '.' + (t.parentElement.className || '').substring(0, 30),
                parentParentTag: t.parentElement.parentElement.tagName + '.' + (t.parentElement.parentElement.className || '').substring(0, 30),
                parentGrandTag: t.parentElement.parentElement.parentElement ? t.parentElement.parentElement.parentElement.tagName + '.' + (t.parentElement.parentElement.parentElement.className || '').substring(0, 30) : 'null'
            }))
        };
    });
    console.log(JSON.stringify(r, null, 2));
    await browser.close();
})();