// scripts/puppeteer-direct.js - 等待编辑器初始化后使用 setData 注入 HTML
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fs = require('fs');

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

        // 点击加载 PrintError
        await page.click('button[data-action=load-error]');
        await new Promise(r => setTimeout(r, 10000));

        // 等编辑器就绪
        await page.waitForFunction(() => !!window.editorInstance && !!window.editorInstance.editor, { timeout: 15000 });
        const editorInfo = await page.evaluate(() => {
            const ins = window.editorInstance;
            return {
                hasEditor: !!ins.editor,
                bodyHTML: !!ins.editor.document && !!ins.editor.document.getBody(),
                tableCount: ins.editor.document && ins.editor.document.getBody().getElementsByTag('table').count()
            };
        });
        console.log('EditorInfo:', JSON.stringify(editorInfo, null, 2));

        // 触发分页
        await page.evaluate(() => {
            const ins = window.editorInstance;
            const cmd = window.CKEDITOR && window.CKEDITOR.plugins && window.CKEDITOR.plugins.pagebreakCmd;
            if (cmd && cmd.performAutoPaging && ins.editor) {
                cmd.performAutoPaging(ins.editor, { name: 'afterSync' });
                return true;
            }
            return false;
        });
        await new Promise(r => setTimeout(r, 3000));

        // 测量
        const debug = await page.evaluate(() => {
            const iframe = document.querySelector('#editorContainer iframe');
            if (!iframe) return { error: 'no iframe' };
            const innerDoc = iframe.contentDocument;
            if (!innerDoc) return { error: 'no innerDoc' };
            const out = {};
            out.tables = innerDoc.querySelectorAll('table').length;
            out.rowTables = innerDoc.querySelectorAll('table[data-hm-table-type="row"]').length;
            out.logicPages = innerDoc.querySelectorAll('.hm-logic-page').length;

            let symRow = null;
            let mainTbl = null;
            innerDoc.querySelectorAll('table[data-hm-table-type="row"]').forEach(t => {
                if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                    mainTbl = t;
                }
            });
            if (mainTbl) {
                const tbody = mainTbl.tBodies[0];
                out.rowCount = tbody ? tbody.rows.length : 0;
                if (tbody) {
                        Array.from(tbody.rows).forEach((tr, i) => {
                            const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                            if (!td14) return;
                            const text = (td14.textContent || '').replace(/\s+/g, '');
                            if (text.indexOf('测测试') >= 0 && text.indexOf('，') < 0 && !symRow) {
                                const tbContent = td14.querySelector('.new-textbox-content');
                                const cs = tbContent ? getComputedStyle(tbContent) : null;
                                symRow = {
                                    rowIdx: i,
                                    trHeight: tr.getBoundingClientRect().height,
                                    td14Width: td14.getBoundingClientRect().width,
                                    td14Height: td14.getBoundingClientRect().height,
                                    td14ScrollWidth: td14.scrollWidth,
                                    td14ScrollHeight: td14.scrollHeight,
                                    whiteSpace: cs ? cs.whiteSpace : '?',
                                    wordBreak: cs ? cs.wordBreak : '?',
                                    td14Text: text.substring(0, 40)
                                };
                            }
                        });
                    }
            }
            out.symRow = symRow;
            return out;
        });
        console.log('=== Debug ===');
        console.log(JSON.stringify(debug, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();