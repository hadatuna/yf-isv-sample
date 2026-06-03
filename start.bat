@echo off
rem ============================================================================
rem  Windows 用ワンショット起動スクリプト（start.sh の Windows 版）
rem    1) docker compose up -d   （初回はイメージ pull に時間がかかる）
rem    2) Yellowfin の起動完了を待つ
rem    3) ライセンスを REST API で投入
rem    4) パスワードなし SSO を許可（DB 投入 + Yellowfin 再起動）
rem    5) 再起動後の起動完了を待つ
rem
rem  使い方:  ダブルクリック、または cmd で  start.bat
rem  ※ Docker Desktop と、Windows 10/11 同梱の curl が必要です。
rem  ※ ポートは .env（YF_HOST_PORT / APP_HOST_PORT）から自動で読み込みます。
rem ============================================================================
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "YF_PORT=8080"
set "APP_PORT=3000"
set "LIC_NAME=yellowfin.lic"
set "WAIT_MINUTES=30"

rem .env があればポート設定を読む（行頭#は無視、インラインコメントは除去）
if exist ".env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do (
    if /i "%%A"=="YF_HOST_PORT"  for /f "tokens=1" %%V in ("%%B") do set "YF_PORT=%%V"
    if /i "%%A"=="APP_HOST_PORT" for /f "tokens=1" %%V in ("%%B") do set "APP_PORT=%%V"
  )
)
set /a WAIT_RETRIES=%WAIT_MINUTES%*60/5

if not exist "license\%LIC_NAME%" (
  echo [ERROR] ライセンスが見つかりません: license\%LIC_NAME%
  echo         license\ フォルダにライセンスファイルを置いてから再実行してください。
  goto :fail
)

rem ポート使用チェック（警告のみ。本サンプル自身が使用中の場合もあるため）
netstat -ano | findstr "LISTENING" | findstr ":%YF_PORT% " >NUL && echo [WARN] ポート %YF_PORT% は使用中です。別アプリが使っている場合は .env の YF_HOST_PORT を変更してください。
netstat -ano | findstr "LISTENING" | findstr ":%APP_PORT% " >NUL && echo [WARN] ポート %APP_PORT% は使用中です。別アプリが使っている場合は .env の APP_HOST_PORT を変更してください。

echo [1/5] コンテナを起動します（初回はイメージ取得に数分〜十数分かかることがあります）
docker compose up -d || goto :fail

echo [2/5] 起動待ち
call :wait_yellowfin || goto :fail

echo [3/5] ライセンスを投入します
set /a tries=0
:lic_retry
docker compose exec -T -e LICENSE_PATH=/license/%LIC_NAME% app node scripts/load-license.js && goto :lic_done
set /a tries+=1
if !tries! geq 5 ( echo [ERROR] ライセンス投入に失敗しました & goto :fail )
echo     再試行します !tries!/5 ...
timeout /t 10 /nobreak >NUL
goto :lic_retry
:lic_done

echo [4/5] パスワードなし SSO を許可します（Yellowfin を再起動します）
docker compose exec -T -u postgres yellowfin psql -d yellowfin -v ON_ERROR_STOP=1 < scripts\enable-sso.sql || goto :fail
docker compose restart yellowfin || goto :fail

echo [5/5] 再起動後の起動待ち
call :wait_yellowfin || goto :fail

echo.
echo [OK] 準備完了！
echo   サンプルアプリ : http://localhost:%APP_PORT%   ^(alice/alice123 または bob/bob123^)
echo   Yellowfin 本体 : http://localhost:%YF_PORT%     ^(admin@yellowfin.com.au / test^)
echo.
pause
endlocal
exit /b 0

rem --- Yellowfin のログイン画面が応答するまで待つサブルーチン -----------------
:wait_yellowfin
echo     Yellowfin の起動を待っています（最大 %WAIT_MINUTES% 分）...
set /a wtries=0
:wl
curl -sf -o NUL "http://localhost:%YF_PORT%/logon.i4" >NUL 2>&1 && ( echo     起動完了 & exit /b 0 )
set /a wtries+=1
if !wtries! gtr %WAIT_RETRIES% (
  echo [ERROR] Yellowfin が起動しませんでした（%WAIT_MINUTES%分でタイムアウト）
  call :diagnose
  exit /b 1
)
timeout /t 5 /nobreak >NUL
goto :wl

rem --- 失敗時の診断情報 -------------------------------------------------------
:diagnose
echo.
echo ---- 診断情報 ----
docker compose ps
echo ---- yellowfin ログ(末尾60行) ----
docker compose logs --tail=60 yellowfin
echo.
echo よくある原因: Docker のメモリ不足(6GB以上推奨) / 初回ブートが遅い / ポート競合
exit /b 0

:fail
echo.
echo 失敗しました。上のメッセージを確認してください。
pause
endlocal
exit /b 1
