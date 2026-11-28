Option Explicit
Dim fso, shell, scriptDir, nodeExe, appEntry, command
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = scriptDir

nodeExe = scriptDir & "\runtime\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node"

appEntry = scriptDir & "\app\src\launcher.ts"
If Not fso.FileExists(appEntry) Then appEntry = scriptDir & "\src\launcher.ts"

command = """" & nodeExe & """ """ & appEntry & """"
On Error Resume Next
shell.Run command, 0, False
If Err.Number <> 0 Then
  MsgBox "Unable to start GitHub Copilot Chinese: " & Err.Description, 16, "GitHub Copilot Chinese"
End If