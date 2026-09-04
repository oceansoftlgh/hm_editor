// scripts/puppeteer-deep.js - 更深入的诊断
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
        if (t.includes('[分页') || t.includes('hm-') || t.includes('pagebreak') || t.includes('paging')) {
            console.log('[browser]', t.substring(0, 200));
        }
    });
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    try {
        await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0', timeout: 30000 });
        await new Promise(r => setTimeout(r, 2000));

        await page.click('button[data-action=load-error]');
        // 等久一些确保 setDocContent 完成 + performAutoPaging 完成
        await new Promise(r => setTimeout(r, 12000));

        const debug = await page.evaluate(() => {
            const iframe = document.querySelector('#editorContainer iframe');
            if (!iframe) return { error: 'no iframe' };
            const innerDoc = iframe.contentDocument;
            if (!innerDoc) return { error: 'no innerDoc' };
            const out = {};
            out.bodyClass = innerDoc.body && innerDoc.body.className;
            out.allTables = innerDoc.querySelectorAll('table').length;
            out.allTablesByType = {};
            innerDoc.querySelectorAll('table[data-hm-table-type]').forEach((t, i) => {
                const key = t.getAttribute('data-hm-table-type');
                out.allTablesByType[key] = (out.allTablesByType[key] || 0) + 1;
            });
            out.logicPages = innerDoc.querySelectorAll('.hm-logic-page').length;
            out.pageContents = innerDoc.querySelectorAll('.hm-page-content').length;

            // 找主表 - 所有 data-hm-table-type="row" 表格
            const rowTables = innerDoc.querySelectorAll('table[data-hm-table-type="row"]');
            out.rowTablesCount = rowTables.length;
            out.rowTablesInfo = Array.from(rowTables).map((t, i) => ({
                idx: i,
                isHeader: t.getAttribute('_paperheader'),
                isFooter: t.getAttribute('_paperfooter'),
                className: t.className,
                dataHmTable: t.getAttribute('data-hm-table'),
                tbodyRows: t.tBodies[0] ? t.tBodies[0].rows.length : 0,
                firstTrHeight: t.tBodies[0] && t.tBodies[0].rows[0] ? t.tBodies[0].rows[0].getBoundingClientRect().height : -1,
                firstTrTd14Text: t.tBodies[0] && t.tBodies[0].rows[0] && t.tBodies[0].rows[0].cells[13] ? (t.tBodies[0].rows[0].cells[13].textContent || '').replace(/\s+/g, '').substring(0, 30) : null
            }));

            // 找症状行
            let symRow = null;
            innerDoc.querySelectorAll('table[data-hm-table-type="row"]').forEach(t => {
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
                            wordWrap: cs ? cs.wordWrap : '?',
                            td14Text: text.substring(0, 40)
                        };
                    }
                });
            });
            out.symRow = symRow;

            return out;
        });
        console.log(JSON.stringify(debug, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();