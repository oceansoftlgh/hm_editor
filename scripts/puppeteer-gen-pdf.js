// scripts/puppeteer-gen-pdf.js - 生成 4 个测试 PDF 供对比
const puppeteer = require('puppeteer');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const TEST_SETUP = `
async function setup() {
    const resp = await fetch(window._TEMPLATE_URL);
    const html = await resp.text();
    const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
    window.editorInstance.setDocContent([{
        code: 'PT', docTplName: '测试', docContent: m ? m[0] : html
    }]);
    await new Promise(r => setTimeout(r, 4000));
    // 设置症状行内容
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
    if (window._CSS_OVERRIDE) {
        const head = doc.head;
        const styleEl = doc.createElement('style');
        styleEl.setAttribute('data-tpt-override', '1');
        styleEl.textContent = window._CSS_OVERRIDE;
        head.appendChild(styleEl);
    }
    await new Promise(r => setTimeout(r, 500));
    // 触发重新分页
    const iframe = document.querySelector('#editorContainer iframe');
    const pbc = iframe.contentWindow.CKEDITOR.plugins.pagebreakCmd;
    pbc.currentOperations.setContent = false;
    try {
        pbc.performAutoPaging(window.editorInstance.editor, { name: 'afterSync' });
    } catch (e) { console.log('rePaging error:', e.message); }
    await new Promise(r => setTimeout(r, 2000));
}
setup();
`;

async function genPdf(browser, name, template, cssOverride) {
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
    await page.evaluate(`(function() { ${TEST_SETUP.replace('window._TEMPLATE_URL = \'\';', '')} })()`);
    // 等待 performAutoPaging
    await new Promise(r => setTimeout(r, 5000));
    // 切换到打印视图
    await page.evaluate(() => {
        const iframe = document.querySelector('#editorContainer iframe');
        const pbc = iframe.contentWindow.CKEDITOR.plugins.pagebreakCmd;
        pbc.switchCssPrint(window.editorInstance);
    });
    await new Promise(r => setTimeout(r, 1000));
    // 生成 PDF
    const path = `E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\task\\taskprinttable\\TestPrint_${name}.pdf`;
    await page.pdf({
        path: path,
        format: 'A4',
        printBackground: true,
        margin: { top: '15mm', bottom: '5mm', left: '5mm', right: '5mm' },
        displayHeaderFooter: false
    });
    console.log('已生成:', path);
    await page.close();
}

(async () => {
    const browser = await puppeteer.launch({
        headless: 'new',
        executablePath: chromePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    // 用 puppeteer 直接生成 HTML 然后转 PDF
    // 直接构造 HTML,更可控

    async function genFromHtml(html, suffix) {
        const page = await browser.newPage();
        await page.setViewport({ width: 1600, height: 1200 });
        await page.emulateMediaType('print');
        await page.setContent(html, { waitUntil: 'networkidle0' });
        await new Promise(r => setTimeout(r, 2000));
        const path = `E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\task\\taskprinttable\\TestPrint_${suffix}.pdf`;
        await page.pdf({
            path: path,
            format: 'A4',
            printBackground: true,
            margin: { top: '15mm', bottom: '5mm', left: '5mm', right: '5mm' }
        });
        console.log('已生成:', path);
        await page.close();
    }

    // 生成简单 HTML 测试
    const fs = require('fs');
    const errTemplate = fs.readFileSync('E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\hmEditor\\demo\\file\\print-table-error.html', 'utf8');
    const normalTemplate = fs.readFileSync('E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\hmEditor\\demo\\file\\print-table-normal.html', 'utf8');

    // 用 fetch 加载 css, 注入到 head
    async function buildHtml(templateBody, cssSuffix) {
        return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="http://localhost:3071/contents.css">
<link rel="stylesheet" href="http://localhost:3071/print.css">
<style>
${cssSuffix || ''}
</style>
</head>
${templateBody}
</html>`;
    }

    // Test 1: PrintError + 当前 pre-wrap
    const cssCurrent = '.new-textbox span.new-textbox-content { white-space: pre-wrap !important; }';
    await genFromHtml(await buildHtml(errTemplate, cssCurrent), 'Error_CurrentPreWrap');

    // Test 2: PrintError + 原始 break-spaces
    const cssOriginal = '.new-textbox span.new-textbox-content { white-space: break-spaces !important; }';
    await genFromHtml(await buildHtml(errTemplate, cssOriginal), 'Error_OriginalBreakSpaces');

    // Test 3: PrintError + 模拟 wkhtmltopdf (keep-all)
    const cssWkhtmltopdf = '.new-textbox span.new-textbox-content { white-space: normal !important; word-break: keep-all !important; }';
    await genFromHtml(await buildHtml(errTemplate, cssWkhtmltopdf), 'Error_SimulateWkhtmltopdfKeepAll');

    // Test 4: PrintError + 模拟 wkhtmltopdf (word-break: normal)
    const cssWkNormal = '.new-textbox span.new-textbox-content { white-space: normal !important; word-break: normal !important; }';
    await genFromHtml(await buildHtml(errTemplate, cssWkNormal), 'Error_SimulateWkhtmltopdfNormal');

    // Test 5: PrintNormal + 当前 pre-wrap (对照)
    await genFromHtml(await buildHtml(normalTemplate, cssCurrent), 'Normal_CurrentPreWrap');

    // Test 6: PrintNormal + 模拟 wkhtmltopdf keep-all
    await genFromHtml(await buildHtml(normalTemplate, cssWkhtmltopdf), 'Normal_SimulateWkhtmltopdfKeepAll');

    await browser.close();
})();