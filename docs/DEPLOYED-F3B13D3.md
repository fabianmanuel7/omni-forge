# OmniForge — parches para el servidor real (`mundoconfirmacion`)

Estos son los cambios aplicados sobre `OmniForge-prueba-local.zip` para que el cliente
pasivo entre y **se mantenga** en `mundoconfirmacion.play.hosting` (Forged Through Time,
Forge 1.20.1-47.4.10, `online-mode=true`).

No es un fork completo: solo van los archivos modificados, los nuevos y los diffs contra el
ZIP original (`diffs/`). `package.json` y `package-lock.json` **no cambiaron**; solo se
ejecutó `npm ci --ignore-scripts`.

## Archivos

| Archivo | Tipo | Cambio |
|---|---|---|
| `client/session.js` | modificado | Opción `guestAuth`: auth offline fuera de loopback (solo con nombre válido + host), `auth: 'offline'`, mantiene handlers del pack y `expectPlayer`. `join_game` reporta `gameMode`. |
| `client/addons/pack-architectury-network.js` | modificado | Opción `opaque: [prefijos]` para consumir ids clientbound declarados (reporta bytes + sha256, sin responder). Todo lo no declarado sigue fallando cerrado. |
| `tools/probe-exact-pack.js` | modificado | Pasa `opaque: ['fossil:cap_channel/']`. |
| `client/addons/create-startup-extra.js` | modificado | `railways:s2c` id 12 = **UUID + booleano** (dev cape, Steam 'n' Rails 1.7.3). El error de id desconocido incluye el hex del payload. |
| `tools/probe-live-guest.js` | nuevo | Sonda contra host/puerto reales con el perfil exacto del pack y `guestAuth`. |
| `runner.js` | nuevo | Supervisor: ping (exige 763), sesiones de 15 min, reconexión 15 s / 30 s si está caído. |
| `omni-forge.service` | nuevo | Unit systemd separada de `uptime-bot`. |

## Requisito de ejecución

```bash
OMNI_BLOCK_STATE_ATLAS=/opt/omni-forge/evidence/fixtures/block-state-runs.json
```

Sin esa variable no se registran 5 canales (`create`, `creativecore`, `immersive_weathering`,
`lootr`, `moonlight`) y el preflight falla. Con ella: **37/37 canales obligatorios**.

## Hallazgos contra el servidor real

1. El pack en vivo declara **161 mods / 67 canales** (el fixture local: 168/69). El hash del
   inventario no coincide, pero los 37 canales obligatorios sí.
2. `fossil:cap_channel/<hash>` (13 bytes) no existe en la copia local; se consume como opaco.
3. `railways:s2c` id 12 no es `CameraMovePacket` en 1.7.3. Payloads reales:

   ```
   0c | 1b48343f-729f-43f1-b65f-cbeb4573be28 | 01
   0c | 6abbb238-0f48-4316-9eff-d5f236619d3b | 01
   ```

   Es `ConfigureDevCapeS2CPacket` (UUID + bool) y se dispara cuando entra un jugador. Era la
   causa de las desconexiones.

## Despliegue

```
/opt/omni-forge/            código + node_modules (npm ci)
/etc/systemd/system/omni-forge.service
```

La unit usa `MemoryHigh=280M`, `MemoryMax=350M`, `OOMScoreAdjust=500`, `Nice=5` y
`Restart=always`; no toca `uptime-bot.service` (Navidad).

Paridad con Navidad: `mode always`, viewDistance 2, sin anti-AFK, reconexión 15 s, ping de
espera 30 s, sin comandos al spawn.

## Comprobación

```bash
sudo journalctl -u omni-forge -f
systemctl show omni-forge -p ActiveState -p MemoryCurrent -p NRestarts
```

Sesiones verificadas contra el servidor real: `join_game` con `gameMode=3` (espectador),
`spawned`, keepalives, 60 s continuos y ~185–190 MB de RSS por sesión.

## Pendiente

- Confirmar con jugadores reales entrando de forma sostenida.
- Si aparece otro id no implementado, el log ya trae `payload=<hex>`; se añade el
  decodificador correspondiente.
- El pack en vivo difiere del fixture local; conviene regenerar el fixture si se actualiza.
