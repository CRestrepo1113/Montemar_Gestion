# ==============================================================================
# SDLC Safety Guard — Hook PreToolUse para run_command en Antigravity
# ==============================================================================
# Lee el payload JSON enviado por Antigravity en stdin y exige confirmación
# explícita ("force_ask") antes de ejecutar comandos destructivos o despliegues
# directos a producción. Para comandos normales responde "allow".

$ErrorActionPreference = "Stop"

function Emit-Decision {
    param(
        [Parameter(Mandatory = $true)][string]$Decision,
        [string]$Reason = ""
    )
    $obj = [ordered]@{ decision = $Decision }
    if ($Reason) {
        $obj["reason"] = $Reason
    }
    Write-Output ($obj | ConvertTo-Json -Compress)
    exit 0
}

try {
    $rawInput = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($rawInput)) {
        Emit-Decision -Decision "allow"
    }

    $payload = $rawInput | ConvertFrom-Json
    $cmd = ""
    if ($payload.toolCall -and $payload.toolCall.args) {
        if ($payload.toolCall.args.PSObject.Properties.Name -contains "CommandLine") {
            $cmd = [string]$payload.toolCall.args.CommandLine
        } elseif ($payload.toolCall.args.PSObject.Properties.Name -contains "commandLine") {
            $cmd = [string]$payload.toolCall.args.commandLine
        }
    }

    if ([string]::IsNullOrWhiteSpace($cmd)) {
        Emit-Decision -Decision "allow"
    }

    # Reglas de alto riesgo que SIEMPRE requieren confirmación humana explícita
    $rules = @(
        @{
            Pattern = '(?i)\bfirebase\s+deploy\b'
            Reason  = 'Despliegue de Firebase detectado. Confirma que apuntas al proyecto correcto (Staging/Prod) y que las pruebas pasaron.'
        },
        @{
            Pattern = '(?i)\bgcloud\s+run\s+deploy\b|\bvercel\b[^\r\n]*--prod\b|\bterraform\s+apply\b'
            Reason  = 'Despliegue o cambio directo de infraestructura cloud detectado. Requiere confirmación humana explícita.'
        },
        @{
            Pattern = '(?i)\bgit\s+push\b[^\r\n]*(--force|-f\b)'
            Reason  = 'git push --force detectado. Puede sobrescribir historial remoto.'
        },
        @{
            Pattern = '(?i)\bgit\s+push\b[^\r\n]*\b(origin|upstream)\s+(main|master)\b'
            Reason  = 'Push directo a rama protegida (main/master) detectado. Usa Pull Request desde feature/* o confirma explícitamente.'
        },
        @{
            Pattern = '(?i)\bgit\s+reset\s+--hard\b|\bgit\s+clean\s+-[a-z]*f'
            Reason  = 'Operación destructiva de Git (reset --hard / clean -f) detectada. Puede eliminar trabajo no guardado.'
        },
        @{
            Pattern = '(?i)\bDROP\s+(TABLE|DATABASE|SCHEMA)\b|\bTRUNCATE\s+TABLE\b|\bprisma\s+migrate\s+reset\b|\bfirebase\s+firestore:delete\b'
            Reason  = 'Operación destructiva de base de datos detectada. Verifica entorno y respaldo antes de continuar.'
        }
    )

    foreach ($rule in $rules) {
        if ($cmd -match $rule.Pattern) {
            Emit-Decision -Decision "force_ask" -Reason "[SDLC Safety Guard] $($rule.Reason)"
        }
    }

    # Borrado recursivo forzado (permitido solo si apunta exclusivamente a directorios de build/caché)
    if ($cmd -match '(?i)(\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|\bRemove-Item\b[^\r\n]*-Recurse)') {
        $safeDirs = '(?i)\b(dist|build|out|\.next|node_modules|__pycache__|\.pytest_cache|\.ruff_cache|coverage)\b'
        if ($cmd -notmatch $safeDirs) {
            Emit-Decision -Decision "force_ask" -Reason "[SDLC Safety Guard] Borrado recursivo fuera de directorios estándar de compilación/caché. Confirma antes de ejecutar."
        }
    }

    Emit-Decision -Decision "allow"
} catch {
    Emit-Decision -Decision "ask" -Reason "[SDLC Safety Guard] No se pudo analizar el comando automáticamente ($($_.Exception.Message)). Confirma manualmente."
}
