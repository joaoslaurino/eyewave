<p align="center">
  <img src="docs/images/wavefront-sum.png" width="760" alt="A wavefront, and the fifteen Zernike modes that add up to it" />
</p>

# EyeWave

**An interactive, physically-grounded simulator of ocular aberrations and the Point Spread Function.**

EyeWave turns a patient's refraction or Zernike coefficients into a live visualisation of
their optical wavefront, their PSF, and — ultimately — what the world actually looks like
through that eye. Everything updates in real time as you move a slider.

**[Open the live demo →](https://joaoslaurino.github.io/eyewave/)**

![An acuity chart seen by a perfect eye and by a simulated keratoconic eye](docs/images/simulator.png)

> **Not a medical device.** EyeWave is an educational simulation. It does not diagnose, and it
> does not predict the result of surgery. Work towards version 1.0 is in the roadmap below.

---

## Why

A prescription like `-2.50 -1.25 × 180°` is an abstraction. So is a table of Zernike
coefficients from a Hartmann–Shack aberrometer. Neither tells you what the patient *sees*.

EyeWave closes that gap: it takes those numbers, runs them through the actual Fourier optics,
and shows you the wavefront error map, the point spread function and an acuity chart as that
eye would see it, beside a perfect eye, interactively.

It is built to be **educational first and correct always**. Every number it displays should
survive comparison with an independent reference implementation, and the tests enforce that.

---

## The physics pipeline

```
Zernike coefficients  c_n^m   (OSA/ANSI indexing, µm, over a pupil of radius r)
        │
        │   W(ρ,θ) = Σ c_n^m · Z_n^m(ρ,θ)
        ▼
Wavefront error map  W(x,y)                        [µm of optical path difference]
        │
        │   P(x,y) = A(x,y) · exp( −i · 2π · W(x,y) / λ )
        ▼
Complex pupil function  P(x,y)
        │
        │   PSF = | ℱ{P} |²                        [2-D FFT, then normalise]
        ▼
Point Spread Function  PSF(x,y)                    [retinal irradiance]
        │
        ├─→  Strehl ratio, RMS wavefront error     [scalar quality metrics]
        └─→  retinal image = object ⊛ PSF          [simulated vision]
```

By default the chart is drawn with the **geometric** PSF, tracing rays along −∇W, because vision
does not perceive a healthy eye's diffraction. The wave-optics image is available in Advanced.
[`docs/simulation.md`](docs/simulation.md) explains the choice.

### Refraction ↔ Zernike

Sphere/cylinder/axis are not a separate world from Zernike — they *are* the second-order
terms. For a pupil of radius `r` (mm), with sphere `S`, cylinder `C` (dioptres) and axis `α`:

$$
c_2^{0} = -\frac{\left(S + C/2\right) r^{2}}{4\sqrt{3}}
\qquad
c_2^{2} = \frac{C\, r^{2} \cos 2\alpha}{4\sqrt{6}}
\qquad
c_2^{-2} = \frac{C\, r^{2} \sin 2\alpha}{4\sqrt{6}}
$$

The derivation, the power-vector formulation behind it and the sign conventions are in
[`docs/refraction.md`](docs/refraction.md).

EyeWave therefore takes **two kinds of input over one engine**:

- **Clinical** — sphere, cylinder and axis. What is written on a prescription.
- **Aberrometric** — the 3rd- to 6th-order Zernike coefficients glasses cannot correct.

### Pupil size matters more than anything

Higher-order aberrations scale with high powers of the pupil radius. At 3 mm an eye can look
nearly diffraction-limited; at 6 mm the same eye can show dramatic coma and spherical
aberration. The pupil slider is, deliberately, the most prominent control in the interface.

---

## Correctness

Physics code fails silently. EyeWave defends against that on three levels:

1. **Analytic ground truth.** A perfect circular pupil must produce an Airy pattern, with its
   first zero at `1.22 λ/D`. Tests assert this numerically.
2. **Basis orthonormality.** Zernike polynomials satisfy `∬ Z_i Z_j dA = π δ_ij` over the unit
   disc. Numerical integration of the implemented basis must reproduce that identity.
3. **Independent checks.** The PSF and MTF match a separate `numpy` program to ten decimals,
   astigmatism follows the opticians' clock-dial rule, and the acuity lost to defocus is mostly
   within two chart lines of clinical data. Results and limits: [`docs/validation.md`](docs/validation.md).

Every push runs the whole suite before the demo is updated.

Unit discipline is enforced in the type system: optical path difference, wavelength, phase,
pupil coordinates and visual angle are distinct branded types, so mixing micrometres with
radians is a compile error rather than a plausible-looking wrong picture.

---

## Tech stack

| Layer | Choice | Rationale |
|---|---|---|
| Language | TypeScript (strict) | Unit-safety in numerical code |
| Build | Vite | Fast HMR, trivial static deploy |
| UI | React | Controls, panels, presets |
| Rendering | Canvas 2D | Enough for images of this size |
| Numerics | Hand-written Cooley–Tukey FFT | Written from scratch, on purpose — Fourier optics is the point |
| Tests | Vitest | Analytic numerical assertions |

No runtime dependency does the optics for us. The FFT, the Zernike basis and the propagation
are all implemented in this repository.

---

## Project layout

```
src/
  core/        pure physics — no UI imports, fully unit-tested
    zernike.ts       polynomial basis, OSA/ANSI indexing and normalisation
    refraction.ts    S/C/axis ↔ Zernike, spherical equivalent, transposition
    wavefront.ts     coefficient set → sampled W(x,y) over the pupil
    fft.ts           Cooley–Tukey radix-2, 1-D and 2-D
    psf.ts           complex pupil → PSF, with correct physical scaling
    mtf.ts           contrast kept at each level of detail
    geometric.ts     ray-traced PSF
    optotype.ts      tumbling E and acuity chart
    convolution.ts   scene ⊛ PSF, as the patient sees it
    pupilScaling.ts  coefficients from one pupil size to another
    units.ts         branded numeric types
  app/         the React simulator
  bench/       development bench
  render/      colour maps, canvas painting
tests/         numerical test suites
docs/          the mathematics, written out
```

Physics documentation is kept separate from the code: [`docs/`](docs/) carries the
derivations, conventions and numerical reasoning, and comments in `src/` stay short.

---

## Roadmap

- [x] **Phase 0 — Foundation.** Repository, tooling, project structure, unit system.
- [x] **Phase 1 — MVP.** Real-time and usable.
  - [x] Zernike basis, OSA/ANSI, validated by orthonormality
  - [x] Refraction ↔ Zernike, via power vectors
  - [x] Wavefront sampling with a precomputed basis, RMS and peak-to-valley
  - [x] Pupil rescaling between reference and analysis pupils
  - [x] Wavefront map rendering and a development bench
  - [x] FFT and the diffraction PSF, on a fixed angular grid
  - [x] Interface: Simple and Advanced modes, presets, Zernike pyramid, plain-language summary
  - [x] Acuity chart and letters as the patient sees them, with and without glasses
- [x] **Version 1.0**
  - [x] Live demo and continuous integration
  - [x] Pupils up to 8 mm
  - [x] "My eye": enter the values from your own aberrometry
  - [x] Validation against `numpy` and clinical data
  - [x] MTF chart
  - [x] A light at night, with distance, glare and starbursts
- [ ] **Later**
  - [ ] Compare no correction, glasses and a scleral lens, which masks an irregular cornea
  - [ ] A My eye window with a picture of each Zernike mode beside its value
  - [ ] Corneas after refractive surgery: treated zone, transition and centring, from published data
  - [ ] See your own photo through the simulated eye
  - [ ] Importing aberrometers' own files, a guided tutorial, Portuguese
  - [ ] Chromatic aberration, through-focus PSF

---

## Running locally

Requires Node.js 22.12 or newer.

```bash
git clone https://github.com/joaoslaurino/eyewave.git
cd eyewave
npm install
npm run dev
```

The simulator opens at `http://localhost:5173/` and the development bench at
`http://localhost:5173/bench.html`. `npm test` runs the test suite.

---

## References

- Thibos, L. N. et al. *Standards for reporting the optical aberrations of eyes.*
  Journal of Refractive Surgery, 2002. — the OSA/ANSI Zernike convention used here.
- Goodman, J. W. *Introduction to Fourier Optics.* — the propagation mathematics.
- Atchison, D. A. & Smith, G. *Optics of the Human Eye.* — ocular parameters and conventions.

---

## Licence

MIT — see [LICENSE](LICENSE).
