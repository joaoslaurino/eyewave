# Does it match reality?

The other tests check that the mathematics is right. These check it against an
independent program and against what is known about real eyes. All of them run
in [`tests/validation.test.ts`](../tests/validation.test.ts).

## Another program

[`validation/reference.py`](../validation/reference.py) computes the PSF, Strehl
ratio and MTF of an eye with eight aberrations in numpy, with the Zernike terms
written out by hand. The TypeScript engine agrees to ten decimal places.

## Astigmatism: the clock-dial rule

Opticians show an astigmatic patient a clock dial: the hour of the sharpest line
times 30 is the axis of the minus cylinder. The simulated blur follows the rule
at all six hours, in the patient's view.

## Visual acuity

A simple reader looks for the smallest tumbling E whose blurred image still
matches its own direction better than the other three. It is set once, so that a
normal eye reads 20/16 at 4 mm. Everything below is then a prediction, compared
with Smith's fit to clinical studies, MAR = √(1 + (0.65 · pupil · defocus)²):

| Defocus | 3 mm | Smith | 4 mm | Smith | 6 mm | Smith |
|---|---|---|---|---|---|---|
| 0.25 D | 20/24 | 20/22 | 20/30 | 20/24 | 20/40 | 20/28 |
| 0.5 D | 20/40 | 20/28 | 20/45 | 20/33 | 20/57 | 20/44 |
| 1 D | 20/71 | 20/44 | 20/74 | 20/56 | 20/88 | 20/81 |
| 2 D | 20/134 | 20/81 | 20/105 | 20/106 | 20/142 | 20/157 |
| 3 D | 20/111 | 20/119 | 20/138 | 20/157 | 20/188 | 20/235 |

Thirteen of fifteen are within two chart lines, the worst is 2.2, and the average
error is 1.0. The simulator tends to be **pessimistic between 0.5 and 2 D at
small pupils**: real eyes also squint and have more depth of focus.

A normal eye reads 20/14 at 3 mm, 20/26 at 6 mm and, extrapolated, 20/39 at 8 mm.

## Known limits

- **"With best glasses" is not always the sharpest lens.** It removes the
  second-order Zernike terms at the current pupil, as aberrometers do. With
  strong spherical aberration and a wide pupil another sphere can be up to about
  three lines better, and real glasses do not change when the pupil does.
- **Above the measured pupil** the aberrations are extrapolated and tend to come
  out too strong.
- **Corneas after laser surgery** are smooth inside the treated zone and steep at
  its edge, a shape polynomials describe poorly. In a synthetic example over a
  6 mm pupil, flat to 4 mm, 58 % of the light stays sharp. Fourth order shows 7 %
  and sixth order 41 %, so enter the 5th and 6th orders if the report has them.
  "With best glasses" refocuses for the whole pupil and loses the sharp centre, so
  "Without glasses" can be closer for an eye that sees well without them.
- **Accommodation** is an average for the age: half of Hofstetter's 18.5 − 0.3 × age.
  Individuals vary by a few dioptres.
- **Adaptation** to one's own long-standing aberrations is not modelled.

## Where the presets come from

- **Normal:** Salmon & van de Pol (2006), 2560 eyes. Only the three largest modes
  are used, so the total, 0.22 µm, is below the population mean of 0.33 µm.
- **Keratoconus:** Pantanelli et al. (2007) found a mean higher-order RMS of
  2.24 µm over 6 mm, with vertical coma the dominant term, and Maeda et al.
  (2002) found 2.03 µm. The preset's −1.0 µm of coma is a **milder than average**
  case. The sign is the usual one for a cone below the centre of the cornea, but
  neither abstract states it.

## Reports of the cornea alone

The average cornea has +0.274 µm of spherical aberration over 6 mm (Beiko et al.,
2007, 696 eyes) and the average whole eye 0.13 µm, so a typical lens contributes
about −0.14 µm. "Report of the cornea only" adds that, scaled to the exam's pupil.
The lens still compensates part of it after myopic LASIK (Benito et al., 2009), but
loses the ability with age (Artal et al., 2002), which is not modelled.

## References

- Thibos, L. N. et al. (2004). *Accuracy and precision of objective refraction from
  wavefront aberrations.* Journal of Vision 4(4), 329–351. doi:10.1167/4.4.9
- Beiko, G. H. et al. (2007). Journal of Cataract and Refractive Surgery 33(5),
  848–858. doi:10.1016/j.jcrs.2007.01.035
- Benito, A. et al. (2009). *Laser in situ keratomileusis disrupts the aberration
  compensation mechanism of the human eye.* American Journal of Ophthalmology
  147(3), 424–431. doi:10.1016/j.ajo.2008.09.027
- Artal, P. et al. (2002). JOSA A 19(1), 137–143. doi:10.1364/josaa.19.000137
- Smith, G. (1991). *Relation between spherical refractive error and visual
  acuity.* Optometry and Vision Science 68(8), 591–598. Formula taken from later
  papers that quote it.
- Pantanelli, S. et al. (2007). Ophthalmology 114(11), 2013–2021.
  doi:10.1016/j.ophtha.2007.01.008
- Maeda, N. et al. (2002). Ophthalmology 109(11), 1996–2003.
  doi:10.1016/s0161-6420(02)01279-4
- Salmon, T. O. & van de Pol, C. (2006). Journal of Cataract and Refractive
  Surgery 32(12), 2064–2074. doi:10.1016/j.jcrs.2006.07.022
