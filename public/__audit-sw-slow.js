/* TEMPORARY — session-checking screen capture helper.
   Same mock as `__audit-sw.js` but delays the session response by 3s so the
   RouteGuard "Checking session…" screen can be screenshotted.
   Used only by the verification run; safe to delete. */
const SLOW_MS = 3000;

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.pathname === "/api/auth/me") {
    const body = JSON.stringify({
      authenticated: true,
      user: {
        id: "audit-user",
        full_name: "Audit User",
        email: "audit@medora.local",
        status: "active",
        roles: ["admin", "patient", "doctor"],
        permissions: [],
      },
    });

    event.respondWith(
      (async () => {
        await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
        return new Response(body, {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      })()
    );
  }
});
