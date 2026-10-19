@echo off
chcp 65001 >nul
title HMEditor SDK Rebuild

cd /d %~dp0

echo.
echo ========================================
echo  HMEditor SDK Rebuild (grunt release)
echo ========================================
echo.

REM Step 1. sanity check
if not exist "node_modules\.bin\grunt.cmd" (
    echo [ERROR] grunt.cmd not found at node_modules\.bin\
    echo         请先运行 npm install
    pause
    exit /b 1
)

REM Step 2. clean old artifacts
echo [step 1/3] clean intermediate files ...
if exist editorDist\js\document.js del /q editorDist\js\document.js
if exist editorDist\js\document.min.js del /q editorDist\js\document.min.js

REM Step 3. run grunt release (component:dist + concat + uglify + copy)
echo [step 2/3] grunt release ...
call .\node_modules\.bin\grunt.cmd release
if errorlevel 1 (
    echo.
    echo [ERROR] grunt release failed, see above
    pause
    exit /b 1
)

REM Step 4. verify
echo.
echo [step 3/3] verifying ...
findstr /c:"_waitForRealtimePaging" editorDist\js\document.min.js >nul
if errorlevel 1 (
    echo [WARN] _waitForRealtimePaging not found in editorDist\js\document.min.js
    echo        构建产物可能未包含最新改动, 请检查 fn.insert.js 是否保存
) else (
    echo [OK]    editorDist\js\document.min.js 包含 _waitForRealtimePaging
)

findstr /c:"_waitForRealtimePaging" dev\builder\release\ckeditor\editorDist\all.min.js >nul
if errorlevel 1 (
    echo [WARN] _waitForRealtimePaging not found in all.min.js
) else (
    echo [OK]    all.min.js 包含 _waitForRealtimePaging
)

echo.
echo ========================================
echo  Build complete. 刷新浏览器缓存 (Ctrl+Shift+R) 后重试
echo ========================================
echo.
pause