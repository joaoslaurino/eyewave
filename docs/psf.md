# The diffraction point spread function

Implemented by [`src/core/psf.ts`](../src/core/psf.ts), on top of the transform
in [fft.md](fft.md).

The point spread function (PSF) is the image of a point of light formed by the
eye. Every optical defect the simulator represents ends up here: the wavefront
error only matters through what it does to this image.

## From wavefront to pupil function

The wavefront error $W$ is an optical path difference in micrometres. Diffraction
needs it as a **phase**, carried by the complex pupil function

$$P(x,y) = A(x,y)\; e^{-2\pi i\, W(x,y)/\lambda}$$

- $A$ is the amplitude transmitted by the pupil: 1 inside, 0 outside. The
  Stiles–Crawford effect, in Phase 3, will make it vary across the pupil.
- $2\pi W/\lambda$ converts path into phase. $W$ and $\lambda$ are both in
  micrometres, so the ratio is dimensionless. One full wave of error is one turn
  of phase, which is why aberrations are often quoted in waves.

## Why the transform gives the PSF

In the Fraunhofer approximation the field in the image is the Fourier transform
of the pupil function, and the intensity is its squared modulus:

$$\mathrm{PSF}(\theta_x, \theta_y) \;\propto\; \Big|\, \mathcal{F}\{P\}\!\left(\tfrac{\theta_x}{\lambda}, \tfrac{\theta_y}{\lambda}\right) \Big|^2$$

The image coordinate is a **visual angle** $\theta$, and a pupil spatial frequency
$f$ corresponds to the angle $\theta = \lambda f$. Working in angle rather than in
millimetres on the retina is deliberate: it removes the axial length of the eye
and the refractive index of the vitreous from the problem entirely, and it is the
unit in which acuity is specified — a 6/6 (20/20) letter subtends 5 arcminutes.

## Sampling

Two grids meet in the transform:

| Symbol | Meaning |
|---|---|
| $N$ | Side of the transform grid, a power of two |
| $M$ | Samples across the pupil diameter, $M \le N$; the rest is zero padding |
| $\Delta x = D/M$ | Spacing of the pupil samples |
| $\Delta\theta$ | Visual angle per PSF sample |

The discrete transform of $N$ samples spaced $\Delta x$ apart has frequency
spacing $1/(N\Delta x)$, so

$$\boxed{\;\Delta\theta = \frac{\lambda}{N\,\Delta x}, \qquad \text{field} = N\,\Delta\theta = \frac{\lambda}{\Delta x}\;}$$

The two halves of that result separate cleanly:

- The **field** of the PSF image depends only on how densely the pupil is
  sampled. More samples across the pupil open a wider window onto the retina.
- The **fineness** of the PSF pixels depends on the padding factor
  $Q = N/M$. More padding means smaller pixels; it adds no new information about
  the pupil, it interpolates the transform more finely.

### The padding factor must be at least 2

The pupil function is band-limited by the pupil itself, and the PSF is its
squared modulus — the autocorrelation of $P$ in the frequency domain, which is
twice as wide. Sampling the intensity without aliasing therefore needs
$\Delta\theta \le \lambda/(2D)$, which is $Q \ge 2$. Below that the PSF is aliased
even for a perfect eye. `createPsfSampling` reports $Q$ rather than refusing a
low value, so an interface can warn while a slider is moving.

## Fixed angular sampling

There are two ways to satisfy the relation above. One fixes $M$ and lets
$\Delta\theta$ follow the pupil and the wavelength. EyeWave does the opposite: it
**fixes $\Delta\theta$** and fits the pupil to it,

$$M = \frac{N\,\Delta\theta\, D}{\lambda}$$

so $M$ is generally not an integer. The pupil grid accepts a fractional diameter
for this reason; its edge is simply wherever $\rho = 1$ falls between pixel
centres.

The reasons are all downstream:

- moving the pupil slider changes the PSF, not the scale it is drawn at;
- a polychromatic PSF (Phase 2) is a weighted sum of monochromatic ones, which
  only makes sense if they share an angular grid;
- convolving a scene or an optotype (Phase 2) needs a known number of arcminutes
  per pixel.

The cost is rebuilding the pupil grid and the Zernike basis whenever the pupil or
the wavelength changes. That is a few milliseconds, against a transform that runs
every frame anyway.

## Normalisation and the Strehl ratio

With no aberration every pupil sample adds in phase at the centre, so the peak
of the unnormalised transform is $(\text{samples inside the pupil})^2$. Dividing by
that number scales the PSF so that a perfect eye with the same pupil peaks at
exactly 1. The maximum of any other PSF is then directly its **Strehl ratio** —
the fraction of the diffraction-limited peak it keeps.

Total energy follows from Parseval's theorem and does not depend on the
aberration: an aberration redistributes light, it never removes it. On this
normalisation the sum over the grid is $N^2 / (\text{samples inside})$.

## Orientation and sign

The PSF grid uses the same axes as the pupil — $x$ to the right and $y$ upwards
as an examiner sees the eye, row 0 at the top. See
[conventions.md](conventions.md#coordinate-system).

The sign of the exponent in $P$ is a convention, and it has exactly one visible
consequence. Since $P(-W) = \overline{P(W)}$, and the transform of a complex
conjugate is reflected through the origin,

$$\mathrm{PSF}_{-W}(\theta) = \mathrm{PSF}_{W}(-\theta)$$

Choosing the other sign rotates every PSF by 180°. Symmetric aberrations such as
defocus or spherical aberration are unaffected; coma and trefoil point the other
way. With the minus sign used here, a tilt moves the PSF along $-\nabla W$, which
is the direction of the geometric ray leaving the eye: in the OSA convention a
positive $W$ means the wavefront is ahead, and a ray is normal to it.

Whether the simulated view should be the examiner's or the patient's — which are
mirror images in $x$ — is left to the scene-convolution stage.

## Aliasing from large aberrations

The transform is periodic. Light that would land outside the field does not
disappear; it wraps around and reappears on the opposite side, producing an
image that is wrong but looks plausible.

The local form of the condition is that the phase may not turn by more than half
a wave between adjacent pupil samples:

$$\left| \frac{\partial W}{\partial x} \right| \Delta x \;<\; \frac{\lambda}{2}$$

since a larger step is indistinguishable from a smaller one in the opposite
direction. This is the same statement as requiring the most deviated geometric
ray to stay inside the half-field $\lambda/(2\Delta x)$. `computePsf` measures the
largest step between neighbouring samples and sets `aliased` when it exceeds
half a wave.

The limit is real and it is not small. A 256-sample grid with $M = 128$ over a
6 mm pupil at 555 nm has a field of about 40 arcminutes, and one dioptre of
defocus over 6 mm blurs a point to about 20 arcminutes. Roughly two dioptres is
all such a grid can hold. Larger refractive errors need more pupil samples, or a
geometric-optics treatment, and the simulator must say so rather than draw
the wrapped result.

## The MTF

The modulation transfer function is the contrast the optics keep at each spatial
frequency: the modulus of the transform of the PSF, 1 at zero. Advanced charts it,
averaged over every orientation, beside the closed form for a perfect pupil. The
strokes of a 20/20 letter repeat 30 times per degree.

It survives the aliasing above. That transform is the autocorrelation of the pupil
function, which zero padding preserves exactly, and up to 60 cycles per degree it
compares pupil points close enough for their phase difference to be well sampled.

## How it is verified

**The Airy pattern.** A uniform circular pupil has the closed-form PSF

$$\mathrm{PSF}(v) = \left[\frac{2 J_1(v)}{v}\right]^2, \qquad v = \frac{\pi D\,\theta}{\lambda}$$

On the grid, sample $k$ from the centre sits at $v = \pi k / Q$, so the pattern in
samples depends on the padding factor alone. The computed profile matches it to
$2 \times 10^{-3}$ over the first three rings. The Bessel function used for the
comparison is computed independently from Bessel's integral in
[`tests/helpers/bessel.ts`](../tests/helpers/bessel.ts).

**The first dark ring** sits at $v = 3.8317$, that is at $1.2197\,Q$ samples —
the classical $1.22\,\lambda/D$. Locating it needs fine sampling: at $Q = 4$ the
ring falls between two samples and the Airy curve bends too much between them
for local interpolation to work, so this check runs at $Q = 16$ and agrees to
0.5 %.

**Symmetry.** The aberration-free PSF is invariant under reflection in either
axis and under swapping them, to machine precision.

**Energy and the Strehl ratio.** Energy is conserved for any aberration; Strehl
falls as RMS grows and agrees with the Maréchal approximation
$S \approx e^{-(2\pi\sigma/\lambda)^2}$ for small $\sigma$.

**Orientation.** A tilt chosen to be exactly $s$ samples of phase ramp must move
the peak by exactly $s$ pixels, and in the direction of $-\nabla W$. These are the
only tests that catch a flipped sign in the pupil function: reversing it leaves
all the others passing, because every one of them is symmetric under a 180°
rotation. The sign-reversal identity above is also asserted directly.

**Aliasing.** A quarter dioptre is accepted and two dioptres are flagged on a
grid whose field is about 10 arcminutes.

## References

- Goodman, J. W. (2017). *Introduction to Fourier Optics*, 4th ed., ch. 4–6.
  W. H. Freeman.
- Born, M. & Wolf, E. (1999). *Principles of Optics*, 7th ed., §8.5 and §9.1.
  Cambridge University Press.
- Thibos, L. N. et al. (2002). *Standards for reporting the optical aberrations
  of eyes.* Journal of Refractive Surgery 18(5), S652–S660.
- Mahajan, V. N. (1982). *Strehl ratio for primary aberrations: some analytical
  results for circular and annular pupils.* JOSA 72(9), 1258–1266.
