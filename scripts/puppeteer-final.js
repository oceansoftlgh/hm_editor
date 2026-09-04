// scripts/puppeteer-final.js - 最终诊断: 加载模板 + 测量 chrome vs 模拟 wkhtmltopdf
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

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

    // 加载模板
    await page.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        const docContent = m ? m[0] : html;
        window.editorInstance.setDocContent([{
            code: 'PRINT_TEST',
            docTplName: '测试',
            docContent
        }]);
        // 等分页完成
        await new Promise(r => setTimeout(r, 4000));
    });

    // ============ 阶段 1: Chrome 实时分页 (default 视图) ============
    const stage1 = await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        let mainTbl = null;
        doc.querySelectorAll('table[data-hm-table-type="row"]').forEach(t => {
            if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                mainTbl = t;
            }
        });
        const out = {};
        out.logicPageCount = doc.querySelectorAll('.hm-logic-page').length;
        out.pageContentCount = doc.querySelectorAll('.hm-page-content').length;
        if (mainTbl) {
            const tbody = mainTbl.tBodies[0];
            out.rowCount = tbody ? tbody.rows.length : 0;
            if (tbody) {
                out.trHeights = Array.from(tbody.rows).map((tr, i) => {
                    const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                    let tdInfo = null;
                    if (td14) {
                        const text = (td14.textContent || '').replace(/\s+/g, '');
                        const tbContent = td14.querySelector('.new-textbox-content');
                        const cs = tbContent ? getComputedStyle(tbContent) : null;
                        tdInfo = {
                            width: Math.round(td14.getBoundingClientRect().width),
                            height: Math.round(td14.getBoundingClientRect().height),
                            scrollWidth: td14.scrollWidth,
                            scrollHeight: td14.scrollHeight,
                            text: text.substring(0, 15),
                            whiteSpace: cs ? cs.whiteSpace : '?',
                            wordBreak: cs ? cs.wordBreak : '?',
                            isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
                        };
                    }
                    return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
                });
            }
        }
        return out;
    });
    console.log('=== 阶段 1: Chrome 实时分页 (默认 CSS) ===');
    console.log(JSON.stringify(stage1, null, 2));

    // ============ 阶段 2: Chrome 切换到 switchCssPrint 视图 ============
    await page.evaluate(() => {
        const ins = window.editorInstance;
        const pbc = ins.editor.plugins.pagebreakCmd;
        if (pbc && pbc.switchCssPrint) {
            pbc.switchCssPrint(ins);
        }
    });
    await new Promise(r => setTimeout(r, 1000));

    const stage2 = await page.evaluate(() => {
        // 搜遍所有 logicPage / pageContent 找主表
        const doc = window.editorInstance.editor.document.$;
        let mainTbl = null;
        const allTables = doc.querySelectorAll('table[data-hm-table-type="row"]');
        for (const t of allTables) {
            if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                mainTbl = t;
                break;
            }
        }
        const out = {};
        out.allTablesCount = allTables.length;
        out.mainTblFound = !!mainTbl;
        if (mainTbl) {
            const tbody = mainTbl.tBodies[0];
            if (tbody) {
                out.trHeights = Array.from(tbody.rows).map((tr, i) => {
                    const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                    let tdInfo = null;
                    if (td14) {
                        const text = (td14.textContent || '').replace(/\s+/g, '');
                        tdInfo = {
                            height: Math.round(td14.getBoundingClientRect().height),
                            scrollHeight: td14.scrollHeight,
                            text: text.substring(0, 15),
                            isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
                        };
                    }
                    return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
                });
            }
        }
        return out;
    });
    console.log('=== 阶段 2: Chrome switchCssPrint 后 ===');
    console.log(JSON.stringify(stage2, null, 2));

    // ============ 阶段 3: 注入 word-break:break-all 模拟 wkhtmltopdf ============
    await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        const head = doc.head;
        const styleEl = doc.createElement('style');
        styleEl.setAttribute('data-tpt-simulate', '1');
        styleEl.textContent = '.new-textbox span.new-textbox-content { word-break: break-all !important; word-wrap: break-word !important; }';
        head.appendChild(styleEl);
    });
    await new Promise(r => setTimeout(r, 1000));

    const stage3 = await page.evaluate(() => {
        const doc = window.editorInstance.editor.document.$;
        let mainTbl = null;
        for (const t of doc.querySelectorAll('table[data-hm-table-type="row"]')) {
            if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                mainTbl = t;
                break;
            }
        }
        const out = {};
        if (mainTbl) {
            const tbody = mainTbl.tBodies[0];
            if (tbody) {
                out.trHeights = Array.from(tbody.rows).map((tr, i) => {
                    const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                    let tdInfo = null;
                    if (td14) {
                        const text = (td14.textContent || '').replace(/\s+/g, '');
                        tdInfo = {
                            height: Math.round(td14.getBoundingClientRect().height),
                            scrollHeight: td14.scrollHeight,
                            text: text.substring(0, 15),
                            isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
                        };
                    }
                    return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
                });
            }
        }
        return out;
    });
    console.log('=== 阶段 3: Chrome + word-break:break-all (模拟 wkhtmltopdf 渲染) ===');
    console.log(JSON.stringify(stage3, null, 2));

    await browser.close();
})();