// scripts/puppeteer-table-info.js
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
                container: '#editorContainer', id: 'testPrintEditor',
                style: { width: '100%', height: '100%', border: 'none' },
                readOnly: false, realtimePageBreak: true,
                editorConfig: { realtimePageBreak: true },
                editShowPaddingTopBottom: true
            }).then(editor => { window.editorInstance = editor; resolve(); }).catch(e => reject(e.message));
        });
    });
    await new Promise(r => setTimeout(r, 3000));
    await page.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        window.editorInstance.setDocContent([{code: 'PRINT_TEST', docTplName: 't', docContent: m ? m[0] : html}]);
        await new Promise(r => setTimeout(r, 4000));
    });
    const r = await page.evaluate(() => {
        const iframe = document.querySelector('#editorContainer iframe');
        const innerDoc = iframe.contentDocument;
        const body = innerDoc.body;
        // 找主表: 包含 病情记录 文字的 td
        let mainTable = null;
        let td14 = null;
        innerDoc.querySelectorAll('table').forEach(t => {
            const cls = (t.className || '').toString();
            if (cls.indexOf('cke_table-faked-selection-table') >= 0 && cls.indexOf('hm-table-align-center') < 0) return;
            const tbody = t.tBodies && t.tBodies[0];
            if (!tbody) return;
            if (tbody.rows.length < 10) return;
            // 检查是否包含 病情记录 cell
            for (const tr of tbody.rows) {
                for (const c of tr.cells) {
                    if ((c.textContent || '').replace(/\s+/g, '').indexOf('病情记录') >= 0) {
                        mainTable = t;
                        td14 = c;
                        break;
                    }
                }
                if (mainTable) break;
            }
        });
        const r = {
            bodyWidth: body.getBoundingClientRect().width,
            bodyOffsetWidth: body.offsetWidth,
            mainTableWidth: mainTable ? mainTable.getBoundingClientRect().width : '?',
            mainTableStyle: mainTable ? mainTable.getAttribute('style') : null,
            td14Style: td14 ? td14.getAttribute('style') : null,
            td14ComputedWidth: td14 ? getComputedStyle(td14).width : null,
            td14Children: []
        };
        if (td14) {
            const cs = getComputedStyle(td14);
            r.td14Computed = {
                width: cs.width,
                height: cs.height,
                padding: cs.padding,
                fontSize: cs.fontSize
            };
            Array.from(td14.children).forEach(c => {
                r.td14Children.push({
                    tag: c.tagName,
                    className: c.className,
                    text: (c.textContent || '').replace(/\s+/g, '').substring(0, 30)
                });
            });
        }
        return r;
    });
    console.log(JSON.stringify(r, null, 2));
    await browser.close();
})();