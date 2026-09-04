// scripts/puppeteer-emulate.js - 用 emulateMedia=print 模拟打印模式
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

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    // ---- Test A: 默认媒体类型 (screen) ----
    const pageA = await browser.newPage();
    await pageA.setViewport({ width: 1600, height: 1200 });
    await pageA.emulateMediaType('screen');
    await pageA.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0' });
    await new Promise(r => setTimeout(r, 2000));
    await pageA.evaluate(() => {
        return new Promise((resolve, reject) => {
            window.HMEditorLoader.createEditorAsync({
                container: '#editorContainer', id: 'testPrintEditorA',
                style: { width: '100%', height: '100%', border: 'none' },
                readOnly: false, realtimePageBreak: true,
                editorConfig: { realtimePageBreak: true },
                editShowPaddingTopBottom: true
            }).then(editor => { window.editorInstance = editor; resolve(); }).catch(e => reject(e.message));
        });
    });
    await new Promise(r => setTimeout(r, 3000));
    await pageA.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        window.editorInstance.setDocContent([{code: 'PTA', docTplName: 't', docContent: m ? m[0] : html}]);
        await new Promise(r => setTimeout(r, 4000));
    });
    // 设置症状行内容
    await pageA.evaluate(`(function() {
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
    })()`);
    await new Promise(r => setTimeout(r, 500));
    const sScreen = await pageA.evaluate(`(function() { ${MEASURE} })()`);
    console.log('=== 阶段 A: Chrome 默认 (screen media, pre-wrap) ===');
    if (sScreen.trHeights) {
        const summary = {};
        sScreen.trHeights.forEach(tr => {
            summary[tr.height] = (summary[tr.height] || 0) + 1;
        });
        console.log('总行数:', sScreen.rowCount);
        console.log('按 tr.height 分组:', JSON.stringify(summary));
        console.log('前 5 行详情:');
        sScreen.trHeights.slice(0, 5).forEach(tr => {
            console.log(`  idx=${tr.idx} tr.height=${tr.height}px td14.width=${tr.td14?.width}px td14.height=${tr.td14?.height}px`);
        });
        console.log('最后 3 行详情:');
        sScreen.trHeights.slice(-3).forEach(tr => {
            console.log(`  idx=${tr.idx} tr.height=${tr.height}px td14.width=${tr.td14?.width}px td14.height=${tr.td14?.height}px`);
        });
    }
    await pageA.close();

    // ---- Test B: print media type (模拟 wkhtmltopdf 的 print 渲染) ----
    const pageB = await browser.newPage();
    await pageB.setViewport({ width: 1600, height: 1200 });
    await pageB.emulateMediaType('print');
    await pageB.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0' });
    await new Promise(r => setTimeout(r, 2000));
    await pageB.evaluate(() => {
        return new Promise((resolve, reject) => {
            window.HMEditorLoader.createEditorAsync({
                container: '#editorContainer', id: 'testPrintEditorB',
                style: { width: '100%', height: '100%', border: 'none' },
                readOnly: false, realtimePageBreak: true,
                editorConfig: { realtimePageBreak: true },
                editShowPaddingTopBottom: true
            }).then(editor => { window.editorInstance = editor; resolve(); }).catch(e => reject(e.message));
        });
    });
    await new Promise(r => setTimeout(r, 3000));
    await pageB.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        window.editorInstance.setDocContent([{code: 'PTB', docTplName: 't', docContent: m ? m[0] : html}]);
        await new Promise(r => setTimeout(r, 4000));
    });
    await pageB.evaluate(`(function() {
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
    })()`);
    await new Promise(r => setTimeout(r, 500));
    const sPrint = await pageB.evaluate(`(function() { ${MEASURE} })()`);
    console.log('=== 阶段 B: Chrome (print media, pre-wrap) ===');
    if (sPrint.trHeights) {
        const summary = {};
        sPrint.trHeights.forEach(tr => {
            summary[tr.height] = (summary[tr.height] || 0) + 1;
        });
        console.log('总行数:', sPrint.rowCount);
        console.log('按 tr.height 分组:', JSON.stringify(summary));
    }
    await pageB.close();

    // ---- Test C: 实际生成 PDF 文件 ----
    const pageC = await browser.newPage();
    await pageC.setViewport({ width: 1600, height: 1200 });
    await pageC.emulateMediaType('print');
    await pageC.goto('http://localhost:3071/demo/test-print-table.html', { waitUntil: 'networkidle0' });
    await new Promise(r => setTimeout(r, 2000));
    await pageC.evaluate(() => {
        return new Promise((resolve, reject) => {
            window.HMEditorLoader.createEditorAsync({
                container: '#editorContainer', id: 'testPrintEditorC',
                style: { width: '100%', height: '100%', border: 'none' },
                readOnly: false, realtimePageBreak: true,
                editorConfig: { realtimePageBreak: true },
                editShowPaddingTopBottom: true
            }).then(editor => { window.editorInstance = editor; resolve(); }).catch(e => reject(e.message));
        });
    });
    await new Promise(r => setTimeout(r, 3000));
    await pageC.evaluate(async () => {
        const resp = await fetch('file/print-table-error.html');
        const html = await resp.text();
        const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
        window.editorInstance.setDocContent([{code: 'PTC', docTplName: 't', docContent: m ? m[0] : html}]);
        await new Promise(r => setTimeout(r, 4000));
    });
    // 切到打印视图
    await pageC.evaluate(() => {
        const iframe = document.querySelector('#editorContainer iframe');
        const pbc = iframe.contentWindow.CKEDITOR.plugins.pagebreakCmd;
        pbc.switchCssPrint(window.editorInstance);
    });
    await new Promise(r => setTimeout(r, 1000));
    // 生成 PDF
    await pageC.pdf({
        path: 'E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\task\\taskprinttable\\TestScreenPrint.pdf',
        format: 'A4',
        printBackground: true,
        margin: { top: '15mm', bottom: '5mm', left: '5mm', right: '5mm' }
    });
    console.log('已生成 PDF: TestScreenPrint.pdf');

    await browser.close();
})();