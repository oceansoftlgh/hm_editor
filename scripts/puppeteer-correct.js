// scripts/puppeteer-correct.js - 找到正确的主表 (data-hm-table-type=list) 并测量
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function findMainTable(doc) {
    // 排除 header/footer, 排除 faked-selection-table
    const candidates = [];
    doc.querySelectorAll('table').forEach(t => {
        if (t.classList.contains('cke_table-faked-selection-table')) return;
        if (t.getAttribute('_paperheader')) return;
        if (t.getAttribute('_paperfooter')) return;
        const tbody = t.tBodies[0];
        if (!tbody) return;
        if (tbody.rows.length < 3) return;
        // 排除只含一个 td 的 (header/footer 通常这样)
        if (tbody.rows[0] && tbody.rows[0].cells.length === 1) return;
        candidates.push(t);
    });
    if (candidates.length === 0) return null;
    // 选择行数最多的
    candidates.sort((a, b) => b.tBodies[0].rows.length - a.tBodies[0].rows.length);
    return candidates[0];
}

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    page.on('pageerror', err => console.log('[pageerror]', err.message));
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

    function measureStage(extraFn) {
        return page.evaluate((extraFnStr) => {
            const doc = window.editorInstance.editor.document.$;
            if (extraFnStr) {
                eval(extraFnStr);
            }
            // 找主表:行数最多,非 fake-selection, 非 header/footer
            const candidates = [];
            doc.querySelectorAll('table').forEach(t => {
                if (t.classList.contains('cke_table-faked-selection-table')) return;
                if (t.getAttribute('_paperheader')) return;
                if (t.getAttribute('_paperfooter')) return;
                const tbody = t.tBodies[0];
                if (!tbody) return;
                if (tbody.rows.length < 3) return;
                if (tbody.rows[0] && tbody.rows[0].cells.length === 1) return;
                candidates.push(t);
            });
            candidates.sort((a, b) => b.tBodies[0].rows.length - a.tBodies[0].rows.length);
            const mainTbl = candidates[0];
            const out = {
                candidates: candidates.length,
                tableType: mainTbl ? mainTbl.getAttribute('data-hm-table-type') : null,
                rowCount: 0
            };
            if (mainTbl) {
                const tbody = mainTbl.tBodies[0];
                out.rowCount = tbody.rows.length;
                out.trHeights = Array.from(tbody.rows).map((tr, i) => {
                    const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                    let tdInfo = null;
                    if (td14) {
                        const text = (td14.textContent || '').replace(/\s+/g, '');
                        tdInfo = {
                            width: Math.round(td14.getBoundingClientRect().width),
                            height: Math.round(td14.getBoundingClientRect().height),
                            scrollWidth: td14.scrollWidth,
                            scrollHeight: td14.scrollHeight,
                            text: text.substring(0, 15),
                            whiteSpace: getComputedStyle(td14.querySelector('.new-textbox-content') || td14).whiteSpace,
                            wordBreak: getComputedStyle(td14.querySelector('.new-textbox-content') || td14).wordBreak,
                            isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
                        };
                    }
                    return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
                });
            }
            return out;
        }, extraFn);
    }

    // ====== 阶段 1: 默认 chrome (实时分页后) ======
    const stage1 = await measureStage();
    console.log('=== 阶段 1: Chrome 默认 (实时分页) ===');
    console.log(JSON.stringify(stage1, null, 2));

    // ====== 阶段 2: switchCssPrint ======
    await page.evaluate(() => {
        const pbc = window.editorInstance.editor.plugins.pagebreakCmd;
        pbc.switchCssPrint(window.editorInstance);
    });
    await new Promise(r => setTimeout(r, 1000));
    const stage2 = await measureStage();
    console.log('=== 阶段 2: Chrome switchCssPrint ===');
    console.log(JSON.stringify(stage2, null, 2));

    // ====== 阶段 3: 注入 word-break:break-all 模拟 wkhtmltopdf ======
    await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        const head = doc.head;
        const styleEl = doc.createElement('style');
        styleEl.setAttribute('data-tpt-simulate', '1');
        styleEl.textContent = '.new-textbox span.new-textbox-content { word-break: break-all !important; word-wrap: break-word !important; }';
        head.appendChild(styleEl);
    });
    await new Promise(r => setTimeout(r, 1000));
    const stage3 = await measureStage();
    console.log('=== 阶段 3: Chrome + word-break:break-all (模拟 wkhtmltopdf) ===');
    console.log(JSON.stringify(stage3, null, 2));

    await browser.close();
})();