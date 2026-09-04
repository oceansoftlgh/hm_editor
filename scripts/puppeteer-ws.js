// scripts/puppeteer-ws.js - 对比 white-space: pre-wrap / break-spaces / normal 的影响
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MEASURE = `
const doc = window.editorInstance.editor.document.$;
let mainTable = null;
doc.querySelectorAll('table').forEach(function(t) {
    if (mainTable) return;
    const tbody = t.tBodies && t.tBodies[0];
    if (!tbody) return;
    if (tbody.rows.length < 10) return;
    const cls = (t.className || '').toString();
    if (cls.indexOf('cke_table-faked-selection-table') >= 0 && cls.indexOf('hm-table-align-center') < 0) return;
    mainTable = t;
});
const out = { found: !!mainTable };
if (mainTable) {
    const tbody = mainTable.tBodies[0];
    out.rowCount = tbody.rows.length;
    out.trHeights = Array.from(tbody.rows).map(function(tr, i) {
        const td14 = tr.cells[14];
        let tdInfo = null;
        if (td14) {
            tdInfo = {
                width: Math.round(td14.getBoundingClientRect().width),
                height: Math.round(td14.getBoundingClientRect().height),
                scrollWidth: td14.scrollWidth,
                scrollHeight: td14.scrollHeight,
                textLen: (td14.textContent || '').replace(/\\s+/g, '').length
            };
        }
        return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
    });
}
return out;
`;

async function setupPage(browser, cssOverride) {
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
    await page.evaluate(async (css) => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        window.editorInstance.setDocContent([{code: 'PT', docTplName: 't', docContent: m ? m[0] : html}]);
        await new Promise(r => setTimeout(r, 4000));
        // 设置症状行内容 + 注入 CSS 覆盖
        const doc = window.editorInstance.editor.document.$;
        let mainTable = null;
        doc.querySelectorAll('table').forEach(function(t) {
            if (mainTable) return;
            const tbody = t.tBodies && t.tBodies[0];
            if (!tbody) return;
            if (tbody.rows.length < 10) return;
            const cls = (t.className || '').toString();
            if (cls.indexOf('cke_table-faked-selection-table') >= 0 && cls.indexOf('hm-table-align-center') < 0) return;
            mainTable = t;
        });
        if (mainTable) {
            const tbody = mainTable.tBodies[0];
            const SYM = '测测试测测测测测测测测测测测测测测测测测测';
            Array.from(tbody.rows).forEach(function(tr) {
                const td14 = tr.cells[14];
                if (!td14) return;
                const content = td14.querySelector('.new-textbox-content');
                if (content) content.textContent = SYM;
            });
        }
        // 注入 CSS 覆盖
        if (css) {
            const head = doc.head;
            const styleEl = doc.createElement('style');
            styleEl.setAttribute('data-tpt-override', '1');
            styleEl.textContent = css;
            head.appendChild(styleEl);
        }
    }, cssOverride);
    await new Promise(r => setTimeout(r, 800));
    return page;
}

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    const scenarios = [
        { name: 'pre-wrap (当前 contents.css)', css: '.new-textbox span.new-textbox-content { white-space: pre-wrap !important; }' },
        { name: 'break-spaces (原始)', css: '.new-textbox span.new-textbox-content { white-space: break-spaces !important; }' },
        { name: 'normal (默认)', css: '.new-textbox span.new-textbox-content { white-space: normal !important; }' },
        { name: 'pre-wrap + word-break:break-all', css: '.new-textbox span.new-textbox-content { white-space: pre-wrap !important; word-break: break-all !important; word-wrap: break-word !important; }' },
        { name: 'normal + word-break:keep-all', css: '.new-textbox span.new-textbox-content { white-space: normal !important; word-break: keep-all !important; }' }
    ];

    for (const sc of scenarios) {
        const page = await setupPage(browser, sc.css);
        const result = await page.evaluate(`(function() { ${MEASURE} })()`);
        console.log('=== ' + sc.name + ' ===');
        if (result.trHeights) {
            const summary = {};
            result.trHeights.forEach(tr => {
                summary[tr.height] = (summary[tr.height] || 0) + 1;
            });
            console.log('按 tr.height 分组:', JSON.stringify(summary));
            // 输出 td14 的高度分布
            const tdSummary = {};
            result.trHeights.forEach(tr => {
                if (tr.td14) {
                    const key = 'w=' + tr.td14.width + ',h=' + tr.td14.height + ',sw=' + tr.td14.scrollWidth + ',sh=' + tr.td14.scrollHeight;
                    tdSummary[key] = (tdSummary[key] || 0) + 1;
                }
            });
            console.log('td14 (w,h,scrollW,scrollH) 分组:', JSON.stringify(tdSummary));
        }
        await page.close();
    }

    await browser.close();
})();