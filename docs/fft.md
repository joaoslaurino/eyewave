# The fast Fourier transform

Implemented by [`src/core/fft.ts`](../src/core/fft.ts).

The point spread function is the squared modulus of the Fourier transform of
the pupil function. Everything optical in the simulator from here on — the PSF,
the MTF, convolution with a scene — goes through that transform, so it is
written by hand and verified independently rather than taken from a library.

## Definition and conventions

For a sequence $x_0, \dots, x_{N-1}$ the discrete Fourier transform is

$$X_k = \sum_{n=0}^{N-1} x_n\, e^{-2\pi i\, kn/N}, \qquad k = 0, \dots, N-1$$

and its inverse is

$$x_n = \frac{1}{N} \sum_{k=0}^{N-1} X_k\, e^{+2\pi i\, kn/N}$$

Three choices are made here, and each one is a convention rather than a fact:

| Choice | Adopted | Reason |
|---|---|---|
| Sign of the forward exponent | $-$ | Matches numpy, FFTW and most optics texts, so fixtures compare directly |
| Normalisation | $1/N$ on the inverse only | The forward transform equals the plain sum, which is what the tests check against |
| Index origin | DC at index 0 | Natural for the algorithm; `fftShift2d` recentres it for display |

The two directions differ only in the sign of the exponent, so a single routine
serves both: `FORWARD = -1` and `INVERSE = +1` are that sign, and the inverse
applies the $1/N$ afterwards.

Normalisation matters for physics, not just tidiness. Energy conservation
(Parseval) reads

$$\sum_n |x_n|^2 = \frac{1}{N} \sum_k |X_k|^2$$

and the Strehl ratio, in Phase 2, is a ratio of peak intensities that is only
meaningful if both PSFs were computed with the same scaling.

## Why a fast algorithm is needed

The definition costs $N$ complex multiplications for each of $N$ outputs, so
$O(N^2)$. A 2-D transform of an $N \times N$ grid done the same way is $O(N^4)$:
for a $256 \times 256$ pupil that is about $4 \times 10^9$ multiplications per
frame, far beyond real time.

The Cooley–Tukey algorithm computes exactly the same numbers in
$O(N \log_2 N)$. For $N = 256$ a 1-D transform drops from $65\,536$ complex
multiplications to $1\,024$. It is not an approximation — it is the same sum,
reorganised so that work shared between outputs is done once.

## Splitting into even and odd samples

Write $W_N = e^{-2\pi i/N}$ for the **twiddle factor**, and suppose $N$ is even.
Separate the sum into even and odd indices:

$$X_k = \sum_{m=0}^{N/2-1} x_{2m}\, W_N^{2mk} \;+\; W_N^{k} \sum_{m=0}^{N/2-1} x_{2m+1}\, W_N^{2mk}$$

Since $W_N^2 = W_{N/2}$, each sum is itself a DFT of length $N/2$. Calling them
$E_k$ and $O_k$:

$$X_k = E_k + W_N^k\, O_k$$

Both $E$ and $O$ have period $N/2$, and $W_N^{k + N/2} = -W_N^k$. So the second
half of the output comes from the same two numbers with a sign change:

$$\boxed{\;X_k = E_k + W_N^k O_k, \qquad X_{k+N/2} = E_k - W_N^k O_k\;}$$

That pair is the **butterfly**: one complex multiplication produces two outputs.
Applying the split recursively until the length is 1 (where the transform is
the identity) gives $\log_2 N$ levels of $N/2$ butterflies each. This is why the
length must be a power of two — every level halves it.

## From recursion to loops

A recursive implementation would allocate new arrays at every level. The
version in the code works **in place** in a single buffer, which needs two
observations.

### Bit reversal

Follow which original sample ends up where after repeatedly splitting into even
and odd. Index 6 in a length-8 sequence is `110` in binary. The first split asks
for the last bit (0, so even half), the next for the middle bit, and so on — the
recursion reads the index bits **backwards**. Its final position is the
bit-reversed index, `011` = 3.

| Index | Binary | Reversed | Position |
|---|---|---|---|
| 0 | 000 | 000 | 0 |
| 1 | 001 | 100 | 4 |
| 2 | 010 | 010 | 2 |
| 3 | 011 | 110 | 6 |
| 4 | 100 | 001 | 1 |
| 5 | 101 | 101 | 5 |
| 6 | 110 | 011 | 3 |
| 7 | 111 | 111 | 7 |

Permuting the data into this order once, up front, means the levels can then be
processed from the smallest up as plain loops over neighbouring elements.
`bitReverse` swaps each pair once (the `i < j` guard), and keeps `j` equal to the
reversal of `i` by counting in reversed binary: adding one from the top bit
downwards, with the carry moving to the right.

### The stages

After the permutation, the stage of length `len` (2, 4, 8, …, $N$) combines
adjacent blocks of `len/2` already-transformed samples. Inside a block, element
`j` of the first half and element `j` of the second half form one butterfly, with
twiddle $W_{\text{len}}^j$.

All stages share one table. Because $W_{\text{len}}^j = W_N^{\,j N/\text{len}}$,
the twiddle for any stage is entry `j * step` of the table for the full length,
with `step = N / len`.

## Twiddle accuracy

The table holds $\cos(2\pi k/N)$ and $\sin(2\pi k/N)$ for $k < N/2$, each
computed directly with `Math.cos` and `Math.sin`.

A faster alternative generates them by repeated multiplication by $W_N$, but
every multiplication adds a rounding error and the errors accumulate along the
table: after $k$ steps the error grows roughly in proportion to $k$. Computing
each entry independently keeps every one accurate to the last bit. The table is
cached per length, and a 2-D transform calls the 1-D routine $2N$ times, so its
cost disappears immediately.

## Two dimensions

The 2-D transform needs no new algorithm. The kernel factorises:

$$e^{-2\pi i (ux + vy)/N} = e^{-2\pi i\, ux/N}\; e^{-2\pi i\, vy/N}$$

so the 2-D sum is a 1-D transform along every row followed by a 1-D transform
along every column. The cost is $2N$ transforms of length $N$, or
$O(N^2 \log N)$ in total.

The grid is stored **row-major**: sample $(x, y)$ sits at index $y N + x$. Rows
are therefore contiguous and are transformed through `subarray` views without
copying. Columns are strided by $N$, so each is copied into a scratch buffer,
transformed and written back. That gather–scatter is the slower half of the
work and the first target if performance ever needs attention.

## Storage layout

Complex data is held as **two separate arrays**, `re` and `im`, rather than
interleaved as `[re0, im0, re1, im1, …]`. This suits the pipeline at both ends:
the pupil function is built from an amplitude and a phase in a single pass, and
the irradiance read back out (`magnitudeSquared`) is a plain `Float64Array` ready
for the renderer. JavaScript has no native complex type, so either layout is
equally fast to compute with; the split one is simply easier to read.

## Centring the spectrum

The algorithm puts the zero frequency at index 0. On a 2-D grid that places the
centre of a PSF at the four corners, split into quarters. `fftShift2d` swaps
diagonally opposite quadrants so that index $(N/2, N/2)$ holds the zero
frequency. For an even $N$ the operation is its own inverse — applying it twice
restores the original grid.

## How it is verified

The strategy is the one used for the Zernike basis: compare against a second
implementation derived by a different route, then check identities that must
hold regardless of the input.

**The reference.** [`tests/helpers/dft.ts`](../tests/helpers/dft.ts) is the
definition transcribed literally, $O(N^2)$ in 1-D and $O(N^4)$ in 2-D. It shares
no structure with the fast algorithm — no bit reversal, no butterflies, no
table — so a mistake in one is very unlikely to be reproduced in the other. The
fast transform must agree with it to $10^{-9}$ for every length from 2 to 256 and
in both directions.

**Analytic cases.** Results known in closed form, which pin down the
conventions:

- a delta at the origin transforms to a constant, and a constant to a delta of
  height $N$ (normalisation);
- a delta at index 1 transforms to $e^{-2\pi i k/N}$ (the sign of the exponent);
- $e^{+2\pi i k_0 n/N}$ lands entirely in bin $k_0$;
- a real, even sequence has a purely real spectrum (indexing in the butterfly).

**Identities.** Round trip through the inverse, linearity, Parseval's theorem,
and in 2-D the separability property $f(x,y) = g(x)h(y) \Rightarrow
F(u,v) = G(u)H(v)$, which is exactly what justifies doing rows then columns.

The random inputs come from a seeded generator, so a failure is always
reproducible.

## What this module does not decide

The FFT is pure mathematics: it knows nothing of millimetres or arcminutes.
How large the pupil is on the grid, how much zero padding surrounds it, and
therefore what angle each output sample represents, belong to the PSF stage.
Those choices set the resolution of the PSF and whether it is aliased, and are
documented with it.

## References

- Cooley, J. W. & Tukey, J. W. (1965). *An algorithm for the machine calculation
  of complex Fourier series.* Mathematics of Computation 19(90), 297–301.
- Press, W. H. et al. (2007). *Numerical Recipes*, 3rd ed., ch. 12. Cambridge
  University Press.
- Goodman, J. W. (2017). *Introduction to Fourier Optics*, 4th ed. W. H. Freeman.
