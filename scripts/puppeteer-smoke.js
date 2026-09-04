// scripts/puppeteer-smoke.js - 使用 puppeteer-core + 系统 chrome
const path = require('path');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
(async () => {
    let puppeteer;
    try {
        puppeteer = require('puppeteer');
    } catch (e) {
        console.error('No puppeteer');
        process.exit(1);
    }
    let browser;
    try {
        browser = await puppeteer.launch({
            headless: 'new',
            executablePath: chromePath,
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security']
        });
    } catch (e) {
        console.error('Launch failed:', e.message);
        process.exit(1);
    }
    const page = await browser.newPage();
    page.on('console', msg => {
        const text = msg.text();
        if (!text.includes('ckeditor') && !text.includes('ck-') && !text.includes('[') && text.length < 200) {
            console.log('[browser ' + msg.type() + ']', text);
        }
    });
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    try {
        await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0', timeout: 30000 });
        await new Promise(r => setTimeout(r, 2000));
        console.log('=== 页面加载完成 ===');
        console.log('Title:', await page.title());

        // 检查编辑器
        const hasIframe = await page.evaluate(() => !!document.querySelector('#editorContainer iframe'));
        console.log('Has iframe (初始):', hasIframe);

        // 点击加载 PrintError
        console.log('=== 点击 加载 PrintError ===');
        await page.click('button[data-action=load-error]');
        await new Promise(r => setTimeout(r, 6000));
        const state = await page.$eval('#editorState', el => el.textContent);
        console.log('EditorState:', state);

        const hasIframe2 = await page.evaluate(() => !!document.querySelector('#editorContainer iframe'));
        console.log('Has iframe (加载后):', hasIframe2);

        // 测量 tr 高度
        const heights = await page.evaluate(() => {
            const iframe = document.querySelector('#editorContainer iframe');
            if (!iframe) return { error: 'no iframe' };
            const innerDoc = iframe.contentDocument;
            if (!innerDoc) return { error: 'no innerDoc' };
            const tables = innerDoc.querySelectorAll('table[data-hm-table-type="row"]');
            const result = { tables: tables.length, symRow: null };
            let mainTbl = null;
            tables.forEach(t => {
                if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                    mainTbl = t;
                }
            });
            if (mainTbl) {
                const tbody = mainTbl.tBodies[0];
                if (tbody) {
                    const rows = Array.from(tbody.rows);
                    result.rowCount = rows.length;
                    rows.forEach((tr, i) => {
                        const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                        if (!td14) return;
                        const text = (td14.textContent || '').replace(/\s+/g, '');
                        if (text.indexOf('测测试') >= 0 && text.indexOf('，') < 0 && !result.symRow) {
                            const tbContent = td14.querySelector('.new-textbox-content');
                            const computedStyle = tbContent ? getComputedStyle(tbContent) : null;
                            result.symRow = {
                                idx: i,
                                trHeight: tr.getBoundingClientRect().height,
                                td14Width: td14.getBoundingClientRect().width,
                                td14Height: td14.getBoundingClientRect().height,
                                whiteSpace: computedStyle ? computedStyle.whiteSpace : '?',
                                wordBreak: computedStyle ? computedStyle.wordBreak : '?',
                                td14Text: text.substring(0, 30),
                                td14Overflow: td14.scrollWidth > td14.clientWidth
                            };
                        }
                    });
                }
            }
            return result;
        });
        console.log('=== 测量结果 ===');
        console.log(JSON.stringify(heights, null, 2));

        await browser.close();
        console.log('=== Done ===');
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();