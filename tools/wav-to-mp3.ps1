# Converts WAV files to MP3 with Windows' own MP3 encoder (Media Foundation, through WinRT's MediaTranscoder):
# nothing to install. Usage: powershell -File tools/wav-to-mp3.ps1 <folder with .wav> [<kbps>]
# Each name.wav becomes name.mp3 beside it, mono or stereo as the WAV is.
param([Parameter(Mandatory = $true)][string]$Folder, [int]$Kbps = 96)
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Transcoding.MediaTranscoder, Windows.Media.Transcoding, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaProperties.MediaEncodingProfile, Windows.Media.MediaProperties, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
}
$asTaskAction = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress`1'
}
function Wait-Op($op, [Type]$result) {
  $task = $asTask.MakeGenericMethod($result).Invoke($null, @($op))
  $task.Wait() | Out-Null
  $task.Result
}

$folderItem = Wait-Op ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync((Resolve-Path $Folder).Path)) ([Windows.Storage.StorageFolder])
$transcoder = New-Object Windows.Media.Transcoding.MediaTranscoder
foreach ($wav in Get-ChildItem -Path $Folder -Filter *.wav) {
  $name = [IO.Path]::GetFileNameWithoutExtension($wav.Name)
  $source = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($wav.FullName)) ([Windows.Storage.StorageFile])
  $target = Wait-Op ($folderItem.CreateFileAsync("$name.mp3", [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
  $props = Wait-Op ([Windows.Media.MediaProperties.MediaEncodingProfile]::CreateFromFileAsync($source)) ([Windows.Media.MediaProperties.MediaEncodingProfile])
  $profile = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateMp3([Windows.Media.MediaProperties.AudioEncodingQuality]::High)
  $profile.Audio.ChannelCount = $props.Audio.ChannelCount
  $profile.Audio.SampleRate = $props.Audio.SampleRate
  $profile.Audio.Bitrate = [uint32]($Kbps * 1000)
  $prepared = Wait-Op ($transcoder.PrepareFileTranscodeAsync($source, $target, $profile)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
  if (-not $prepared.CanTranscode) { throw "Can't convert $($wav.Name): $($prepared.FailureReason)" }
  $task = $asTaskAction.MakeGenericMethod([double]).Invoke($null, @($prepared.TranscodeAsync()))
  $task.Wait() | Out-Null
  Write-Output "$name.mp3  $((Get-Item (Join-Path $Folder "$name.mp3")).Length) bytes"
}
