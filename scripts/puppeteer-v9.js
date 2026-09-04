// scripts/puppeteer-v9.js - 最简方式测量
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MEASURE_INNER = `
const doc = window.editorInstance.editor.document.$;
let mainTbl = null;
doc.querySelectorAll('table[data-hm-table-type="list"]').forEach(function(t) {
    if (mainTbl) return;
    const tbody = t.tBodies[0];
    if (!tbody) return;
    if (tbody.rows.length < 10) return;
    if (tbody.rows[0].cells.length < 5) return;
    const cls = (t.className || '').toString();
    if (cls.indexOf('hm-table-align-center') < 0 && cls.indexOf('cke_table-faked-selection-table') >= 0) return;
    mainTbl = t;
});
const out = { found: !!mainTbl };
if (mainTbl) {
    const tbody = mainTbl.tBodies[0];
    out.rowCount = tbody.rows.length;
    // 取第一行打印 cells.length 和每个 cell 的预览
    const firstRow = tbody.rows[0];
    out.firstRowCells = firstRow.cells.length;
    out.firstRowCellsPreview = Array.from(firstRow.cells).map(function(c, i) {
        return {
            idx: i,
            text: ((c.textContent || '').replace(/\\s+/g, '')).substring(0, 20),
            width: Math.round(c.getBoundingClientRect().width)
        };
    });
    // 打印所有 tr 的 td#14 预览(直接 tr.cells[13])
    out.trHeights = Array.from(tbody.rows).map(function(tr, i) {
        const cells = tr.cells;
        const tdSym = cells[14]; // cells[14] 是病情记录列
        let tdInfo = null;
        if (tdSym) {
            const text = (tdSym.textContent || '').replace(/\\s+/g, '');
            tdInfo = {
                width: Math.round(tdSym.getBoundingClientRect().width),
                height: Math.round(tdSym.getBoundingClientRect().height),
                scrollWidth: tdSym.scrollWidth,
                scrollHeight: tdSym.scrollHeight,
                text: text.substring(0, 30),
                isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
            };
        }
        return { idx: i, height: Math.round(tr.getBoundingClientRect().height), cellsCount: cells.length, tdSym: tdInfo };
    });
}
return out;
`;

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

    const s1 = await page.evaluate(`(function() { ${MEASURE_INNER} })()`);
    console.log('=== 阶段 1: Chrome 默认 ===');
    console.log(JSON.stringify(s1, null, 2));

    await browser.close();
})();