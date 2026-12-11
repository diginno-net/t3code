import { createFileRoute } from "@tanstack/react-router";

import { InboxViewsPage } from "../components/inbox4/InboxViewsPage";

export const Route = createFileRoute("/_chat/inbox4")({
  component: InboxViewsPage,
});
