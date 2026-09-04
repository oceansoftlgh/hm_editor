// scripts/puppeteer-v8.js - 完整诊断: 加载模板 + 触发分页 + 测量 tr 高度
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
        if (t.length < 350) console.log('[browser]', t);
    });
    page.on('pageerror', err => console.log('[pageerror]', err.message));
    try {
        await page.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0', timeout: 30000 });
        await new Promise(r => setTimeout(r, 2000));
        await page.waitForFunction(() => !!window.HMEditorLoader, { timeout: 10000 });

        // 初始化编辑器
        await page.evaluate(() => {
            return new Promise((resolve, reject) => {
                window.HMEditorLoader.createEditorAsync({
                    container: '#editorContainer',
                    id: 'testPrintEditor',
                    style: { width: '100%', height: '100%', border: 'none' },
                    readOnly: false,
                    editorConfig: { realtimePageBreak: true },
                    editShowPaddingTopBottom: true
                }).then(editor => {
                    window.editorInstance = editor;
                    resolve();
                }).catch(e => reject(e));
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
                docTplName: '打印分页测试',
                docContent
            }]);
            await new Promise(r => setTimeout(r, 2000));
        });

        // 触发分页
        await page.evaluate(() => {
            const ins = window.editorInstance;
            const pagebreakCmd = ins.editor.plugins && ins.editor.plugins.pagebreakCmd;
            // 重置 currentOperations, 让分页可以触发
            if (pagebreakCmd && pagebreakCmd.resetCurrentOperations) {
                pagebreakCmd.resetCurrentOperations();
            }
            if (pagebreakCmd && pagebreakCmd.performAutoPaging) {
                pagebreakCmd.performAutoPaging(ins.editor, { name: 'afterSync' });
            }
        });
        await new Promise(r => setTimeout(r, 5000));

        // 测量 tr 高度
        const debug = await page.evaluate(() => {
            const ins = window.editorInstance;
            const doc = ins.editor.document.$;
            const out = {};

            out.pageNetHeight = '?';

            // 找主表
            let mainTbl = null;
            doc.querySelectorAll('table[data-hm-table-type="row"]').forEach(t => {
                if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                    mainTbl = t;
                }
            });

            if (mainTbl) {
                const tbody = mainTbl.tBodies[0];
                out.rowCount = tbody ? tbody.rows.length : 0;
                out.trHeights = [];
                if (tbody) {
                    Array.from(tbody.rows).forEach((tr, i) => {
                        const td14 = tr.cells[13] || tr.cells[tr.cells.length - 1];
                        const rect = tr.getBoundingClientRect();
                        let tdInfo = null;
                        if (td14) {
                            const text = (td14.textContent || '').replace(/\s+/g, '');
                            const tbContent = td14.querySelector('.new-textbox-content');
                            const cs = tbContent ? getComputedStyle(tbContent) : null;
                            tdInfo = {
                                width: td14.getBoundingClientRect().width,
                                height: td14.getBoundingClientRect().height,
                                scrollWidth: td14.scrollWidth,
                                scrollHeight: td14.scrollHeight,
                                text: text.substring(0, 20),
                                whiteSpace: cs ? cs.whiteSpace : '?',
                                wordBreak: cs ? cs.wordBreak : '?',
                                isSymptom: text.indexOf('测测试') >= 0 && text.indexOf('，') < 0
                            };
                        }
                        out.trHeights.push({
                            idx: i,
                            height: rect.height,
                            td14: tdInfo
                        });
                    });
                }
            }

            out.logicPageCount = doc.querySelectorAll('.hm-logic-page').length;
            out.pageContentCount = doc.querySelectorAll('.hm-page-content').length;
            return out;
        });
        console.log('=== Debug (chrome 实时分页后) ===');
        console.log(JSON.stringify(debug, null, 2));

        // 现在切到打印视图再测量一次
        await page.evaluate(() => {
            const pagebreakCmd = window.editorInstance.editor.plugins && window.editorInstance.editor.plugins.pagebreakCmd;
            if (pagebreakCmd && pagebreakCmd.switchCssPrint) {
                pagebreakCmd.switchCssPrint(window.editorInstance);
            }
        });
        await new Promise(r => setTimeout(r, 1000));

        const debug2 = await page.evaluate(() => {
            const ins = window.editorInstance;
            const doc = ins.editor.document.$;
            let mainTbl = null;
            doc.querySelectorAll('table[data-hm-table-type="row"]').forEach(t => {
                if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                    mainTbl = t;
                }
            });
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
                                height: td14.getBoundingClientRect().height,
                                scrollHeight: td14.scrollHeight,
                                text: text.substring(0, 20)
                            };
                        }
                        return { idx: i, height: tr.getBoundingClientRect().height, td14: tdInfo };
                    });
                }
            }
            return out;
        });
        console.log('=== Debug (switchCssPrint 之后) ===');
        console.log(JSON.stringify(debug2, null, 2));

        // 注入 word-break:break-all 模拟 wkhtmltopdf
        await page.evaluate(() => {
            const doc = window.editorInstance.editor.document.$;
            const head = doc.head || doc.documentElement;
            const styleEl = doc.createElement('style');
            styleEl.setAttribute('data-tpt-simulate', '1');
            styleEl.textContent = '.new-textbox span.new-textbox-content { word-break: break-all; word-wrap: break-word; }';
            head.appendChild(styleEl);
        });
        await new Promise(r => setTimeout(r, 1000));

        const debug3 = await page.evaluate(() => {
            const ins = window.editorInstance;
            const doc = ins.editor.document.$;
            let mainTbl = null;
            doc.querySelectorAll('table[data-hm-table-type="row"]').forEach(t => {
                if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                    mainTbl = t;
                }
            });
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
                                height: td14.getBoundingClientRect().height,
                                scrollHeight: td14.scrollHeight,
                                text: text.substring(0, 20)
                            };
                        }
                        return { idx: i, height: tr.getBoundingClientRect().height, td14: tdInfo };
                    });
                }
            }
            return out;
        });
        console.log('=== Debug (注入 word-break:break-all 后, 模拟 wkhtmltopdf) ===');
        console.log(JSON.stringify(debug3, null, 2));

        await browser.close();
    } catch (e) {
        console.error('Error:', e.message);
        await browser.close();
    }
})();