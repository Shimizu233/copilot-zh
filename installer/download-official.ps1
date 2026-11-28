param(
  [Parameter(Mandatory = $true)][string]$Url,
  [Parameter(Mandatory = $true)][string]$OutFile
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$env:PSModulePath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
$logPath = Join-Path $env:TEMP 'copilot-zh-download.log'

function Test-OfficialSignature {
  if (-not (Test-Path -LiteralPath $OutFile)) { return $false }
  try {
    $sig = Get-AuthenticodeSignature -LiteralPath $OutFile
    if ($sig.Status -eq 'Valid' -and $sig.SignerCertificate.Subject -match 'GitHub, Inc\.') {
      return $true
    }
  } catch {}

  try {
    $cert = [System.Security.Cryptography.X509Certificates.X509Certificate]::CreateFromSignedFile($OutFile)
    if ($cert.Subject -notmatch 'GitHub, Inc\.') { return $false }
    $chain = New-Object System.Security.Cryptography.X509Certificates.X509Chain
    $chain.ChainPolicy.VerificationFlags = [System.Security.Cryptography.X509Certificates.X509VerificationFlags]::IgnoreNotTimeValid
    $chain.ChainPolicy.RevocationMode = [System.Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck
    return $chain.Build($cert)
  } catch {
    return $false
  }
}

if ($env:COPILOT_ZH_SKIP_DOWNLOAD -eq '1' -and (Test-OfficialSignature)) {
  "skip-download ok" | Set-Content -LiteralPath $logPath -Encoding UTF8
  exit 0
}

$candidates = @($Url)
if ($Url -match '^https://github\.com/') {
  $candidates += 'https://gh-proxy.org/' + $Url
  $candidates += 'https://ghproxy.xyz/' + $Url
}
$candidates = $candidates | Select-Object -Unique

try {
  "download start" | Set-Content -LiteralPath $logPath -Encoding UTF8
  $candidates | ForEach-Object { "candidate $_" | Add-Content -LiteralPath $logPath -Encoding UTF8 }
  $tempFile = $OutFile + '.part'
  $curl = Join-Path $env:SystemRoot 'System32\curl.exe'

  foreach ($candidate in $candidates) {
    Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $exitCode = 1
    if (Test-Path -LiteralPath $curl) {
      & $curl -sS -4 -L --fail --connect-timeout 5 --max-time 900 --speed-limit 3145728 --speed-time 10 -A 'copilot-zh-installer' -o $tempFile $candidate
      $exitCode = $LASTEXITCODE
    } else {
      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
      try {
        Invoke-WebRequest -Uri $candidate -OutFile $tempFile -UseBasicParsing -Headers @{ 'User-Agent' = 'copilot-zh-installer' }
        $exitCode = 0
      } catch {
        $exitCode = 1
      }
    }
    $sw.Stop()

    $size = 0
    if (Test-Path -LiteralPath $tempFile) { $size = (Get-Item -LiteralPath $tempFile).Length }
    $mbps = 0
    if ($sw.Elapsed.TotalSeconds -gt 0) { $mbps = ($size / 1MB) / $sw.Elapsed.TotalSeconds }
    "try=$candidate exit=$exitCode sec=$([math]::Round($sw.Elapsed.TotalSeconds,1)) mb=$([math]::Round($size/1MB,2)) mbps=$([math]::Round($mbps,2))" |
      Add-Content -LiteralPath $logPath -Encoding UTF8

    if ($exitCode -ne 0 -or $size -lt 100MB -or $mbps -lt 3) {
      Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
      continue
    }

    Move-Item -LiteralPath $tempFile -Destination $OutFile -Force
    if (Test-OfficialSignature) {
      "download ok via $candidate" | Add-Content -LiteralPath $logPath -Encoding UTF8
      exit 0
    }

    "signature failed via $candidate" | Add-Content -LiteralPath $logPath -Encoding UTF8
    Remove-Item -LiteralPath $OutFile -Force -ErrorAction SilentlyContinue
  }

  "all candidates failed" | Add-Content -LiteralPath $logPath -Encoding UTF8
  exit 1
} catch {
  "ERROR: $($_.Exception.Message)" | Add-Content -LiteralPath $logPath -Encoding UTF8
  exit 1
}