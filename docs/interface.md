# The simulator interface

Implemented by [`src/app/`](../src/app/). The interface is for readers with no
optics, but every number it shows comes from the same physics core as the
bench, and its conventions are stated here.

## State has a single owner

The whole eye is one object, `EyeState`, held by a reducer in
[`state/eye.ts`](../src/app/state/eye.ts). Components never keep a copy: they
receive the part they display and send **actions** — `setPupil`,
`applyPreset`, `setHigherOrder` and so on — to ask for a change.

The reducer is plain TypeScript with no React in it, so the behaviour of every
control is tested directly in [`tests/eyeState.test.ts`](../tests/eyeState.test.ts)
without rendering a page. It never mutates the previous state; React decides
what to redraw by comparing the old object with the new one, so a change made in
place would go unseen.

## Three pupils

| Pupil | Diameter | Role |
|---|---|---|
| Reference | 6 mm | Higher-order coefficients are held over it, as aberrometry and population studies report them |
| Clinic | 4 mm | The prescription is defined over it |
| Simulated | 2–6 mm | The pupil the eye is actually using, set by the slider |

The higher-order terms are rescaled from the reference pupil to the simulated
one (see [pupil-scaling.md](pupil-scaling.md)). The simulated pupil stops at the
reference pupil because going beyond it would extrapolate the measurement.

### Why the prescription is tied to the clinic pupil

Rescaling to a smaller pupil hands part of the spherical aberration over to
defocus. If the prescription were simply added to the rescaled coefficients, an
eye with no prescription would be in focus at 6 mm and slightly *hyperopic* by
day — the right physics, told the wrong way round.

A prescription is measured in a lit consulting room, so the eye's zero is
defined there. `inducedRefraction` computes the defocus and astigmatism that the
higher-order terms produce at 4 mm, and `eyeCoefficients` subtracts it before
adding the prescription. Consequently:

- with no prescription, the eye is exactly in focus at the clinic pupil;
- the sphere and cylinder sliders mean clinical refractive error;
- at a larger pupil, positive spherical aberration makes the eye myopic. With
  the typical 0.13 µm over 6 mm this is about 0.4 D, the optical part of
  **night myopia**. Accommodation contributes the rest in a real eye and is not
  modelled.

All three statements are tests.

## Presets

| Preset | Pupil | Prescription | Higher order |
|---|---|---|---|
| Normal | 4 mm | none | typical |
| Myopia | 4 mm | −2.00 D | typical |
| Astigmatism | 4 mm | −1.50 × 180 (with the rule) | typical |
| Keratoconus | 4 mm | none | typical, with vertical coma −1.00 µm |
| Night | 6 mm | none | typical |

**Typical higher-order aberrations** are the three largest modes of a healthy
eye over 6 mm, at the population mean absolute values of Salmon & van de Pol
(2006), 2560 eyes from ten laboratories: vertical coma 0.14 µm, spherical
aberration 0.13 µm, oblique trefoil 0.11 µm. Only spherical aberration has a
clearly non-zero signed mean, and it is positive; the signs of coma and trefoil
vary between eyes and are chosen for illustration.

**The keratoconus value is illustrative and pending a verified source.**
Keratoconic eyes are dominated by vertical coma roughly an order of magnitude
above normal, but the figure and its sign have not yet been checked against a
published whole-eye data set. It is marked as such in the code.

## Plain language

[`describe.ts`](../src/app/describe.ts) turns the coefficients into sentences,
apart from any layout so that the wording can be tested and later translated.

- **Focus** is reported from the spherical equivalent at the simulated pupil:
  negative focuses in front of the retina (myopia), positive behind it
  (hyperopia). Within ±0.125 D, half the smallest prescription step, the eye is
  described as in focus.
- **What glasses cannot correct** is the higher-order RMS, and its share of the
  total is a share of the **variance**, $\sigma_{HO}^2 / \sigma^2$, because RMS
  values of orthogonal modes add in quadrature, not linearly.
- The wavefront thumbnail uses the OSA sign: red is ahead of the reference
  sphere, blue behind it.

## Simple and Advanced

Simple shows the presets, the pupil and the prescription — four sliders. Advanced
adds the Zernike pyramid, where a mode is picked and a single slider edits it,
and the RMS figures. The pyramid is built from `modesUpTo` and `osaIndex`, so it
cannot disagree with the indexing used everywhere else; a dot marks the modes
the eye actually has.

## References

- Salmon, T. O. & van de Pol, C. (2006). *Normal-eye Zernike coefficients and
  root-mean-square wavefront errors.* Journal of Cataract and Refractive Surgery
  32(12), 2064–2074. doi:10.1016/j.jcrs.2006.07.022
