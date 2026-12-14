; Use the same per-user or per-machine scope as the installed application.
!define QUESTION_PROTOCOL "Software\Classes\sgcc-practice"

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${QUESTION_PROTOCOL}" "" "URL:SGCC Practice Question"
  WriteRegStr SHELL_CONTEXT "${QUESTION_PROTOCOL}" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "${QUESTION_PROTOCOL}\DefaultIcon" "" '"$appExe",0'
  WriteRegStr SHELL_CONTEXT "${QUESTION_PROTOCOL}\shell\open\command" "" '"$appExe" -- "%1"'
!macroend

!macro customUnInstall
  ReadRegStr $R0 SHELL_CONTEXT "${QUESTION_PROTOCOL}\shell\open\command" ""
  ${If} $R0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
    DeleteRegKey SHELL_CONTEXT "${QUESTION_PROTOCOL}"
  ${EndIf}
!macroend
