import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";

import { AppRoot } from "~/AppRoot";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { setRecentEntries } from "~/thread-switcher.logic";
import { render } from "./render";

type AppRouter = ReturnType<typeof getRouter>;

/**
 * Boots the whole app at `path`, with onboarding done. Install the fake environment first.
 * `beforeRender` gets the loaded router, for a test that watches where the first render goes.
 */
export async function openApp(path: string, beforeRender?: (router: AppRouter) => void) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  // fork: the thread switcher caches recent views across tests, and a click on the open row
  // goes back to one; each app starts with none, as a fresh install does.
  setRecentEntries([]);
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  beforeRender?.(router);
  // AppRoot brings its own router.
  return { ...(await render(<AppRoot router={router} />, { router: false })), router };
}
