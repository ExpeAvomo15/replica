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
- `src/ensayo`: `voces.ts` (voces del dispositivo y reparto), `turnos.ts` (qué dice cada
  cual), `motor.ts` (lleva la escena), `turno.ts` (decide cuándo he terminado de hablar),
  `micro.ts` (mide el volumen) y `locutor.ts` (habla). Todo con tests salvo `micro.ts`.
- `supabase/functions/analizar-separata` (Claude) es la única función. `index.ts` solo
  conecta piezas; la lógica está en módulos sin Deno, con tests.
- `pruebas/`: escenas inventadas, creación de PDF al vuelo y prueba real del análisis.
- `src/estilos.css`: un solo color de acento.

### REGLA CLAVE: qué dice la app en voz alta

`lineasQueDiceLaApp()` en `src/lib/replicas.ts` es la ÚNICA función que lo decide.
Pasan por ella el ensayo y "Escuchar". Solo diálogos de otros personajes: nunca
acotaciones, ni mis frases (tampoco las que digo a la vez que otros), ni frases sin
personaje asignado. Sin personaje elegido no dice nada. De cada línea se lee `texto`;
`acotacion`, `ritmo` y `pausa` nunca se pronuncian.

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

### Voces (las del navegador)

- Web Speech API (`speechSynthesis`): gratis y sin servidor propio. Cada dispositivo tiene
  las suyas, y pueden llegar tarde (`voiceschanged`) o por partes.
- Solo español. Orden: el acento que indique la separata o, si no, `es-ES`; luego naturales.
- La API no dice el sexo: sale de las listas de nombres de `voces.ts`. Si un nombre no está,
  queda "sin identificar". Nunca se adivina.
- Una voz distinta por personaje. Si no llegan, se repite con otro tono. Si no hay ninguna
  de ese sexo, se avisa.
- Voz y velocidad elegidas: en `localStorage` (`replica:voces`), por dispositivo.
- `localService` distingue "en el dispositivo" de "en línea" (el texto va a Microsoft o Google).
- Claude da a cada diálogo `ritmo` (lento, normal, rapido) y `pausa` (ninguna, corta, larga).
  `turnos.ts` los convierte en velocidad y silencio.
- Si una frase es de varios a la vez, la dice el primero: el navegador no mezcla voces.
- Fallos cubiertos en `locutor.ts`: textos largos que se cortan (trozos de 120 letras),
  aviso de fin que no llega (mira `speaking`, el avance por palabras y un tiempo máximo) y
  frases que se pierden (un reintento). Si no puede sonar, el ensayo se pausa y avisa.

### Ensayo

- Safari exige activar voz y micro dentro del toque en "Empezar". Por eso
  `locutor.desbloquear()` y `Micro.abrir()` van antes de cualquier `await`.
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
- **Borrar**: primero el PDF, después la ficha. Storage no da error cuando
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
npx supabase secrets list          # solo nombres; nunca mostrar valores
```

Orden al publicar: migración, función y, al final, push a `main`.

## Seguridad

- El repo es público. Nunca subir separatas, PDF, `.env` ni claves secretas.
- En el front solo van la URL de Supabase y la clave pública (`sb_publishable_...`).
  La compilación falla con cualquier otra clave.
- Claves secretas de Supabase y Anthropic (`ANTHROPIC_API_KEY`): solo en los secretos de
  la Edge Function.
- Bucket privado `separatas`: `{user_id}/{separata_id}/original.pdf`.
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
