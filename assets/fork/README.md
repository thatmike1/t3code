# Fork icons

The default desktop icon is `paint-icon-1024.png`. Scribble and Off share it, Cats has its own. Each style in `FORK_ARTWORK` in `packages/contracts/src/settings.ts` names one desktop icon, its own or a shared one, and two theme records. Add the PNG and sizes here and the web assets under `apps/web/public/fork-artwork`, then add one registry entry. The strip tiles sideways at 80 px tall. The split surfaces accept CSS backgrounds (a colour or an image). The side arrow is its own picture, or a mask when it has an `ink`.

Paint is pixel art on a grid. Its web files hold one pixel per cell and are shown at two screen pixels each, so size them only in whole steps. The icon is 64 × 64 cells: 64 px and up scale without smoothing (`-filter point`), smaller sizes with Lanczos.

Regenerate the Windows ICO from the repository root with ImageMagick:

```sh
cd assets/fork/sizes && convert paint-icon-{256,128,64,48,32,16}.png ../paint-windows.ico
```

`sizes/` holds the same icons pre-scaled for the hicolor theme. On Linux the app copies them over themed icons already installed as `hicolor/<size>/apps/com.t3tools.T3Code.png` or `t3code.png`, for launchers whose `Icon=` is a theme name rather than a path. Regenerate them with:

```sh
for a in paint cats; do for s in 16 22 24 32 48 64 128 256 512; do f=Lanczos; [ $a = paint ] && [ $((s % 64)) = 0 ] && f=point; magick assets/fork/$a-icon-1024.png -filter $f -resize ${s}x${s} -strip assets/fork/sizes/$a-icon-$s.png; done; done
```
