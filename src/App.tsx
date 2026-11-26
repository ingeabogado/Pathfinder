import { Pathfinder } from "./pathfinder/Pathfinder"

export function App() {
  return (
    <main className="px-4 py-10 md:py-16 md:px-8 lg:px-16 max-w-6xl mx-auto w-full min-h-dvh">
      <Pathfinder wasmBase="/pkg" />
    </main>
  )
}
