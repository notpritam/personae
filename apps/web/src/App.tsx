// apps/web/src/App.tsx
// Top-level routes. Onboarding and AvatarWizard render standalone; everything else
// renders inside the AppShell layout (sidebar + main content).

import { type ReactElement } from "react";
import { Route, Routes } from "react-router-dom";
import { AppShell } from "./components/app-shell.js";
import { ComingSoon } from "./components/coming-soon.js";
import { Onboarding } from "./routes/onboarding.js";
import { AvatarWizard } from "./routes/avatar-wizard.js";
import { Home } from "./routes/home.js";
import { Timeline } from "./routes/timeline.js";
import { Memory } from "./routes/memory.js";
import { Family } from "./routes/family.js";
import { Inbox } from "./routes/inbox.js";
import { Playground } from "./routes/playground.js";
import { Rules } from "./routes/rules.js";
import { ScrapedPosts } from "./routes/scraped-posts.js";
import { ScrapedPostDetail } from "./routes/scraped-post-detail.js";
import { Comments } from "./routes/comments.js";
import { Approvals } from "./routes/approvals.js";
import { Content } from "./routes/content.js";
import { Connections } from "./routes/connections.js";
import { Settings } from "./routes/settings.js";

export function App(): ReactElement {
  return (
    <Routes>
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/avatars/new" element={<AvatarWizard />} />
      <Route element={<AppShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/timeline" element={<Timeline />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/family" element={<Family />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/posts" element={<ScrapedPosts />} />
        <Route path="/posts/:post_id" element={<ScrapedPostDetail />} />
        <Route path="/comments" element={<Comments />} />
        <Route path="/playground" element={<Playground />} />
        <Route path="/rules" element={<Rules />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/content" element={<Content />} />
        <Route path="/connections" element={<Connections />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/notifications" element={<ComingSoon title="Notifications" />} />
        <Route path="/insights" element={<ComingSoon title="Insights" />} />
      </Route>
    </Routes>
  );
}
