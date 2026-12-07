# EyeWave — theory notes

Background material for the physics implemented in [`src/core/`](../src/core/).
Code comments stay short and practical; the reasoning, derivations and
convention choices live here.

| Document | Covers | Implements |
|---|---|---|
| [conventions.md](conventions.md) | Units, coordinate system, branded types, reference wavelengths | [`units.ts`](../src/core/units.ts) |
| [zernike.md](zernike.md) | The Zernike basis: indexing, radial polynomials, normalisation, orthonormality, numerics | [`zernike.ts`](../src/core/zernike.ts) |
| [refraction.md](refraction.md) | Sphere/cylinder/axis, power vectors, and their exact correspondence with second-order Zernike terms | [`refraction.ts`](../src/core/refraction.ts) |
| [wavefront.md](wavefront.md) | Sampling W over the pupil, precomputed basis, orientation, RMS and peak-to-valley | [`wavefront.ts`](../src/core/wavefront.ts) |
| [pupil-scaling.md](pupil-scaling.md) | Rescaling coefficients between pupil sizes, why modes mix, and night myopia | [`pupilScaling.ts`](../src/core/pupilScaling.ts) |
| [fft.md](fft.md) | The discrete Fourier transform, Cooley–Tukey, bit reversal, 2-D separability, verification | [`fft.ts`](../src/core/fft.ts) |
| [psf.md](psf.md) | Pupil function, sampling and padding, fixed angular grid, Strehl, orientation, aliasing | [`psf.ts`](../src/core/psf.ts) |
| [simulation.md](simulation.md) | Convolution with the PSF, circularity, unit-sum normalisation, the Snellen E, the patient's view | [`optotype.ts`](../src/core/optotype.ts), [`convolution.ts`](../src/core/convolution.ts) |
| [validation.md](validation.md) | How the results compare with numpy, the clock-dial rule and measured acuity, and the known limits | [`validation.test.ts`](../tests/validation.test.ts) |
| [interface.md](interface.md) | The simulator's state, the three pupils, the clinic-pupil prescription, presets and their sources | [`src/app/`](../src/app/) |

## Notation used throughout

| Symbol | Meaning | Units |
|---|---|---|
| $W$ | Wavefront error (optical path difference) | µm |
| $\rho, \theta$ | Normalised pupil coordinates, $\rho \in [0,1]$ | — |
| $r$ | Physical pupil radius | mm |
| $\lambda$ | Wavelength | µm |
| $c_n^m$ | Zernike coefficient of mode $(n,m)$ | µm |
| $S, C, \alpha$ | Sphere, cylinder, axis | D, D, degrees |
| $M, J_0, J_{45}$ | Power vector components | D |
