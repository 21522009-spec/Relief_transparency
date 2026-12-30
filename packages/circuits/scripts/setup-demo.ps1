$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$circuitRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$repoRoot = (Resolve-Path (Join-Path $circuitRoot '..\..')).Path
$out = Join-Path $circuitRoot 'build\phase5'
New-Item -ItemType Directory -Force -Path $out | Out-Null

function Invoke-Step([string] $label, [string[]] $arguments) {
    $started = Get-Date
    Write-Host $label
    & pnpm exec snarkjs @arguments
    if ($LASTEXITCODE -ne 0) { throw "$label failed with exit code $LASTEXITCODE" }
    Write-Host ("{0}: {1:N2}s" -f $label, ((Get-Date) - $started).TotalSeconds)
}

Push-Location $circuitRoot
try {
    & pnpm compile
    if ($LASTEXITCODE -ne 0) { throw 'Circom compile failed' }
    & pnpm input:synthetic
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic input generation failed' }

    # Demo-only fresh entropy stays in process memory and is never printed or written.
    $tauEntropy = & node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
    $zkeyEntropy = & node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
    Invoke-Step 'Powers of Tau new (power 14)' @('powersoftau','new','bn128','14',"$out/pot14_0000.ptau")
    Invoke-Step 'Powers of Tau demo contribution' @('powersoftau','contribute',"$out/pot14_0000.ptau","$out/pot14_0001.ptau",'-n=synthetic-demo',"-e=$tauEntropy")
    Invoke-Step 'Powers of Tau phase 2 preparation' @('powersoftau','prepare','phase2',"$out/pot14_0001.ptau","$out/pot14_final.ptau")
    Invoke-Step 'Groth16 setup' @('groth16','setup','build/relief_allocation.r1cs',"$out/pot14_final.ptau","$out/relief_0000.zkey")
    Invoke-Step 'Groth16 demo contribution' @('zkey','contribute',"$out/relief_0000.zkey","$out/relief_final.zkey",'-n=synthetic-demo',"-e=$zkeyEntropy")
    $tauEntropy = $null
    $zkeyEntropy = $null
    Invoke-Step 'Export verification key' @('zkey','export','verificationkey',"$out/relief_final.zkey",'verification_key.json')
    Invoke-Step 'Export generated Solidity verifier' @('zkey','export','solidityverifier',"$out/relief_final.zkey",'../contracts/contracts/GeneratedReliefVerifier.sol')
    Invoke-Step 'Calculate synthetic witness' @('wtns','calculate','build/relief_allocation_js/relief_allocation.wasm',"$out/input.json","$out/witness.wtns")
    Invoke-Step 'Check synthetic witness' @('wtns','check','build/relief_allocation.r1cs',"$out/witness.wtns")
    Invoke-Step 'Generate synthetic proof' @('groth16','prove',"$out/relief_final.zkey","$out/witness.wtns",'test-vectors/proof.synthetic.json',"$out/public.json")
    Copy-Item -LiteralPath "$out/public.json" -Destination 'test-vectors/public.synthetic.json' -Force
    Invoke-Step 'Verify synthetic proof' @('groth16','verify','verification_key.json',"$out/public.json",'test-vectors/proof.synthetic.json')
    & node scripts/check-public-and-manifest.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Public signal/manifest validation failed' }
} finally {
    Pop-Location
}
