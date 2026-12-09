export default function HomePage() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <h1>Nova PetzLife Next.js API</h1>
      <p>API endpoints are served under <code>/api/v1/*</code>.</p>
      <p>Health check: <a href="/api/v1/health">/api/v1/health</a></p>
    </main>
  );
}
