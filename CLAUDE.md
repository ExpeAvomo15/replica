# Réplica

Web personal para ensayar castings: se sube una separata, la app detecta los
personajes, el usuario elige el suyo y la app da la réplica del resto con voz.
Interfaz en español, pensada primero para móvil.

- Web: https://expeavomo15.github.io/replica/
- Repo: público (`ExpeAvomo15/replica`)

## Bloques

| Bloque | Qué incluye | Estado |
| --- | --- | --- |
| 1. Cimientos | Login, separatas, Storage, RLS, publicación | Terminado (enero de 2027) |
| 2. Lectura con Claude | Detectar personajes y escenas (Edge Function) | Pendiente |
| 3. Voces | Réplica con voz natural (ElevenLabs, Edge Function) | Pendiente |
| 4. Ensayo con micro | Escuchar al actor y darle el pie | Pendiente |
| 5. Self-tape | Grabación | Pendiente |

No adelantar trabajo de un bloque futuro ni dejar botones que no funcionen.

## Arquitectura

- Vite + React + TypeScript estricto. Sin servidor propio.
- GitHub Pages con base `/replica/` y `HashRouter` (recargar no da 404).
- Supabase: Auth (email y contraseña, sin registro), Postgres y Storage.
- `src/lib`: cliente, fechas, validación, errores y URL firmada.
- `src/datos`: todo el acceso a Supabase. Las pantallas no lo llaman directamente, salvo Auth.
- `src/pantallas` y `src/componentes`: interfaz. `src/estilos.css`: un solo color de acento.

### Decisiones que no se ven a simple vista

- **Guardar** (`guardarSeparata`): el `id` nace en el formulario y se mantiene
  entre reintentos. Primero el archivo y luego la ficha, con upsert. Si algo
  falla se retira el archivo. Si no hay red para retirarlo, la ruta queda
  apuntada en `localStorage` (`pendientes.ts`) y se limpia al abrir la lista.
- **Borrar**: primero el archivo, después la ficha. Storage no da error cuando
  no borra nada, por eso se comprueba.
- **Abrir el PDF** (`usarUrlPdf`): Safari en iPhone bloquea pestañas abiertas tras
  una espera. La URL firmada se prepara antes del toque. Si falta o ha caducado,
  la pestaña se abre en el propio toque y se dirige después.
- **Orden de la lista**: de hoy en adelante, sin fecha, vencidas. Con fecha local, no UTC.
- **Permisos explícitos** en la migración: Supabase ya no expone las tablas
  nuevas automáticamente. Toda tabla nueva necesita `grant` y RLS. `service_role`
  no tiene `grant` sobre `separatas`: si el bloque 2 lo necesita, va en otra migración.

## Base de datos

Migraciones en `supabase/migrations`. Una migración ya aplicada no se edita: se crea otra.

**IMPORTANTE, antes del primer `supabase db push` (bloque 2):** la migración
`20270101120000_separatas.sql` se pega a mano en el SQL Editor, así que no consta
en el historial de Supabase. Al conectar la CLI hay que marcarla como aplicada
para que no intente ejecutarla otra vez:

```sh
supabase link --project-ref <ref>
supabase migration repair 20270101120000 --status applied
supabase migration list        # debe salir en local y en remoto
supabase db push --dry-run     # no debe incluirla
```

## Seguridad

- El repo es público. Nunca subir separatas, PDF, `.env` ni claves secretas.
- En el front solo van la URL de Supabase y la clave pública (`sb_publishable_...`).
  La compilación falla con cualquier otra clave.
- Claves secretas de Supabase, Anthropic y ElevenLabs: solo en los secretos de las Edge Functions.
- Bucket `separatas` privado, rutas `{user_id}/{separata_id}/original.pdf`.
- Secreto `USUARIO_PERMITIDO_ID` (ya creado en Supabase): el único usuario que podrá
  usar las Edge Functions. La función verifica primero la sesión y después compara
  el usuario con ese valor. El valor nunca se escribe en el repo.
- El registro de usuarios nuevos está desactivado en Supabase y debe seguir así.
- RLS en toda tabla y política en todo bucket: cada usuario accede solo a lo suyo.
- Pruebas siempre con escenas inventadas (`tests/escena.ts`).
- Revisar la lista de archivos antes de cada push.

## Comandos

```sh
npm install
cp .env.example .env.local   # y rellenar
npm run dev                  # desarrollo
npm run tipos                # TypeScript
npm test                     # tests, incluida la migración con RLS en PGlite
npm run comprobar            # tipos + tests
npm run build                # necesita las dos variables
```

Node 22.22 o superior. Al hacer push a `main`, `.github/workflows/deploy.yml`
comprueba tipos, pasa los tests, compila y publica. Lee `VITE_SUPABASE_URL` y
`VITE_SUPABASE_PUBLISHABLE_KEY` de las variables del repositorio (no de secretos:
son datos públicos).
