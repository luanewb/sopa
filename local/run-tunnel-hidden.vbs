Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
tokenFile = fso.BuildPath(scriptDir, "tunnel-token.txt")

If Not fso.FileExists(tokenFile) Then
  WScript.Quit 1
End If

Set tf = fso.OpenTextFile(tokenFile, 1)
token = Trim(tf.ReadAll)
tf.Close
If Len(token) = 0 Then
  WScript.Quit 1
End If

cfBin = "cloudflared"
pf86 = shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\cloudflared\cloudflared.exe")
pf64 = shell.ExpandEnvironmentStrings("%ProgramFiles%\cloudflared\cloudflared.exe")
If fso.FileExists(pf86) Then
  cfBin = pf86
ElseIf fso.FileExists(pf64) Then
  cfBin = pf64
End If

cmd = """" & cfBin & """ tunnel run --token " & token
shell.Run cmd, 0, False
