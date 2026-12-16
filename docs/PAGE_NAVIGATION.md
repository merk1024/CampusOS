# Page navigation

CampusOS uses the browser History API for its existing page-based UI. No router
dependency is required for this flat set of sections.

- Section addresses include `/dashboard`, `/schedule`, `/grades`, `/assignments`,
  `/exams`, `/attendance`, `/courses`, `/messages`, `/profile` and `/settings`.
- Administrator sections use `/security`, `/users` and `/integrations`.
- Navigation updates the URL without reloading the document. Back and Forward
  update the visible section. Selecting the current section adds no history entry.
- A direct link is retained while signing in. Access is checked against the
  signed-in role before showing the requested section.
- Root URLs use the user's default-page preference. Old `/?page=grades` links
  are accepted and replaced with the canonical section address after sign-in.
- Unknown or inaccessible pages fall back to the dashboard. This is a UI guard,
  not a replacement for server authorization.
- Linked timetable entries open `/courses?course=ID`. A course links to
  `/assignments?course=ID`, which filters the assignments already returned by
  the authenticated API. Course IDs do not grant access to additional records.
- A course deep link requires the current server catalog. A missing course
  displays an unavailable state instead of opening a cached course by ID.

The frontend host must serve `index.html` for section paths. Both Render
Blueprints already configure this rewrite. Vite and the local demo gateway
provide SPA fallback as well. A different host needs equivalent configuration.

Add new sections to `frontend/src/appShell/pageRoutes.js` as well as the existing
page access policy and page renderer. Navigation is covered by
`frontend/e2e/page-routing.spec.mjs` and `backend/tests/page-routes.test.js`.
