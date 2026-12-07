# Simulating what the eye sees

Implemented by [`src/core/optotype.ts`](../src/core/optotype.ts) and
[`src/core/convolution.ts`](../src/core/convolution.ts), on top of the PSF in
[psf.md](psf.md).

## The retinal image is a convolution

A lit letter is a collection of points of light. Each point forms the eye's PSF
on the retina, displaced to that point's position, and the image is the sum of
all of them:

$$\text{image} = \text{scene} \ast \text{PSF}$$

This holds as long as the PSF is the same everywhere in the scene — the
**isoplanatic** assumption. Across the few arcminutes of a letter it is an
excellent one; it would fail over tens of degrees of visual field, where the
aberrations themselves change.

Summing directly costs one PSF per scene pixel. The **convolution theorem**
replaces it with a product of spectra:

$$\text{scene} \ast \text{PSF} = \mathcal{F}^{-1}\big\{\mathcal{F}\{\text{scene}\}\cdot\mathcal{F}\{\text{PSF}\}\big\}$$

The spectrum of the scene depends only on the letter, so `spectrumOf` computes it
once and `convolveSpectrum` reuses it every frame. The spectrum of the PSF is the
optical transfer function, whose modulus — the MTF — is a Phase 2 metric.

### Circularity

The discrete transform is periodic, so the convolution is **circular**: blur
pushed past one edge re-enters at the opposite one. The scene must leave room
around the letter for the PSF's extent. On the simulator's grid this is what
limits the largest letter and the strongest blur that can be shown together.

### Where the kernel's origin is

A PSF from `computePsf` has its centre at pixel $(N/2, N/2)$. A convolution
kernel needs its origin at index 0, so the kernel is shifted by half the grid
before transforming. Omitting the shift would move the whole image by half the
grid, diagonally.

## Light is redistributed, never created

`perceivedPsf` normalises the PSF to **unit sum**. Convolving with a
non-negative, unit-sum kernel is a weighted average: every output pixel lies
between the darkest and the brightest input pixels, and the total is unchanged.
For a white letter on black, the result stays within $[0, 1]$ and keeps exactly
the letter's light. An aberrated eye does not make the letter dimmer; it spreads
it out. All three properties are tests.

## The optotype

The Snellen E is drawn on its standard 5 × 5 grid — a spine and three bars, each
stroke one fifth of the letter height. A 20/20 (6/6) letter subtends 5
arcminutes, so each stroke is 1 arcminute, which is the classical resolution
limit the chart is built around:

| Letter | Height | Stroke | Pixels at 0.1′ |
|---|---|---|---|
| 20/20 | 5′ | 1′ | 50, strokes of 10 |
| 20/40 | 10′ | 2′ | 100, strokes of 20 |
| 20/100 | 25′ | 5′ | 250, strokes of 50 |

Each pixel holds the **fraction of its area** the letter covers, computed
exactly from the overlap of the pixel square with each stroke. At the
simulator's sampling the strokes fall on pixel boundaries and the letter is
pure 0 and 1; at any other size it keeps the right amount of light rather than a
rounded one. The orientation of a tumbling E is a quarter-turn rotation of the
strokes about the letter centre.

## What the patient perceives

`computePsf` returns the far field of light **leaving** the eye, in the
examiner's axes — the convention of aberrometry. Two changes turn it into what
the patient sees.

**Reciprocity rotates it by 180°.** Light paths are reversible, so the
directions the fovea collects light from are the directions its own light
leaves along. If the fovea's light leaves downwards, the fovea is in effect
looking downwards, and a point straight ahead lands on the retina where an
object *above* would. The perceived spread is the exit PSF reflected through
the centre.

**The change of viewpoint mirrors it in x.** The examiner faces the patient, so
the examiner's right is the patient's left.

A 180° rotation followed by a mirror in $x$ is a **mirror in $y$ alone**, which is
all `perceivedPsf` does. Two consequences, both tested with a tilt whose effect
can be predicted unambiguously:

- a positive vertical tilt sends the exit light down and makes a point appear
  **raised**; a whole letter moves up by exactly the tilt;
- a horizontal tilt keeps its column on screen, because the rotation and the
  change of viewpoint cancel horizontally.

Removing the mirror leaves every other test in the module passing. Only the
orientation tests notice — the same pattern as the sign of the pupil function in
[psf.md](psf.md#orientation-and-sign).

## Three ways to show the image

The simulator currently offers three displays, kept side by side while they are
compared (Advanced shows the choice; Simple uses rays).

| Display | Physics | A perfect eye looks |
|---|---|---|
| **Rays** (default) | Geometrical optics, [`geometric.ts`](../src/core/geometric.ts) | Exactly sharp |
| **Waves, compensated** | Wave optics with the perfect eye's diffraction filtered out | Nearly sharp, slightly soft |
| **Optical image** | Wave optics, the light on the retina | Visibly soft at 20/20 |

### Rays

Each point of the pupil sends a ray perpendicular to the wavefront, so its
angular deviation is $-\nabla W$. Binning about 385 000 rays on the angular grid
gives the geometric PSF — the limit of wave optics as $\lambda \to 0$. A perfect
eye sends every ray to one point, so its letter is exactly the letter.

Rays from the pupil's rim count for less. That is the **Stiles–Crawford effect**:
cones respond best to light through the pupil centre, by a factor
$10^{-0.05 r^2}$ at $r$ mm. It belongs to seeing rather than to the light on the
retina, so the wave displays leave it out.

The slope is evaluated exactly. A Zernike polynomial of order $n$ is a
polynomial of degree $n$ in $x$ and $y$, so each mode is converted once, by a
least-squares fit that is exact up to rounding, into monomial weights; the
gradient of $W$ is then a polynomial evaluated at each ray.

Geometrical optics is accurate when the aberration spans several wavelengths —
refractive errors, keratoconus — and understates blur only for aberrations well
below a wavelength, which vision barely notices. Rays also have **no phase to
alias**: rays that miss the grid are dropped rather than wrapped, and a
dropped ray could never have reached the view anyway, however strong the
aberration.

Two models of the same physics must agree where both are valid. The **centroid
theorem** of Fourier optics says the centroid of the PSF is the mean ray
direction, $-\overline{\nabla W}$. For 0.15 µm of vertical coma over 4 mm the
exact value is $\sqrt8 \cdot 0.15 / 2 = 0.212$ mrad. The ray PSF matches it to
two decimals; the wave PSF agrees in direction and to within 10 %, the shortfall
being its periodic grid wrapping the comet's tail round.

## Perceived and optical images

The optical image of even a perfect eye is soft. At a 4 mm pupil the Airy
radius is 0.58′ and the 10–90 % width of an edge is 0.63′, against the 1′
stroke of a 20/20 letter: the stroke peaks at 90 % of white, with about 4 % of
the light half an arcminute outside it. This was checked against an independent
integral of the Airy pattern (0.45′ simulated against 0.42′ theoretical at
6 mm). Magnified a hundred times and encoded faithfully for the screen, it looks
far blurrier than anything a person with perfect optics experiences.

That is because vision does not perceive it. Foveal cones are spaced about
0.5′ apart, about the size of the Airy disc, and the visual system adapts to the
blur of its own optics (Artal et al., 2004). So the simulator's default display
is **perceived**: it removes the blur of a perfect eye with the same pupil and
keeps only what the aberrations add. In the frequency domain the scene is
filtered by

$$H = (1+\varepsilon)\,\frac{\mathrm{OTF}_{\text{eye}}\,\overline{\mathrm{OTF}_{\text{perfect}}}}{|\mathrm{OTF}_{\text{perfect}}|^2 + \varepsilon}$$

a Wiener filter against the perfect eye's diffraction. Its properties are
tested:

- $H(0) = 1$, so light is conserved;
- $|H| \le 1$ everywhere, because aberrations can never raise the MTF above the
  diffraction limit — nothing is amplified;
- for a perfect eye $H$ exceeds the optical MTF wherever that MTF is above
  $\varepsilon$, so its letter comes through sharper than its optical image;
- an aberrated eye is still blurred: only diffraction is compensated.

**Choosing ε.** A small $\varepsilon$ restores contrast almost to the cut-off but
cuts abruptly, and the abrupt cut rings (Gibbs). Measured on a perfect 20/20
letter:

| ε | Overshoot (4 mm) | Undershoot | Stroke centre, 4 mm |
|---|---|---|---|
| 0.01 | +14 % | −12 % | 0.98 |
| 0.1 | +6 % | −6 % | 1.01 |
| **0.3** | **none** | **−0.3 %** | **0.97** |

At 0.3 the filter never sharpens beyond the original, which is also the more
plausible behaviour for a perceptual compensation. The cost is a small pupil: at
2 mm, where the Airy disc (1.16′) is wider than the stroke, a perfect eye's
stroke reaches 0.83.

This is a **model of perception**, simple and stated as such. The optical image
stays available as a choice in Advanced, labelled as the light on the retina.

## References

- Artal, P., Chen, L., Fernández, E. J., Singer, B., Manzanera, S. & Williams,
  D. R. (2004). *Neural compensation for the eye's optical aberrations.* Journal
  of Vision 4(4), 281–287.

## A light at night

The lamp is a 15 cm disc, about a headlight, 10 to 500 m away. A ghost sits at a
fixed **angle** from its source, while the lamp's own angle shrinks with distance:
near by they overlap into a blur, far away they come apart. A real lamp is far
brighter than any screen, so its luminance is multiplied and the image clipped at
white, which is what makes faint halos visible.

**Starbursts** come from the aberrations. Spherical aberration spreads the light of
a wide pupil outwards, and small departures from symmetry gather it into lines:
caustics of the wavefront (Xu et al., 2019; Barbero et al., 2026). The number of
lines follows the finest structure round the pupil. Replacing the crystalline lens
with a plastic one halves it, so much of that structure is in the lens, too fine
for an aberrometer.

It is modelled as a ripple $a\,(r/3)^4\cos m\theta$ added to the rays. Lines form
when the ripple is about $4/m^2$ of the spherical error, only 0.06 µm for twenty
lines. Its strength and number are set by eye. The starburst's size is a prediction:
with 0.5 µm of spherical aberration over 6 mm, as after some LASIK, about 1.6° across
at 7 mm, against a measured 1.5° in highly aberrated eyes (Xu et al., 2018).

- Xu, R. et al. (2019). *Psychophysical study of the optical origin of starbursts.*
  JOSA A 36(4), B97–B102. doi:10.1364/JOSAA.36.000B97
- Xu, R. et al. (2018). *Reducing starbursts in highly aberrated eyes with pupil
  miosis.* Ophthalmic and Physiological Optics 38(1), 26–36. doi:10.1111/opo.12420
- Barbero, S. et al. (2026). *An explanation of the number of peaks and symmetries of
  starbursts.* Scientific Reports 16, 28404. doi:10.1038/s41598-026-53243-7

## Performance

On the simulator's 1024 × 1024 grid a frame costs one forward and one inverse
transform for the convolution, plus the PSF. Measured in Node on a desktop
machine: about 100 ms as rays and 150 to 190 ms as waves, with several hundred
more when the pupil changes in a wave display. It all runs in a Web Worker.

## What is not modelled

Beyond the compensation of diffraction above, cone sampling, contrast
sensitivity and adaptation to an eye's *own aberrations* all change what is
finally perceived, and none of them is modelled. A long-standing keratoconus
eye, for instance, has partly adapted to its coma, which the simulation does not
credit. The display is also not the
retina: the simulator magnifies the image so that a 5-arcminute letter is
visible at all, and says so.
