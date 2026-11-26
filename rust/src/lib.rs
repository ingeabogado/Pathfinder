//! Núcleo de pathfinding de la demo Pathfinder.
//! Dijkstra + A* sobre grid 4-direccional, costo uniforme.
//! La salida es JSON (solo números) para una frontera WASM mínima.
use std::cmp::Reverse;
use std::collections::BinaryHeap;
use wasm_bindgen::prelude::*;

const EMPTY: u8 = 0;

pub struct Solution {
    pub visited: Vec<u32>,
    pub path: Vec<u32>,
    pub cost: u32,
    pub found: bool,
}

fn neighbors(idx: usize, w: usize, h: usize) -> [Option<usize>; 4] {
    let x = idx % w;
    let y = idx / w;
    [
        if x > 0 { Some(idx - 1) } else { None },
        if x + 1 < w { Some(idx + 1) } else { None },
        if y > 0 { Some(idx - w) } else { None },
        if y + 1 < h { Some(idx + w) } else { None },
    ]
}

fn manhattan(a: usize, b: usize, w: usize) -> u32 {
    ((a % w).abs_diff(b % w) + (a / w).abs_diff(b / w)) as u32
}

fn reconstruct(came_from: &[Option<u32>], start: usize, end: usize) -> Vec<u32> {
    let mut path = vec![end as u32];
    let mut cur = end;
    while cur != start {
        match came_from[cur] {
            Some(p) => {
                cur = p as usize;
                path.push(cur as u32);
            }
            None => return vec![],
        }
    }
    path.reverse();
    path
}

/// Dijkstra (algo = 0) o A* (algo != 0) sobre `grid` (0 libre, else muro).
pub fn solve_core(grid: &[u8], w: usize, h: usize, start: usize, end: usize, algo: u8) -> Solution {
    let n = w.saturating_mul(h);
    let blocked = |i: usize| i >= n || grid.get(i).copied().unwrap_or(1) != EMPTY;
    if w == 0 || h == 0 || start >= n || end >= n || blocked(start) || blocked(end) {
        return Solution { visited: vec![], path: vec![], cost: 0, found: false };
    }
    if start == end {
        return Solution { visited: vec![start as u32], path: vec![start as u32], cost: 0, found: true };
    }

    let use_h = algo != 0;
    let mut dist = vec![u32::MAX; n];
    let mut came_from: Vec<Option<u32>> = vec![None; n];
    let mut closed = vec![false; n];
    let mut visited = Vec::new();
    // (prioridad, desempate FIFO, nodo)
    let mut heap: BinaryHeap<(Reverse<u32>, Reverse<u32>, u32)> = BinaryHeap::new();
    let mut push_count: u32 = 0;

    dist[start] = 0;
    heap.push((Reverse(manhattan(start, end, w) * u32::from(use_h)), Reverse(push_count), start as u32));
    push_count += 1;

    while let Some((_, _, cur)) = heap.pop() {
        let cur = cur as usize;
        if closed[cur] {
            continue;
        }
        closed[cur] = true;
        visited.push(cur as u32);
        if cur == end {
            let path = reconstruct(&came_from, start, end);
            let cost = path.len().saturating_sub(1) as u32;
            return Solution { visited, path, cost, found: true };
        }
        let nd = dist[cur] + 1;
        for nb in neighbors(cur, w, h).into_iter().flatten() {
            if blocked(nb) || closed[nb] {
                continue;
            }
            if nd < dist[nb] {
                dist[nb] = nd;
                came_from[nb] = Some(cur as u32);
                let prio = nd + manhattan(nb, end, w) * u32::from(use_h);
                heap.push((Reverse(prio), Reverse(push_count), nb as u32));
                push_count += 1;
            }
        }
    }
    Solution { visited, path: vec![], cost: 0, found: false }
}

fn join_ints(v: &[u32]) -> String {
    let mut s = String::new();
    for (i, x) in v.iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        s.push_str(&x.to_string());
    }
    s
}

/// Frontera WASM: `grid` como Uint8Array (0 libre, else muro), `algo` 0 = Dijkstra, 1 = A*.
/// Devuelve `{"visited":[...],"path":[...],"cost":N,"found":bool}`.
#[wasm_bindgen]
pub fn solve(grid: &[u8], w: usize, h: usize, start: usize, end: usize, algo: u8) -> String {
    let s = solve_core(grid, w, h, start, end, algo);
    format!(
        "{{\"visited\":[{}],\"path\":[{}],\"cost\":{},\"found\":{}}}",
        join_ints(&s.visited),
        join_ints(&s.path),
        s.cost,
        if s.found { "true" } else { "false" }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(w: usize, h: usize) -> Vec<u8> {
        vec![0; w * h]
    }

    #[test]
    fn open_grid_shortest_is_manhattan() {
        let g = open(8, 6);
        for algo in [0u8, 1] {
            let s = solve_core(&g, 8, 6, 0, 7 + 5 * 8, algo);
            assert!(s.found);
            assert_eq!(s.cost, 12); // |7-0| + |5-0|
            assert_eq!(s.path.first(), Some(&0));
            assert_eq!(s.path.last(), Some(&(7 + 5 * 8)));
        }
    }

    #[test]
    fn astar_visits_no_more_than_dijkstra_on_open_grid() {
        let g = open(20, 20);
        let d = solve_core(&g, 20, 20, 0, 399, 0);
        let a = solve_core(&g, 20, 20, 0, 399, 1);
        assert!(d.found && a.found);
        assert_eq!(d.cost, a.cost);
        assert!(a.visited.len() <= d.visited.len());
    }

    #[test]
    fn wall_forces_detour() {
        // Muro vertical en x=2 con un hueco en y=4; ir de (0,0) a (4,0) debe rodear.
        let (w, h) = (5, 5);
        let mut g = open(w, h);
        for y in 0..5 {
            if y != 4 {
                g[y * w + 2] = 1;
            }
        }
        let s = solve_core(&g, w, h, 0, 4, 1);
        assert!(s.found);
        assert!(s.cost > 4);
        assert!(s.path.contains(&((4 * w + 2) as u32))); // pasa por el hueco
        assert!(!s.path.iter().any(|&i| g[i as usize] == 1)); // nunca pisa muros
    }

    #[test]
    fn unreachable_reports_not_found() {
        let (w, h) = (4, 4);
        let mut g = open(w, h);
        for y in 0..4 {
            g[y * w + 1] = 1; // muro total entre x=0 y x>=2
        }
        let s = solve_core(&g, w, h, 0, 15, 0);
        assert!(!s.found);
        assert!(s.path.is_empty());
        assert!(!s.visited.is_empty()); // exploró la zona alcanzable
    }

    #[test]
    fn start_equals_end() {
        let g = open(5, 5);
        let s = solve_core(&g, 5, 5, 12, 12, 1);
        assert!(s.found);
        assert_eq!(s.cost, 0);
        assert_eq!(s.path, vec![12]);
    }

    #[test]
    fn invalid_inputs_are_safe() {
        let g = open(3, 3);
        assert!(!solve_core(&g, 3, 3, 99, 0, 0).found); // start fuera
        assert!(!solve_core(&g, 3, 3, 0, 99, 1).found); // end fuera
        assert!(!solve_core(&[], 0, 0, 0, 0, 0).found); // grid vacío
        let mut walled = open(3, 3);
        walled[0] = 1;
        assert!(!solve_core(&walled, 3, 3, 0, 8, 1).found); // start en muro
    }

    #[test]
    fn wasm_json_shape() {
        let g = open(3, 3);
        let out = solve(&g, 3, 3, 0, 8, 1);
        assert!(out.starts_with("{\"visited\":["));
        assert!(out.contains("\"found\":true"));
        assert!(out.contains("\"cost\":4"));
    }
}
