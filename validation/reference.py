"""Independent numpy calculation of the PSF and MTF of one aberrated eye.

Shares no code with src/: the Zernike terms are textbook Cartesian formulas.
Run `python validation/reference.py` (needs numpy) to rewrite reference.json,
which tests/validation.test.ts compares with the TypeScript engine.
"""

import json
from pathlib import Path

import numpy as np

N, M = 128, 32  # transform grid, samples across the pupil
WAVELENGTH = 0.555  # µm

axis = (np.arange(N) + 0.5 - N / 2) / (M / 2)
x, y = np.meshgrid(axis, -axis)  # row 0 is the top
r2 = x**2 + y**2

# OSA index: coefficient in µm, and the mode written out in x and y.
terms = {
    4: (0.12, np.sqrt(3) * (2 * r2 - 1)),
    3: (-0.07, np.sqrt(6) * 2 * x * y),
    5: (0.05, np.sqrt(6) * (x**2 - y**2)),
    6: (0.06, np.sqrt(8) * (3 * x**2 * y - y**3)),
    7: (-0.11, np.sqrt(8) * (3 * r2 - 2) * y),
    8: (0.04, np.sqrt(8) * (3 * r2 - 2) * x),
    12: (0.08, np.sqrt(5) * (6 * r2**2 - 6 * r2 + 1)),
    14: (0.03, np.sqrt(10) * (x**4 - 6 * x**2 * y**2 + y**4)),
}
wavefront = sum(c * z for c, z in terms.values())
inside = r2 <= 1
pupil = inside * np.exp(-2j * np.pi * wavefront / WAVELENGTH)
psf = np.abs(np.fft.fftshift(np.fft.fft2(pupil))) ** 2 / inside.sum() ** 2
mtf = np.abs(np.fft.fft2(psf)) / psf.sum()

c = N // 2
Path(__file__).with_name("reference.json").write_text(
    json.dumps(
        {
            "size": N,
            "pupilSamples": M,
            "wavelength": WAVELENGTH,
            "coefficients": {j: v for j, (v, _) in terms.items()},
            "strehl": psf.max(),
            "psfCentre": psf[c - 8 : c + 8, c - 8 : c + 8].ravel().tolist(),
            "mtfHorizontal": mtf[0, : M + 1].tolist(),
            "mtfVertical": mtf[: M + 1, 0].tolist(),
        }
    )
    + "\n"
)
