import { useCallback, useEffect, useState } from "react";

const STACK = [
  { id: "react", label: "React.js", detail: "Frontend UI on :3000" },
  { id: "nginx", label: "Nginx", detail: "Reverse proxy on :80" },
  { id: "django", label: "Django 4.2", detail: "Backend API on :8000" },
  { id: "postgres", label: "PostgreSQL 15.2", detail: "Private database" },
];

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json")
    ? await response.json()
    : await response.text();
  return { ok: response.ok, status: response.status, body };
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [edge, setEdge] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [apiHealth, nginxHealth] = await Promise.all([
        fetchJson("/api/health/"),
        fetch("/health").then(async (response) => ({
          ok: response.ok,
          status: response.status,
          body: (await response.text()).trim(),
        })),
      ]);
      setHealth(apiHealth);
      setEdge(nginxHealth);
      setCheckedAt(new Date().toISOString());
    } catch (err) {
      setHealth(null);
      setEdge(null);
      setError(err instanceof Error ? err.message : "Unable to reach the stack");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const apiOk = Boolean(health?.ok && health?.body?.status === "ok");
  const dbOk = health?.body?.database === "connected";
  const nginxOk = Boolean(edge?.ok);

  const nodeState = {
    react: "ok",
    nginx: nginxOk ? "ok" : error ? "error" : "pending",
    django: apiOk ? "ok" : health ? "error" : "pending",
    postgres: dbOk ? "ok" : health ? "error" : "pending",
  };

  return (
    <main className="page">
      <header className="hero">
        <p className="eyebrow">Digital Storemesh Co., Ltd.</p>
        <h1>IT Infrastructure Environment Status</h1>
        <p className="lede">
          This page is served by React through Nginx. It calls{" "}
          <code>/api/health/</code> so you can confirm the full path: React →
          Nginx → Django → PostgreSQL.
        </p>
      </header>

      <section className="panel">
        <div className="panel-head">
          <h2>Live stack check</h2>
          <button type="button" onClick={refresh} disabled={loading}>
            {loading ? "Checking…" : "Refresh"}
          </button>
        </div>

        <ol className="stack">
          {STACK.map((node) => (
            <li key={node.id} className={`node ${nodeState[node.id]}`}>
              <span className="dot" aria-hidden="true" />
              <div>
                <strong>{node.label}</strong>
                <span>{node.detail}</span>
              </div>
            </li>
          ))}
        </ol>

        {error ? <p className="banner error">{error}</p> : null}

        <dl className="results">
          <div>
            <dt>Nginx /health</dt>
            <dd>
              {edge
                ? `${edge.status} ${typeof edge.body === "string" ? edge.body : ""}`
                : "—"}
            </dd>
          </div>
          <div>
            <dt>Django /api/health/</dt>
            <dd>
              {health
                ? `${health.status} ${JSON.stringify(health.body)}`
                : "—"}
            </dd>
          </div>
          <div>
            <dt>Last checked</dt>
            <dd>{checkedAt || "—"}</dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
