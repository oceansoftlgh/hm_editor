// scripts/puppeteer-direct2.js - 直接 inline 测量逻辑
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

    // 直接测量,inline 函数
    const measure = async (extraScript) => {
        return await page.evaluate((extra) => {
            const doc = window.editorInstance.editor.document.$;
            if (extra) eval(extra);

            // 找主表: 排除 fake, header, footer, 行数<3, 第一行只有1 cell
            const candidates = [];
            doc.querySelectorAll('table').forEach(t => {
                if (t.classList.contains('cke_table-faked-selection-table')) return;
                if (t.getAttribute('_paperheader')) return;
                if (t.getAttribute('_paperfooter')) return;
                const tbody = t.tBodies[0];
                if (!tbody) return;
                if (tbody.rows.length < 3) return;
                if (tbody.rows[0] && tbody.rows[0].cells.length === 1) return;
                candidates.push({
                    el: t,
                    rows: tbody.rows.length,
                    type: t.getAttribute('data-hm-table-type')
                });
            });
            const mainInfo = candidates.sort((a, b) => b.rows - a.rows)[0];
            const out = {
                candidateCount: candidates.length,
                tableType: mainInfo ? mainInfo.type : null,
                rowCount: mainInfo ? mainInfo.rows : 0
            };
            if (mainInfo) {
                const tbody = mainInfo.el.tBodies[0];
                out.trHeights = Array.from(tbody.rows).map((tr, i) => {
                    const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                    let tdInfo = null;
                    if (td14) {
                        const text = (td14.textContent || '').replace(/\s+/g, '');
                        const tbContent = td14.querySelector('.new-textbox-content');
                        tdInfo = {
                            width: Math.round(td14.getBoundingClientRect().width),
                            height: Math.round(td14.getBoundingClientRect().height),
                            scrollWidth: td14.scrollWidth,
                            scrollHeight: td14.scrollHeight,
                            text: text.substring(0, 15),
                            isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
                        };
                    }
                    return { idx: i, height: Math.round(tr.getBoundingClientRect().height), td14: tdInfo };
                });
            }
            return out;
        }, extraScript || null);
    };

    // 阶段 1: 默认
    const s1 = await measure();
    console.log('=== 阶段 1: Chrome 默认 (实时分页) ===');
    console.log(JSON.stringify(s1, null, 2));

    // 阶段 2: switchCssPrint
    await page.evaluate(() => {
        const pbc = window.editorInstance.editor.plugins.pagebreakCmd;
        pbc.switchCssPrint(window.editorInstance);
    });
    await new Promise(r => setTimeout(r, 1000));
    const s2 = await measure();
    console.log('=== 阶段 2: Chrome switchCssPrint ===');
    console.log(JSON.stringify(s2, null, 2));

    // 阶段 3: word-break:break-all 模拟 wkhtmltopdf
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
    console.log(JSON.stringify(s3, null, 2));

    await browser.close();
})();