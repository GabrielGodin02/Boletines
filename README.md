# Boletines escolares

App web para celular y computador. Cada colegio configura su institución (nombre, datos, logo y color), guarda sus grupos y estudiantes, define las competencias por periodo, ingresa notas y genera boletines con plantillas.

## Usarla en el celular

1. Sube la carpeta `build/` a cualquier hosting estático (Netlify Drop, Vercel, GitHub Pages, Firebase Hosting).
2. Abre el enlace en el teléfono.
   - Android (Chrome): menú ⋮ → **Instalar app**.
   - iPhone (Safari): Compartir → **Agregar a pantalla de inicio**.
3. Después de la primera visita funciona sin internet.

## Desarrollo

```bash
npm install
npm start        # modo desarrollo
npm run build    # genera build/
```

## Cómo funciona

- **Modo local** (sin variables de entorno): los datos se guardan en el navegador del dispositivo, sin cuentas.
- **Modo nube** (con `REACT_APP_SUPABASE_URL` y `REACT_APP_SUPABASE_ANON_KEY`): inicio de sesión, varios colegios, roles de administrador y docente, equipo por invitación. Ver `supabase/SETUP.md`.
- `src/lib/templates.js` tiene las plantillas incluidas y la lista de marcadores (`{{estudiante}}`, `{{tabla_notas}}`…).
  Para agregar una plantilla incluida, añade un objeto a `BUILTIN_TEMPLATES`.
- Las plantillas propias se suben como `.html` desde Boletines → Cambiar / editar → Subir plantilla.
- `src/lib/scale.js` define las escalas (1.0–5.0, 0–10, 0–100) y los desempeños Superior / Alto / Básico / Bajo.
