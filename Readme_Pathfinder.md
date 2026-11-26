# Pathfinder — Visualizador A*/Dijkstra con Rust + WebAssembly

Visualizador de pathfinding en **React + TypeScript + Tailwind + Canvas**: el
cómputo (A* y Dijkstra sobre grid) corre en **Rust compilado a WebAssembly** en
el navegador; la animación a 60 fps va por `requestAnimationFrame`.

**Demo en vivo:** https://www.ingeabogado.com/dev/proyectos/pathfinder

## Qué problema resuelve (valor de mercado)

- Rutas, layouts y logística se entienden viendo: esta demo muestra cómo un
  algoritmo recorre opciones y elige el camino óptimo, en vivo y a 60 fps.
- El cómputo pesado en WASM corre a velocidad nativa sin servidor: cero costos
  de cómputo y respuesta instantánea aunque el grid crezca.
- Sirve como plantilla: cambia el núcleo Rust y tienes cualquier visualizador
  de algoritmos (ordenamiento, grafos, simulaciones) con la misma carcasa.

## Lo que hace

- Grid 42×26 interactivo: dibuja muros arrastrando (mouse o táctil), mueve
  inicio/fin, genera laberintos aleatorios.
- A* y Dijkstra reales en Rust (frontera mínima: el grid entra, sale JSON con
  orden de visita + camino + costo).
- Animación por fases (exploración → camino) a 60 fps, 3 velocidades,
  pausa/continúa, stats (nodos, pasos, ms de cómputo Rust, fps en vivo).
- Responsive móvil→escritorio, targets táctiles ≥44px, canvas con `role="img"`.

## Lo que demuestra (empleadores y clientes)

| Señal que buscan | Dónde verla |
|---|---|
| Rust + frontend en un solo entregable | Solvers en Rust con tests, expuestos vía wasm-bindgen (`rust/src/lib.rs`) |
| Frontera WASM deliberada, no accidental | Cómputo pesado en Rust, presentación en JS; JSON mínimo sin deps extra; `.wasm` instanciado directo (sin glue JS ni `import()` dinámico, que los bundlers rompen) |
| Piensa en producción, no en juguetes | Estados de carga/error/reintento, pausa, `pkg/` reproducible con un comando |
| Tests donde importan | `cargo test` con laberinto conocido y casos borde (sin camino, entradas inválidas) |
| TypeScript estricto | `strict` + `noUnusedLocals`, resultado tipado de extremo a extremo |
| Accesibilidad y responsive reales | Herramientas etiquetadas, `role="img"`, 44px táctiles |

## Cómo correrlo

```bash
bun install
bun run dev      # desarrollo en http://localhost:5173 (usa pkg/ ya compilado)
bun run build    # revisa tipos (tsc) y genera dist/
bun run preview  # sirve dist/ local
```

Con npm: `npm install`, `npm run dev`, `npm run build`.

## Cómo recompilar el WASM

Requiere Rust estable + target `wasm32-unknown-unknown` + wasm-pack:

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack   # o el instalador oficial
bun run wasm              # → public/pkg/ (release; commiteado a propósito)
cargo test --manifest-path rust/Cargo.toml
```

`public/pkg/` se commitea a propósito (demo autocontenida: corre sin toolchain).
Toolchain verificado: rustc/cargo 1.100.0, wasm-pack 0.15.1.

## Estructura

```text
Pathfinder/
├── index.html            # entrada Vite
├── rust/                 # núcleo Rust (crate pathfinder)
│   ├── Cargo.toml
│   └── src/lib.rs        # Dijkstra + A* + tests
├── public/pkg/             # salida wasm-pack (commiteada): .js + .wasm + .d.ts
├── src/
│   ├── main.tsx          # bootstrap React
│   ├── App.tsx           # layout de la demo
│   ├── index.css         # tokens (Tailwind v4) + glass
│   └── pathfinder/
│       └── Pathfinder.tsx # vista: grid canvas + controles + loader WASM
├── Readme_Pathfinder.md
└── package.json
```

## Autor y licencia

Desarrollado por José Andrés Dávila L. 2026. Licencia libre con atribución al autor
(registro Creative Commons en trámite).
