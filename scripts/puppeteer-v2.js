// scripts/puppeteer-v2.js - 通过 editor 实例访问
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
        if (t.length < 250) console.log('[browser]', t);
    });
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    try {
        await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0', timeout: 30000 });
        await new Promise(r => setTimeout(r, 2000));

        await page.click('button[data-action=load-error]');
        await new Promise(r => setTimeout(r, 12000));

        await page.waitForFunction(() => !!window.editorInstance && !!window.editorInstance.editor, { timeout: 15000 });

        // 通过 editor 实例访问
        const debug = await page.evaluate(() => {
            const ins = window.editorInstance;
            const editor = ins.editor;
            const body = editor.document.getBody();
            const tables = body.find('table').$;
            const out = {};
            out.editorReady = !!editor;
            out.bodyClass = body.getAttribute('class');
            out.bodyHTMLLength = body.getHtml().length;
            out.bodyHTMLStart = body.getHtml().substring(0, 300);
            out.tableCountNative = body.find('table').count();
            out.rowTableCount = body.find('table[data-hm-table-type="row"]').count();
            out.logicPageCount = body.find('.hm-logic-page').count();

            // 通过原生 DOM 访问
            const doc = editor.document.$;
            out.docTableCount = doc.querySelectorAll('table').length;
            out.docRowTableCount = doc.querySelectorAll('table[data-hm-table-type="row"]').length;

            // 找症状行
            let symRow = null;
            const rowTbls = doc.querySelectorAll('table[data-hm-table-type="row"]');
            rowTbls.forEach(t => {
                if (symRow) return;
                if (t.getAttribute('_paperheader') || t.getAttribute('_paperfooter')) return;
                const tbody = t.tBodies[0];
                if (!tbody) return;
                Array.from(tbody.rows).forEach((tr, i) => {
                    if (symRow) return;
                    const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                    if (!td14) return;
                    const text = (td14.textContent || '').replace(/\s+/g, '');
                    if (text.indexOf('测测试') >= 0 && text.indexOf('，') < 0) {
                        const tbContent = td14.querySelector('.new-textbox-content');
                        const cs = tbContent ? window.getComputedStyle(tbContent) : null;
                        const trRect = tr.getBoundingClientRect();
                        symRow = {
                            rowIdx: i,
                            trHeight: trRect.height,
                            trTop: trRect.top,
                            td14Width: td14.getBoundingClientRect().width,
                            td14Height: td14.getBoundingClientRect().height,
                            td14ScrollWidth: td14.scrollWidth,
                            td14ScrollHeight: td14.scrollHeight,
                            whiteSpace: cs ? cs.whiteSpace : '?',
                            wordBreak: cs ? cs.wordBreak : '?',
                            wordWrap: cs ? cs.wordWrap : '?',
                            td14Text: text.substring(0, 40)
                        };
                    }
                });
            });
            out.symRow = symRow;
            return out;
        });
        console.log('=== Debug ===');
        console.log(JSON.stringify(debug, null, 2));

        // 触发分页
        await page.evaluate(() => {
            const ins = window.editorInstance;
            const cmd = window.CKEDITOR && window.CKEDITOR.plugins && window.CKEDITOR.plugins.pagebreakCmd;
            if (cmd && cmd.performAutoPaging && ins.editor) {
                try {
                    cmd.performAutoPaging(ins.editor, { name: 'afterSync' });
                    return true;
                } catch (e) {
                    console.log('performAutoPaging error:', e.message);
                    return false;
                }
            }
            return 'no cmd';
        });
        await new Promise(r => setTimeout(r, 3000));

        const debug2 = await page.evaluate(() => {
            const ins = window.editorInstance;
            const editor = ins.editor;
            const doc = editor.document.$;
            const out = {};
            out.tableCount = doc.querySelectorAll('table').length;
            out.logicPageCount = doc.querySelectorAll('.hm-logic-page').length;
            out.pageContentCount = doc.querySelectorAll('.hm-page-content').length;
            return out;
        });
        console.log('=== After performAutoPaging ===');
        console.log(JSON.stringify(debug2, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();