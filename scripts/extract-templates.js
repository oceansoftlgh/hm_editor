// scripts/extract-templates.js - 重新生成模板文件（避免转义问题）
const fs = require('fs');
const path = require('path');

// 读取原始文件（可能包含 \" 转义）
const srcDir = 'E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\task\\taskprinttable';
const dstDir = 'E:\\LGH.ASelfPro\\LGH.EditorMain\\hm_editor-main\\hmEditor\\demo\\file';

['PrintError', 'PrintNormal'].forEach(name => {
    const srcPath = path.join(srcDir, name);
    const dstPath = path.join(dstDir, `print-table-${name.replace('Print', '').toLowerCase()}.html`);

    // 读取所有行
    const content = fs.readFileSync(srcPath, 'utf8');

    // 找到 <body...>...</body>
    const match = content.match(/<body[\s\S]*<\/body>/);
    if (!match) {
        console.error('No <body>...</body> found in', name);
        return;
    }
    let bodyContent = match[0];

    // 如果包含 \" 转义, 反转义
    if (bodyContent.includes('\\"')) {
        bodyContent = bodyContent.replace(/\\"/g, '"');
    }

    console.log(name, '原始长度:', content.length, 'body 长度:', bodyContent.length);
    console.log(name, 'body 起始:', bodyContent.substring(0, 100));

    fs.writeFileSync(dstPath, bodyContent, 'utf8');
    console.log('已写入:', dstPath);
});
console.log('完成');