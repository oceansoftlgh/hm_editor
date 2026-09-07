/**
 * test-print-table.js
 *
 * 打印表格分页诊断测试页面 - 用于验证导出时对表格分页处理不一致的问题。
 *
 * 核心目标：
 * 1. 加载 PrintError / PrintNormal 模板
 * 2. 测量 chrome 在不同视图（编辑/分页/打印）下的 tr 高度
 * 3. 模拟 wkhtmltopdf 渲染（强制 CJK 断行），对比差异
 * 4. 导出供后端 PDF 服务使用的 HTML（doPrintChrome 调用前的内容）
 * 5. 调用 downloadPdf / doPrintChrome（需后端服务）
 *
 * 单根因定位思路：
 *   chrome 实时分页 评估 tr#18 = 21px（CJK 不在 inline span 内自动断行）
 *   wkhtmltopdf 实际渲染 tr#18 = 84-105px（CJK 在 Qt WebKit 中按字符断行）
 *   → 评估差异直接造成"上一页显示完 + 下一页开头空白"
 *
 * @requires jQuery
 * @requires HMEditorLoader
 */

(function () {
    'use strict';

    // region ============== 常量与状态 ==============

    const TEMPLATE_ERROR = 'file/print-table-error.html';
    const TEMPLATE_NORMAL = 'file/print-table-normal.html';
    const DOC_CODE = 'PRINT_TABLE_TEST';

    /** 模板类型 */
    let currentTemplate = null; // 'error' | 'normal' | null

    /** 编辑器实例 */
    let editorInstance = null;

    /** 编辑器内部的 window / document（编辑器其实运行在 iframe 里） */
    let editorWindow = null;
    let editorDocument = null;
    let editorBody = null;

    /** 诊断历史 */
    const history = {
        chromePagingTrHeights: null,    // chrome 实时分页评估的 tr 高度 map
        chromePrintTrHeights: null,      // chrome 切换到 switchCssPrint 后测量的 tr 高度
        wkhtmltopdfSimulatedHeights: null // 模拟 wkhtmltopdf 渲染（word-break:break-all）后测量的 tr 高度
    };

    /** 日志队列 */
    const logs = [];
    let logBufferMax = 200;

    /** 诊断时间线事件 */
    const timeline = [];
    let timelineMax = 50;

    /** 模拟面板注入的 style 标签，便于恢复 */
    let injectedStyleEl = null;
    /** 模拟面板修改的 style 标签缓存 */
    const styleBackupMap = {};

    // endregion

    // region ============== 工具函数 ==============

    function $(sel, ctx) { return (ctx || document).querySelector(sel); }
    function $$(sel, ctx) { return Array.from((ctx || document).querySelectorAll(sel)); }
    function el(tag, attrs, children) {
        const node = document.createElement(tag);
        if (attrs) Object.keys(attrs).forEach(k => {
            if (k === 'class') node.className = attrs[k];
            else if (k === 'html') node.innerHTML = attrs[k];
            else if (k === 'text') node.textContent = attrs[k];
            else if (k.startsWith('on') && typeof attrs[k] === 'function') {
                node.addEventListener(k.substring(2).toLowerCase(), attrs[k]);
            } else {
                node.setAttribute(k, attrs[k]);
            }
        });
        if (children) (Array.isArray(children) ? children : [children]).forEach(c => {
            if (c == null) return;
            if (typeof c === 'string') node.appendChild(document.createTextNode(c));
            else node.appendChild(c);
        });
        return node;
    }

    function setState(text, type) {
        const state = $('#editorState');
        state.textContent = text;
        state.className = 'tpt-state' + (type ? ' ' + type : '');
    }

    function nowStr() {
        const d = new Date();
        return d.toTimeString().substring(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
    }

    function log(level, msg, ...args) {
        const entry = { ts: nowStr(), level, msg: msg.replace(/\{(\d+)\}/g, (m, i) => args[i] != null ? args[i] : m), args };
        logs.push(entry);
        if (logs.length > logBufferMax) logs.shift();
        renderLog();
    }
    function info(msg, ...args) { log('info', msg, ...args); }
    function warn(msg, ...args) { log('warn', msg, ...args); }
    function error(msg, ...args) { log('error', msg, ...args); }
    function ok(msg, ...args) { log('ok', msg, ...args); }

    function addTimeline(level, msg) {
        timeline.push({ ts: nowStr(), level, msg });
        if (timeline.length > timelineMax) timeline.shift();
        renderTimeline();
    }

    function renderLog() {
        const target = $('#consoleLog');
        const html = logs.map(e => {
            const argStr = e.args.length ? ' ' + e.args.map(a => {
                try { return JSON.stringify(a); } catch (err) { return String(a); }
            }).join(' ') : '';
            return `<span class="log-tag">${e.ts}</span><span class="log-${e.level}">${escapeHtml(e.msg)}</span>${escapeHtml(argStr)}\n`;
        }).join('');
        target.innerHTML = html;
        target.scrollTop = target.scrollHeight;
    }

    function renderTimeline() {
        const target = $('#diagTimeline');
        target.innerHTML = '';
        timeline.forEach(e => {
            const li = el('li', null, [
                el('span', { class: 'time', text: e.ts }),
                el('span', { class: e.level, text: e.msg })
            ]);
            target.appendChild(li);
        });
    }

    function escapeHtml(s) {
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

    // endregion

    // region ============== 编辑器交互 ==============

    /** 等待编辑器就绪并保存引用 */
    function bindEditor(editor) {
        editorInstance = editor;
        // 暴露到 window，便于 puppeteer / 调试
        window.editorInstance = editor;
        window.tptEditor = editor;
        // 编辑器实际运行在内部的 iframe 中
        // 通过编辑器内部暴露的 window / document 访问
        try {
            const iframe = document.querySelector('#editorContainer iframe');
            if (iframe && iframe.contentWindow) {
                editorWindow = iframe.contentWindow;
                editorDocument = iframe.contentDocument || editorWindow.document;
                editorBody = editorDocument.body;
                ok('编辑器内部 window / document 已绑定');
            } else {
                warn('未找到编辑器内部 iframe，请确认编辑器已完全初始化');
            }
        } catch (e) {
            warn('绑定 iframe 失败:', e.message);
        }
    }

    /** 获取编辑器内部的 pagebreakCmd */
    function getPagebreakCmd() {
        if (!editorWindow) return null;
        return editorWindow.CKEDITOR && editorWindow.CKEDITOR.plugins && editorWindow.CKEDITOR.plugins.pagebreakCmd;
    }

    /** 加载模板文件 */
    function loadTemplateFile(url) {
        return new Promise((resolve, reject) => {
            // 注意: 这里的 $ 会被 IIFE 内部的 $(sel, ctx) 覆盖为 querySelector 工具函数, 所以必须用 jQuery (全局) 调用 ajax.
            jQuery.ajax({
                url: url,
                dataType: 'html',
                success: html => {
                    if (!html || !html.trim()) {
                        reject(new Error('模板内容为空: ' + url));
                        return;
                    }
                    const m = html.match(/<body[^>]*>[\s\S]*<\/body>/i);
                    const docContent = m ? m[0] : html;
                    resolve({
                        code: DOC_CODE,
                        docTplName: '打印分页测试模板',
                        docContent
                    });
            },
                error: (xhr, status, err) => reject(new Error('加载模板失败: ' + (err || status) + ' (' + url + ')'))
            });
        });
    }

    /** 初始化编辑器并加载模板 */
    async function initEditorAndLoad(template) {
        setState('加载中…', 'busy');
        if (!editorInstance) {
            await new Promise((resolve, reject) => {
                window.HMEditorLoader.createEditorAsync({
                    container: '#editorContainer',
                    id: 'testPrintEditor',
                    style: { width: '100%', height: '100%', border: 'none' },
                    readOnly: false,
                    realtimePageBreak: true,
                    editorConfig: {
                        realtimePageBreak: true
                    },
                    editShowPaddingTopBottom: true
                }).then(editor => {
                    bindEditor(editor);
                    resolve();
                }).catch(e => reject(e));
            });
            // 给一点时间让编辑器内部初始化完
            await delay(300);
        }

        const url = template === 'error' ? TEMPLATE_ERROR : TEMPLATE_NORMAL;
        const content = await loadTemplateFile(url);
        editorInstance.setDocContent(content);
        currentTemplate = template;
        addTimeline('ok', '已加载模板: ' + (template === 'error' ? 'PrintError (症状行 22 字符)' : 'PrintNormal (正常对照 43 字符)'));
        info('模板已加载: {0}', url);
        setState(template === 'error' ? 'PrintError 已加载' : 'PrintNormal 已加载', 'ready');
        await delay(200);
        await autoDiagnose();
    }

    /** 自动诊断 - 切换到分页视图并记录 tr 高度 */
    async function autoDiagnose() {
        try {
            switchToPaging();
            await delay(200);
            measureTrHeights('chromePagingTrHeights', 'chrome 实时分页');
            switchToPrint();
            await delay(200);
            measureTrHeights('chromePrintTrHeights', 'chrome 打印视图');
            // 切回编辑视图，避免影响后续交互
            switchToEdit();
            await delay(200);
            renderTrHeightTable();
        } catch (e) {
            error('自动诊断失败:', e.message);
        }
    }

    /** 切换为编辑视图（chrome 写死 height 模拟打印） */
    function switchToEdit() {
        if (!editorBody) return;
        const cmd = getPagebreakCmd();
        if (cmd && cmd.switchCssEdit) {
            cmd.switchCssEdit(editorBody);
            addTimeline('ok', '切换为编辑视图 (chrome 写死 height = pageNetHeight)');
        } else {
            warn('未找到 switchCssEdit');
        }
    }

    /** 切换为分页视图（chrome 实时分页评估） */
    function switchToPaging() {
        if (!editorBody) return;
        const cmd = getPagebreakCmd();
        if (cmd && cmd.switchCssPaging) {
            cmd.switchCssPaging(editorBody);
            addTimeline('ok', '切换为分页视图 (chrome 实时分页)');
            // 触发自动分页
            if (cmd.performAutoPaging) {
                cmd.performAutoPaging(editorInstance.editor || editorInstance, { name: 'afterSync' });
            }
        } else {
            warn('未找到 switchCssPaging');
        }
    }

    /** 切换为打印视图（最终传给 wkhtmltopdf 的状态） */
    function switchToPrint() {
        if (!editorBody) return;
        const cmd = getPagebreakCmd();
        if (cmd && cmd.switchCssPrint) {
            cmd.switchCssPrint(editorInstance.editor || editorInstance);
            addTimeline('ok', '切换为打印视图 (switchCssPrint - 当前已不写死 height)');
        } else {
            warn('未找到 switchCssPrint');
        }
    }

    // endregion

    // region ============== tr 高度测量 ==============

    /** 测量主表（tbody idx 18 的症状行）的 tr 高度 */
    function measureTrHeights(slotKey, label) {
        if (!editorDocument) {
            warn('editorDocument 未就绪，无法测量 tr 高度');
            return;
        }
        const cmd = getPagebreakCmd();
        const heights = {};
        // 主表：通过 _paperfooter 反向找到主表之前的表格
        const tables = editorDocument.querySelectorAll('table[data-hm-table-type="row"]');
        if (!tables.length) {
            warn('未找到主表 (table[data-hm-table-type="row"])');
            return;
        }
        // 找主表：通常是中间那个，第一个是表头(_paperheader)，最后一个是表尾(_paperfooter)
        let mainTbl = null;
        for (const t of tables) {
            if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) {
                mainTbl = t;
                break;
            }
        }
        if (!mainTbl) {
            warn('主表未找到');
            return;
        }
        const tbody = mainTbl.tBodies[0];
        if (!tbody) {
            warn('主表 tbody 未找到');
            return;
        }
        const rows = tbody.rows;
        for (let i = 0; i < rows.length; i++) {
            const tr = rows[i];
            const rect = tr.getBoundingClientRect();
            heights[i] = Math.round(rect.height * 100) / 100;
        }
        history[slotKey] = heights;
        addTimeline('ok', '[' + label + '] 已测量 ' + rows.length + ' 行 tr 高度');
        info('[' + label + '] 测量完成，共 {0} 行', rows.length);
    }

    /** 获取症状行内容预览（截断到 30 字） */
    function getSymptomRowPreview(idx) {
        if (!editorDocument) return '';
        const tables = editorDocument.querySelectorAll('table[data-hm-table-type="row"]');
        let mainTbl = null;
        for (const t of tables) {
            if (!t.getAttribute('_paperheader') && !t.getAttribute('_paperfooter')) { mainTbl = t; break; }
        }
        if (!mainTbl) return '';
        const tbody = mainTbl.tBodies[0];
        if (!tbody) return '';
        const tr = tbody.rows[idx];
        if (!tr) return '';
        // 找到 td#14（第 14 个 td，不算合并）
        const tds = tr.cells;
        const td14 = tds[14 - 1] || tds[tds.length - 1];
        if (!td14) return '';
        const text = (td14.textContent || '').replace(/\s+/g, '');
        return text.length > 20 ? text.substring(0, 20) + '…' : text;
    }

    /** 渲染 tr 高度对比表 */
    function renderTrHeightTable() {
        const target = $('#diagTrHeights');
        target.innerHTML = '';
        if (!history.chromePagingTrHeights) {
            target.appendChild(el('tr', null, el('td', { colspan: 6, class: 'numeric', text: '尚未测量，请先加载模板' })));
            return;
        }
        const indexes = Object.keys(history.chromePagingTrHeights).map(Number).sort((a, b) => a - b);
        // 找出 max 高度差
        const cp = history.chromePagingTrHeights;
        const cpr = history.chromePrintTrHeights || {};
        const wk = history.wkhtmltopdfSimulatedHeights || {};
        indexes.forEach(idx => {
            const cpVal = cp[idx];
            const cprVal = cpr[idx];
            const wkVal = wk[idx];
            const maxDiff = Math.max(
                isMath.abs((cprVal || 0) - cpVal),
                isMath.abs((wkVal || 0) - cpVal)
            );
            const preview = getSymptomRowPreview(idx);
            const isSymptom = preview.indexOf('测测试') >= 0 && preview.indexOf('，') < 0;
            const row = el('tr', { class: (isSymptom ? 'symptom-row ' : '') + (maxDiff > 5 ? 'danger-row' : '') }, [
                el('td', { class: 'numeric', text: idx }),
                el('td', { text: preview, title: preview }),
                el('td', { class: 'numeric', text: cpVal != null ? cpVal.toFixed(1) : '-' }),
                el('td', { class: 'numeric', text: cprVal != null ? cprVal.toFixed(1) : '-' }),
                el('td', { class: 'numeric', text: wkVal != null ? wkVal.toFixed(1) : '-' }),
                el('td', { class: 'numeric ' + (maxDiff > 5 ? 'diff-high' : 'diff-low'), text: maxDiff.toFixed(1) })
            ]);
            target.appendChild(row);
        });
    }
    function isMath(num) { return isNaN(num) ? 0 : num; }

    /** 渲染纸张 / 逻辑页信息 */
    function renderPaperInfo() {
        const target = $('#diagPaper');
        target.innerHTML = '';
        const cmd = getPagebreakCmd();
        if (!cmd) {
            target.appendChild(el('tr', null, el('td', { colspan: 2, text: '编辑器未就绪' })));
            return;
        }
        const logicPageWidth = cmd.getLogicPageWidth ? cmd.getLogicPageWidth() : '-';
        const pageNetHeight = cmd.getPageNetHeight ? cmd.getPageNetHeight() : '-';
        const paper = editorWindow.CKEDITOR && editorWindow.CKEDITOR.plugins && editorWindow.CKEDITOR.plugins.paperCmd;
        const rows = [
            ['逻辑页宽度 (px)', logicPageWidth],
            ['页面净高度 pageNetHeight (px)', pageNetHeight],
            ['纸张宽度 logicPaperSize.width (px)', paper && paper.logicPaperSize ? paper.logicPaperSize.width : '-'],
            ['纸张高度 logicPaperSize.height (px)', paper && paper.logicPaperSize ? paper.logicPaperSize.height : '-'],
            ['纸张上边距 paperMarginPx.top (px)', paper && paper.paperMarginPx ? paper.paperMarginPx.top : '-'],
            ['纸张下边距 paperMarginPx.bottom (px)', paper && paper.paperMarginPx ? paper.paperMarginPx.bottom : '-'],
            ['逻辑页数 (chrome)', editorDocument ? editorDocument.querySelectorAll('.hm-logic-page').length : 0]
        ];
        rows.forEach(([k, v]) => {
            target.appendChild(el('tr', null, [
                el('td', { text: k }),
                el('td', { class: 'numeric', text: String(v) })
            ]));
        });
    }

    // endregion

    // region ============== 模拟 wkhtmltopdf 渲染 ==============

    /** 注入 / 恢复模拟 wkhtmltopdf 行为的 CSS */
    function applySimulation(opts) {
        // 移除之前的注入
        if (injectedStyleEl && injectedStyleEl.parentNode) {
            injectedStyleEl.parentNode.removeChild(injectedStyleEl);
            injectedStyleEl = null;
        }
        // 恢复之前被修改的 style
        Object.keys(styleBackupMap).forEach(sel => {
            const nodes = $$(sel, editorDocument);
            nodes.forEach(n => {
                n.style.cssText = styleBackupMap[sel];
            });
        });

        const rules = [];
        if (opts.forceWrap) {
            rules.push('.new-textbox span.new-textbox-content { word-break: break-all; word-wrap: break-word; }');
        }
        if (opts.noWrap) {
            rules.push('.new-textbox span.new-textbox-content { white-space: nowrap !important; word-break: keep-all; }');
        }
        if (opts.pageBreakAvoid) {
            rules.push('table[data-hm-table-type="row"] tr { page-break-inside: avoid; }');
        }
        if (opts.heightFixed) {
            // 给所有 logicPage 写死 height
            const cmd = getPagebreakCmd();
            if (cmd && editorDocument) {
                const pageHeight = cmd.getPageNetHeight();
                $$(('.hm-logic-page'), editorDocument).forEach(p => {
                    p.style.height = pageHeight + 'px';
                    p.style.minHeight = '';
                });
            }
        }

        if (rules.length) {
            injectedStyleEl = editorDocument.createElement('style');
            injectedStyleEl.setAttribute('data-tpt-simulate', '1');
            injectedStyleEl.textContent = rules.join('\n');
            (editorDocument.head || editorDocument.documentElement).appendChild(injectedStyleEl);
        }

        addTimeline('ok', '已应用 wkhtmltopdf 模拟: ' + JSON.stringify(opts));
        info('应用 wkhtmltopdf 模拟: {0}', JSON.stringify(opts));
    }

    /** 恢复原始 CSS（删除所有模拟） */
    function resetSimulation() {
        if (injectedStyleEl && injectedStyleEl.parentNode) {
            injectedStyleEl.parentNode.removeChild(injectedStyleEl);
            injectedStyleEl = null;
        }
        Object.keys(styleBackupMap).forEach(sel => {
            const nodes = $$(sel, editorDocument);
            nodes.forEach(n => {
                n.style.cssText = styleBackupMap[sel];
            });
        });
        // 恢复 logicPage 的 height / minHeight
        $$(('.hm-logic-page'), editorDocument).forEach(p => {
            p.style.height = '';
            p.style.minHeight = '';
        });
        addTimeline('ok', '已恢复原始 CSS');
        info('已恢复原始 CSS');
    }

    /** 模拟 wkhtmltopdf 渲染：注入 word-break:break-all，测量并对比 */
    async function simulateWkhtmltopdf() {
        if (!editorDocument) {
            warn('编辑器未就绪');
            return;
        }
        // 切到打印视图（保留当前 chrome 的 view，但注入模拟 CSS）
        switchToPrint();
        await delay(200);
        applySimulation({ forceWrap: true });
        await delay(200);
        measureTrHeights('wkhtmltopdfSimulatedHeights', 'wkhtmltopdf 模拟');
        renderTrHeightTable();
        ok('wkhtmltopdf 模拟完成：对比面板已更新');
    }

    /** 对比：chrome 实时分页 vs chrome 实际打印 vs wkhtmltopdf 假设 */
    async function compareAll() {
        if (!editorDocument) { warn('编辑器未就绪'); return; }
        switchToPaging(); await delay(150);
        measureTrHeights('chromePagingTrHeights', 'chrome 实时分页');
        switchToPrint(); await delay(150);
        measureTrHeights('chromePrintTrHeights', 'chrome 打印视图');
        await simulateWkhtmltopdf();
        renderPaperInfo();
        renderTrHeightTable();
        // 输出诊断结论
        const cp = history.chromePagingTrHeights || {};
        const cpr = history.chromePrintTrHeights || {};
        const wk = history.wkhtmltopdfSimulatedHeights || {};
        const indexes = Object.keys(cp).map(Number);
        let symptomFound = null;
        indexes.forEach(idx => {
            const preview = getSymptomRowPreview(idx);
            if (preview.indexOf('测测试') >= 0 && preview.indexOf('，') < 0) {
                symptomFound = { idx, preview, cp: cp[idx], cpr: cpr[idx], wk: wk[idx] };
            }
        });
        if (symptomFound) {
            info('症状行 idx={idx}: chrome 实时 {cp}px, chrome 打印 {cpr}px, wkhtmltopdf 模拟 {wk}px',
                symptomFound.idx, symptomFound.cp, symptomFound.cpr, symptomFound.wk);
            addTimeline(symptomFound.cp !== symptomFound.wk ? 'warn' : 'ok',
                '症状行(测测试...) 高度差 = ' + (symptomFound.wk - symptomFound.cp).toFixed(1) + 'px');
        }
    }

    // endregion

    // region ============== 输出：导出 HTML / 调用 doPrintChrome ==============

    /** 构造传给后端 PDF 服务的完整 HTML */
    function buildPrintHtml() {
        if (!editorWindow || !editorDocument) {
            warn('编辑器未就绪');
            return null;
        }
        // 复用 doPrintChrome 中的部分逻辑：拷贝 head + 注入 print.css + body 序列化
        // 这里我们直接序列化整个 document
        const dt = editorDocument.doctype;
        const doctype = dt ? '<!DOCTYPE ' + dt.name + '>' : '<!DOCTYPE html>';
        const html = editorDocument.documentElement.outerHTML;
        return doctype + '\n' + html;
    }

    /** 导出 HTML 文件（供后端 PDF 服务使用） */
    function exportHtml() {
        if (!editorDocument) { warn('编辑器未就绪'); return; }
        switchToPrint();
        setTimeout(() => {
            const html = buildPrintHtml();
            if (!html) return;
            const blob = new Blob(['\ufeff' + html], { type: 'text/html;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'print_' + (currentTemplate || 'unknown') + '_' + Date.now() + '.html';
            a.click();
            URL.revokeObjectURL(url);
            ok('已导出 HTML 文件: ' + a.download);
            addTimeline('ok', '导出 HTML 文件: ' + a.download);
        }, 100);
    }

    /** 调用 doPrintChrome / downloadPdf */
    async function callDownloadPdf() {
        if (!editorInstance) { warn('编辑器未就绪'); return; }
        info('调用 downloadPdf() — 需要后端 /emr-print/getChromeHtml2PdfPath 服务');
        addTimeline('warn', '调用 downloadPdf() — 依赖后端服务');
        try {
            if (typeof editorInstance.downloadPdf === 'function') {
                editorInstance.downloadPdf(function (blob) {
                    ok('PDF Blob 已返回: size=' + (blob ? blob.size : 'null'));
                    addTimeline('ok', 'PDF Blob 已返回: size=' + (blob ? blob.size : 'null'));
                    // 触发下载
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'print_' + (currentTemplate || 'unknown') + '_' + Date.now() + '.pdf';
                    a.click();
                    URL.revokeObjectURL(url);
                });
            } else {
                error('editorInstance.downloadPdf 不存在');
            }
        } catch (e) {
            error('downloadPdf 调用失败:', e.message);
        }
    }

    /** Chrome 打印预览 - 用户可在 chrome 对话框中"另存为 PDF"对比 */
    function callWindowPrint() {
        if (!editorWindow) { warn('编辑器未就绪'); return; }
        switchToPrint();
        setTimeout(() => {
            info('调用 iframe.contentWindow.print()');
            addTimeline('ok', 'Chrome 打印预览已触发，请在 chrome 打印对话框中查看效果');
            try {
                editorWindow.print();
            } catch (e) {
                error('window.print 失败:', e.message);
            }
        }, 100);
    }

    // endregion

    // region ============== UI 绑定 ==============

    function bindUI() {
        $$('.tpt-btn[data-action]').forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.getAttribute('data-action');
                runAction(action).catch(e => error('Action ' + action + ' 失败: ' + e.message));
            });
        });
        $$('.tpt-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                $$('.tpt-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                $$('.tpt-tab-pane').forEach(p => p.classList.remove('active'));
                const tabId = tab.getAttribute('data-tab');
                $('#tab-' + tabId).classList.add('active');
            });
        });
        $('#simulatePanel').hidden = false;
    }

    async function runAction(action) {
        switch (action) {
            case 'load-error': await initEditorAndLoad('error'); break;
            case 'load-normal': await initEditorAndLoad('normal'); break;
            case 'view-edit': switchToEdit(); break;
            case 'view-paging': switchToPaging(); break;
            case 'view-print': switchToPrint(); break;
            case 'measure':
                switchToPaging(); await delay(150);
                measureTrHeights('chromePagingTrHeights', 'chrome 实时分页');
                switchToPrint(); await delay(150);
                measureTrHeights('chromePrintTrHeights', 'chrome 打印');
                renderPaperInfo(); renderTrHeightTable();
                break;
            case 'simulate-wkhtmltopdf': await simulateWkhtmltopdf(); break;
            case 'compare': await compareAll(); break;
            case 'export-html': exportHtml(); break;
            case 'call-print-chrome': await callDownloadPdf(); break;
            case 'window-print': callWindowPrint(); break;
            case 'apply-simulate':
                applySimulation({
                    forceWrap: $('#simForceWrap').checked,
                    noWrap: $('#simNoWrap').checked,
                    heightFixed: $('#simHeightFixed').checked,
                    pageBreakAvoid: $('#simPageBreakAvoid').checked
                });
                await delay(200);
                measureTrHeights('wkhtmltopdfSimulatedHeights', 'wkhtmltopdf 模拟');
                renderTrHeightTable();
                break;
            case 'reset-simulate':
                resetSimulation();
                history.wkhtmltopdfSimulatedHeights = null;
                renderTrHeightTable();
                break;
            case 'reset':
                history.chromePagingTrHeights = null;
                history.chromePrintTrHeights = null;
                history.wkhtmltopdfSimulatedHeights = null;
                timeline.length = 0;
                renderTrHeightTable();
                renderTimeline();
                renderPaperInfo();
                addTimeline('ok', '诊断面板已重置');
                break;
        }
    }

    // endregion

    // region ============== 入口 ==============

    document.addEventListener('DOMContentLoaded', () => {
        bindUI();
        info('打印分页测试页面已就绪。请先点击「加载 PrintError」或「加载 PrintNormal」开始。');
        addTimeline('ok', '页面初始化完成');
        renderPaperInfo();
    });

    // endregion
})();