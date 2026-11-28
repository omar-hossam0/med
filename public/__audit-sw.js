/* TEMPORARY local visual-audit helper — not part of the application.
   Intercepts only the session endpoint so protected routes can be rendered
   for theme inspection without a running backend. Deleted after the audit. */
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.pathname === "/api/auth/me") {
    event.respondWith(
      new Response(
        JSON.stringify({
          authenticated: true,
          user: {
            id: "audit-user",
            full_name: "Audit User",
            email: "audit@medora.local",
            status: "active",
            roles: ["admin", "patient", "doctor"],
            permissions: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
  }
});
