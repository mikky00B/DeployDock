import { useAuth } from "../hooks/useAuth";
import { navigateTo } from "../routes";

export function NotFoundPage() {
  const { user } = useAuth();
  const home = user ? "/dashboard" : "/";

  return (
    <section className="not-found-page" aria-labelledby="not-found-title">
      <p className="eyebrow">404</p>
      <h1 id="not-found-title">Page not found</h1>
      <p>That URL is not a DeployDock route.</p>
      <a
        className="primary-inline-button"
        href={home}
        onClick={(event) => {
          event.preventDefault();
          navigateTo(home);
        }}
      >
        {user ? "Back to dashboard" : "Back to home"}
      </a>
    </section>
  );
}
