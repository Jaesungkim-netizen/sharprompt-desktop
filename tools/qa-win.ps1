# 윈도우: 설치 프로그램 각 단계·설치한 앱(어둡게·밝게)·메뉴·오프라인·새 버전 안내창을 찍는다 → shots/
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
New-Item -ItemType Directory -Force shots | Out-Null
function Shot($n){ $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save("$PWD\shots\win-$n.png") }
function Key($k){ [System.Windows.Forms.SendKeys]::SendWait($k) }
$ud="$env:APPDATA\SharPrompt"; New-Item -ItemType Directory -Force $ud | Out-Null
Start-Process "dist\SharPrompt-win-x64.exe"; Start-Sleep 8; Shot "1-setup"; Key "{ENTER}"; Start-Sleep 3; Shot "2-setup"; Key "{ENTER}"; Start-Sleep 4; Shot "3-setup"; Start-Sleep 25; Shot "4-setup"; Key "{ENTER}"; Start-Sleep 12; Shot "5-first-run"
Get-Process SharPrompt -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2
$exe="$env:LOCALAPPDATA\Programs\SharPrompt\SharPrompt.exe"; if(!(Test-Path $exe)){ $exe="dist\win-unpacked\SharPrompt.exe" }; Write-Host $exe
foreach($t in "dark","light"){
  Set-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize AppsUseLightTheme ([int]($t -eq "light"))      # 기기 설정을 따라가는지
  Remove-Item "$ud\*" -Recurse -Force -ErrorAction SilentlyContinue
  Start-Process $exe "--lang=ko"; Start-Sleep -Milliseconds 900; Shot "6-start-$t"; Start-Sleep 10; Shot "7-app-$t"; Key "{F10}"; Start-Sleep 1; Shot "8-menu-$t"; Key "{ESC}"
  Get-Process SharPrompt | Stop-Process -Force; Start-Sleep 2
}
$el="node_modules\electron\dist\electron.exe"
$env:SP_SITE="http://localhost:9"; Start-Process $el ".","--lang=ko"; Start-Sleep 9; Shot "9-offline"; Get-Process electron | Stop-Process -Force; Start-Sleep 2
Start-Process node "tools\qa-site.cjs","dark"; $env:SP_SITE="http://localhost:8123"; Start-Process $el ".","--lang=ko"; Start-Sleep 16; Shot "10-update"; Get-Process electron | Stop-Process -Force
Get-ChildItem shots
