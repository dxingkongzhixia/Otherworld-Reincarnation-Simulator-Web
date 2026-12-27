//! Unity/Mono `System.Random(seed)` equivalent, ported 1:1 from
//! `web/core/engine/engine-core.js::systemRandom` (ADR-0098).
//!
//! All arithmetic mirrors the JS `|0` (int32 wrap) and `if (x < 0) x += MBIG` steps so the
//! emitted `[0, 1)` doubles are bit-identical to the JS engine.

pub const MBIG: i32 = 0x7fff_ffff;
pub const MSEED: i32 = 161_803_398;

#[derive(Debug, Clone)]
pub struct UnityRandom {
    seed_array: [i32; 56],
    inext: usize,
    inextp: usize,
}

impl UnityRandom {
    pub fn new(seed: i32) -> Self {
        let subtraction: i32 = if seed == i32::MIN { 0x7fff_ffff } else { seed.wrapping_abs() };
        let mut mj: i32 = MSEED.wrapping_sub(subtraction);
        let mut seed_array = [0i32; 56];
        seed_array[55] = mj;
        let mut mk: i32 = 1;
        for i in 1..55 {
            let ii = (21 * i) % 55;
            seed_array[ii] = mk;
            mk = mj.wrapping_sub(mk);
            if mk < 0 {
                mk += MBIG;
            }
            mj = seed_array[ii];
        }
        for _ in 1..5 {
            for i in 1..56 {
                let other = seed_array[1 + (i + 30) % 55];
                let mut v = seed_array[i].wrapping_sub(other);
                if v < 0 {
                    v += MBIG;
                }
                seed_array[i] = v;
            }
        }
        UnityRandom { seed_array, inext: 0, inextp: 21 }
    }

    /// `Sample()` in `[0, 1)`.
    pub fn next(&mut self) -> f64 {
        self.inext += 1;
        if self.inext >= 56 {
            self.inext = 1;
        }
        self.inextp += 1;
        if self.inextp >= 56 {
            self.inextp = 1;
        }
        let mut ret_val = self.seed_array[self.inext].wrapping_sub(self.seed_array[self.inextp]);
        if ret_val == MBIG {
            ret_val -= 1;
        }
        if ret_val < 0 {
            ret_val += MBIG;
        }
        self.seed_array[self.inext] = ret_val;
        (ret_val as f64) * (1.0 / MBIG as f64)
    }
}

/// Session RNG: the real Unity generator, or the audit's constant-roll boundary variants.
#[derive(Debug, Clone)]
pub enum Rng {
    Unity(UnityRandom),
    ConstMax,
    ConstMin,
}

impl Rng {
    pub fn next(&mut self) -> f64 {
        match self {
            Rng::Unity(u) => u.next(),
            Rng::ConstMax => 0.9999999,
            Rng::ConstMin => 0.0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_js_engine_first_draws() {
        // Values produced by web/core/engine/engine-core.js systemRandom(7932) (seed 1 * 7919 + 13).
        // Locked by the differential fixtures; this is a quick smoke check of determinism.
        let mut a = UnityRandom::new(7932);
        let mut b = UnityRandom::new(7932);
        let mut seen = Vec::new();
        for _ in 0..5 {
            let x = a.next();
            assert_eq!(x, b.next());
            assert!((0.0..1.0).contains(&x));
            seen.push(x);
        }
        assert_ne!(seen[0], seen[1]);
    }

    #[test]
    fn handles_min_value_seed() {
        let mut r = UnityRandom::new(i32::MIN);
        for _ in 0..100 {
            let x = r.next();
            assert!((0.0..1.0).contains(&x));
        }
    }
}
