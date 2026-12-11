; Validate the adjacent x64 payload before electron-builder removes any existing installation.
; Offline releases support only the bundled, compiler-pinned package.
!macro customInit
  Var /GLOBAL wowOfflinePackageHandle
  ${StdUtils.GetParameter} $R0 "package-file" ""
  ${If} $R0 != ""
    Goto offlinePackageError
  ${EndIf}
  ; Share READ only. A file manager or concurrent writer cannot replace the verified bytes while the wizard is open.
  System::Call 'kernel32::CreateFileW(w "$EXEDIR\${APP_64_NAME}", i 0x80000000, i 1, p 0, i 3, i 0x80, p 0) p.r0'
  StrCpy $wowOfflinePackageHandle $0
  ${If} $wowOfflinePackageHandle == -1
    Goto offlinePackageError
  ${EndIf}
  ${StdUtils.HashFile} $R0 "SHA2-512" "$EXEDIR\${APP_64_NAME}"
  ${If} $R0 == "${APP_64_HASH}"
    Goto offlinePackageReady
  ${EndIf}
  offlinePackageError:
    StrCpy $R0 "The data file is missing or damaged. Extract the entire offline ZIP and run setup again."
    ; Windows primary language IDs cover regional variants of the languages shipped in the app.
    IntOp $R1 $LANGUAGE & 1023
    ${Switch} $R1
      ${Case} 4
        ${If} $LANGUAGE == 1028
        ${OrIf} $LANGUAGE == 3076
        ${OrIf} $LANGUAGE == 5124
          StrCpy $R0 "資料檔案遺失或已損毀。請完整解壓縮離線 ZIP，再執行安裝程式。"
        ${Else}
          StrCpy $R0 "数据文件缺失或损坏。请完整解压离线 ZIP，再运行安装程序。"
        ${EndIf}
        ${Break}
      ${Case} 10
        StrCpy $R0 "Falta el archivo de datos o está dañado. Extrae todo el ZIP sin conexión y vuelve a ejecutar el instalador."
        ${Break}
      ${Case} 12
        StrCpy $R0 "Le fichier de données est absent ou endommagé. Extrayez tout le ZIP hors ligne et relancez l’installation."
        ${Break}
      ${Case} 16
        StrCpy $R0 "Il file di dati è assente o danneggiato. Estrai tutto lo ZIP offline e riavvia il programma di installazione."
        ${Break}
      ${Case} 22
        StrCpy $R0 "O arquivo de dados está ausente ou danificado. Extraia todo o ZIP offline e execute o instalador novamente."
        ${Break}
      ${Case} 17
        StrCpy $R0 "データファイルが見つからないか、破損しています。オフライン ZIP をすべて展開し、インストーラーを再実行してください。"
        ${Break}
      ${Case} 18
        StrCpy $R0 "데이터 파일이 없거나 손상되었습니다. 오프라인 ZIP 전체를 압축 해제한 후 설치 프로그램을 다시 실행하세요."
        ${Break}
      ${Case} 25
        StrCpy $R0 "Файл данных отсутствует или повреждён. Полностью распакуйте ZIP и снова запустите установщик."
        ${Break}
      ${Case} 30
        StrCpy $R0 "ไฟล์ข้อมูลหายหรือเสียหาย กรุณาแตกไฟล์ ZIP ออฟไลน์ทั้งหมดแล้วเปิดตัวติดตั้งอีกครั้ง"
        ${Break}
      ${Case} 42
        StrCpy $R0 "Tệp dữ liệu bị thiếu hoặc hỏng. Hãy giải nén toàn bộ ZIP ngoại tuyến rồi chạy lại trình cài đặt."
        ${Break}
    ${EndSwitch}
    MessageBox MB_OK|MB_ICONSTOP "$R0" /SD IDOK
    SetErrorLevel 13
    Quit
  offlinePackageReady:
!macroend

!macro customInstall
  System::Call 'kernel32::CloseHandle(p $wowOfflinePackageHandle)'
!macroend
