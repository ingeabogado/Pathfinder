// Pathfinder: visualizador A*/Dijkstra. Cómputo en Rust+WASM, animación 60 fps en canvas.
import { useCallback, useEffect, useRef, useState } from "react"

const COLS = 42
const ROWS = 26
const CELL = 24
const W = COLS * CELL
const H = ROWS * CELL
const N = COLS * ROWS

const SPEEDS = [
  { label: "Lento", perFrame: 4 },
  { label: "Normal", perFrame: 24 },
  { label: "Rápido", perFrame: 160 },
]

type Tool = "wall" | "erase" | "start" | "end"
type Phase = "idle" | "loading" | "anim" | "done"

type SolveFn = (
  grid: Uint8Array,
  w: number,
  h: number,
  start: number,
  end: number,
  algo: number,
) => string

interface SolveResult {
  visited: number[]
  path: number[]
  cost: number
  found: boolean
}

interface Anim {
  visited: number[]
  path: number[]
  vCount: number
  pCount: number
  found: boolean
}

// Instanciación manual del .wasm (sin import() dinámico ni glue JS):
// los bundlers reemplazan import(variable) por throw ("Cannot find module
// 'unknown'", observado en Next/Turbopack). Réplica exacta del glue
// wasm-bindgen 0.2.130: si se regenera pkg/ con otra versión, re-verificar.
interface WasmExports {
  memory: WebAssembly.Memory
  solve: (
    ptr: number,
    len: number,
    w: number,
    h: number,
    start: number,
    end: number,
    algo: number,
  ) => [number, number]
  __wbindgen_malloc: (size: number, align: number) => number
  __wbindgen_free: (ptr: number, len: number, align: number) => void
  __wbindgen_start: () => void
  __wbindgen_externrefs: WebAssembly.Table
}

async function loadWasm(base: string): Promise<{ solve: SolveFn }> {
  const bytes = await fetch(`${base}/pathfinder_bg.wasm`).then((r) => {
    if (!r.ok) throw new Error("No se pudo cargar el binario WASM.")
    return r.arrayBuffer()
  })
  let exports: WasmExports | null = null
  const { instance } = await WebAssembly.instantiate(bytes, {
    "./pathfinder_bg.js": {
      __wbindgen_init_externref_table() {
        const table = (exports as unknown as WasmExports).__wbindgen_externrefs
        table.set(0, undefined)
        table.set(1024, undefined)
        table.set(1025, null)
        table.set(1026, true)
        table.set(1027, false)
      },
    },
  })
  exports = instance.exports as unknown as WasmExports
  exports.__wbindgen_start()
  const wasm = exports
  const decoder = new TextDecoder("utf-8")
  const solve: SolveFn = (grid, w, h, start, end, algo) => {
    const ptr = wasm.__wbindgen_malloc(grid.length, 1)
    new Uint8Array(wasm.memory.buffer).set(grid, ptr)
    const [retPtr, retLen] = wasm.solve(ptr, grid.length, w, h, start, end, algo)
    try {
      return decoder.decode(new Uint8Array(wasm.memory.buffer).subarray(retPtr, retPtr + retLen))
    } finally {
      wasm.__wbindgen_free(retPtr, retLen, 1)
    }
  }
  return { solve }
}

function themeAccent(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--module-dev").trim()
  return v || "#00d4aa"
}

export function Pathfinder({ wasmBase }: { wasmBase: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wallsRef = useRef<Uint8Array>(new Uint8Array(N))
  const startRef = useRef(1 * COLS + 1)
  const endRef = useRef((ROWS - 2) * COLS + (COLS - 2))
  const animRef = useRef<Anim>({ visited: [], path: [], vCount: 0, pCount: 0, found: false })
  const wasmRef = useRef<Promise<{ solve: SolveFn }> | null>(null)
  const rafRef = useRef(0)
  const paintRef = useRef(false)
  const accentRef = useRef("#00d4aa")
  const perFrameRef = useRef(SPEEDS[1].perFrame)
  const lastTRef = useRef(0)

  const [tool, setTool] = useState<Tool>("wall")
  const [algo, setAlgo] = useState(1)
  const [speedIdx, setSpeedIdx] = useState(1)
  const [phase, setPhase] = useState<Phase>("idle")
  const [paused, setPaused] = useState(false)
  const [stats, setStats] = useState<{ visited: number; cost: number; ms: number; found: boolean } | null>(null)
  const [fps, setFps] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const busy = phase === "loading" || phase === "anim"

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const walls = wallsRef.current
    const anim = animRef.current
    const accent = accentRef.current
    const dark = !document.documentElement.classList.contains("light")

    ctx.fillStyle = dark ? "#101019" : "#eef0f6"
    ctx.fillRect(0, 0, W, H)

    const visSet = new Set(anim.visited.slice(0, anim.vCount))
    const pathSet = new Set(anim.path.slice(0, anim.pCount))
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x
        const px = x * CELL
        const py = y * CELL
        if (i === startRef.current) {
          ctx.fillStyle = "#22c55e"
          ctx.fillRect(px, py, CELL, CELL)
        } else if (i === endRef.current) {
          ctx.fillStyle = "#ef4444"
          ctx.fillRect(px, py, CELL, CELL)
        } else if (walls[i] === 1) {
          ctx.fillStyle = dark ? "#3a3a52" : "#2b3550"
          ctx.fillRect(px + 0.5, py + 0.5, CELL - 1, CELL - 1)
        } else if (pathSet.has(i)) {
          ctx.fillStyle = "#f0a500"
          ctx.fillRect(px + 1, py + 1, CELL - 2, CELL - 2)
        } else if (visSet.has(i)) {
          ctx.fillStyle = accent
          ctx.globalAlpha = 0.55
          ctx.fillRect(px + 1, py + 1, CELL - 2, CELL - 2)
          ctx.globalAlpha = 1
        }
      }
    }
    ctx.strokeStyle = dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.08)"
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = 0; x <= COLS; x++) {
      ctx.moveTo(x * CELL + 0.5, 0)
      ctx.lineTo(x * CELL + 0.5, H)
    }
    for (let y = 0; y <= ROWS; y++) {
      ctx.moveTo(0, y * CELL + 0.5)
      ctx.lineTo(W, y * CELL + 0.5)
    }
    ctx.stroke()
  }, [])

  const stopLoop = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
  }, [])

  useEffect(() => {
    accentRef.current = themeAccent()
    const mo = new MutationObserver(() => {
      accentRef.current = themeAccent()
      draw()
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    draw()
    return () => {
      mo.disconnect()
      cancelAnimationFrame(rafRef.current)
    }
  }, [draw])

  useEffect(() => {
    perFrameRef.current = SPEEDS[speedIdx].perFrame
  }, [speedIdx])

  const ensureWasm = useCallback(() => {
    if (!wasmRef.current) {
      wasmRef.current = loadWasm(wasmBase).catch((e: unknown) => {
        wasmRef.current = null
        throw e
      })
    }
    return wasmRef.current
  }, [wasmBase])

  const clearSolution = useCallback(() => {
    stopLoop()
    animRef.current = { visited: [], path: [], vCount: 0, pCount: 0, found: false }
    setStats(null)
    setFps(null)
    setPaused(false)
    setPhase("idle")
    draw()
  }, [draw, stopLoop])

  const runLoop = useCallback(() => {
    stopLoop()
    lastTRef.current = performance.now()
    let frames = 0
    let acc = 0
    const step = () => {
      const anim = animRef.current
      const per = perFrameRef.current
      if (anim.vCount < anim.visited.length) {
        anim.vCount = Math.min(anim.visited.length, anim.vCount + per)
      } else if (anim.pCount < anim.path.length) {
        anim.pCount = Math.min(anim.path.length, anim.pCount + Math.max(1, Math.floor(per / 4)))
      } else {
        rafRef.current = 0
        setPhase("done")
        return
      }
      draw()
      const now = performance.now()
      acc += now - lastTRef.current
      lastTRef.current = now
      frames += 1
      if (acc >= 500) {
        setFps(Math.round((frames * 1000) / acc))
        frames = 0
        acc = 0
      }
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }, [draw, stopLoop])

  const visualize = useCallback(async () => {
    if (busy) return
    setError(null)
    setPhase("loading")
    try {
      const { solve } = await ensureWasm()
      const grid = Uint8Array.from(wallsRef.current)
      grid[startRef.current] = 0
      grid[endRef.current] = 0
      const t0 = performance.now()
      const res = JSON.parse(
        solve(grid, COLS, ROWS, startRef.current, endRef.current, algo),
      ) as SolveResult
      const ms = performance.now() - t0
      animRef.current = { visited: res.visited, path: res.path, vCount: 0, pCount: 0, found: res.found }
      setStats({ visited: res.visited.length, cost: res.cost, ms, found: res.found })
      setPaused(false)
      setPhase("anim")
      runLoop()
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo resolver.")
      setPhase("idle")
    }
  }, [algo, busy, ensureWasm, runLoop])

  const togglePause = useCallback(() => {
    if (phase !== "anim" && !paused) return
    if (rafRef.current !== 0) {
      stopLoop()
      setPaused(true)
    } else {
      setPaused(false)
      runLoop()
    }
  }, [paused, phase, runLoop, stopLoop])

  const maze = useCallback(() => {
    if (busy) return
    const walls = wallsRef.current
    for (let i = 0; i < N; i++) {
      walls[i] = Math.random() < 0.28 ? 1 : 0
    }
    walls[startRef.current] = 0
    walls[endRef.current] = 0
    clearSolution()
  }, [busy, clearSolution])

  const empty = useCallback(() => {
    if (busy) return
    wallsRef.current.fill(0)
    clearSolution()
  }, [busy, clearSolution])

  const cellFromEvent = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * COLS)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * ROWS)
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null
    return y * COLS + x
  }

  const paint = (i: number) => {
    if (i === startRef.current || i === endRef.current) {
      if (tool !== "start" && tool !== "end") return
    }
    if (tool === "wall") wallsRef.current[i] = 1
    else if (tool === "erase") wallsRef.current[i] = 0
    else if (tool === "start" && wallsRef.current[i] === 0 && i !== endRef.current) startRef.current = i
    else if (tool === "end" && wallsRef.current[i] === 0 && i !== startRef.current) endRef.current = i
    else return
    clearSolution()
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (busy) return
    const i = cellFromEvent(e)
    if (i === null) return
    paintRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    paint(i)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintRef.current || busy) return
    if (tool === "start" || tool === "end") return
    const i = cellFromEvent(e)
    if (i === null) return
    paint(i)
  }

  const onPointerUp = () => {
    paintRef.current = false
  }

  const toolBtn = (t: Tool, label: string) => (
    <button
      key={t}
      type="button"
      onClick={() => setTool(t)}
      aria-pressed={tool === t}
      disabled={busy}
      className="rounded-xl min-h-[44px] px-4 text-sm font-medium touch-manipulation disabled:opacity-40"
      style={
        tool === t
          ? { background: "var(--module-dev)", color: "#fff" }
          : { background: "var(--glass-bg)", color: "var(--foreground)" }
      }
    >
      {label}
    </button>
  )

  return (
    <div className="flex flex-col gap-5">
      <div>
        <a
          href="https://www.ingeabogado.com/dev/proyectos/pathfinder"
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          ← Ver en ingeabogado.com
        </a>
        <h1 className="text-3xl md:text-5xl font-bold mt-2 mb-2" style={{ color: "var(--module-dev)" }}>
          Pathfinder
        </h1>
        <p className="text-muted-foreground max-w-2xl">
          Visualizador A* y Dijkstra a 60 fps: dibuja muros, elige algoritmo y mira cómo Rust
          explora el grid y traza el camino más corto.
        </p>
        <p className="text-xs text-muted-foreground mt-2">
          Rust · WebAssembly · Canvas · Desarrollado por José Andrés Dávila L. 2026. Licencia libre.
        </p>
      </div>

      <div className="glass rounded-2xl p-4 md:p-5 flex flex-col gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Herramienta">
          {toolBtn("wall", "🧱 Muro")}
          {toolBtn("erase", "Borrar")}
          {toolBtn("start", "Inicio")}
          {toolBtn("end", "Fin")}
        </div>
        <div className="flex flex-wrap gap-3 items-center">
          <div className="flex gap-2" role="group" aria-label="Algoritmo">
            {[
              { v: 1, label: "A*" },
              { v: 0, label: "Dijkstra" },
            ].map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={() => setAlgo(a.v)}
                aria-pressed={algo === a.v}
                disabled={busy}
                className="rounded-xl min-h-[44px] px-4 text-sm font-medium touch-manipulation disabled:opacity-40"
                style={
                  algo === a.v
                    ? { background: "var(--module-dev)", color: "#fff" }
                    : { background: "var(--glass-bg)", color: "var(--foreground)" }
                }
              >
                {a.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2" role="group" aria-label="Velocidad">
            {SPEEDS.map((s, i) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setSpeedIdx(i)}
                aria-pressed={speedIdx === i}
                className="rounded-xl min-h-[44px] px-4 text-sm font-medium touch-manipulation"
                style={
                  speedIdx === i
                    ? { background: "var(--module-dev)", color: "#fff" }
                    : { background: "var(--glass-bg)", color: "var(--foreground)" }
                }
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void visualize()}
            disabled={busy}
            className="rounded-xl min-h-[44px] px-6 text-sm font-bold touch-manipulation disabled:opacity-40"
            style={{ background: "var(--module-dev)", color: "#fff" }}
          >
            {phase === "loading" ? "Cargando WASM…" : phase === "anim" ? "Visualizando…" : "▶ Visualizar"}
          </button>
          <button
            type="button"
            onClick={togglePause}
            disabled={phase !== "anim"}
            className="rounded-xl min-h-[44px] px-4 text-sm font-medium glass touch-manipulation disabled:opacity-40"
          >
            {paused ? "Continuar" : "Pausar"}
          </button>
          <button
            type="button"
            onClick={clearSolution}
            disabled={busy && !paused}
            className="rounded-xl min-h-[44px] px-4 text-sm font-medium glass touch-manipulation disabled:opacity-40"
          >
            Reiniciar
          </button>
          <button
            type="button"
            onClick={maze}
            disabled={busy}
            className="rounded-xl min-h-[44px] px-4 text-sm font-medium glass touch-manipulation disabled:opacity-40"
          >
            Laberinto
          </button>
          <button
            type="button"
            onClick={empty}
            disabled={busy}
            className="rounded-xl min-h-[44px] px-4 text-sm font-medium glass touch-manipulation disabled:opacity-40"
          >
            Vaciar
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="glass rounded-2xl p-4 flex flex-col sm:flex-row gap-3 sm:items-center">
          <p className="text-sm text-foreground flex-1">{error}</p>
          <button
            type="button"
            onClick={() => void visualize()}
            disabled={busy}
            className="rounded-xl min-h-[44px] px-5 text-sm font-medium glass touch-manipulation disabled:opacity-40"
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="glass rounded-2xl p-4 md:p-6">
        <div className="flex flex-wrap gap-x-5 gap-y-1 mb-3 text-xs text-muted-foreground">
          <span><i className="inline-block w-3 h-3 rounded-sm mr-1" style={{ background: "#22c55e" }} />Inicio</span>
          <span><i className="inline-block w-3 h-3 rounded-sm mr-1" style={{ background: "#ef4444" }} />Fin</span>
          <span><i className="inline-block w-3 h-3 rounded-sm mr-1" style={{ background: "var(--module-dev)" }} />Visitado</span>
          <span><i className="inline-block w-3 h-3 rounded-sm mr-1" style={{ background: "#f0a500" }} />Camino</span>
          {fps !== null && phase === "anim" && <span className="ml-auto font-bold tabular-nums">{fps} fps</span>}
        </div>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="w-full h-auto rounded-xl cursor-crosshair"
          style={{ touchAction: "none" }}
          role="img"
          aria-label={`Grid de ${COLS} por ${ROWS} celdas. Arrastra para dibujar muros.`}
        />
        {stats && (
          <p className="text-sm text-muted-foreground mt-3">
            {stats.found ? (
              <>
                Camino de <strong className="text-foreground">{stats.cost} pasos</strong> tras visitar{" "}
                <strong className="text-foreground">{stats.visited} nodos</strong> · cómputo Rust:{" "}
                <strong className="text-foreground">{stats.ms < 1 ? "<1" : stats.ms.toFixed(1)} ms</strong>
              </>
            ) : (
              <>Sin camino: el fin quedó aislado tras visitar <strong className="text-foreground">{stats.visited} nodos</strong>.</>
            )}
          </p>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Cómputo: Rust + WebAssembly en tu navegador · Demo educativa.
        Desarrollado por José Andrés Dávila L. 2026. Licencia libre.
      </p>
    </div>
  )
}
