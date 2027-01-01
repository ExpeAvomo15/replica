# Réplica

Web personal para ensayar castings: se sube una separata, la app detecta los
personajes, el usuario elige el suyo y la app da la réplica del resto con voz.
Interfaz en español, pensada primero para móvil.

- Web: https://expeavomo15.github.io/replica/
- Repo: público (`ExpeAvomo15/replica`)

## Qué es

Una sola página. Después del login: subir PDF o pegar texto → "Preparar escena" →
"¿Quién eres tú?" → voces → ensayo. Se guarda solo la escena actual. La app está
terminada: no añadir pantallas, títulos, listas ni carpetas.

## Arquitectura

- Vite + React + TypeScript estricto. Sin servidor propio ni rutas.
- GitHub Pages con base `/replica/`.
- Supabase: Auth (email y contraseña, sin registro), Postgres, Storage y Edge Functions.
- `src/datos`: todo el acceso a Supabase. Las pantallas no lo llaman directamente, salvo Auth.
- `src/ensayo`: `motor.ts` lleva la escena, `turno.ts` decide cuándo he terminado de
  hablar, `micro.ts` mide el volumen, `locutor.ts` reproduce. Motor y turno van con tests.
- `supabase/functions/_compartido`: lo que usan a la vez la web y las funciones (regla
  clave, texto y clave de cada audio, control de acceso).
- `supabase/functions/analizar-separata` (Claude) y `supabase/functions/voces`
  (ElevenLabs). `index.ts` solo conecta piezas; la lógica está en módulos sin Deno, con tests.
- `pruebas/`: escenas inventadas, creación de PDF al vuelo y prueba real del análisis.
- `src/estilos.css`: un solo color de acento.

### REGLA CLAVE: qué dice la app en voz alta

`lineasQueDiceLaApp()` en `supabase/functions/_compartido/replicas.ts` es la ÚNICA función
que lo decide. Pasan por ella la web (qué suena) y la función `voces` (qué se genera). Solo diálogos de otros personajes: nunca
acotaciones, ni mis frases (tampoco las que digo a la vez que otros), ni frases sin
personaje asignado. Sin personaje elegido no dice nada. De cada línea se lee `texto`;
`acotacion` y `direccion` nunca se pronuncian.

### Análisis con Claude

1. La función exige sesión y que el usuario sea `USUARIO_PERMITIDO_ID`, antes de nada más.
2. `reservar_analisis()` marca la separata en un solo UPDATE: dos toques no pagan dos veces.
3. Responde 202 y sigue con `EdgeRuntime.waitUntil`. La app consulta cada 3 segundos.
4. Claude (`claude-sonnet-5-6`, esfuerzo bajo, salida estructurada) recibe la separata como
   documento, aparte de las instrucciones. `validar.ts` vuelve a comprobarlo todo.
5. En texto pegado, cada diálogo tiene que estar en el original, y se guarda copiado de
   él (`literal.ts`). En PDF no hay texto con el que comparar.
6. `guardar_analisis()` guarda todo o nada. Si falla, se conserva lo anterior.

- **Dos intentos como máximo.** El proceso gratuito vive 150 s desde que arranca. Si el
  segundo no cabe, queda `analisis_reintentar` y la app lo relanza en otra llamada.
- **Atascos:** `liberar_analisis_atascados()` da por fallido lo que lleve más de 3 minutos.
- **Gasto:** tabla `analisis`, una fila por intento, con tokens y coste. Nunca texto.
  Se conserva al borrar la separata. Si se corta por tiempo, los tokens de salida salen a 0.
- Una acotación a mitad de réplica la divide en dos líneas del mismo personaje.
  `(V.O.)` es acotación de la frase; `(CONT.)` se descarta.
- La función usa la sesión del usuario y RLS, nunca `service_role`.

### Voces (ElevenLabs)

- Modelo `eleven_v4`: el más expresivo por API en enero de 2027. Un audio por frase y personaje.
- Claude añade a cada diálogo una `direccion` (1 a 3 etiquetas en inglés). Se envía entre
  corchetes, que es como v4 recibe indicaciones. Los corchetes del texto se quitan.
- Voces de la biblioteca de ElevenLabs: por API exigen **plan de pago**. Se ordenan por
  país (España por defecto), edad y uso (conversación antes que locución). La elegida se
  guarda en `personajes.voz_id`: no cambia sola.
- Cada audio tiene una clave = huella de modelo + voz + texto enviado. Solo se genera si no
  existe esa clave. `reservar_audio()` lo bloquea antes de gastar.
- Límite: 10.000 caracteres por escena, contando lo regenerado (`LIMITE_CARACTERES`).
- Tabla `audios`: audios y caracteres gastados. Nunca texto. Sobrevive a la separata.
- La velocidad (0,7 a 1,3) se aplica al reproducir: no regenera.

### Ensayo

- Safari exige activar audio y micro dentro del toque en "Empezar". Por eso
  `locutor.desbloquear()` y `Micro.abrir()` van antes de cualquier `await`, y se reutilizan
  siempre los mismos `<audio>`.
- El micro se desactiva mientras suena la réplica. Solo se mide el volumen: nada se graba
  ni se envía.
- Da paso cuando se ha oído voz suficiente para la longitud de la frase y hay silencio. Si
  se ha oído poco, espera hasta 5 s más: será una pausa dramática.
- Una frase sin personaje asignado se trata como mía: espera.
- En segundo plano el ensayo se pausa.

### Decisiones que no se ven a simple vista

- **Guardar** (`guardarSeparata`): el `id` nace en el formulario y se mantiene
  entre reintentos. Primero el archivo y luego la ficha, con upsert. Si algo
  falla se retira el archivo. Si no hay red para retirarlo, la ruta queda
  apuntada en `localStorage` (`pendientes.ts`) y se limpia al abrir la lista.
- **Borrar**: primero audios y PDF, después la ficha. Storage no da error cuando
  no borra nada, por eso se comprueba.
- `titulo`, `proyecto` y `fecha_limite` siguen en la tabla, pero la app no los enseña.
- **Permisos explícitos** en la migración: Supabase ya no expone las tablas
  nuevas automáticamente. Toda tabla nueva necesita `grant` y RLS.

## Base de datos

Migraciones en `supabase/migrations`. Una migración ya aplicada no se edita: se crea otra.

La `20270101120000_separatas.sql` se ejecutó a mano en el SQL Editor y después se marcó
como aplicada con la CLI. En la CLI 3, `migration` y `db push` actúan **en local** si no
llevan `--remote`:

```sh
npx supabase login                 # lo hace el usuario, en su terminal
npx supabase link --project-ref <ref>
npx supabase migration repair 20270101120000 --status applied --remote   # ya hecho, una vez
npx supabase migration list --remote
npx supabase db push --remote --dry-run
npx supabase db push --remote
npx supabase functions deploy analizar-separata --use-api
npx supabase functions deploy voces --use-api
npx supabase secrets list          # solo nombres; nunca mostrar valores
```

Orden al publicar: migración, función y, al final, push a `main`.

## Seguridad

- El repo es público. Nunca subir separatas, PDF, `.env` ni claves secretas.
- En el front solo van la URL de Supabase y la clave pública (`sb_publishable_...`).
  La compilación falla con cualquier otra clave.
- Claves secretas de Supabase, Anthropic (`ANTHROPIC_API_KEY`) y ElevenLabs
  (`ELEVENLABS_API_KEY`): solo en los secretos de las Edge Functions.
- Buckets privados: `separatas` (`{user_id}/{separata_id}/original.pdf`) y `audios`
  (`{user_id}/{separata_id}/*.mp3`).
- Secreto `USUARIO_PERMITIDO_ID` (ya creado en Supabase): el único usuario que podrá
  usar las Edge Functions. La función verifica primero la sesión y después compara
  el usuario con ese valor. El valor nunca se escribe en el repo.
- El rechazo a otro usuario con sesión (403) **solo está probado en simulación**, en
  `tests/analizar.test.ts`. En Supabase real solo se ha comprobado el 401 sin sesión.
  No quitar la comprobación de `USUARIO_PERMITIDO_ID` de la función.
- El registro de usuarios nuevos está desactivado en Supabase y **debe seguir cerrado**:
  es la otra barrera que impide que alguien gaste el saldo.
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
npm run probar:real          # GASTA SALDO (tope 2 $): escenas inventadas contra Supabase y Claude reales
```

Node 22.22 o superior. Al hacer push a `main`, `.github/workflows/deploy.yml`
comprueba tipos, pasa los tests, compila y publica. Lee `VITE_SUPABASE_URL` y
`VITE_SUPABASE_PUBLISHABLE_KEY` de las variables del repositorio (no de secretos:
son datos públicos).
