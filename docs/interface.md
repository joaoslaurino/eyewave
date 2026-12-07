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
| Clinic | 2 mm | The prescription is defined at this central zone |
| Simulated | 2–8 mm | The pupil the eye is actually using, set by the slider |

The higher-order terms are rescaled from the reference pupil to the simulated
one (see [pupil-scaling.md](pupil-scaling.md)). Beyond the reference
pupil this extrapolates the measurement, and the interface says so.

### Why the prescription is tied to the clinic pupil

Rescaling to a smaller pupil hands part of the spherical aberration over to
defocus. If the prescription were simply added to the rescaled coefficients, an
eye with no prescription would be in focus at 6 mm and slightly *hyperopic* by
day — the right physics, told the wrong way round.

Thibos et al. (2004) tested 33 ways to predict a clinical refraction from the
wavefronts of 200 eyes. Matching the curvature at the **centre** of the pupil was
the most accurate, and fitting the whole pupil one of the least. So the eye's zero
is defined over the central 2 mm: `inducedRefraction` computes the defocus and
astigmatism the higher orders produce there, and `eyeCoefficients` subtracts it
before adding the prescription. Consequently:

- with no prescription, the eye is exactly in focus at 2 mm;
- the sphere and cylinder sliders mean clinical refractive error;
- at a larger pupil, positive spherical aberration makes the eye myopic: the
  optical part of **night myopia**.

All three statements are tests.

### Wavefront-based glasses

Lenses such as i.Scription are computed to focus a wide pupil as a whole, so their
prescription includes the night myopia the model already adds. Marked as such, it is
read over 5 mm instead of the centre. That pupil is an assumption: we found no
published figure.

### Far-sighted eyes focus by themselves

A far-sighted eye adds power until the centre of its pupil is in focus or its
reserve runs out. The reserve falls with the age slider. An eye can
only add power, so this never helps a myope.

## Presets

| Preset | Pupil | Prescription | Higher order |
|---|---|---|---|
| Perfect | 4 mm | none | none |
| Normal | 4 mm | none | typical |
| Myopia | 4 mm | −2.00 D | typical |
| Astigmatism | 4 mm | −1.50 × 180 (with the rule) | typical |
| Keratoconus | 4 mm | none | typical, with vertical coma −1.00 µm |
| Night | 6 mm | none | typical |

The page **opens on Perfect**: an eye with no aberration of any order, limited
only by diffraction, so that every change is seen against it and the two images
start out identical. **Reset** returns the eye and the lamp there but keeps the chosen target
and level of detail, which are viewing preferences rather than part of the eye.

**Typical higher-order aberrations** are the three largest modes of a healthy
eye over 6 mm, at the population mean absolute values of Salmon & van de Pol
(2006), 2560 eyes from ten laboratories: vertical coma 0.14 µm, spherical
aberration 0.13 µm, oblique trefoil 0.11 µm. Only spherical aberration has a
clearly non-zero signed mean, and it is positive; the signs of coma and trefoil
vary between eyes and are chosen for illustration.

**The keratoconus value** is milder than the published average; see
[validation.md](validation.md#where-the-presets-come-from).

## My eye

The form takes a prescription, in plus or minus cylinder, and the signed third-
to sixth-order coefficients of a whole-eye aberrometry report, with the pupil
they were measured over. That pupil replaces the 6 mm reference, and the
simulation starts there so the result can be compared with the printout. Terms
may be signed or printed as "size @ angle", and a report of the cornea alone can be
completed with a typical lens (see [validation.md](validation.md)). The values stay in the page's memory: they are neither sent nor stored.

### Exam files

An exam can also be imported from a plain text file, one eye per file:

```
# Right eye. Everything after a # is ignored.
pupil: 6.0            # the pupil used in the exam, mm (required)
sphere: -1.00
cylinder: -0.50
axis: 90
wavefront glasses: no # yes for lenses such as i.Scription
cornea only: yes      # if the device measured only the cornea
3,1: 0.20 @ 270       # a term printed as size @ angle
4,0: 0.30             # spherical terms have no angle
5,-1: -0.04           # or a signed term, OSA/ANSI
```

Decimal commas work. Only orders 3 to 6 are used; the second order belongs in the prescription.

## Plain language

[`describe.ts`](../src/app/describe.ts) turns the coefficients into sentences,
apart from any layout so that the wording can be tested and later translated.

- **Focus** is reported from the spherical equivalent at the centre of the pupil:
  negative focuses in front of the retina (myopia), positive behind it
  (hyperopia). Within ±0.125 D, half the smallest prescription step, the eye is
  described as in focus.
- **What glasses cannot correct** is the higher-order RMS.
- The wavefront thumbnail uses the OSA sign: red is ahead of the reference
  sphere, blue behind it.

## Laid out like an aberrometer

The letter display follows clinical ray-tracing aberrometers such as the iTrace:
a field of about an hour of arc with a **10′ grid**, in which a letter is small
and its blur has room to show. A single 20/20 letter magnified to fill the frame
— the first design — made any blur larger than the letter fill and leave the
view, and with it every point of reference.

- **Targets:** an acuity **chart** (20/70 to 20/20, tumbling E, the default),
  single letters 20/20, 20/40, 20/70 and 20/100, and a point of light.
- **Zoom** ×1, ×2, ×4 shows 48′, 24′ or 12′ of the 102′ grid. View and scene
  together fit the grid, so light that leaves it on one side can never reappear
  inside the view on the other.
- **The chart** is drawn at 0.2′ per sample (a 205′ grid) and always traced as
  rays; a 20/20 stroke is 5 samples.
- **With glasses** corrects the prescription, the same at every pupil size, as real
  glasses do. What remains is what glasses cannot fix.

## The simulation on screen

[`simulation.ts`](../src/app/simulation.ts) runs the core of
[simulation.md](simulation.md) on a **1024 × 1024 grid at 0.1′ per sample**, 555 nm:
a 102′ field, with the pupil sampled every $\Delta x = \lambda/(N\Delta\theta) \approx 19$ µm
whatever its diameter. It caches what changes rarely — the PSF engine per pupil,
the letter's spectrum per target, the perfect eye per pupil and target — so a
frame is one PSF and one convolution. It runs in a Web Worker, one frame at a
time and always the latest request, so the sliders never wait for it.

- **Perfect eye** beside **this eye**, at the same pupil.
- **Perceived by default.** Vision does not see the slight blur of diffraction,
  so the default display shows only the blur an eye adds beyond a perfect one,
  and a perfect eye's letter is sharp. Advanced offers the **optical image** —
  the light on the retina, in which even a perfect eye's 20/20 strokes peak at
  90 % at 4 mm. Simple always shows the perceived image. See
  [simulation.md](simulation.md#perceived-and-optical-images).
- **A point of light** is shown scaled to the perfect eye's peak, so it is
  exactly as much dimmer as its Strehl ratio.
- **Sharpness** is reported from the Strehl ratio. At 0.8 or above — the
  Maréchal criterion — the eye is described as diffraction-limited.
- **Out of range.** Ray images have no blur limit. In the wave displays, if the wavefront steps more than half a wave between pupil
  samples, or more than 1 % of the light falls beyond the room left around the
  letter, the image would be wrong and is hidden with an explanation instead.
  For pure defocus that happens beyond about 3.7 D at 8 mm and 5 D at 6 mm.
- **Magnification** is stated: the view's real size at 60 cm against its drawn
  size, taking a CSS pixel as its nominal 1/96 inch. Real screens differ, so it is
  given as "about".
- **Light, not bytes.** Images are linear light in [0, 1], encoded with the sRGB
  transfer function before display. Without it, half the light would be drawn at
  a fifth of the brightness and every blurred edge would look darker than it is.

## Simple and Advanced

Simple shows the presets, the pupil, the prescription and the age — five sliders. Advanced
adds the Zernike pyramid, where a mode is picked and a single slider edits it,
and the RMS figures. The pyramid is built from `modesUpTo` and `osaIndex`, so it
cannot disagree with the indexing used everywhere else; a dot marks the modes
the eye actually has.

## References

- Salmon, T. O. & van de Pol, C. (2006). *Normal-eye Zernike coefficients and
  root-mean-square wavefront errors.* Journal of Cataract and Refractive Surgery
  32(12), 2064–2074. doi:10.1016/j.jcrs.2006.07.022
