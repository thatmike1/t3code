# Fork icons

The default desktop icon is `paint-icon-1024.png`. Scribble and Off share it, Cats has its own. Each style in `FORK_ARTWORK` in `packages/contracts/src/settings.ts` names one desktop icon, its own or a shared one, and two theme records. Add the PNG and sizes here and the web assets under `apps/web/public/fork-artwork`, then add one registry entry. The strip tiles at 1024 × 160. The split surfaces accept CSS backgrounds (a colour or an image). The side arrow is either the upright one rotated by 45 degrees, or its own picture without `rotate`.

Regenerate the Windows ICO from the repository root with ImageMagick:

```sh
convert assets/fork/paint-icon-1024.png -define icon:auto-resize=256,128,64,48,32,16 assets/fork/paint-windows.ico
```

`sizes/` holds the same icons pre-scaled for the hicolor theme. On Linux the app copies them over themed icons already installed as `hicolor/<size>/apps/com.t3tools.T3Code.png` or `t3code.png`, for launchers whose `Icon=` is a theme name rather than a path. Regenerate them with:

```sh
for a in paint cats; do for s in 16 22 24 32 48 64 128 256 512; do magick assets/fork/$a-icon-1024.png -filter Lanczos -resize ${s}x${s} -strip assets/fork/sizes/$a-icon-$s.png; done; done
```
