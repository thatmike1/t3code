import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopAssets from "./DesktopAssets.ts";
import * as DesktopLinuxUrlHandler from "./DesktopLinuxUrlHandler.ts";

interface RecordedRegistration {
  readonly directories: string[];
  readonly files: Array<{ readonly path: string; readonly content: string }>;
  readonly commands: Array<{ readonly command: string; readonly args: ReadonlyArray<string> }>;
  readonly copies: Array<{ readonly source: string; readonly destination: string }>;
  readonly icons: Array<{ readonly path: string; readonly bytes: ReadonlyArray<number> }>;
  readonly renames: Array<{ readonly from: string; readonly to: string }>;
  readonly links: Array<{ readonly target: string; readonly path: string }>;
  readonly touched: string[];
}

const ICON_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const HANDLER_PATH = "/home/alice/.local/share/com.t3tools.T3Code/open-url";
const CURRENT_HANDLER = DesktopLinuxUrlHandler.renderAppImageUrlHandler({
  appImagePath: "/home/alice/Applications/T3-Code.AppImage",
  executablePath: process.execPath,
  pid: process.pid,
  t3Home: Option.none(),
});

const makeEnvironment = (path: Path.Path, overrides: Record<string, unknown> = {}) =>
  DesktopEnvironment.DesktopEnvironment.of({
    platform: "linux",
    isPackaged: true,
    isDevelopment: false,
    displayName: "T3 Code (Alpha)",
    linuxDesktopEntryName: "com.t3tools.T3Code.desktop",
    linuxApplicationsDir: "/home/alice/.local/share/applications",
    desktopLauncherPath: Option.none(),
    appImagePath: Option.some("/home/alice/Applications/T3-Code.AppImage"),
    configuredT3Home: Option.none(),
    path,
    ...overrides,
  } as unknown as DesktopEnvironment.DesktopEnvironment["Service"]);

const mockProcess = (exitCode: number, stalled = false) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: stalled ? Effect.never : Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
    exitStatus: stalled
      ? Effect.never
      : Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(exitCode) }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: Stream.empty,
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });

const layerHandler = (
  recorded: RecordedRegistration,
  input: {
    readonly environment?: Record<string, unknown>;
    readonly processSpawner?: ChildProcessSpawner.ChildProcessSpawner["Service"];
    readonly updateDesktopDatabaseExitCode?: number;
    readonly updateDesktopDatabaseStalled?: boolean;
    readonly updateDesktopDatabaseStarted?: Deferred.Deferred<void>;
    readonly xdgMimeExitCode?: number;
    readonly writeError?: PlatformError.PlatformError;
    readonly existingEntry?: string;
    readonly existingHandler?: string;
    readonly iconSource?: string;
    readonly settings?: ClientSettings;
    readonly iconWriteError?: PlatformError.PlatformError;
    readonly existingPaths?: ReadonlyArray<string>;
    /** fork: files by path, read, written and copied like a disk */
    readonly disk?: Map<string, Uint8Array>;
    /** fork: what resolveResourcePath finds for the bundled 256 px theme icon */
    readonly bundledThemeIcon?: string;
  } = {},
) =>
  DesktopLinuxUrlHandler.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.effect(
          DesktopEnvironment.DesktopEnvironment,
          Path.Path.pipe(
            Effect.map((path) => makeEnvironment(path, input.environment)),
            Effect.provide(Path.layer),
          ),
        ),
        DesktopClientSettings.layerTest(Option.fromUndefinedOr(input.settings)),
        Layer.succeed(DesktopAssets.DesktopAssets, {
          resolveArtworkIconPath: () => Effect.succeed(Option.fromUndefinedOr(input.iconSource)),
          iconPaths: Effect.succeed({
            png: Option.fromUndefinedOr(input.iconSource),
            ico: Option.none(),
            icns: Option.none(),
          }),
          resolveResourcePath: (fileName) =>
            Effect.succeed(
              fileName === "icons/256x256.png"
                ? Option.fromUndefinedOr(input.bundledThemeIcon)
                : Option.none(),
            ),
        }),
        FileSystem.layerNoop({
          exists: (path) =>
            Effect.succeed(
              (input.existingPaths?.includes(path) ?? false) || (input.disk?.has(path) ?? false),
            ),
          utimes: (path) =>
            Effect.sync(() => {
              recorded.touched.push(path);
            }),
          copyFile: (source, destination) =>
            Effect.sync(() => {
              recorded.copies.push({ source, destination });
              const bytes = input.disk?.get(source);
              if (bytes) input.disk?.set(destination, bytes);
            }),
          readFile: (path) =>
            input.disk?.has(path)
              ? Effect.succeed(input.disk.get(path)!)
              : path === input.iconSource
                ? Effect.succeed(ICON_BYTES)
                : Effect.fail(
                    PlatformError.systemError({
                      _tag: "NotFound",
                      module: "FileSystem",
                      method: "readFile",
                      pathOrDescriptor: path,
                    }),
                  ),
          writeFile: (path, bytes) =>
            input.iconWriteError
              ? Effect.fail(input.iconWriteError)
              : Effect.sync(() => {
                  recorded.icons.push({ path, bytes: [...bytes] });
                  input.disk?.set(path, bytes);
                }),
          readFileString: (path) =>
            Effect.succeed(
              path === HANDLER_PATH
                ? (input.existingHandler ?? CURRENT_HANDLER)
                : (recorded.files.findLast((file) => file.path === path)?.content ??
                    input.existingEntry ??
                    ""),
            ),
          symlink: (target, path) =>
            Effect.sync(() => {
              recorded.links.push({ target, path });
            }),
          rename: (from, to) =>
            Effect.sync(() => {
              recorded.renames.push({ from, to });
            }),
          makeDirectory: (path) =>
            Effect.sync(() => {
              recorded.directories.push(path);
            }),
          writeFileString: (path, content) =>
            input.writeError
              ? Effect.fail(input.writeError)
              : Effect.sync(() => {
                  recorded.files.push({ path, content });
                }),
        }),
        Layer.succeed(
          ChildProcessSpawner.ChildProcessSpawner,
          ChildProcessSpawner.make((command) => {
            if (input.processSpawner) return input.processSpawner.spawn(command);
            const childProcess = command as unknown as {
              readonly command: string;
              readonly args: ReadonlyArray<string>;
            };
            if (childProcess.command === "update-desktop-database") {
              assert.isTrue(
                recorded.files.length > 0 || input.existingEntry !== undefined,
                "the desktop entry must exist before refreshing the MIME cache",
              );
            }
            recorded.commands.push({
              command: childProcess.command,
              args: childProcess.args,
            });
            const exitCode =
              childProcess.command === "update-desktop-database"
                ? (input.updateDesktopDatabaseExitCode ?? 0)
                : (input.xdgMimeExitCode ?? 0);
            const handle = mockProcess(
              exitCode,
              childProcess.command === "update-desktop-database" &&
                input.updateDesktopDatabaseStalled === true,
            );
            return childProcess.command === "update-desktop-database" &&
              input.updateDesktopDatabaseStarted
              ? Deferred.succeed(input.updateDesktopDatabaseStarted, undefined).pipe(
                  Effect.as(handle),
                )
              : Effect.succeed(handle);
          }),
        ),
      ),
    ),
  );

const runRegister = (
  recorded: RecordedRegistration,
  input: Parameters<typeof layerHandler>[1] = {},
) =>
  Effect.gen(function* () {
    const handler = yield* DesktopLinuxUrlHandler.DesktopLinuxUrlHandler;
    yield* handler.register;
  }).pipe(Effect.provide(layerHandler(recorded, input)));

const emptyRecording = (): RecordedRegistration => ({
  directories: [],
  files: [],
  commands: [],
  copies: [],
  icons: [],
  renames: [],
  links: [],
  touched: [],
});

describe("DesktopLinuxUrlHandler", () => {
  it.effect("replaces installed themed icons even when the desktop entry is read-only", () =>
    Effect.gen(function* () {
      const recorded = emptyRecording();
      const hicolor = "/home/alice/.local/share/icons/hicolor";
      const handler = yield* DesktopLinuxUrlHandler.DesktopLinuxUrlHandler.pipe(
        Effect.provide(
          layerHandler(recorded, {
            iconSource: "/bundle/fork/paint-icon-1024.png",
            writeError: PlatformError.systemError({
              _tag: "PermissionDenied",
              module: "FileSystem",
              method: "writeFileString",
            }),
            existingPaths: [
              "/bundle/fork/sizes/paint-icon-48.png",
              "/bundle/fork/sizes/paint-icon-512.png",
              `${hicolor}/48x48/apps/com.t3tools.T3Code.png`,
              `${hicolor}/48x48/apps/t3code.png`,
              `${hicolor}/512x512/apps/t3code.png`,
              `${hicolor}/icon-theme.cache`,
            ],
          }),
        ),
      );
      yield* handler.syncIcon("paint");
      assert.deepEqual(recorded.copies.slice(0, 3), [
        {
          source: "/bundle/fork/sizes/paint-icon-48.png",
          destination: `${hicolor}/48x48/apps/com.t3tools.T3Code.png`,
        },
        {
          source: "/bundle/fork/sizes/paint-icon-48.png",
          destination: `${hicolor}/48x48/apps/t3code.png`,
        },
        {
          source: "/bundle/fork/sizes/paint-icon-512.png",
          destination: `${hicolor}/512x512/apps/t3code.png`,
        },
      ]);
      assert.deepEqual(recorded.touched, [hicolor]);
      assert.deepEqual(recorded.commands, [
        { command: "gtk-update-icon-cache", args: ["-f", "-t", hicolor] },
      ]);
      assert.equal(recorded.files.length, 0);
    }),
  );

  it.effect(
    "switches the persistent icon and its own desktop entry without registering handlers again",
    () =>
      Effect.gen(function* () {
        const recorded = emptyRecording();
        const handler = yield* DesktopLinuxUrlHandler.DesktopLinuxUrlHandler.pipe(
          Effect.provide(
            layerHandler(recorded, { iconSource: "/bundle/fork/bonsai-icon-1024.png" }),
          ),
        );
        yield* handler.syncIcon("bonsai");
        assert.deepEqual(recorded.copies, []);
        assert.deepEqual(recorded.icons, [
          {
            path: "/home/alice/.local/share/icons/com.t3tools.T3Code.desktop.bonsai.png",
            bytes: [...ICON_BYTES],
          },
        ]);
        assert.equal(recorded.files.length, 1);
        assert.equal(
          recorded.files[0]?.path,
          "/home/alice/.local/share/applications/com.t3tools.T3Code.desktop",
        );
        assert.include(
          recorded.files[0]?.content ?? "",
          "Icon=/home/alice/.local/share/icons/com.t3tools.T3Code.desktop.bonsai.png",
        );
        assert.deepEqual(recorded.commands, []);
      }),
  );

  it.effect("restores the persisted Bonsai icon at startup", () =>
    Effect.gen(function* () {
      const recorded = emptyRecording();
      yield* runRegister(recorded, {
        settings: { ...DEFAULT_CLIENT_SETTINGS, forkArtwork: "bonsai" },
        iconSource: "/bundle/fork/bonsai-icon-1024.png",
      });
      assert.deepEqual(recorded.copies, []);
      assert.deepEqual(recorded.icons, [
        {
          path: "/home/alice/.local/share/icons/com.t3tools.T3Code.desktop.bonsai.png",
          bytes: [...ICON_BYTES],
        },
      ]);
      assert.include(
        recorded.files[0]?.content ?? "",
        "Icon=/home/alice/.local/share/icons/com.t3tools.T3Code.desktop.bonsai.png",
      );
    }),
  );

  // fork: registration installs the app-id theme icons after syncIcon, so they must carry the
  // chosen artwork too, or a Bonsai user's dock shows Paint.
  it.effect.each([
    { artwork: "bonsai", sized: true, expected: "bonsai" },
    { artwork: "bonsai", sized: false, expected: "bundled" },
    { artwork: "paint", sized: true, expected: "paint" },
  ] as const)(
    "leaves the $expected icon at both app-id aliases for $artwork artwork (sized: $sized)",
    ({ artwork, sized, expected }) =>
      Effect.gen(function* () {
        const recorded = emptyRecording();
        const apps = "/home/alice/.local/share/icons/hicolor/256x256/apps";
        const bytes = (value: number) => new Uint8Array([137, 80, 78, 71, value]);
        const icon = { bonsai: bytes(1), paint: bytes(2), bundled: bytes(3), stale: bytes(4) };
        const disk = new Map<string, Uint8Array>([
          [`/bundle/fork/${artwork}-icon-1024.png`, ICON_BYTES],
          ["/bundle/icons/256x256.png", icon.bundled],
          [`${apps}/com.t3tools.T3Code.png`, icon.stale],
          [`${apps}/com.t3tools.t3code.png`, icon.stale],
        ]);
        if (sized) disk.set(`/bundle/fork/sizes/${artwork}-icon-256.png`, icon[artwork]);
        yield* runRegister(recorded, {
          settings: { ...DEFAULT_CLIENT_SETTINGS, forkArtwork: artwork },
          iconSource: `/bundle/fork/${artwork}-icon-1024.png`,
          bundledThemeIcon: "/bundle/icons/256x256.png",
          disk,
        });
        assert.deepEqual(
          [...(disk.get(`${apps}/com.t3tools.T3Code.png`) ?? [])],
          [...icon[expected]],
        );
        assert.deepEqual(
          [...(disk.get(`${apps}/com.t3tools.t3code.png`) ?? [])],
          [...icon[expected]],
        );
      }),
  );

  it.each([
    { from: "T3-Code-0.1.8-x86_64.AppImage", to: "T3-Code-x86_64.AppImage", restored: true },
    { from: "T3-Code-x86_64.AppImage", to: "T3-Code-x86_64.AppImage", restored: false },
  ])("finds the launch path an update from $from to $to removed", ({ from, to, restored }) => {
    for (const dir of ["/home/alice/Applications", '/home/al ice/My "100%" $Apps\\x']) {
      const previous = dir + "/" + from;
      const previousEntry = DesktopLinuxUrlHandler.renderUrlHandlerDesktopEntry({
        displayName: "T3 Code (Beta)",
        execTarget: previous,
        scheme: "t3code",
      });
      assert.equal(
        DesktopLinuxUrlHandler.replacedVersionedAppImagePath({
          previousEntry,
          appImagePath: dir + "/" + to,
        }),
        restored ? previous : null,
      );
    }
  });

  it.effect(
    "writes the handler entry, refreshes the MIME cache, and claims the scheme default",
    () => {
      const recorded = emptyRecording();

      return Effect.gen(function* () {
        yield* runRegister(recorded);

        assert.deepEqual(recorded.directories, ["/home/alice/.local/share/applications"]);
        assert.equal(recorded.files.length, 1);
        assert.equal(
          recorded.files[0]?.path,
          "/home/alice/.local/share/applications/com.t3tools.T3Code.desktop",
        );
        assert.include(recorded.files[0]?.content, `Exec=${HANDLER_PATH} %U`);
        assert.include(recorded.files[0]?.content, "MimeType=x-scheme-handler/t3code;");
        assert.deepEqual(recorded.commands, [
          {
            command: "update-desktop-database",
            args: ["/home/alice/.local/share/applications"],
          },
          {
            command: "xdg-mime",
            args: ["default", "com.t3tools.T3Code.desktop", "x-scheme-handler/t3code"],
          },
        ]);
      });
    },
  );

  it.effect("routes AppImage links through a handler that reuses the running mount", () => {
    const recorded = emptyRecording();

    return Effect.gen(function* () {
      yield* runRegister(recorded, { existingHandler: "" });

      assert.equal(recorded.files[0]?.content, CURRENT_HANDLER);
      assert.notInclude(CURRENT_HANDLER, "T3CODE_HOME");
      assert.deepEqual(recorded.renames, [{ from: recorded.files[0]?.path, to: HANDLER_PATH }]);
      assert.include(recorded.files[1]?.content, `Exec=${HANDLER_PATH} %U`);

      const refreshed = emptyRecording();
      yield* runRegister(refreshed, {
        existingHandler: CURRENT_HANDLER,
        environment: { configuredT3Home: Option.some("/home/alice/T3's $HOME") },
      });
      assert.include(
        refreshed.files[0]?.content,
        `[ -n "$T3CODE_HOME" ] || export T3CODE_HOME='/home/alice/T3'"'"'s $HOME'`,
      );
      assert.deepEqual(refreshed.renames, [{ from: refreshed.files[0]?.path, to: HANDLER_PATH }]);
    });
  });

  it.effect("falls back to the process executable outside an AppImage", () => {
    const recorded = emptyRecording();

    return Effect.gen(function* () {
      yield* runRegister(recorded, { environment: { appImagePath: Option.none() } });

      assert.include(
        recorded.files[0]?.content,
        DesktopLinuxUrlHandler.renderUrlHandlerDesktopEntry({
          displayName: "T3 Code (Alpha)",
          execTarget: process.execPath,
          scheme: "t3code",
          iconPath: "/home/alice/.local/share/icons/com.t3tools.T3Code.desktop.paint.png",
        }),
      );
    });
  });

  it.effect("registers a .deb install in a path with spaces so generic xdg-open finds it", () => {
    const recorded = emptyRecording();
    const execPath = process.execPath;

    return Effect.gen(function* () {
      process.execPath = "/opt/T3 Code (Beta)/t3code";
      yield* runRegister(recorded, { environment: { appImagePath: Option.none() } });

      // xdg-open's generic path takes the first Exec word without unquoting it.
      const entry = recorded.files.find(({ path }) => path.endsWith(".desktop"))?.content ?? "";
      const command = /^Exec=(\S+)/mu.exec(entry)?.[1];
      assert.match(command ?? "", /^\/[^"]*\/[^/"]+$/u);
      assert.notEqual(command, "/opt/T3");
      assert.equal(recorded.links[0]?.target, process.execPath);
      assert.deepEqual(recorded.renames, [{ from: recorded.links[0]?.path, to: command }]);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          process.execPath = execPath;
        }),
      ),
    );
  });

  it.effect("never fails startup when registration cannot complete", () => {
    const desktopDatabaseFailed = emptyRecording();
    const xdgMimeFailed = emptyRecording();
    const writeFailed = emptyRecording();

    return Effect.gen(function* () {
      yield* runRegister(desktopDatabaseFailed, { updateDesktopDatabaseExitCode: 1 });
      yield* runRegister(xdgMimeFailed, { xdgMimeExitCode: 1 });
      yield* runRegister(writeFailed, {
        writeError: PlatformError.systemError({
          _tag: "PermissionDenied",
          module: "FileSystem",
          method: "writeFileString",
          description: "read-only filesystem",
          pathOrDescriptor: "/home/alice/.local/share/applications/com.t3tools.T3Code.desktop",
        }),
      });

      assert.deepEqual(
        desktopDatabaseFailed.commands.map(({ command }) => command),
        ["update-desktop-database", "xdg-mime"],
      );
      assert.equal(xdgMimeFailed.files.length, 1);
      assert.deepEqual(writeFailed.commands, []);
    });
  });
});
