import { describe, expect, it } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";

describe("SidebarChromeFooter", () => {
  it("opens the inbox from the sidebar", async () => {
    await using screen = await render(
      <SidebarProvider>
        <SidebarChromeFooter />
      </SidebarProvider>,
    );
    await screen.getByRole("button", { name: "Inbox" }).click();
    await expect.poll(() => screen.router?.state.location.pathname).toBe("/inbox4");
  });
});
