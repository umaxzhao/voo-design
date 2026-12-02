use std::collections::{HashMap, HashSet};
use wasm_bindgen::prelude::*;
#[cfg(test)]
mod tests;
const CELL: f64 = 256.;
#[wasm_bindgen]
pub struct Scene {
    x: Vec<f64>,
    y: Vec<f64>,
    right: Vec<f64>,
    bottom: Vec<f64>,
    z: Vec<f32>,
    alive: Vec<bool>,
    grid: HashMap<(i32, i32), HashSet<usize>>,
    large: HashSet<usize>,
    dirty: Vec<f64>,
    ops: Vec<f32>,
    out: Vec<u32>,
    seen_epoch: Vec<u32>,
    query_epoch: u32,
    transforms: Vec<f32>,
    tile_dirty: HashSet<(i32, i32)>,
    tile_all: bool,
    tile_bucket: i32,
    tx: Vec<f64>,
    ty: Vec<f64>,
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum GridCoverage {
    Cells([i32; 4]),
    Large,
}

fn coverage(b: [f64; 4]) -> GridCoverage {
    let rect @ [x, y, r, t] = b.map(|v| (v / CELL).floor() as i32);
    let width = r as i64 - x as i64 + 1;
    let height = t as i64 - y as i64 + 1;
    if width > 256 || height > 256 || width.saturating_mul(height) > 256 {
        GridCoverage::Large
    } else {
        GridCoverage::Cells(rect)
    }
}

fn keys([x, y, r, b]: [i32; 4]) -> impl Iterator<Item = (i32, i32)> {
    (x..=r).flat_map(move |cx| (y..=b).map(move |cy| (cx, cy)))
}
#[wasm_bindgen]
impl Scene {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Scene {
        Scene {
            x: vec![],
            y: vec![],
            right: vec![],
            bottom: vec![],
            z: vec![],
            alive: vec![],
            grid: HashMap::new(),
            large: HashSet::new(),
            dirty: vec![],
            ops: vec![],
            out: vec![],
            seen_epoch: vec![],
            query_epoch: 0,
            transforms: vec![],
            tile_dirty: HashSet::new(),
            tile_all: true,
            tile_bucket: 0,
            tx: vec![],
            ty: vec![],
        }
    }
    pub fn reserve_ops(&mut self, count: usize) -> *mut f32 {
        self.ops.resize(count * 7, 0.);
        self.ops.as_mut_ptr()
    }
    // Seven f32s per operation. Opcode 3 adds low components to the existing
    // translation record so large or fractional JS deltas survive the upload.
    pub fn apply(&mut self, count: usize) {
        for n in 0..count {
            let p = n * 7;
            let i = self.ops[p + 1] as usize;
            if i >= self.alive.len() {
                let len = i + 1;
                self.x.resize(len, 0.);
                self.y.resize(len, 0.);
                self.right.resize(len, 0.);
                self.bottom.resize(len, 0.);
                self.z.resize(len, 0.);
                self.seen_epoch.resize(len, 0);
                self.alive.resize(len, false);
                self.tx.resize(len, 0.);
                self.ty.resize(len, 0.);
            }
            let previous_cells = if self.alive[i] {
                let bounds = self.bounds(i);
                self.mark(bounds);
                Some(coverage(bounds))
            } else {
                None
            };
            let opcode = self.ops[p];
            if opcode == 2. || opcode == 3. {
                if !self.alive[i] {
                    continue;
                }
                let mut dx = f64::from(self.ops[p + 2]);
                let mut dy = f64::from(self.ops[p + 3]);
                if opcode == 3. {
                    dx += f64::from(self.ops[p + 4]);
                    dy += f64::from(self.ops[p + 5]);
                }
                self.x[i] += dx;
                self.y[i] += dy;
                self.right[i] += dx;
                self.bottom[i] += dy;
                self.tx[i] += dx;
                self.ty[i] += dy;
            } else {
                self.alive[i] = opcode != 0.;
                self.x[i] = f64::from(self.ops[p + 2]);
                self.y[i] = f64::from(self.ops[p + 3]);
                self.right[i] = f64::from(self.ops[p + 4]);
                self.bottom[i] = f64::from(self.ops[p + 5]);
                self.z[i] = self.ops[p + 6];
                self.tx[i] = 0.;
                self.ty[i] = 0.;
            }
            if self.alive[i] {
                let b = self.bounds(i);
                self.mark(b);
                let current_cells = coverage(b);
                if previous_cells != Some(current_cells) {
                    self.remove_membership(i, previous_cells);
                    match current_cells {
                        GridCoverage::Cells(rect) => {
                            for cell in keys(rect) {
                                self.grid.entry(cell).or_default().insert(i);
                            }
                        }
                        GridCoverage::Large => {
                            self.large.insert(i);
                        }
                    }
                }
            } else {
                self.remove_membership(i, previous_cells);
            }
        }
    }
    pub fn query(&mut self, x: f64, y: f64, r: f64, b: f64) -> usize {
        self.out.clear();
        self.query_epoch = self.query_epoch.wrapping_add(1);
        if self.query_epoch == 0 {
            self.seen_epoch.fill(0);
            self.query_epoch = 1;
        }
        let epoch = self.query_epoch;
        let mut visit = |slot: usize| {
            if self.seen_epoch[slot] == epoch {
                return;
            }
            self.seen_epoch[slot] = epoch;
            if self.x[slot] <= r
                && self.right[slot] >= x
                && self.y[slot] <= b
                && self.bottom[slot] >= y
            {
                self.out.push(slot as u32);
            }
        };
        if let GridCoverage::Cells(rect) = coverage([x, y, r, b]) {
            for cell in keys(rect) {
                if let Some(slots) = self.grid.get(&cell) {
                    for &slot in slots {
                        visit(slot);
                    }
                }
            }
            for &slot in &self.large {
                visit(slot);
            }
        } else {
            for (slot, &alive) in self.alive.iter().enumerate() {
                if alive {
                    visit(slot);
                }
            }
        }
        self.out.sort_unstable_by(|a, b| {
            self.z[*a as usize]
                .total_cmp(&self.z[*b as usize])
                .then(a.cmp(b))
        });
        self.out.len()
    }
    pub fn hit_test(&mut self, x: f64, y: f64) -> i32 {
        self.query(x, y, x, y);
        self.out.last().map_or(-1, |i| *i as i32)
    }
    pub fn draw_list(&mut self, x: f64, y: f64, r: f64, b: f64) -> usize {
        let count = self.query(x, y, r, b);
        self.transforms.clear();
        for &slot in &self.out {
            let i = slot as usize;
            self.transforms
                .extend([1., 0., 0., 1., self.tx[i] as f32, self.ty[i] as f32]);
        }
        count
    }
    pub fn transforms_ptr(&self) -> *const f32 {
        self.transforms.as_ptr()
    }
    pub fn tile_bucket(&mut self, bucket: i32) {
        let bucket = bucket.clamp(-8, 8);
        if bucket != self.tile_bucket {
            self.tile_bucket = bucket;
            self.tile_all = true;
            self.tile_dirty.clear();
        }
    }
    // First integer is reset-all; remaining integers are signed x,y tile keys.
    pub fn take_tiles(&mut self) -> Vec<i32> {
        let mut keys: Vec<_> = self.tile_dirty.drain().collect();
        keys.sort_unstable();
        let mut result = vec![self.tile_all as i32];
        self.tile_all = false;
        for (x, y) in keys {
            result.extend([x, y]);
        }
        result
    }
    pub fn output_ptr(&self) -> *const u32 {
        self.out.as_ptr()
    }
    pub fn take_dirty(&mut self) -> Vec<f32> {
        self.dirty
            .drain(..)
            .enumerate()
            .map(|(axis, value)| {
                let rounded = value as f32;
                if axis < 2 && f64::from(rounded) > value {
                    rounded.next_down()
                } else if axis >= 2 && f64::from(rounded) < value {
                    rounded.next_up()
                } else {
                    rounded
                }
            })
            .collect()
    }
}
impl Scene {
    fn remove_membership(&mut self, slot: usize, previous: Option<GridCoverage>) {
        match previous {
            Some(GridCoverage::Cells(rect)) => {
                for cell in keys(rect) {
                    if let Some(slots) = self.grid.get_mut(&cell) {
                        slots.remove(&slot);
                        if slots.is_empty() {
                            self.grid.remove(&cell);
                        }
                    }
                }
            }
            Some(GridCoverage::Large) => {
                self.large.remove(&slot);
            }
            None => {}
        }
    }
    fn bounds(&self, i: usize) -> [f64; 4] {
        [self.x[i], self.y[i], self.right[i], self.bottom[i]]
    }
    fn mark(&mut self, b: [f64; 4]) {
        if !self.tile_all {
            let size = 512. / 2_f64.powi(self.tile_bucket);
            let [x, y, r, t] = b.map(|v| (v / size).floor() as i32);
            let width = r as i64 - x as i64 + 1;
            let height = t as i64 - y as i64 + 1;
            if width > 4096 || height > 4096 || width * height > 4096 {
                self.tile_all = true;
                self.tile_dirty.clear();
            } else {
                for a in x..=r {
                    for c in y..=t {
                        self.tile_dirty.insert((a, c));
                    }
                }
                if self.tile_dirty.len() > 4096 {
                    self.tile_all = true;
                    self.tile_dirty.clear();
                }
            }
        }
        if self.dirty.is_empty() {
            self.dirty.extend(b);
        } else {
            self.dirty[0] = self.dirty[0].min(b[0]);
            self.dirty[1] = self.dirty[1].min(b[1]);
            self.dirty[2] = self.dirty[2].max(b[2]);
            self.dirty[3] = self.dirty[3].max(b[3]);
        }
    }
}
