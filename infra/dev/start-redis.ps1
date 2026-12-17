# Arranca Garnet (servidor compatible con Redis, de Microsoft) para desarrollo local en Windows.
# Instalación única:  dotnet tool install garnet-server --tool-path .tools/garnet
# Solo escucha en 127.0.0.1. En producción se usa Redis gestionado.
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
& "$root\.tools\garnet\garnet-server.exe" --bind 127.0.0.1 --port 6379 --memory 256m --lua
