// scripts/puppeteer-sym.js - 模拟症状行内容, 测量 chrome vs wkhtmltopdf 渲染高度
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

    // 把症状行(idx=18)的 td14 内容改成 22 字符连续中文
    const SIMULATE_SYM = `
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
    // 把所有行的 td[14] 的 new-textbox-content 内容替换
    // 短文本（3字符以内）
    const SHORTS = ['', '测', '测测', '测测试'];
    // 长症状文本
    const SYM = '测测试测测测测测测测测测测测测测测测测测测';
    Array.from(tbody.rows).forEach(function(tr, i) {
        const td14 = tr.cells[14];
        if (!td14) return;
        const content = td14.querySelector('.new-textbox-content');
        if (!content) return;
        // 全部设置为 22 字符症状文本
        content.textContent = SYM;
    });
}
return { ok: !!mainTable, rowCount: mainTable ? mainTable.tBodies[0].rows.length : 0 };
    `;
    const setResult = await page.evaluate(`(function() { ${SIMULATE_SYM} })()`);
    console.log('设置症状文本结果:', JSON.stringify(setResult));
    await new Promise(r => setTimeout(r, 500));

    // 触发重新分页
    await page.evaluate(() => {
        const ins = window.editorInstance;
        const iframe = document.querySelector('#editorContainer iframe');
        const iframeWin = iframe.contentWindow;
        const pbc = iframeWin.CKEDITOR.plugins.pagebreakCmd;
        pbc.currentOperations.setContent = false;
        try {
            pbc.performAutoPaging(ins.editor, { name: 'afterSync' });
        } catch (e) { console.log('rePaging error:', e.message); }
    });
    await new Promise(r => setTimeout(r, 4000));

    function measure(extra) {
        return page.evaluate(`(function() {
            ${extra || ''}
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
                    const cells = tr.cells;
                    const td14 = cells[14];
                    let tdInfo = null;
                    if (td14) {
                        const text = (td14.textContent || '').replace(/\\s+/g, '');
                        tdInfo = {
                            width: Math.round(td14.getBoundingClientRect().width),
                            height: Math.round(td14.getBoundingClientRect().height),
                            scrollWidth: td14.scrollWidth,
                            scrollHeight: td14.scrollHeight,
                            textLen: text.length,
                            textStart: text.substring(0, 12)
                        };
                    }
                    return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
                });
            }
            return out;
        })()`);
    }

    const s1 = await measure();
    console.log('=== 阶段 1: Chrome 默认 (pre-wrap) ===');
    console.log('rowCount:', s1.rowCount, '总行数:');
    if (s1.trHeights) {
        s1.trHeights.forEach(tr => {
            console.log(`  idx=${tr.idx} tr.height=${tr.height}px td14.width=${tr.td14?.width}px td14.textLen=${tr.td14?.textLen} "${tr.td14?.textStart}"`);
        });
    }

    // 切到 switchCssPrint 视图
    await page.evaluate(() => {
        const iframe = document.querySelector('#editorContainer iframe');
        const iframeWin = iframe.contentWindow;
        const pbc = iframeWin.CKEDITOR.plugins.pagebreakCmd;
        pbc.switchCssPrint(window.editorInstance);
    });
    await new Promise(r => setTimeout(r, 1000));
    const s2 = await measure();
    console.log('=== 阶段 2: Chrome switchCssPrint ===');
    if (s2.trHeights) {
        s2.trHeights.forEach(tr => {
            console.log(`  idx=${tr.idx} tr.height=${tr.height}px td14.width=${tr.td14?.width}px`);
        });
    }

    // 注入 word-break:break-all 模拟 wkhtmltopdf
    await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        const head = doc.head;
        const styleEl = doc.createElement('style');
        styleEl.setAttribute('data-tpt-simulate', '1');
        styleEl.textContent = '.new-textbox span.new-textbox-content { word-break: break-all !important; word-wrap: break-word !important; }';
        head.appendChild(styleEl);
    });
    await new Promise(r => setTimeout(r, 1000));
    const s3 = await measure();
    console.log('=== 阶段 3: Chrome + word-break:break-all (模拟 wkhtmltopdf) ===');
    if (s3.trHeights) {
        s3.trHeights.forEach(tr => {
            console.log(`  idx=${tr.idx} tr.height=${tr.height}px td14.width=${tr.td14?.width}px`);
        });
    }

    await browser.close();
})();